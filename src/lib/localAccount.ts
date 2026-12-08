// Firebase has been taken out of the running app. The original module lives in
// parked/firebase/firebase.ts (with its config, rules and tests) so it can be
// brought back by pointing the imports at it again.
// This module keeps the same names so the rest of the app is unchanged:
// nobody is ever signed in, so every cloud-sync path stays inactive.
import type { AutoMindRun, GasAppEntry, SelfUiConfig } from '../types/linuxvm';

export interface User {
  uid: string;
  email: string | null;
  displayName: string | null;
  photoURL?: string | null;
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

const OFF = 'Google sign-in is turned off in this build (Firebase removed).';

export const auth = null;
export function onAuthStateChanged(_auth: unknown, cb: (u: User | null) => void): () => void {
  queueMicrotask(() => cb(null));
  return () => {};
}
export function getGoogleAccessToken(): string | null { return null; }
export function clearGoogleAccessToken(): void {}
export async function signInWithGooglePopup(): Promise<{ user: User; accessToken: string | null }> {
  throw new Error(OFF);
}
export async function signOutUser(): Promise<void> {}
export async function ensureUserProfile(_u: User): Promise<void> {}
export async function listCloudGasApps(_uid: string): Promise<GasAppEntry[]> { return []; }
export async function saveCloudGasApp(_uid: string, _a: GasAppEntry): Promise<void> {}
export async function deleteCloudGasApp(_uid: string, _id: string): Promise<void> {}
export async function saveCloudStudioSnapshot(_uid: string, _c: SelfUiConfig): Promise<void> {}
export async function loadCloudStudioSnapshot(_uid: string): Promise<SelfUiConfig | null> { return null; }
export async function saveCloudAutoMindRun(_uid: string, _r: AutoMindRun): Promise<void> {}
export async function listCloudAutoMindRuns(_uid: string): Promise<CloudAutoMindRunItem[]> { return []; }
