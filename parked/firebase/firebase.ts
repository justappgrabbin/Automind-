import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import firebaseConfig from './firebase-applet-config.json';
import type { AutoMindRun, GasAppEntry, SelfUiConfig } from '../../src/types/linuxvm';

const app = initializeApp(firebaseConfig);
const firestoreDatabaseId =
  (firebaseConfig as { firestoreDatabaseId?: string }).firestoreDatabaseId ||
  'ai-studio-6390a7f5-471f-4256-95d1-0f96703e7832';
export const db = getFirestore(app, firestoreDatabaseId);
export const auth = getAuth(app);

export const WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/drive',
  'https://www.googleapis.com/auth/drive.activity',
  'https://www.googleapis.com/auth/drive.activity.readonly',
  'https://www.googleapis.com/auth/drive.appdata',
  'https://www.googleapis.com/auth/drive.apps.readonly',
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/drive.install',
  'https://www.googleapis.com/auth/drive.meet.readonly',
  'https://www.googleapis.com/auth/drive.metadata',
  'https://www.googleapis.com/auth/drive.metadata.readonly',
  'https://www.googleapis.com/auth/drive.photos.readonly',
  'https://www.googleapis.com/auth/drive.readonly',
  'https://www.googleapis.com/auth/drive.scripts',
] as const;

const googleProvider = new GoogleAuthProvider();
for (const scope of WORKSPACE_SCOPES) {
  googleProvider.addScope(scope);
}
googleProvider.setCustomParameters({ prompt: 'select_account' });

// Cache Google Workspace OAuth access token strictly in memory (never localStorage/sessionStorage)
let cachedGoogleAccessToken: string | null = null;

export function getGoogleAccessToken(): string | null {
  return cachedGoogleAccessToken;
}

export function clearGoogleAccessToken(): void {
  cachedGoogleAccessToken = null;
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
void testConnection();

export async function signInWithGooglePopup(): Promise<{
  user: User;
  accessToken: string | null;
}> {
  const result = await signInWithPopup(auth, googleProvider);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  cachedGoogleAccessToken = credential?.accessToken || null;
  await ensureUserProfile(result.user);
  return { user: result.user, accessToken: cachedGoogleAccessToken };
}

export async function signOutUser(): Promise<void> {
  cachedGoogleAccessToken = null;
  await signOut(auth);
}

function sanitizeId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 80) || 'item';
}

function sanitizeSlug(raw: string): string {
  return (
    raw
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'app'
  );
}

function formatTs(val: unknown): string {
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (typeof val === 'string') return val;
  return new Date().toISOString();
}

export async function ensureUserProfile(user: User): Promise<void> {
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  try {
    const snap = await getDoc(ref);
    const displayName = (user.displayName || user.email?.split('@')[0] || 'LinuxVM User').slice(0, 120);
    const email = (user.email || '').slice(0, 254);

    if (!snap.exists()) {
      await setDoc(ref, {
        uid: user.uid,
        displayName,
        email,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        displayName,
        email,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function listCloudGasApps(uid: string): Promise<GasAppEntry[]> {
  const path = `users/${uid}/gasApps`;
  try {
    const q = query(
      collection(db, 'users', uid, 'gasApps'),
      where('ownerId', '==', uid),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: String(data.id || d.id),
        domain: String(data.domain || 'apps'),
        appSlug: String(data.appSlug || d.id),
        name: String(data.name || ''),
        description: String(data.description || ''),
        ontologicalAddress: String(data.ontologicalAddress || ''),
        mountPath: String(data.mountPath || ''),
        routeEndpoint: String(data.routeEndpoint || ''),
        repoUrl: String(data.repoUrl || ''),
        capabilities: Array.isArray(data.capabilities) ? data.capabilities.map(String) : [],
        status: (data.status || 'mounted') as GasAppEntry['status'],
        ownerId: String(data.ownerId || uid),
        createdAt: formatTs(data.createdAt),
        updatedAt: formatTs(data.updatedAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveCloudGasApp(uid: string, app: GasAppEntry): Promise<void> {
  const domain = sanitizeSlug(app.domain);
  const appSlug = sanitizeSlug(app.appSlug || app.name);
  const id = sanitizeId(app.id || `${domain}-${appSlug}`);
  const path = `users/${uid}/gasApps/${id}`;
  const ref = doc(db, 'users', uid, 'gasApps', id);

  try {
    const existing = await getDoc(ref);
    const capabilities = (app.capabilities || [])
      .map((c) => String(c).trim().slice(0, 48))
      .filter(Boolean)
      .slice(0, 10);

    if (!existing.exists()) {
      await setDoc(ref, {
        id,
        domain,
        appSlug,
        name: app.name.trim().slice(0, 80),
        description: (app.description || '').trim().slice(0, 300),
        ontologicalAddress: `gas://${domain}/${appSlug}@v1`,
        mountPath: `/mnt/gas/${domain}/${appSlug}/ontology.json`,
        routeEndpoint: (app.routeEndpoint || `/mnt/gas/${domain}/${appSlug}`).trim().slice(0, 160),
        repoUrl: (app.repoUrl || '').trim().slice(0, 240),
        capabilities,
        status: app.status,
        ownerId: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        name: app.name.trim().slice(0, 80),
        description: (app.description || '').trim().slice(0, 300),
        routeEndpoint: (app.routeEndpoint || `/mnt/gas/${domain}/${appSlug}`).trim().slice(0, 160),
        repoUrl: (app.repoUrl || '').trim().slice(0, 240),
        capabilities,
        status: app.status,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteCloudGasApp(uid: string, appId: string): Promise<void> {
  const id = sanitizeId(appId);
  const path = `users/${uid}/gasApps/${id}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'gasApps', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveCloudStudioSnapshot(uid: string, config: SelfUiConfig): Promise<void> {
  const snapshotId = 'active';
  const path = `users/${uid}/studioSnapshots/${snapshotId}`;
  const ref = doc(db, 'users', uid, 'studioSnapshots', snapshotId);

  const sanitizedWidgets = (config.widgets || []).slice(0, 16).map((w) => ({
    id: String(w.id || 'w').slice(0, 64),
    title: String(w.title || 'Widget').slice(0, 80),
    description: String(w.description || '').slice(0, 220),
    kind: w.kind,
    value: w.value ? String(w.value).slice(0, 120) : '',
    unit: w.unit ? String(w.unit).slice(0, 48) : '',
    command: w.command ? String(w.command).slice(0, 240) : '',
    gasAddress: w.gasAddress ? String(w.gasAddress).slice(0, 120) : '',
    body: w.body ? String(w.body).slice(0, 1200) : '',
  }));

  const sanitizedActions = (config.actions || []).slice(0, 12).map((a) => ({
    id: String(a.id || 'act').slice(0, 64),
    label: String(a.label || 'Action').slice(0, 48),
    description: String(a.description || '').slice(0, 200),
    type: a.type,
    payload: String(a.payload || '').slice(0, 1000),
    variant: a.variant || 'secondary',
  }));

  const baseFields = {
    schemaVersion: String(config.schemaVersion || '1.0.0').slice(0, 24),
    title: String(config.title || 'LinuxVM Studio').slice(0, 80),
    subtitle: String(config.subtitle || '').slice(0, 320),
    accentColor: /^#[0-9a-fA-F]{6}$/.test(config.accentColor) ? config.accentColor : '#3b82f6',
    layoutMode: config.layoutMode || 'grid',
    widgets: sanitizedWidgets,
    actions: sanitizedActions,
    updatedBy: config.updatedBy || 'user',
  };

  try {
    const existing = await getDoc(ref);
    if (!existing.exists()) {
      await setDoc(ref, {
        ...baseFields,
        ownerId: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        ...baseFields,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function loadCloudStudioSnapshot(uid: string): Promise<SelfUiConfig | null> {
  const path = `users/${uid}/studioSnapshots/active`;
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'studioSnapshots', 'active'));
    if (!snap.exists()) return null;
    const data = snap.data();
    return {
      schemaVersion: String(data.schemaVersion || '1.0.0'),
      title: String(data.title || 'LinuxVM Studio'),
      subtitle: String(data.subtitle || ''),
      accentColor: String(data.accentColor || '#3b82f6'),
      layoutMode: (data.layoutMode || 'grid') as SelfUiConfig['layoutMode'],
      widgets: Array.isArray(data.widgets) ? data.widgets : [],
      actions: Array.isArray(data.actions) ? data.actions : [],
      updatedBy: (data.updatedBy || 'user') as SelfUiConfig['updatedBy'],
      updatedAt: formatTs(data.updatedAt),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveCloudAutoMindRun(uid: string, run: AutoMindRun): Promise<void> {
  const id = sanitizeId(run.id);
  const path = `users/${uid}/automindRuns/${id}`;
  try {
    const stage3 = run.stages.find((s) => s.stage === 3);
    const stage2 = run.stages.find((s) => s.stage === 2);
    await setDoc(doc(db, 'users', uid, 'automindRuns', id), {
      goal: run.goal.slice(0, 500),
      provider: run.provider,
      model: run.model.slice(0, 120),
      status: run.status === 'failed' ? 'failed' : 'completed',
      summary: (stage3?.summary || stage2?.summary || 'AutoMind workflow finished.').slice(0, 600),
      artifactPath: (stage2?.artifactPath || '/workspace/automind_runs').slice(0, 180),
      ownerId: uid,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export interface CloudAutoMindRunItem {
  id: string;
  goal: string;
  provider: string;
  model: string;
  status: string;
  summary: string;
  artifactPath: string;
  createdAt: string;
}

export async function listCloudAutoMindRuns(uid: string): Promise<CloudAutoMindRunItem[]> {
  const path = `users/${uid}/automindRuns`;
  try {
    const q = query(
      collection(db, 'users', uid, 'automindRuns'),
      where('ownerId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(20)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        goal: String(data.goal || ''),
        provider: String(data.provider || 'gemini'),
        model: String(data.model || ''),
        status: String(data.status || 'completed'),
        summary: String(data.summary || ''),
        artifactPath: String(data.artifactPath || ''),
        createdAt: formatTs(data.createdAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}
