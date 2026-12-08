export type StudioWidgetKind =
  | 'metric'
  | 'notes'
  | 'command_output'
  | 'ontology_card'
  | 'automind_status';

export interface StudioWidget {
  id: string;
  title: string;
  description: string;
  kind: StudioWidgetKind;
  value?: string;
  unit?: string;
  command?: string;
  gasAddress?: string;
  body?: string;
}

export type StudioActionType = 'vm_command' | 'mcp_tool' | 'ai_prompt';

export interface StudioAction {
  id: string;
  label: string;
  description: string;
  type: StudioActionType;
  payload: string;
  variant?: 'primary' | 'secondary' | 'danger';
}

export interface SelfUiConfig {
  schemaVersion: string;
  title: string;
  subtitle: string;
  accentColor: string;
  layoutMode: 'grid' | 'split' | 'compact';
  widgets: StudioWidget[];
  actions: StudioAction[];
  updatedAt: string;
  updatedBy: 'system' | 'user' | 'ai' | 'mcp' | 'github';
}

export type GasAppStatus = 'registered' | 'mounted' | 'routed' | 'suspended';

export interface GasAppEntry {
  id: string;
  domain: string;
  appSlug: string;
  name: string;
  description: string;
  ontologicalAddress: string;
  mountPath: string;
  routeEndpoint: string;
  repoUrl: string;
  capabilities: string[];
  status: GasAppStatus;
  ownerId: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface GasStateSpace {
  version: string;
  namespace: string;
  mountRoot: string;
  updatedAt: string;
  nodes: Array<{
    address: string;
    mountPath: string;
    routeEndpoint: string;
    status: GasAppStatus;
    domain: string;
    appSlug: string;
  }>;
}

export interface VmQuota {
  usedBytes: number;
  quotaBytes: number;
  usedPercent: number;
  fileCount: number;
  dirCount: number;
  mountRoot: string;
  kernel: string;
  hostname: string;
  uptimeSeconds: number;
  automindCloned: boolean;
}

export interface VmFsNode {
  name: string;
  path: string;
  type: 'file' | 'directory';
  size: number;
  modifiedAt: string;
  children?: VmFsNode[];
}

export interface VmCommandResult {
  command: string;
  cwd: string;
  stdout: string;
  stderr: string;
  exitCode: number;
  durationMs: number;
  quota: VmQuota;
  uiChanged?: boolean;
}

export type AiProviderId =
  | 'gemini'
  | 'openai'
  | 'openrouter'
  | 'groq'
  | 'ollama'
  | 'lmstudio';

export interface AiProviderPreset {
  id: AiProviderId;
  label: string;
  defaultModel: string;
  models: string[];
  endpointHint: string;
  transport: 'server_gemini' | 'server_proxy' | 'browser_local';
  requiresUserApiKey: boolean;
}

export interface AutoMindStageResult {
  stage: 1 | 2 | 3;
  name: string;
  status: 'idle' | 'running' | 'completed' | 'failed';
  summary: string;
  details: string;
  artifactPath?: string;
  commandExecuted?: string;
  exitCode?: number;
  durationMs?: number;
}

export interface AutoMindRun {
  id: string;
  goal: string;
  provider: AiProviderId;
  model: string;
  status: 'running' | 'completed' | 'failed';
  stages: AutoMindStageResult[];
  createdAt: string;
  completedAt?: string;
}

export interface GitHubSyncConfig {
  repo: string;
  branch: string;
  filePath: string;
  lastSyncedSha: string | null;
  latestRemoteSha: string | null;
  latestCommitMessage: string | null;
  latestCommitDate: string | null;
  latestReleaseTag: string | null;
  hasUpdate: boolean;
  lastCheckedAt: string | null;
}

export interface McpLogEntry {
  id: string;
  timestamp: string;
  method: string;
  toolName?: string;
  status: 'ok' | 'error';
  summary: string;
}

export type OsAppCategory = 'game' | 'app' | 'paper' | 'github' | 'self-built';
export type OsAppEntryType = 'web' | 'github_repo' | 'paper_code';

export interface InstalledOsApp {
  id: string;
  slug: string;
  name: string;
  description: string;
  category: OsAppCategory;
  icon: string;
  accentColor: string;
  entryType: OsAppEntryType;
  serveUrl: string;
  workspacePath: string;
  repoDir?: string;
  mountedOnHome: boolean;
  githubRepo?: string;
  githubBranch?: string;
  hasWebBundle?: boolean;
  paperUrl?: string;
  pythonPath?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CatalogAppItem {
  slug: string;
  name: string;
  description: string;
  category: 'game' | 'app';
  icon: string;
  accentColor: string;
  controlsHint: string;
}

export interface PaperToCodeResult {
  title: string;
  slug: string;
  sourceUrl?: string;
  summary: string;
  keyAlgorithmSteps: string[];
  pythonPath: string;
  pythonCode: string;
  executionStdout: string;
  executionStderr: string;
  executionExitCode: number;
  app: InstalledOsApp;
}

export interface GitHubAppFileEntry {
  path: string;
  size: number;
  type: 'file' | 'directory';
}

