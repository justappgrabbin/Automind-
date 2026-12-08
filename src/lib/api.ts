import type {
  AiProviderId,
  AiProviderPreset,
  AutoMindRun,
  CatalogAppItem,
  GasAppEntry,
  GasStateSpace,
  GitHubAppFileEntry,
  InstalledOsApp,
  McpLogEntry,
  OsAppCategory,
  PaperToCodeResult,
  SelfUiConfig,
  VmCommandResult,
  VmFsNode,
  VmQuota,
} from '../types/linuxvm';

export const AI_PROVIDER_PRESETS: AiProviderPreset[] = [
  {
    id: 'gemini',
    label: 'Gemini',
    defaultModel: 'gemini-4-hydrogen',
    models: ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'],
    endpointHint: 'Managed server-side via @google/genai',
    transport: 'server_gemini',
    requiresUserApiKey: false,
  },
  {
    id: 'openai',
    label: 'OpenAI',
    defaultModel: 'gpt-4o-mini',
    models: ['gpt-4o', 'gpt-4o-mini', 'o3-mini'],
    endpointHint: 'https://api.openai.com/v1/chat/completions',
    transport: 'server_proxy',
    requiresUserApiKey: true,
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    defaultModel: 'anthropic/claude-3.7-sonnet',
    models: [
      'anthropic/claude-3.7-sonnet',
      'deepseek/deepseek-r1',
      'meta-llama/llama-3.3-70b-instruct',
    ],
    endpointHint: 'https://openrouter.ai/api/v1/chat/completions',
    transport: 'server_proxy',
    requiresUserApiKey: true,
  },
  {
    id: 'groq',
    label: 'Groq',
    defaultModel: 'llama-3.3-70b-versatile',
    models: [
      'llama-3.3-70b-versatile',
      'deepseek-r1-distill-llama-70b',
      'mixtral-8x7b-32768',
    ],
    endpointHint: 'https://api.groq.com/openai/v1/chat/completions',
    transport: 'server_proxy',
    requiresUserApiKey: true,
  },
  {
    id: 'ollama',
    label: 'Ollama',
    defaultModel: 'qwen2.5-coder:7b',
    models: ['qwen2.5-coder:7b', 'llama3.2', 'deepseek-r1:8b'],
    endpointHint: 'http://localhost:11434/v1/chat/completions',
    transport: 'browser_local',
    requiresUserApiKey: false,
  },
  {
    id: 'lmstudio',
    label: 'LM Studio',
    defaultModel: 'local-model',
    models: ['local-model', 'qwen2.5-coder-7b-instruct', 'llama-3.2-3b-instruct'],
    endpointHint: 'http://localhost:1234/v1/chat/completions',
    transport: 'browser_local',
    requiresUserApiKey: false,
  },
];

// Session token lives strictly in JS memory (never persisted to localStorage/sessionStorage)
let sessionToken: string | null = null;
let sessionInitPromise: Promise<string> | null = null;

export function getSessionTokenSync(): string | null {
  return sessionToken;
}

export async function ensureSessionToken(): Promise<string> {
  if (sessionToken) return sessionToken;
  if (!sessionInitPromise) {
    sessionInitPromise = fetch('/api/session/init', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    })
      .then(async (res) => {
        if (!res.ok) throw new Error('Failed to initialize LinuxVM workspace session.');
        const data = (await res.json()) as { token: string };
        sessionToken = data.token;
        return data.token;
      })
      .finally(() => {
        sessionInitPromise = null;
      });
  }
  return sessionInitPromise;
}

async function apiFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const token = await ensureSessionToken();
  const res = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...(init?.headers || {}),
    },
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    if (res.status === 401) {
      sessionToken = null;
    }
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

export interface ServedPageInfo {
  name: string;
  path: string;
  serveUrl: string;
  size: number;
  modifiedAt: string;
}

export interface VmStatusPayload {
  quota: VmQuota;
  tree: VmFsNode[];
  selfUi: SelfUiConfig;
  gasRegistry: GasAppEntry[];
  gasStateSpace: GasStateSpace;
  servedPages: ServedPageInfo[];
}

export function fetchVmStatus(): Promise<VmStatusPayload> {
  return apiFetch<VmStatusPayload>('/api/vm/status');
}

export function exportWorkspaceBundleApi(): Promise<Record<string, unknown>> {
  return apiFetch<Record<string, unknown>>('/api/vm/export');
}

export function importWorkspaceBundleApi(bundle: unknown): Promise<{
  selfUi: SelfUiConfig;
  gasRegistry: GasAppEntry[];
  gasStateSpace: GasStateSpace;
  servedPages: ServedPageInfo[];
  tree: VmFsNode[];
  restoredWwwCount: number;
  quota: VmQuota;
}> {
  return apiFetch('/api/vm/import', {
    method: 'POST',
    body: JSON.stringify(bundle),
  });
}

export function execVmCommand(command: string, cwd = '/workspace'): Promise<VmCommandResult> {
  return apiFetch<VmCommandResult>('/api/vm/exec', {
    method: 'POST',
    body: JSON.stringify({ command, cwd }),
  });
}

export function readVmFileApi(path: string): Promise<{ path: string; content: string; size: number }> {
  return apiFetch(`/api/vm/file?path=${encodeURIComponent(path)}`);
}

export function writeVmFileApi(
  path: string,
  content: string
): Promise<{ path: string; size?: number; quota: VmQuota; selfUi?: SelfUiConfig }> {
  return apiFetch('/api/vm/file', {
    method: 'PUT',
    body: JSON.stringify({ path, content }),
  });
}

export function deleteVmFileApi(path: string): Promise<{ path: string; quota: VmQuota }> {
  return apiFetch(`/api/vm/file?path=${encodeURIComponent(path)}`, {
    method: 'DELETE',
  });
}

export function saveSelfUiApi(config: SelfUiConfig): Promise<{ config: SelfUiConfig; quota: VmQuota }> {
  return apiFetch('/api/vm/self-ui', {
    method: 'PUT',
    body: JSON.stringify(config),
  });
}

export function registerGasAppApi(
  entry: Partial<GasAppEntry> & { name: string; domain: string }
): Promise<{ app: GasAppEntry; registry: GasAppEntry[]; stateSpace: GasStateSpace; quota: VmQuota }> {
  return apiFetch('/api/gas/register', {
    method: 'POST',
    body: JSON.stringify(entry),
  });
}

export function syncGasAppsToVmApi(
  apps: GasAppEntry[]
): Promise<{ registry: GasAppEntry[]; stateSpace: GasStateSpace; quota: VmQuota }> {
  return apiFetch('/api/gas/sync-vm', {
    method: 'POST',
    body: JSON.stringify({ apps }),
  });
}

export interface McpConfigPayload {
  endpointUrl: string;
  sseEndpointUrl?: string;
  localEndpointUrl?: string;
  localSseEndpointUrl?: string;
  bearerToken: string;
  tools: Array<{ name: string; description: string; inputSchema: Record<string, unknown> }>;
  logs: McpLogEntry[];
}

export interface McpSelfTestResult {
  ok: boolean;
  totalMs?: number;
  error?: string;
  steps: Array<{ step: string; ok: boolean; detail: string; ms: number }>;
  logs?: McpLogEntry[];
}

export type ExternalMcpMode = 'remote_http' | 'local_http' | 'local_stdio';

export interface ExternalMcpServer {
  id: string;
  name: string;
  mode: ExternalMcpMode;
  url?: string;
  command?: string;
  args?: string[];
  hasAuthToken?: boolean;
  status: 'connected' | 'error' | 'idle';
  lastError?: string;
  serverInfo?: { name?: string; version?: string };
  tools: Array<{ name: string; description?: string; inputSchema?: Record<string, unknown> }>;
  updatedAt: string;
}

export function fetchMcpConfig(): Promise<McpConfigPayload> {
  return apiFetch('/api/mcp/config');
}

export function rotateMcpTokenApi(): Promise<{ bearerToken: string; logs: McpLogEntry[] }> {
  return apiFetch('/api/mcp/rotate-token', { method: 'POST' });
}

export function invokeMcpToolApi(
  name: string,
  args: Record<string, unknown>
): Promise<{ result: unknown; quota: VmQuota; selfUi: SelfUiConfig; logs: McpLogEntry[] }> {
  return apiFetch('/api/mcp/invoke', {
    method: 'POST',
    body: JSON.stringify({ name, arguments: args }),
  });
}

export function runMcpSelfTestApi(): Promise<McpSelfTestResult> {
  return apiFetch('/api/mcp/self-test', { method: 'POST' });
}

export async function downloadMcpStdioBridgeApi(target: 'remote' | 'local'): Promise<string> {
  const token = await ensureSessionToken();
  const res = await fetch(`/api/mcp/download-stdio?target=${encodeURIComponent(target)}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch stdio bridge script (${res.status}).`);
  }
  return await res.text();
}

export function writeMcpStdioToWorkspaceApi(
  target: 'remote' | 'local'
): Promise<{ path: string; quota: VmQuota }> {
  return apiFetch('/api/mcp/write-stdio-workspace', {
    method: 'POST',
    body: JSON.stringify({ target }),
  });
}

export function listExternalMcpServersApi(): Promise<{ servers: ExternalMcpServer[] }> {
  return apiFetch('/api/mcp/servers');
}

export function connectExternalMcpServerApi(payload: {
  id?: string;
  name: string;
  mode: ExternalMcpMode;
  url?: string;
  command?: string;
  args?: string[];
  authToken?: string;
}): Promise<{ server: ExternalMcpServer; servers: ExternalMcpServer[] }> {
  return apiFetch('/api/mcp/servers/connect', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function createStarterLocalMcpApi(): Promise<{
  server: ExternalMcpServer;
  servers: ExternalMcpServer[];
  quota: VmQuota;
}> {
  return apiFetch('/api/mcp/servers/starter-local', { method: 'POST' });
}

export function callExternalMcpToolApi(
  serverId: string,
  toolName: string,
  args: Record<string, unknown>
): Promise<{ result: unknown }> {
  return apiFetch(`/api/mcp/servers/${encodeURIComponent(serverId)}/call`, {
    method: 'POST',
    body: JSON.stringify({ toolName, arguments: args }),
  });
}

export function deleteExternalMcpServerApi(
  serverId: string
): Promise<{ servers: ExternalMcpServer[] }> {
  return apiFetch(`/api/mcp/servers/${encodeURIComponent(serverId)}`, {
    method: 'DELETE',
  });
}

async function callLocalBrowserProvider(params: {
  endpoint: string;
  model: string;
  systemInstruction: string;
  prompt: string;
}): Promise<string> {
  const res = await fetch(params.endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: params.model,
      messages: [
        { role: 'system', content: params.systemInstruction },
        { role: 'user', content: params.prompt },
      ],
    }),
  });
  if (!res.ok) {
    throw new Error(`Local model server responded with ${res.status}. Ensure Ollama/LM Studio is running with CORS enabled.`);
  }
  const data = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
  return data.choices?.[0]?.message?.content || '';
}

export async function aiEditSelfUiApi(params: {
  instruction: string;
  provider: AiProviderId;
  model: string;
  userApiKey?: string;
  localEndpoint?: string;
  currentConfig?: SelfUiConfig;
}): Promise<{ config: SelfUiConfig; summary: string; quota: VmQuota }> {
  if ((params.provider === 'ollama' || params.provider === 'lmstudio') && params.currentConfig) {
    const endpoint =
      params.localEndpoint ||
      (params.provider === 'ollama'
        ? 'http://localhost:11434/v1/chat/completions'
        : 'http://localhost:1234/v1/chat/completions');
    const raw = await callLocalBrowserProvider({
      endpoint,
      model: params.model,
      systemInstruction:
        'Return ONLY a valid JSON object representing the updated SelfUiConfig matching the provided schema.',
      prompt: `Current config:\n${JSON.stringify(params.currentConfig, null, 2)}\n\nInstruction: ${params.instruction}`,
    });
    const match = raw.match(/\{[\s\S]*\}/);
    if (!match) throw new Error('Local model did not return valid JSON.');
    const parsed = JSON.parse(match[0]) as SelfUiConfig;
    const saved = await saveSelfUiApi({ ...parsed, updatedBy: 'ai' });
    return {
      config: saved.config,
      summary: `Updated Studio UI via local ${params.provider} (${params.model}).`,
      quota: saved.quota,
    };
  }

  return apiFetch('/api/ai/edit-ui', {
    method: 'POST',
    body: JSON.stringify({
      instruction: params.instruction,
      provider: params.provider,
      model: params.model,
      userApiKey: params.userApiKey,
    }),
  });
}

export async function runAutoMindApi(params: {
  goal: string;
  provider: AiProviderId;
  model: string;
  userApiKey?: string;
  localEndpoint?: string;
}): Promise<{ run: AutoMindRun; quota: VmQuota; tree: VmFsNode[] }> {
  if (params.provider === 'ollama' || params.provider === 'lmstudio') {
    const endpoint =
      params.localEndpoint ||
      (params.provider === 'ollama'
        ? 'http://localhost:11434/v1/chat/completions'
        : 'http://localhost:1234/v1/chat/completions');
    const runId = `run_local_${Date.now().toString(36)}`;
    const s1 = await callLocalBrowserProvider({
      endpoint,
      model: params.model,
      systemInstruction: 'You are AutoMind Stage 1. Give a concise 2-sentence domain analysis for the goal.',
      prompt: params.goal,
    });
    const s2CodeRaw = await callLocalBrowserProvider({
      endpoint,
      model: params.model,
      systemInstruction: 'Return ONLY runnable Python 3 standard-library code that solves the goal and prints results.',
      prompt: `Goal: ${params.goal}\nContext: ${s1}`,
    });
    const codeMatch = s2CodeRaw.match(/```(?:python)?\s*([\s\S]*?)```/i);
    const pyCode = codeMatch ? codeMatch[1] : s2CodeRaw;
    const scriptPath = `/workspace/automind_runs/${runId}.py`;
    await writeVmFileApi(scriptPath, pyCode);
    const execRes = await execVmCommand(`python3 ${scriptPath}`, '/workspace');
    const statusPayload = await fetchVmStatus();
    const run: AutoMindRun = {
      id: runId,
      goal: params.goal,
      provider: params.provider,
      model: params.model,
      status: execRes.exitCode === 0 ? 'completed' : 'failed',
      createdAt: new Date().toISOString(),
      completedAt: new Date().toISOString(),
      stages: [
        {
          stage: 1,
          name: 'Domain Knowledge Retrieval',
          status: 'completed',
          summary: s1.slice(0, 200),
          details: s1,
        },
        {
          stage: 2,
          name: 'Tree-Search Code Synthesis',
          status: 'completed',
          summary: `Synthesized local model script at ${scriptPath}`,
          details: pyCode.slice(0, 800),
          artifactPath: scriptPath,
        },
        {
          stage: 3,
          name: 'Real VM Execution & Verification',
          status: execRes.exitCode === 0 ? 'completed' : 'failed',
          summary: execRes.exitCode === 0 ? 'Executed cleanly inside LinuxVM.' : `Exited with code ${execRes.exitCode}`,
          details: execRes.stdout || execRes.stderr || '(no output)',
          artifactPath: scriptPath,
          commandExecuted: `python3 ${scriptPath}`,
          exitCode: execRes.exitCode,
        },
      ],
    };
    return { run, quota: statusPayload.quota, tree: statusPayload.tree };
  }

  return apiFetch('/api/ai/automind/run', {
    method: 'POST',
    body: JSON.stringify({
      goal: params.goal,
      provider: params.provider,
      model: params.model,
      userApiKey: params.userApiKey,
    }),
  });
}

export function checkGitHubApi(params: {
  repo: string;
  branch: string;
  filePath: string;
  token?: string;
  lastSyncedSha?: string | null;
}): Promise<{
  latestRemoteSha: string;
  latestCommitMessage: string;
  latestCommitDate: string;
  latestReleaseTag: string | null;
  hasUpdate: boolean;
}> {
  return apiFetch('/api/github/check', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export function pushGitHubApi(params: {
  repo: string;
  branch: string;
  filePath: string;
  token: string;
  commitMessage?: string;
  includeGasConfig?: boolean;
}): Promise<{ commitSha: string; htmlUrl: string; pushedFiles: string[] }> {
  return apiFetch('/api/github/push', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export function pullGitHubApi(params: {
  repo: string;
  branch: string;
  filePath: string;
  token?: string;
}): Promise<{ config: SelfUiConfig; commitSha: string; commitMessage: string; quota: VmQuota }> {
  return apiFetch('/api/github/pull', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export interface BrowserLinkItem {
  text: string;
  href: string;
}

export interface BrowserBookmarkItem {
  id: string;
  title: string;
  url: string;
}

export interface BrowserPageData {
  requestedUrl: string;
  finalUrl: string;
  status: number;
  statusText: string;
  contentType: string;
  title: string;
  description: string;
  renderMode: 'html' | 'json' | 'text';
  sandboxHtml: string;
  readerText: string;
  rawBody: string;
  links: BrowserLinkItem[];
  headers: Record<string, string>;
  durationMs: number;
  isInternal: boolean;
}

export function navigateBrowserApi(url: string): Promise<BrowserPageData> {
  return apiFetch<BrowserPageData>('/api/browser/navigate', {
    method: 'POST',
    body: JSON.stringify({ url }),
  });
}

export function fetchBrowserBookmarksApi(): Promise<{ bookmarks: BrowserBookmarkItem[] }> {
  return apiFetch<{ bookmarks: BrowserBookmarkItem[] }>('/api/browser/bookmarks');
}

export function saveBrowserBookmarksApi(
  bookmarks: BrowserBookmarkItem[]
): Promise<{ bookmarks: BrowserBookmarkItem[]; quota: VmQuota }> {
  return apiFetch('/api/browser/bookmarks', {
    method: 'PUT',
    body: JSON.stringify({ bookmarks }),
  });
}

// =========================================================================
// OS Apps, Games Store, Self-Builder, Paper-to-Code & GitHub App Editor API
// =========================================================================

export function fetchOsAppsApi(): Promise<{
  apps: InstalledOsApp[];
  catalog: CatalogAppItem[];
  quota: VmQuota;
}> {
  return apiFetch('/api/os/apps');
}

export function installCatalogAppApi(slug: string): Promise<{
  app: InstalledOsApp;
  apps: InstalledOsApp[];
  quota: VmQuota;
  tree: VmFsNode[];
}> {
  return apiFetch('/api/os/install', {
    method: 'POST',
    body: JSON.stringify({ slug }),
  });
}

export function toggleOsAppMountApi(
  appId: string,
  mountedOnHome: boolean
): Promise<{ app: InstalledOsApp; apps: InstalledOsApp[] }> {
  return apiFetch('/api/os/toggle-mount', {
    method: 'POST',
    body: JSON.stringify({ appId, mountedOnHome }),
  });
}

export function uninstallOsAppApi(
  appId: string
): Promise<{ apps: InstalledOsApp[]; quota: VmQuota; tree: VmFsNode[] }> {
  return apiFetch(`/api/os/apps/${encodeURIComponent(appId)}`, {
    method: 'DELETE',
  });
}

export function selfBuildOsAppApi(params: {
  prompt: string;
  name?: string;
  category?: OsAppCategory;
  provider: AiProviderId;
  model: string;
  userApiKey?: string;
}): Promise<{ app: InstalledOsApp; apps: InstalledOsApp[]; quota: VmQuota; tree: VmFsNode[] }> {
  return apiFetch('/api/os/self-build', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export function aiEditInstalledAppApi(params: {
  appId: string;
  instruction: string;
  relPath?: string;
  provider: AiProviderId;
  model: string;
  userApiKey?: string;
}): Promise<{
  app: InstalledOsApp;
  editedPath: string;
  content: string;
  apps: InstalledOsApp[];
  quota: VmQuota;
}> {
  return apiFetch('/api/os/ai-edit', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export function paperToCodeApi(params: {
  url?: string;
  text?: string;
  title?: string;
  provider: AiProviderId;
  model: string;
  userApiKey?: string;
}): Promise<{
  result: PaperToCodeResult;
  apps: InstalledOsApp[];
  quota: VmQuota;
  tree: VmFsNode[];
}> {
  return apiFetch('/api/os/paper-to-code', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export function installGitHubAppApi(params: {
  repo: string;
  branch?: string;
  token?: string;
}): Promise<{
  app: InstalledOsApp;
  apps: InstalledOsApp[];
  cloneOutput: string;
  quota: VmQuota;
  tree: VmFsNode[];
}> {
  return apiFetch('/api/os/github-install', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export function listInstalledAppFilesApi(
  appId: string
): Promise<{ app: InstalledOsApp; files: GitHubAppFileEntry[] }> {
  return apiFetch(`/api/os/apps/${encodeURIComponent(appId)}/files`);
}

export function readInstalledAppFileApi(
  appId: string,
  relPath: string
): Promise<{ path: string; relPath: string; content: string; size: number }> {
  return apiFetch(
    `/api/os/apps/${encodeURIComponent(appId)}/file?path=${encodeURIComponent(relPath)}`
  );
}

export function saveInstalledAppFileApi(
  appId: string,
  relPath: string,
  content: string
): Promise<{ path: string; relPath: string; quota: VmQuota; apps: InstalledOsApp[] }> {
  return apiFetch(`/api/os/apps/${encodeURIComponent(appId)}/file`, {
    method: 'PUT',
    body: JSON.stringify({ relPath, content }),
  });
}

export function commitGitHubAppFileApi(params: {
  appId: string;
  relPath: string;
  content: string;
  commitMessage: string;
  token: string;
}): Promise<{ commitSha: string; htmlUrl: string; relPath: string }> {
  return apiFetch(`/api/os/apps/${encodeURIComponent(params.appId)}/github-commit`, {
    method: 'POST',
    body: JSON.stringify({
      relPath: params.relPath,
      content: params.content,
      commitMessage: params.commitMessage,
      token: params.token,
    }),
  });
}


