import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, updateDoc, serverTimestamp } from 'firebase/firestore';

const projectId = 'demo-automind-rules';
let env;
const db = (uid, verified = true) => env.authenticatedContext(uid, { email_verified: verified }).firestore();
const profile = (uid) => ({
  uid, displayName: 'Test owner', email: 'owner@example.invalid',
  createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
});
const app = (id, ownerId) => ({
  id, domain: 'apps', appSlug: id, name: 'Test app', description: '',
  ontologicalAddress: `gas://apps/${id}@v1`,
  mountPath: `/mnt/gas/apps/${id}/ontology.json`, routeEndpoint: '',
  repoUrl: '', capabilities: [], status: 'mounted', ownerId,
  createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
});
const snapshot = (ownerId) => ({
  schemaVersion: '1.0.0', title: 'Test studio', subtitle: '',
  accentColor: '#8040b0', layoutMode: 'grid', widgets: [], actions: [],
  updatedBy: 'user', ownerId, createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
});
const run = (ownerId) => ({
  goal: 'Test', provider: 'gemini', model: 'test-model', status: 'completed',
  summary: '', artifactPath: '', ownerId, createdAt: serverTimestamp(),
});

before(async () => {
  assert.ok(process.env.FIRESTORE_EMULATOR_HOST, 'Run through the emulator, never production');
  env = await initializeTestEnvironment({
    projectId, firestore: { rules: await readFile(new URL('../../firestore.rules', import.meta.url), 'utf8') },
  });
});
beforeEach(async () => { await env.clearFirestore(); });
after(async () => { await env?.cleanup(); });

test('verified owner can create profile, check absent children, then create and read them', async () => {
  const owner = db('owner');
  const p = doc(owner, 'users/owner');
  assert.equal((await assertSucceeds(getDoc(p))).exists(), false);
  await assertSucceeds(setDoc(p, profile('owner')));
  for (const [path, data] of [
    ['gasApps/test-app', app('test-app', 'owner')],
    ['studioSnapshots/active', snapshot('owner')],
    ['automindRuns/test-run', run('owner')],
  ]) {
    const ref = doc(owner, 'users/owner/' + path);
    assert.equal((await assertSucceeds(getDoc(ref))).exists(), false);
    await assertSucceeds(setDoc(ref, data));
    assert.equal((await assertSucceeds(getDoc(ref))).exists(), true);
  }
  await assertSucceeds(updateDoc(doc(owner, 'users/owner/gasApps/test-app'), {
    name: 'Edited app', updatedAt: serverTimestamp(),
  }));
  await assertFails(updateDoc(doc(owner, 'users/owner/automindRuns/test-run'), { summary: 'Changed' }));
});

test('missing-document checks do not allow other users, anonymous or unverified clients', async () => {
  await assertSucceeds(setDoc(doc(db('owner'), 'users/owner'), profile('owner')));
  for (const path of ['gasApps/test-app', 'studioSnapshots/active', 'automindRuns/test-run']) {
    const full = 'users/owner/' + path;
    for (const client of [db('other'), db('owner', false), env.unauthenticatedContext().firestore()]) {
      await assertFails(getDoc(doc(client, full)));
    }
  }
});

test('owner cannot read records under a missing parent or a record with mismatched ownership', async () => {
  await assertFails(getDoc(doc(db('owner'), 'users/owner/studioSnapshots/active')));
  await assertSucceeds(setDoc(doc(db('owner'), 'users/owner'), profile('owner')));
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'users/owner/gasApps/test-app'), app('test-app', 'other'));
  });
  await assertFails(getDoc(doc(db('owner'), 'users/owner/gasApps/test-app')));
  await assertFails(setDoc(doc(db('owner'), 'users/owner/gasApps/spoof'), app('spoof', 'other')));
});
