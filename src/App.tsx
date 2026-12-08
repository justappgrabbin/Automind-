import React, { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { Download, LogOut, Menu, X } from 'lucide-react';
import { AiHubTab } from './components/AiHubTab';
import { BrowserTab } from './components/BrowserTab';
import { GasRegistryTab } from './components/GasRegistryTab';
import { McpGitHubTab } from './components/McpGitHubTab';
import { StudioTab } from './components/StudioTab';
import { TerminalTab, type TerminalEntry } from './components/TerminalTab';
import { WorkspaceSidebar } from './components/WorkspaceSidebar';
import {
  aiEditSelfUiApi,
  checkGitHubApi,
  deleteVmFileApi,
  ensureSessionToken,
  execVmCommand,
  exportWorkspaceBundleApi,
  fetchMcpConfig,
  fetchVmStatus,
  getSessionTokenSync,
  importWorkspaceBundleApi,
  invokeMcpToolApi,
  pullGitHubApi,
  pushGitHubApi,
  readVmFileApi,
  registerGasAppApi,
  rotateMcpTokenApi,
  runAutoMindApi,
  saveSelfUiApi,
  syncGasAppsToVmApi,
  writeVmFileApi,
  type McpConfigPayload,
  type ServedPageInfo,
} from './lib/api';
import {
  auth,
  deleteCloudGasApp,
  ensureUserProfile,
  listCloudAutoMindRuns,
  listCloudGasApps,
  loadCloudStudioSnapshot,
  saveCloudAutoMindRun,
  saveCloudGasApp,
  saveCloudStudioSnapshot,
  signInWithGooglePopup,
  signOutUser,
  type CloudAutoMindRunItem,
} from './lib/firebase';
import type {
  AiProviderId,
  GasAppEntry,
  GasAppStatus,
  GasStateSpace,
  GitHubSyncConfig,
  SelfUiConfig,
  StudioAction,
  VmFsNode,
  VmQuota,
} from './types/linuxvm';

type ActiveTab = 'studio' | 'terminal' | 'browser' | 'ai' | 'platform';

const NAV_TABS: Array<{ id: ActiveTab; label: string }> = [
  { id: 'studio', label: 'Studio' },
  { id: 'terminal', label: 'Terminal' },
  { id: 'browser', label: 'Browser' },
  { id: 'ai', label: 'AI Agents' },
  { id: 'platform', label: 'GAS & MCP' },
];

const INITIAL_SELF_UI: SelfUiConfig = {
  schemaVersion: '1.0.0',
  title: 'LinuxVM Studio',
  subtitle: 'Connecting to live /workspace/self_ui.json...',
  accentColor: '#3b82f6',
  layoutMode: 'grid',
  widgets: [],
  actions: [],
  updatedAt: new Date().toISOString(),
  updatedBy: 'system',
};

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('studio');
  const [platformSubTab, setPlatformSubTab] = useState<'gas' | 'mcp'>('gas');
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [autoMindDraftGoal, setAutoMindDraftGoal] = useState<string | null>(null);

  // Auth state
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);

  // VM & Workspace state
  const [quota, setQuota] = useState<VmQuota | null>(null);
  const [tree, setTree] = useState<VmFsNode[]>([]);
  const [selfUi, setSelfUi] = useState<SelfUiConfig>(INITIAL_SELF_UI);
  const [gasApps, setGasApps] = useState<GasAppEntry[]>([]);
  const [gasStateSpace, setGasStateSpace] = useState<GasStateSpace | null>(null);
  const [servedPages, setServedPages] = useState<ServedPageInfo[]>([]);
  const [bootError, setBootError] = useState<string | null>(null);

  // Terminal & File Editor state
  const [cwd, setCwd] = useState('/workspace');
  const [terminalEntries, setTerminalEntries] = useState<TerminalEntry[]>([]);
  const [terminalRunning, setTerminalRunning] = useState(false);
  const [cloningAutoMind, setCloningAutoMind] = useState(false);
  const [activeFile, setActiveFile] = useState<{ path: string; content: string; size: number } | null>(
    null
  );

  // BYO AI state (session memory only for userApiKey)
  const [aiProvider, setAiProvider] = useState<AiProviderId>('gemini');
  const [aiModel, setAiModel] = useState('gemini-4-hydrogen');
  const [userApiKey, setUserApiKey] = useState('');
  const [localEndpoint, setLocalEndpoint] = useState('');
  const [cloudAutoMindRuns, setCloudAutoMindRuns] = useState<CloudAutoMindRunItem[]>([]);

  // MCP state
  const [mcpConfig, setMcpConfig] = useState<McpConfigPayload | null>(null);

  // GitHub Self-Edit & Update Loop state (PAT in session memory only)
  const [githubToken, setGithubToken] = useState('');
  const [githubConfig, setGithubConfig] = useState<GitHubSyncConfig>({
    repo: '',
    branch: 'main',
    filePath: 'self_ui.json',
    lastSyncedSha: null,
    latestRemoteSha: null,
    latestCommitMessage: null,
    latestCommitDate: null,
    latestReleaseTag: null,
    hasUpdate: false,
    lastCheckedAt: null,
  });
  const [pullingBanner, setPullingBanner] = useState(false);

  const refreshVmState = useCallback(async () => {
    try {
      const data = await fetchVmStatus();
      setQuota(data.quota);
      setTree(data.tree);
      setSelfUi(data.selfUi);
      setGasApps(data.gasRegistry);
      setGasStateSpace(data.gasStateSpace);
      setServedPages(data.servedPages || []);
      setBootError(null);
    } catch (err) {
      setBootError(err instanceof Error ? err.message : 'Failed to load LinuxVM status.');
    }
  }, []);

  const refreshMcpConfig = useCallback(async () => {
    try {
      const cfg = await fetchMcpConfig();
      setMcpConfig(cfg);
    } catch {
      // ignore until session ready
    }
  }, []);

  // Bootstrap VM session + SSE live event stream
  useEffect(() => {
    let es: EventSource | null = null;
    let cancelled = false;

    async function boot() {
      try {
        const token = await ensureSessionToken();
        if (cancelled) return;
        await Promise.all([refreshVmState(), refreshMcpConfig()]);

        es = new EventSource(`/api/vm/events?token=${encodeURIComponent(token)}`);
        const handleUpdate = () => {
          void refreshVmState();
          void refreshMcpConfig();
        };
        es.addEventListener('self_ui_updated', handleUpdate);
        es.addEventListener('fs_updated', handleUpdate);
        es.addEventListener('gas_updated', handleUpdate);
      } catch (err) {
        if (!cancelled) {
          setBootError(err instanceof Error ? err.message : 'Failed to connect to LinuxVM.');
        }
      }
    }

    void boot();
    return () => {
      cancelled = true;
      if (es) es.close();
    };
  }, [refreshVmState, refreshMcpConfig]);

  // Firebase Auth listener & Cloud Sync hydration
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
    });
    return unsubscribe;
  }, []);

  const syncCloudToVm = useCallback(async () => {
    if (!user) return;
    await ensureUserProfile(user);
    const [cloudApps, cloudRuns, cloudStudio] = await Promise.all([
      listCloudGasApps(user.uid),
      listCloudAutoMindRuns(user.uid),
      loadCloudStudioSnapshot(user.uid),
    ]);
    setCloudAutoMindRuns(cloudRuns);

    if (cloudApps.length > 0) {
      const currentVm = await fetchVmStatus();
      const mergedMap = new Map<string, GasAppEntry>();
      for (const a of currentVm.gasRegistry) mergedMap.set(a.id, a);
      for (const a of cloudApps) mergedMap.set(a.id, a);
      const synced = await syncGasAppsToVmApi(Array.from(mergedMap.values()));
      setGasApps(synced.registry);
      setGasStateSpace(synced.stateSpace);
      setQuota(synced.quota);
    }
    if (cloudStudio) {
      // Preserve live VM config unless user explicitly restores or VM is untouched
      setSelfUi((prev) => (prev.updatedBy === 'system' ? cloudStudio : prev));
    }
  }, [user]);

  useEffect(() => {
    if (!authReady || !user) {
      setCloudAutoMindRuns([]);
      return;
    }
    void syncCloudToVm().catch((err) => {
      console.error('Cloud sync warning:', err);
    });
  }, [authReady, user, syncCloudToVm]);

  // Periodic GitHub update detector when a repository is configured
  useEffect(() => {
    if (!githubConfig.repo.trim() || !getSessionTokenSync()) return;
    const interval = setInterval(() => {
      void checkGitHubApi({
        repo: githubConfig.repo,
        branch: githubConfig.branch,
        filePath: githubConfig.filePath,
        token: githubToken || undefined,
        lastSyncedSha: githubConfig.lastSyncedSha,
      })
        .then((res) => {
          setGithubConfig((prev) => ({
            ...prev,
            latestRemoteSha: res.latestRemoteSha,
            latestCommitMessage: res.latestCommitMessage,
            latestCommitDate: res.latestCommitDate,
            latestReleaseTag: res.latestReleaseTag,
            hasUpdate: res.hasUpdate,
            lastCheckedAt: new Date().toISOString(),
          }));
        })
        .catch(() => {
          // ignore silent background check errors
        });
    }, 60_000);
    return () => clearInterval(interval);
  }, [githubConfig.repo, githubConfig.branch, githubConfig.filePath, githubConfig.lastSyncedSha, githubToken]);

  // Handlers
  const handleSignIn = async () => {
    setAuthError(null);
    try {
      await signInWithGooglePopup();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Google Sign-In failed.');
    }
  };

  const handleSignOut = async () => {
    await signOutUser();
  };

  const handleSelectFile = async (filePath: string) => {
    try {
      const file = await readVmFileApi(filePath);
      setActiveFile(file);
      setActiveTab('terminal');
      setMobileSidebarOpen(false);
    } catch (err) {
      setBootError(err instanceof Error ? err.message : 'Could not open file.');
    }
  };

  const handleSaveFile = async (filePath: string, content: string) => {
    const res = await writeVmFileApi(filePath, content);
    setQuota(res.quota);
    if (res.selfUi) {
      setSelfUi(res.selfUi);
    }
    setActiveFile({ path: filePath, content, size: new Blob([content]).size });
    await refreshVmState();
  };

  const handleDeleteFile = async (filePath: string) => {
    const res = await deleteVmFileApi(filePath);
    setQuota(res.quota);
    setActiveFile(null);
    await refreshVmState();
  };

  const handleExecuteCommand = async (command: string) => {
    setTerminalRunning(true);
    try {
      const result = await execVmCommand(command, cwd);
      if (result.stdout === '__CLEAR__') {
        setTerminalEntries([]);
        return result;
      }
      setCwd(result.cwd);
      setQuota(result.quota);
      setTerminalEntries((prev) => [
        ...prev.slice(-80),
        {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          command: result.command,
          cwd: result.cwd,
          stdout: result.stdout,
          stderr: result.stderr,
          exitCode: result.exitCode,
          durationMs: result.durationMs,
        },
      ]);
      await refreshVmState();
      return result;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setTerminalEntries((prev) => [
        ...prev.slice(-80),
        {
          id: `${Date.now()}-err`,
          command,
          cwd,
          stdout: '',
          stderr: msg,
          exitCode: 1,
          durationMs: 0,
        },
      ]);
    } finally {
      setTerminalRunning(false);
    }
  };

  const handleQuickCloneAutoMind = async () => {
    setCloningAutoMind(true);
    setActiveTab('terminal');
    try {
      await handleExecuteCommand(
        'git clone --depth 1 https://github.com/zjunlp/AutoMind.git /workspace/AutoMind'
      );
    } finally {
      setCloningAutoMind(false);
    }
  };

  const handleSaveSelfUi = async (next: SelfUiConfig) => {
    const res = await saveSelfUiApi(next);
    setSelfUi(res.config);
    setQuota(res.quota);
    if (user) {
      await saveCloudStudioSnapshot(user.uid, res.config);
    }
  };

  const handleAiEditSelfUi = async (instruction: string): Promise<string> => {
    const res = await aiEditSelfUiApi({
      instruction,
      provider: aiProvider,
      model: aiModel,
      userApiKey: userApiKey || undefined,
      localEndpoint: localEndpoint || undefined,
      currentConfig: selfUi,
    });
    setSelfUi(res.config);
    setQuota(res.quota);
    if (user) {
      await saveCloudStudioSnapshot(user.uid, res.config);
    }
    return res.summary;
  };

  const handleRunStudioAction = async (action: StudioAction): Promise<string> => {
    if (action.type === 'vm_command') {
      const res = await handleExecuteCommand(action.payload);
      if (!res) return 'Command failed.';
      return [
        `$ ${res.command} (exit ${res.exitCode}, ${res.durationMs}ms)`,
        res.stdout,
        res.stderr,
      ]
        .filter(Boolean)
        .join('\n');
    }
    if (action.type === 'mcp_tool') {
      const parsed = JSON.parse(action.payload) as {
        name: string;
        arguments?: Record<string, unknown>;
      };
      const res = await invokeMcpToolApi(parsed.name, parsed.arguments || {});
      setQuota(res.quota);
      setSelfUi(res.selfUi);
      await refreshMcpConfig();
      return JSON.stringify(res.result, null, 2);
    }
    return await handleAiEditSelfUi(action.payload);
  };

  const handleRunAutoMind = async (goal: string) => {
    const res = await runAutoMindApi({
      goal,
      provider: aiProvider,
      model: aiModel,
      userApiKey: userApiKey || undefined,
      localEndpoint: localEndpoint || undefined,
    });
    setQuota(res.quota);
    setTree(res.tree);
    if (user) {
      await saveCloudAutoMindRun(user.uid, res.run);
      const runs = await listCloudAutoMindRuns(user.uid);
      setCloudAutoMindRuns(runs);
    }
    return res.run;
  };

  const handleRegisterGasApp = async (entry: {
    name: string;
    domain: string;
    appSlug: string;
    description: string;
    routeEndpoint: string;
    repoUrl: string;
    capabilities: string[];
    status: GasAppStatus;
  }) => {
    const res = await registerGasAppApi({
      ...entry,
      ownerId: user?.uid || 'local',
    });
    setGasApps(res.registry);
    setGasStateSpace(res.stateSpace);
    setQuota(res.quota);
    if (user) {
      await saveCloudGasApp(user.uid, { ...res.app, ownerId: user.uid });
    }
    await refreshVmState();
  };

  const handleUpdateGasStatus = async (app: GasAppEntry, nextStatus: GasAppStatus) => {
    const updated = { ...app, status: nextStatus };
    const nextList = gasApps.map((a) => (a.id === app.id ? updated : a));
    const res = await syncGasAppsToVmApi(nextList);
    setGasApps(res.registry);
    setGasStateSpace(res.stateSpace);
    setQuota(res.quota);
    if (user && app.ownerId === user.uid) {
      await saveCloudGasApp(user.uid, updated);
    }
  };

  const handleDeleteGasApp = async (app: GasAppEntry) => {
    const nextList = gasApps.filter((a) => a.id !== app.id);
    const res = await syncGasAppsToVmApi(nextList);
    setGasApps(res.registry);
    setGasStateSpace(res.stateSpace);
    setQuota(res.quota);
    if (user) {
      await deleteCloudGasApp(user.uid, app.id);
    }
  };

  const handleCheckGitHub = async () => {
    const res = await checkGitHubApi({
      repo: githubConfig.repo,
      branch: githubConfig.branch,
      filePath: githubConfig.filePath,
      token: githubToken || undefined,
      lastSyncedSha: githubConfig.lastSyncedSha,
    });
    setGithubConfig((prev) => ({
      ...prev,
      latestRemoteSha: res.latestRemoteSha,
      latestCommitMessage: res.latestCommitMessage,
      latestCommitDate: res.latestCommitDate,
      latestReleaseTag: res.latestReleaseTag,
      hasUpdate: prev.lastSyncedSha ? res.latestRemoteSha !== prev.lastSyncedSha : false,
      lastSyncedSha: prev.lastSyncedSha || res.latestRemoteSha,
      lastCheckedAt: new Date().toISOString(),
    }));
  };

  const handlePushGitHub = async (commitMessage: string, includeGas: boolean): Promise<string> => {
    const res = await pushGitHubApi({
      repo: githubConfig.repo,
      branch: githubConfig.branch,
      filePath: githubConfig.filePath,
      token: githubToken,
      commitMessage,
      includeGasConfig: includeGas,
    });
    setGithubConfig((prev) => ({
      ...prev,
      lastSyncedSha: res.commitSha,
      latestRemoteSha: res.commitSha,
      latestCommitMessage: commitMessage,
      hasUpdate: false,
      lastCheckedAt: new Date().toISOString(),
    }));
    return `Pushed ${res.pushedFiles.join(', ')} (${res.commitSha.slice(0, 7)})`;
  };

  const handlePullGitHub = async (): Promise<string> => {
    setPullingBanner(true);
    try {
      const res = await pullGitHubApi({
        repo: githubConfig.repo,
        branch: githubConfig.branch,
        filePath: githubConfig.filePath,
        token: githubToken || undefined,
      });
      setSelfUi(res.config);
      setQuota(res.quota);
      setGithubConfig((prev) => ({
        ...prev,
        lastSyncedSha: res.commitSha,
        latestRemoteSha: res.commitSha,
        latestCommitMessage: res.commitMessage,
        hasUpdate: false,
        lastCheckedAt: new Date().toISOString(),
      }));
      if (user) {
        await saveCloudStudioSnapshot(user.uid, res.config);
      }
      return `Pulled live self_ui.json (${res.commitSha.slice(0, 7)}: ${res.commitMessage})`;
    } finally {
      setPullingBanner(false);
    }
  };

  const accentColor = selfUi.accentColor || '#3b82f6';

  return (
    <div className="min-h-screen bg-[#0B1120] text-slate-100 flex flex-col">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="h-14 shrink-0 border-b border-slate-800 bg-[#0F172A] px-4 lg:px-6 flex items-center justify-between gap-8 sticky top-0 z-30">
        {/* Zone 1: Single text element wordmark (+ mobile menu trigger on <lg) */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => setMobileSidebarOpen((v) => !v)}
            className="lg:hidden p-1.5 text-slate-400 hover:text-white rounded-md"
            aria-label="Toggle workspace sidebar"
          >
            {mobileSidebarOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
          <a
            href="#studio"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('studio');
            }}
            className="text-base font-bold tracking-tight text-white whitespace-nowrap shrink-0"
          >
            LinuxVM
          </a>
        </div>

        {/* Zone 2: 5 concise single-line navigation links */}
        <nav className="hidden md:flex items-center gap-6 overflow-x-auto">
          {NAV_TABS.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                style={active ? { borderBottomColor: accentColor } : undefined}
                className={`h-14 inline-flex items-center text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'text-white'
                    : 'border-transparent text-slate-400 hover:text-slate-100'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: 1 primary action */}
        <div className="shrink-0">
          {user ? (
            <button
              type="button"
              onClick={() => void handleSignOut()}
              title={`Signed in as ${user.email || user.displayName} — click to sign out`}
              className="inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <span className="max-w-[140px] truncate">
                {user.displayName || user.email?.split('@')[0]}
              </span>
              <LogOut className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void handleSignIn()}
              style={{ backgroundColor: accentColor }}
              className="px-4 py-2 text-xs font-semibold text-white rounded-lg hover:opacity-90 transition-opacity whitespace-nowrap shrink-0"
            >
              Sign in with Google
            </button>
          )}
        </div>
      </header>

      {/* Mobile Tab Strip (only below md) */}
      <div className="md:hidden flex items-center gap-2 px-4 py-2 border-b border-slate-800 bg-[#0F172A] overflow-x-auto">
        {NAV_TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
              activeTab === tab.id ? 'bg-slate-800 text-white' : 'text-slate-400'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* GitHub Update Notification Banner */}
      {githubConfig.hasUpdate && (
        <div className="bg-[#172554] border-b border-blue-800 px-6 py-2.5 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-blue-100 flex flex-wrap items-center gap-2">
            <span className="font-semibold">GitHub Update Available</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono">
              {githubConfig.repo} ({githubConfig.latestRemoteSha?.slice(0, 7)})
            </span>
            {githubConfig.latestReleaseTag && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono">{githubConfig.latestReleaseTag}</span>
              </>
            )}
            {githubConfig.latestCommitMessage && (
              <>
                <span aria-hidden="true">·</span>
                <span className="truncate max-w-md">{githubConfig.latestCommitMessage}</span>
              </>
            )}
          </div>
          <button
            type="button"
            disabled={pullingBanner}
            onClick={() => void handlePullGitHub()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-white text-slate-900 rounded-md hover:bg-slate-100 disabled:opacity-60 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{pullingBanner ? 'Pulling...' : 'Pull Latest Config'}</span>
          </button>
        </div>
      )}

      {/* Auth / Boot Error Alert */}
      {(bootError || authError) && (
        <div className="bg-red-950/60 border-b border-red-900 px-6 py-2 text-xs font-mono text-red-200 flex items-center justify-between">
          <span>{bootError || authError}</span>
          <button
            type="button"
            onClick={() => {
              setBootError(null);
              setAuthError(null);
            }}
            className="text-red-300 hover:text-white ml-4"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Main Split Workspace: Left Virtual Filesystem Sidebar + Active View */}
      <div className="flex-1 flex min-h-0 relative">
        {/* Desktop Sidebar */}
        <div className="hidden lg:flex">
          <WorkspaceSidebar
            quota={quota}
            tree={tree}
            selectedFilePath={activeFile?.path || null}
            onSelectFile={handleSelectFile}
            onRefresh={() => void refreshVmState()}
            onQuickCloneAutoMind={() => void handleQuickCloneAutoMind()}
            cloningAutoMind={cloningAutoMind}
          />
        </div>

        {/* Mobile Drawer Sidebar */}
        {mobileSidebarOpen && (
          <div className="fixed inset-0 top-14 z-40 flex lg:hidden">
            <WorkspaceSidebar
              quota={quota}
              tree={tree}
              selectedFilePath={activeFile?.path || null}
              onSelectFile={handleSelectFile}
              onRefresh={() => void refreshVmState()}
              onQuickCloneAutoMind={() => void handleQuickCloneAutoMind()}
              cloningAutoMind={cloningAutoMind}
            />
            <button
              type="button"
              onClick={() => setMobileSidebarOpen(false)}
              className="flex-1 bg-black/50"
              aria-label="Close sidebar overlay"
            />
          </div>
        )}

        {/* Main Content Viewport */}
        <main className="flex-1 min-w-0 overflow-y-auto p-5 lg:p-8">
          <div className="max-w-6xl mx-auto">
            {activeTab === 'studio' && (
              <StudioTab
                config={selfUi}
                quota={quota}
                servedPages={servedPages}
                aiProvider={aiProvider}
                aiModel={aiModel}
                onSaveConfig={handleSaveSelfUi}
                onAiEditConfig={handleAiEditSelfUi}
                onRunAction={handleRunStudioAction}
                onOpenFile={(p) => void handleSelectFile(p)}
                onCreateServedPage={async (filename) => {
                  const safeName = filename.replace(/[^a-zA-Z0-9._-]/g, '-').slice(0, 64) || 'page.html';
                  const template = `<!doctype html>\n<html lang="en">\n<head><meta charset="utf-8" /><title>${safeName}</title></head>\n<body style="font-family:system-ui;background:#0b1120;color:#f1f5f9;padding:2rem;">\n  <h1>${safeName}</h1>\n  <p>Self-served live from /workspace/www/${safeName} inside LinuxVM.</p>\n</body>\n</html>\n`;
                  await writeVmFileApi(`/workspace/www/${safeName}`, template);
                  await refreshVmState();
                }}
                onExportBundle={async () => {
                  const bundle = await exportWorkspaceBundleApi();
                  const blob = new Blob([JSON.stringify(bundle, null, 2)], {
                    type: 'application/json',
                  });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = 'linuxvm-workspace-bundle.json';
                  a.click();
                  URL.revokeObjectURL(url);
                }}
                onImportBundle={async (jsonText) => {
                  const parsed = JSON.parse(jsonText);
                  const res = await importWorkspaceBundleApi(parsed);
                  setSelfUi(res.selfUi);
                  setGasApps(res.gasRegistry);
                  setGasStateSpace(res.gasStateSpace);
                  setServedPages(res.servedPages);
                  setTree(res.tree);
                  setQuota(res.quota);
                  return `Restored Studio UI, ${res.gasRegistry.length} GAS apps, and ${res.restoredWwwCount} hosted web files.`;
                }}
                onCloudSaveSnapshot={
                  user ? () => saveCloudStudioSnapshot(user.uid, selfUi) : undefined
                }
                isSignedIn={Boolean(user)}
              />
            )}

            {activeTab === 'terminal' && (
              <TerminalTab
                entries={terminalEntries}
                cwd={cwd}
                running={terminalRunning}
                onExecute={handleExecuteCommand}
                onClear={() => setTerminalEntries([])}
                activeFile={activeFile}
                onSaveFile={handleSaveFile}
                onDeleteFile={handleDeleteFile}
                onCloseFile={() => setActiveFile(null)}
                accentColor={accentColor}
              />
            )}

            {activeTab === 'browser' && (
              <BrowserTab
                accentColor={accentColor}
                onSaveSnapshotToVm={async (filePath, content) => {
                  const res = await writeVmFileApi(filePath, content);
                  setQuota(res.quota);
                  await refreshVmState();
                }}
                onSendToAutoMind={(goalText) => {
                  setAutoMindDraftGoal(goalText);
                  setActiveTab('ai');
                }}
              />
            )}

            {activeTab === 'ai' && (
              <AiHubTab
                provider={aiProvider}
                model={aiModel}
                userApiKey={userApiKey}
                localEndpoint={localEndpoint}
                externalGoal={autoMindDraftGoal}
                onSelectProvider={(p, defaultModel) => {
                  setAiProvider(p);
                  setAiModel(defaultModel);
                }}
                onChangeModel={setAiModel}
                onChangeUserApiKey={setUserApiKey}
                onChangeLocalEndpoint={setLocalEndpoint}
                onRunAutoMind={handleRunAutoMind}
                onOpenArtifact={(p) => void handleSelectFile(p)}
                cloudHistory={cloudAutoMindRuns}
                accentColor={accentColor}
              />
            )}

            {activeTab === 'platform' && (
              <div className="space-y-5">
                <div className="flex items-center gap-1 p-1 bg-[#111827] border border-slate-800 rounded-lg w-fit">
                  <button
                    type="button"
                    onClick={() => setPlatformSubTab('gas')}
                    className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      platformSubTab === 'gas'
                        ? 'bg-slate-800 text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    GAS Ontological Registry
                  </button>
                  <button
                    type="button"
                    onClick={() => setPlatformSubTab('mcp')}
                    className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      platformSubTab === 'mcp'
                        ? 'bg-slate-800 text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    MCP Server & GitHub Sync
                  </button>
                </div>

                {platformSubTab === 'gas' ? (
                  <GasRegistryTab
                    apps={gasApps}
                    stateSpace={gasStateSpace}
                    isSignedIn={Boolean(user)}
                    userEmail={user?.email || null}
                    onSignIn={() => void handleSignIn()}
                    onRegisterApp={handleRegisterGasApp}
                    onUpdateStatus={handleUpdateGasStatus}
                    onDeleteApp={handleDeleteGasApp}
                    onInspectFile={(p) => void handleSelectFile(p)}
                    onSyncCloudToVm={syncCloudToVm}
                    accentColor={accentColor}
                  />
                ) : (
                  <McpGitHubTab
                    mcpConfig={mcpConfig}
                    onRotateMcpToken={async () => {
                      const res = await rotateMcpTokenApi();
                      setMcpConfig((prev) =>
                        prev ? { ...prev, bearerToken: res.bearerToken, logs: res.logs } : prev
                      );
                    }}
                    onInvokeMcpTool={async (name, args) => {
                      const res = await invokeMcpToolApi(name, args);
                      setQuota(res.quota);
                      setSelfUi(res.selfUi);
                      setMcpConfig((prev) => (prev ? { ...prev, logs: res.logs } : prev));
                      await refreshVmState();
                      return res.result;
                    }}
                    githubConfig={githubConfig}
                    githubToken={githubToken}
                    onChangeGitHubConfig={(patch) =>
                      setGithubConfig((prev) => ({ ...prev, ...patch }))
                    }
                    onChangeGitHubToken={setGithubToken}
                    onCheckGitHub={handleCheckGitHub}
                    onPushGitHub={handlePushGitHub}
                    onPullGitHub={handlePullGitHub}
                    accentColor={accentColor}
                  />
                )}
              </div>
            )}
          </div>
        </main>
      </div>
    </div>
  );
}
