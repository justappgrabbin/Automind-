import React, { useEffect, useState } from 'react';
import {
  Check,
  Code2,
  Download,
  Eye,
  FileCode2,
  GitBranch,
  Loader2,
  Pin,
  PinOff,
  Save,
  Sparkles,
  Store,
  UploadCloud,
} from 'lucide-react';
import {
  aiEditInstalledAppApi,
  commitGitHubAppFileApi,
  installCatalogAppApi,
  installGitHubAppApi,
  listInstalledAppFilesApi,
  readInstalledAppFileApi,
  saveInstalledAppFileApi,
  selfBuildOsAppApi,
} from '../lib/api';
import type {
  AiProviderId,
  CatalogAppItem,
  GitHubAppFileEntry,
  InstalledOsApp,
  OsAppCategory,
} from '../types/linuxvm';
import { renderOsAppIcon } from './HomeScreenTab';

type StoreSubMode = 'store' | 'builder' | 'github';

interface AppStoreBuilderTabProps {
  catalog: CatalogAppItem[];
  installedApps: InstalledOsApp[];
  initialSubMode?: StoreSubMode;
  initialGitHubAppId?: string | null;
  aiProvider: AiProviderId;
  aiModel: string;
  userApiKey: string;
  githubToken: string;
  accentColor: string;
  onChangeGitHubToken: (token: string) => void;
  onOpenPreview: (app: InstalledOsApp) => void;
  onToggleMount: (appId: string, mounted: boolean) => Promise<void>;
  onAppsRefreshed: () => Promise<void>;
}

export const AppStoreBuilderTab: React.FC<AppStoreBuilderTabProps> = ({
  catalog,
  installedApps,
  initialSubMode = 'store',
  initialGitHubAppId = null,
  aiProvider,
  aiModel,
  userApiKey,
  githubToken,
  accentColor,
  onChangeGitHubToken,
  onOpenPreview,
  onToggleMount,
  onAppsRefreshed,
}) => {
  const [subMode, setSubMode] = useState<StoreSubMode>(initialSubMode);
  const [installingSlug, setInstallingSlug] = useState<string | null>(null);

  // Self-Builder state
  const [builderName, setBuilderName] = useState('');
  const [builderCategory, setBuilderCategory] = useState<OsAppCategory>('game');
  const [builderPrompt, setBuilderPrompt] = useState('');
  const [building, setBuilding] = useState(false);

  // GitHub Installer & Direct Editor state
  const [ghRepoInput, setGhRepoInput] = useState('zjunlp/AutoMind');
  const [ghBranchInput, setGhBranchInput] = useState('');
  const [installingGh, setInstallingGh] = useState(false);
  const [selectedGhAppId, setSelectedGhAppId] = useState<string | null>(initialGitHubAppId);
  const [ghFiles, setGhFiles] = useState<GitHubAppFileEntry[]>([]);
  const [loadingFiles, setLoadingFiles] = useState(false);
  const [activeRelPath, setActiveRelPath] = useState<string | null>(null);
  const [fileDraft, setFileDraft] = useState('');
  const [loadingFile, setLoadingFile] = useState(false);
  const [savingFile, setSavingFile] = useState(false);
  const [ghAiInstruction, setGhAiInstruction] = useState('');
  const [ghAiEditing, setGhAiEditing] = useState(false);
  const [commitMessage, setCommitMessage] = useState('');
  const [committingGh, setCommittingGh] = useState(false);

  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setSubMode(initialSubMode);
  }, [initialSubMode]);

  useEffect(() => {
    if (initialGitHubAppId) {
      setSelectedGhAppId(initialGitHubAppId);
      setSubMode('github');
    }
  }, [initialGitHubAppId]);

  const githubApps = installedApps.filter((a) => a.entryType === 'github_repo' || a.githubRepo);
  const activeGhApp =
    githubApps.find((a) => a.id === selectedGhAppId) ||
    installedApps.find((a) => a.id === selectedGhAppId) ||
    githubApps[0] ||
    null;

  // Load files when active GitHub app changes
  useEffect(() => {
    if (subMode !== 'github' || !activeGhApp) {
      setGhFiles([]);
      return;
    }
    let cancelled = false;
    setLoadingFiles(true);
    listInstalledAppFilesApi(activeGhApp.id)
      .then((res) => {
        if (!cancelled) {
          setGhFiles(res.files.filter((f) => f.type === 'file'));
        }
      })
      .catch((err) => {
        if (!cancelled) setErrorMsg(err instanceof Error ? err.message : 'Could not list repository files.');
      })
      .finally(() => {
        if (!cancelled) setLoadingFiles(false);
      });
    return () => {
      cancelled = true;
    };
  }, [subMode, activeGhApp?.id]);

  const handleInstallCatalog = async (slug: string) => {
    setInstallingSlug(slug);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await installCatalogAppApi(slug);
      await onAppsRefreshed();
      setStatusMsg(`Installed "${res.app.name}" and mounted it on your Home Screen.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Install failed.');
    } finally {
      setInstallingSlug(null);
    }
  };

  const handleSelfBuild = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!builderPrompt.trim() || building) return;
    setBuilding(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await selfBuildOsAppApi({
        prompt: builderPrompt.trim(),
        name: builderName.trim() || undefined,
        category: builderCategory,
        provider: aiProvider,
        model: aiModel,
        userApiKey: userApiKey || undefined,
      });
      await onAppsRefreshed();
      setBuilderPrompt('');
      setBuilderName('');
      setStatusMsg(`Built and mounted "${res.app.name}" on your Home Screen.`);
      onOpenPreview(res.app);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Self-build failed.');
    } finally {
      setBuilding(false);
    }
  };

  const handleInstallGitHub = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ghRepoInput.trim() || installingGh) return;
    setInstallingGh(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await installGitHubAppApi({
        repo: ghRepoInput.trim(),
        branch: ghBranchInput.trim() || undefined,
        token: githubToken || undefined,
      });
      await onAppsRefreshed();
      setSelectedGhAppId(res.app.id);
      setActiveRelPath(null);
      setStatusMsg(`Installed ${res.app.githubRepo} and mounted on Home Screen.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'GitHub install failed.');
    } finally {
      setInstallingGh(false);
    }
  };

  const handleOpenRepoFile = async (relPath: string) => {
    if (!activeGhApp) return;
    setLoadingFile(true);
    setErrorMsg(null);
    try {
      const res = await readInstalledAppFileApi(activeGhApp.id, relPath);
      setActiveRelPath(relPath);
      setFileDraft(res.content);
      setCommitMessage(`Update ${relPath} via LinuxVM`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to open file.');
    } finally {
      setLoadingFile(false);
    }
  };

  const handleSaveRepoFile = async () => {
    if (!activeGhApp || !activeRelPath) return;
    setSavingFile(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      await saveInstalledAppFileApi(activeGhApp.id, activeRelPath, fileDraft);
      await onAppsRefreshed();
      setStatusMsg(`Saved ${activeRelPath} inside LinuxVM.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setSavingFile(false);
    }
  };

  const handleAiEditRepoFile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeGhApp || !activeRelPath || !ghAiInstruction.trim() || ghAiEditing) return;
    setGhAiEditing(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await aiEditInstalledAppApi({
        appId: activeGhApp.id,
        relPath: activeRelPath,
        instruction: ghAiInstruction.trim(),
        provider: aiProvider,
        model: aiModel,
        userApiKey: userApiKey || undefined,
      });
      setFileDraft(res.content);
      setGhAiInstruction('');
      await onAppsRefreshed();
      setStatusMsg(`AI updated ${activeRelPath} live in LinuxVM.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'AI edit failed.');
    } finally {
      setGhAiEditing(false);
    }
  };

  const handleCommitGitHub = async () => {
    if (!activeGhApp || !activeRelPath) return;
    if (!githubToken.trim()) {
      setErrorMsg('Enter a GitHub Personal Access Token (repo scope) to push directly to GitHub.');
      return;
    }
    setCommittingGh(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await commitGitHubAppFileApi({
        appId: activeGhApp.id,
        relPath: activeRelPath,
        content: fileDraft,
        commitMessage: commitMessage.trim() || `Update ${activeRelPath} via LinuxVM`,
        token: githubToken.trim(),
      });
      setStatusMsg(`Pushed ${res.relPath} to ${activeGhApp.githubRepo} (${res.commitSha.slice(0, 7)}).`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'GitHub push failed.');
    } finally {
      setCommittingGh(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Segmented Mode Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center p-1 bg-[#111827] border border-slate-800 rounded-xl">
          <button
            type="button"
            onClick={() => setSubMode('store')}
            className={`min-h-[40px] px-3.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
              subMode === 'store' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-white'
            }`}
          >
            <Store className="w-4 h-4" />
            <span>Games & Apps</span>
          </button>
          <button
            type="button"
            onClick={() => setSubMode('builder')}
            className={`min-h-[40px] px-3.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
              subMode === 'builder' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-white'
            }`}
          >
            <Sparkles className="w-4 h-4" />
            <span>Self-Builder</span>
          </button>
          <button
            type="button"
            onClick={() => setSubMode('github')}
            className={`min-h-[40px] px-3.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
              subMode === 'github' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-white'
            }`}
          >
            <GitBranch className="w-4 h-4" />
            <span>GitHub Apps & Edit</span>
          </button>
        </div>

        <span className="text-xs font-mono text-slate-400">
          {installedApps.length} installed · {installedApps.filter((a) => a.mountedOnHome).length} mounted
        </span>
      </div>

      {(statusMsg || errorMsg) && (
        <div
          className={`px-4 py-2.5 rounded-xl text-xs font-mono border ${
            errorMsg
              ? 'bg-red-950/50 border-red-900 text-red-200'
              : 'bg-emerald-950/40 border-emerald-800 text-emerald-200'
          }`}
        >
          {errorMsg || statusMsg}
        </div>
      )}

      {/* VIEW 1: GAMES & APPS STORE */}
      {subMode === 'store' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {catalog.map((item) => {
            const installed = installedApps.find((a) => a.slug === item.slug);
            const busy = installingSlug === item.slug;
            return (
              <div
                key={item.slug}
                className="bg-[#111827] border border-slate-800 rounded-2xl p-5 flex flex-col justify-between gap-4"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div
                      style={{ backgroundColor: `${item.accentColor}22`, color: item.accentColor }}
                      className="w-12 h-12 rounded-2xl flex items-center justify-center shrink-0"
                    >
                      {renderOsAppIcon(item.icon, 'w-6 h-6')}
                    </div>
                    <span className="text-xs font-mono text-slate-400 capitalize">
                      {item.category}
                    </span>
                  </div>
                  <div>
                    <h3 className="text-base font-semibold text-white">{item.name}</h3>
                    <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                      {item.description}
                    </p>
                  </div>
                  <div className="text-[11px] font-mono text-slate-500">{item.controlsHint}</div>
                </div>

                <div className="flex items-center gap-2 pt-2 border-t border-slate-800/80">
                  {installed ? (
                    <>
                      <button
                        type="button"
                        onClick={() => onOpenPreview(installed)}
                        style={{ backgroundColor: accentColor }}
                        className="flex-1 min-h-[42px] px-3 rounded-xl text-xs font-semibold text-white inline-flex items-center justify-center gap-1.5 hover:opacity-90"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>Play / Preview</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void onToggleMount(installed.id, !installed.mountedOnHome)}
                        className="min-h-[42px] px-3 rounded-xl bg-[#0B1120] border border-slate-800 text-xs font-medium text-slate-200 inline-flex items-center gap-1.5"
                        title={installed.mountedOnHome ? 'Unmount from Home' : 'Mount on Home'}
                      >
                        {installed.mountedOnHome ? (
                          <PinOff className="w-3.5 h-3.5 text-amber-400" />
                        ) : (
                          <Pin className="w-3.5 h-3.5 text-emerald-400" />
                        )}
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleInstallCatalog(item.slug)}
                      className="w-full min-h-[42px] px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-white inline-flex items-center justify-center gap-1.5 disabled:opacity-60"
                    >
                      {busy ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Download className="w-4 h-4" />
                      )}
                      <span>{busy ? 'Installing...' : 'Install & Mount on Home'}</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* VIEW 2: SELF-BUILDING STUDIO */}
      {subMode === 'builder' && (
        <div className="bg-[#111827] border border-slate-800 rounded-2xl p-5 sm:p-6 space-y-5 max-w-3xl">
          <div>
            <h2 className="text-lg font-bold text-white">Self-Build Any App or Game</h2>
            <p className="text-xs text-slate-400 mt-1">
              LinuxVM generates a complete touch-ready HTML5 app in /workspace/www/apps, mounts it on your Home Screen, and opens it live in the App Preview Page.
            </p>
          </div>

          <form onSubmit={handleSelfBuild} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-300">App Name (optional)</label>
                <input
                  type="text"
                  value={builderName}
                  onChange={(e) => setBuilderName(e.target.value)}
                  placeholder="e.g. Retro Tetris, Habit Tracker"
                  className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#0B1120] border border-slate-700 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-300">Category</label>
                <select
                  value={builderCategory}
                  onChange={(e) => setBuilderCategory(e.target.value as OsAppCategory)}
                  className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#0B1120] border border-slate-700 text-sm text-white focus:outline-none focus:border-blue-500"
                >
                  <option value="game">Playable Game</option>
                  <option value="self-built">Notebook / Utility App</option>
                </select>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-300">Describe what to build</label>
              <textarea
                rows={4}
                value={builderPrompt}
                onChange={(e) => setBuilderPrompt(e.target.value)}
                placeholder="Describe mechanics, controls, layout, and features (e.g., Build a touch-friendly Space Invaders arcade game with left/right/fire touch buttons and wave counter)..."
                className="w-full p-3.5 rounded-xl bg-[#0B1120] border border-slate-700 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
              />
            </div>

            <div className="flex items-center justify-between gap-3">
              <span className="text-xs font-mono text-slate-500">
                Engine: {aiProvider} / {aiModel}
              </span>
              <button
                type="submit"
                disabled={building || !builderPrompt.trim()}
                style={{ backgroundColor: accentColor }}
                className="min-h-[46px] px-5 rounded-xl text-sm font-semibold text-white inline-flex items-center gap-2 hover:opacity-90 disabled:opacity-50"
              >
                {building ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                <span>{building ? 'Generating & Mounting...' : 'Build & Mount on Home'}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* VIEW 3: INSTALL APPS & EDIT DIRECTLY FROM GITHUB */}
      {subMode === 'github' && (
        <div className="space-y-5">
          {/* Install From GitHub Form */}
          <form
            onSubmit={handleInstallGitHub}
            className="bg-[#111827] border border-slate-800 rounded-2xl p-5 space-y-4"
          >
            <div>
              <h2 className="text-base font-bold text-white">Install & Mount App from GitHub</h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Clone any repository directly into /workspace/github_apps, mount it on your Home Screen, edit any source file manually or with AI, and commit changes straight back to GitHub.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
              <input
                type="text"
                value={ghRepoInput}
                onChange={(e) => setGhRepoInput(e.target.value)}
                placeholder="owner/repo (e.g. zjunlp/AutoMind)"
                className="sm:col-span-5 min-h-[44px] px-3.5 rounded-xl bg-[#0B1120] border border-slate-700 text-sm font-mono text-white placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
              />
              <input
                type="text"
                value={ghBranchInput}
                onChange={(e) => setGhBranchInput(e.target.value)}
                placeholder="Branch (auto)"
                className="sm:col-span-2 min-h-[44px] px-3.5 rounded-xl bg-[#0B1120] border border-slate-700 text-sm font-mono text-white placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
              />
              <input
                type="password"
                value={githubToken}
                onChange={(e) => onChangeGitHubToken(e.target.value)}
                placeholder="GitHub PAT (for pushing edits)"
                className="sm:col-span-3 min-h-[44px] px-3.5 rounded-xl bg-[#0B1120] border border-slate-700 text-sm font-mono text-white placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
              />
              <button
                type="submit"
                disabled={installingGh || !ghRepoInput.trim()}
                style={{ backgroundColor: accentColor }}
                className="sm:col-span-2 min-h-[44px] px-4 rounded-xl text-xs font-semibold text-white inline-flex items-center justify-center gap-1.5 hover:opacity-90 disabled:opacity-50 whitespace-nowrap"
              >
                {installingGh ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
                <span>{installingGh ? 'Cloning...' : 'Install Repo'}</span>
              </button>
            </div>
          </form>

          {/* Direct GitHub App File Browser & Live Editor */}
          {githubApps.length > 0 && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              {/* Repo & File Picker */}
              <div className="lg:col-span-4 bg-[#111827] border border-slate-800 rounded-2xl p-4 space-y-3">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-400 uppercase tracking-wider">
                    Installed GitHub Apps
                  </label>
                  <select
                    value={activeGhApp?.id || ''}
                    onChange={(e) => {
                      setSelectedGhAppId(e.target.value);
                      setActiveRelPath(null);
                    }}
                    className="w-full min-h-[42px] px-3 rounded-xl bg-[#0B1120] border border-slate-700 text-xs font-mono text-white"
                  >
                    {githubApps.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.githubRepo || a.name} ({a.githubBranch || 'main'})
                      </option>
                    ))}
                  </select>
                </div>

                {activeGhApp && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onOpenPreview(activeGhApp)}
                      className="flex-1 min-h-[38px] px-3 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-white inline-flex items-center justify-center gap-1.5"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>Preview App</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void onToggleMount(activeGhApp.id, !activeGhApp.mountedOnHome)}
                      className="min-h-[38px] px-3 rounded-lg bg-[#0B1120] border border-slate-800 text-xs text-slate-200 inline-flex items-center gap-1"
                    >
                      {activeGhApp.mountedOnHome ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Pin className="w-3.5 h-3.5" />}
                      <span>{activeGhApp.mountedOnHome ? 'Mounted' : 'Mount'}</span>
                    </button>
                  </div>
                )}

                <div className="border-t border-slate-800 pt-2 max-h-[380px] overflow-y-auto space-y-1">
                  {loadingFiles ? (
                    <div className="py-6 text-center text-xs text-slate-500">Loading repository files...</div>
                  ) : ghFiles.length === 0 ? (
                    <div className="py-6 text-center text-xs text-slate-500">No editable files listed.</div>
                  ) : (
                    ghFiles.map((f) => (
                      <button
                        key={f.path}
                        type="button"
                        onClick={() => void handleOpenRepoFile(f.path)}
                        className={`w-full min-h-[36px] px-2.5 py-1.5 rounded-lg text-left text-xs font-mono flex items-center gap-2 truncate ${
                          activeRelPath === f.path
                            ? 'bg-slate-800 text-white'
                            : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
                        }`}
                      >
                        <FileCode2 className="w-3.5 h-3.5 shrink-0 text-cyan-400" />
                        <span className="truncate">{f.path}</span>
                      </button>
                    ))
                  )}
                </div>
              </div>

              {/* Code Editor + AI Edit + Push Commit */}
              <div className="lg:col-span-8 bg-[#111827] border border-slate-800 rounded-2xl p-4 space-y-3 flex flex-col">
                {!activeRelPath ? (
                  <div className="flex-1 min-h-[340px] flex flex-col items-center justify-center text-center p-6 text-slate-400 space-y-2">
                    <Code2 className="w-8 h-8 text-slate-600" />
                    <div className="text-sm font-medium text-slate-300">Select any repository file to edit</div>
                    <p className="text-xs text-slate-500 max-w-sm">
                      Edit source code directly, apply AI edits, save to your LinuxVM, or push commits back to GitHub.
                    </p>
                  </div>
                ) : (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-mono text-cyan-300 truncate">{activeRelPath}</span>
                      <button
                        type="button"
                        disabled={savingFile || loadingFile}
                        onClick={() => void handleSaveRepoFile()}
                        className="min-h-[38px] px-3 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-white inline-flex items-center gap-1.5"
                      >
                        {savingFile ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                        <span>Save in VM</span>
                      </button>
                    </div>

                    <form onSubmit={handleAiEditRepoFile} className="flex gap-2">
                      <input
                        type="text"
                        value={ghAiInstruction}
                        onChange={(e) => setGhAiInstruction(e.target.value)}
                        placeholder={`Ask AI to edit ${activeRelPath}...`}
                        className="flex-1 min-h-[42px] px-3 rounded-xl bg-[#0B1120] border border-slate-700 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
                      />
                      <button
                        type="submit"
                        disabled={ghAiEditing || !ghAiInstruction.trim()}
                        className="min-h-[42px] px-3.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white inline-flex items-center gap-1.5 disabled:opacity-50"
                      >
                        {ghAiEditing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                        <span>AI Edit</span>
                      </button>
                    </form>

                    {loadingFile ? (
                      <div className="min-h-[280px] flex items-center justify-center text-xs text-slate-400">
                        Loading file...
                      </div>
                    ) : (
                      <textarea
                        value={fileDraft}
                        onChange={(e) => setFileDraft(e.target.value)}
                        spellCheck={false}
                        className="w-full min-h-[300px] flex-1 p-3.5 rounded-xl bg-[#090E1A] border border-slate-800 text-xs font-mono text-slate-200 focus:outline-none focus:border-blue-500 leading-relaxed"
                      />
                    )}

                    {/* Direct Push to GitHub */}
                    <div className="pt-2 border-t border-slate-800 flex flex-col sm:flex-row gap-2">
                      <input
                        type="text"
                        value={commitMessage}
                        onChange={(e) => setCommitMessage(e.target.value)}
                        placeholder="Commit message"
                        className="flex-1 min-h-[42px] px-3 rounded-xl bg-[#0B1120] border border-slate-700 text-xs text-white focus:outline-none focus:border-blue-500"
                      />
                      <button
                        type="button"
                        disabled={committingGh}
                        onClick={() => void handleCommitGitHub()}
                        style={{ backgroundColor: accentColor }}
                        className="min-h-[42px] px-4 rounded-xl text-xs font-semibold text-white inline-flex items-center justify-center gap-1.5 hover:opacity-90 disabled:opacity-50 whitespace-nowrap"
                      >
                        {committingGh ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <UploadCloud className="w-4 h-4" />
                        )}
                        <span>{committingGh ? 'Pushing...' : 'Commit & Push to GitHub'}</span>
                      </button>
                    </div>
                  </>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
