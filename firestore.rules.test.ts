/**
 * Verification matrix for LinuxVM Firestore Security Rules (Dirty Dozen).
 * Each case documents an adversarial operation expected to fail with PERMISSION_DENIED.
 */
export interface DirtyDozenCase {
  id: number;
  name: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  auth: { uid: string; email_verified: boolean } | null;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_TESTS: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Unauthenticated GAS app read',
    operation: 'get',
    path: '/users/user1/gasApps/automind-agent',
    auth: null,
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Unverified email user profile creation',
    operation: 'create',
    path: '/users/user1',
    auth: { uid: 'user1', email_verified: false },
    payload: { uid: 'user1', displayName: 'Test', email: 't@example.com' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Cross-user PII profile read',
    operation: 'get',
    path: '/users/user1',
    auth: { uid: 'attacker', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Cross-user GAS collection list',
    operation: 'list',
    path: '/users/user1/gasApps',
    auth: { uid: 'attacker', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Owner UID spoofing on GAS app create',
    operation: 'create',
    path: '/users/user1/gasApps/spoofed',
    auth: { uid: 'user1', email_verified: true },
    payload: { ownerId: 'victim', domain: 'ai', appSlug: 'spoofed' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Shadow field injection (isAdmin)',
    operation: 'update',
    path: '/users/user1',
    auth: { uid: 'user1', email_verified: true },
    payload: { displayName: 'Alice', isAdmin: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Orphaned GAS app create without parent user profile',
    operation: 'create',
    path: '/users/orphan/gasApps/app1',
    auth: { uid: 'orphan', email_verified: true },
    payload: { id: 'app1', ownerId: 'orphan' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Invalid document ID poisoning',
    operation: 'create',
    path: '/users/user1/gasApps/bad$id!with/chars',
    auth: { uid: 'user1', email_verified: true },
    payload: { id: 'bad$id' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Capabilities array overflow (> 10 items)',
    operation: 'create',
    path: '/users/user1/gasApps/overflow',
    auth: { uid: 'user1', email_verified: true },
    payload: { capabilities: Array.from({ length: 15 }, (_, i) => `cap-${i}`) },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Immutable ownerId mutation on update',
    operation: 'update',
    path: '/users/user1/gasApps/automind-agent',
    auth: { uid: 'user1', email_verified: true },
    payload: { ownerId: 'user2' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Client-forged timestamp on StudioSnapshot create',
    operation: 'create',
    path: '/users/user1/studioSnapshots/active',
    auth: { uid: 'user1', email_verified: true },
    payload: { createdAt: '1999-01-01T00:00:00Z' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Mutation of terminal AutoMindRunRecord',
    operation: 'update',
    path: '/users/user1/automindRuns/run_1',
    auth: { uid: 'user1', email_verified: true },
    payload: { status: 'completed' },
    expected: 'PERMISSION_DENIED',
  },
];
