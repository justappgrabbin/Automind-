import React, { useEffect, useState } from 'react';
import {
  CloudUpload,
  Code2,
  Columns2,
  ExternalLink,
  GitBranch,
  Loader2,
  Monitor,
  Pin,
  PinOff,
  RefreshCw,
  Save,
  Smartphone,
  Sparkles,
  Tablet,
  Trash2,
  X,
} from 'lucide-react';
import {
  aiEditInstalledAppApi,
  readVmFileApi,
  saveInstalledAppFileApi,
  writeVmFileApi,
  type ServedPageInfo,
} from '../lib/api';
import { uploadTextFileToGoogleDrive } from '../lib/googleDrive';
import type { AiProviderId, InstalledOsApp } from '../types/linuxvm';
import { renderOsAppIcon } from './HomeScreenTab';

type PreviewDevice = 'mobile' | 'tablet' | 'desktop';

interface AppPreviewTabProps {
  installedApps: InstalledOsApp[];
  servedPages: ServedPageInfo[];
  selectedAppId: string | null;
  onSelectAppId: (id: string | null) => void;
  aiProvider: AiProviderId;
  aiModel: string;
  userApiKey: string;
  accentColor: string;
  googleAccessToken: string | null;
  onRequireGoogleSignIn: () => Promise<string | null>;
  onToggleMount: (appId: string, mounted: boolean) => Promise<void>;
  onUninstallApp: (appId: string) => Promise<void>;
  onOpenGitHubEditor: (app: InstalledOsApp) => void;
  onExitToHome: () => void;
  onAppsUpdated: () => Promise<void>;
}

export const AppPreviewTab: React.FC<AppPreviewTabProps> = ({
  installedApps,
  servedPages,
  selectedAppId,
  onSelectAppId,
  aiProvider,
  aiModel,
  userApiKey,
  accentColor,
  googleAccessToken,
  onRequireGoogleSignIn,
  onToggleMount,
  onUninstallApp,
  onOpenGitHubEditor,
  onExitToHome,
  onAppsUpdated,
}) => {
  const [selectedServedUrl, setSelectedServedUrl] = useState<string | null>(null);
  const [device, setDevice] = useState<PreviewDevice>('desktop');
  const [splitCode, setSplitCode] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(Date.now());

  // Live code editor state
  const [codeDraft, setCodeDraft] = useState('');
  const [loadingCode, setLoadingCode] = useState(false);
  const [savingCode, setSavingCode] = useState(false);

  // Live AI edit state
  const [aiInstruction, setAiInstruction] = useState('');
  const [aiEditing, setAiEditing] = useState(false);

  // Feedback & Drive backup confirmation modal
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [confirmDriveUpload, setConfirmDriveUpload] = useState(false);
  const [uploadingDrive, setUploadingDrive] = useState(false);

  const selectedApp =
    installedApps.find((a) => a.id === selectedAppId) ||
    (!selectedServedUrl && installedApps.length > 0 ? installedApps[0] : null);

  const activeServedPage = selectedServedUrl
    ? servedPages.find((p) => p.serveUrl === selectedServedUrl) || null
    : null;

  const activeServeUrl = activeServedPage
    ? activeServedPage.serveUrl
    : selectedApp
      ? selectedApp.serveUrl
      : '/serve/index.html';

  const activeWorkspacePath = activeServedPage
    ? activeServedPage.path
    : selectedApp
      ? selectedApp.workspacePath
      : '/workspace/www/index.html';

  const activeTitle = activeServedPage
    ? activeServedPage.name
    : selectedApp
      ? selectedApp.name
      : 'LinuxVM Portal';

  // Load source file when splitCode mode is opened or selection changes
  useEffect(() => {
    if (!splitCode || !activeWorkspacePath) return;
    let cancelled = false;
    setLoadingCode(true);
    readVmFileApi(activeWorkspacePath)
      .then((file) => {
        if (!cancelled) setCodeDraft(file.content);
      })
      .catch((err) => {
        if (!cancelled) setErrorMsg(err instanceof Error ? err.message : 'Failed to load code.');
      })
      .finally(() => {
        if (!cancelled) setLoadingCode(false);
      });
    return () => {
      cancelled = true;
    };
  }, [splitCode, activeWorkspacePath, reloadNonce]);

  const handleSaveCode = async () => {
    setSavingCode(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      if (selectedApp && !activeServedPage) {
        await saveInstalledAppFileApi(selectedApp.id, 'index.html', codeDraft);
      } else {
        await writeVmFileApi(activeWorkspacePath, codeDraft);
      }
      setReloadNonce(Date.now());
      setStatusMsg(`Saved ${activeWorkspacePath} and reloaded preview.`);
      await onAppsUpdated();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save file.');
    } finally {
      setSavingCode(false);
    }
  };

  const handleAiEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedApp || !aiInstruction.trim() || aiEditing) return;
    setAiEditing(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await aiEditInstalledAppApi({
        appId: selectedApp.id,
        instruction: aiInstruction.trim(),
        provider: aiProvider,
        model: aiModel,
        userApiKey: userApiKey || undefined,
      });
      setCodeDraft(res.content);
      setAiInstruction('');
      setReloadNonce(Date.now());
      setStatusMsg(`AI updated ${selectedApp.name} live.`);
      await onAppsUpdated();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'AI edit failed.');
    } finally {
      setAiEditing(false);
    }
  };

  const handleConfirmDriveBackup = async () => {
    setUploadingDrive(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      let token = googleAccessToken;
      if (!token) {
        token = await onRequireGoogleSignIn();
      }
      if (!token) {
        throw new Error('Google Drive access requires signing in with Google.');
      }
      const file = await readVmFileApi(activeWorkspacePath);
      const exportName = `${(selectedApp?.slug || activeTitle).replace(/[^a-zA-Z0-9._-]/g, '-')}.html`;
      const uploaded = await uploadTextFileToGoogleDrive(token, exportName, file.content, 'text/html');
      setStatusMsg(`Saved "${uploaded.name}" to your Google Drive.`);
      setConfirmDriveUpload(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Google Drive upload failed.');
      setConfirmDriveUpload(false);
    } finally {
      setUploadingDrive(false);
    }
  };

  const frameWidthClass =
    device === 'mobile'
      ? 'w-full max-w-[390px] mx-auto border border-slate-700 rounded-[28px] overflow-hidden shadow-2xl'
      : device === 'tablet'
        ? 'w-full max-w-[768px] mx-auto border border-slate-700 rounded-2xl overflow-hidden shadow-xl'
        : 'w-full border border-slate-800 rounded-xl overflow-hidden';

  return (
    <div className="space-y-4">
      {/* Header & Device Switcher */}
      <div className="bg-[#111827] border border-slate-800 rounded-2xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5">
            <h1 className="text-lg font-bold text-white truncate">{activeTitle}</h1>
            <span className="text-xs font-mono text-slate-400 truncate hidden sm:inline">
              {activeServeUrl}
            </span>
          </div>
          <p className="text-xs text-slate-400 mt-0.5 truncate">
            Live sandboxed app preview with responsive frames, split source editing, and AI self-editing.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Responsive Viewport Switcher */}
          <div className="inline-flex items-center bg-[#0B1120] border border-slate-800 rounded-xl p-1">
            <button
              type="button"
              onClick={() => setDevice('mobile')}
              className={`min-h-[38px] px-2.5 rounded-lg inline-flex items-center gap-1.5 text-xs font-medium transition-colors ${
                device === 'mobile' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-white'
              }`}
              title="Mobile 390px preview"
            >
              <Smartphone className="w-4 h-4" />
              <span className="hidden sm:inline">Mobile</span>
            </button>
            <button
              type="button"
              onClick={() => setDevice('tablet')}
              className={`min-h-[38px] px-2.5 rounded-lg inline-flex items-center gap-1.5 text-xs font-medium transition-colors ${
                device === 'tablet' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-white'
              }`}
              title="Tablet 768px preview"
            >
              <Tablet className="w-4 h-4" />
              <span className="hidden sm:inline">Tablet</span>
            </button>
            <button
              type="button"
              onClick={() => setDevice('desktop')}
              className={`min-h-[38px] px-2.5 rounded-lg inline-flex items-center gap-1.5 text-xs font-medium transition-colors ${
                device === 'desktop' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-white'
              }`}
              title="Full desktop preview"
            >
              <Monitor className="w-4 h-4" />
              <span className="hidden sm:inline">Desktop</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => setSplitCode((v) => !v)}
            className={`min-h-[44px] px-3 rounded-xl border text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
              splitCode
                ? 'bg-blue-600/20 border-blue-500 text-blue-200'
                : 'bg-[#0B1120] border-slate-800 text-slate-300 hover:text-white'
            }`}
          >
            {splitCode ? <Columns2 className="w-4 h-4" /> : <Code2 className="w-4 h-4" />}
            <span>{splitCode ? 'Hide Code' : 'Split Code'}</span>
          </button>

          <button
            type="button"
            onClick={() => setReloadNonce(Date.now())}
            className="min-h-[44px] min-w-[44px] px-3 rounded-xl bg-[#0B1120] border border-slate-800 text-slate-300 hover:text-white inline-flex items-center justify-center"
            title="Reload live preview"
            aria-label="Reload live preview"
          >
            <RefreshCw className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => setConfirmDriveUpload(true)}
            className="min-h-[44px] px-3 rounded-xl bg-[#0B1120] border border-slate-800 text-slate-300 hover:text-white inline-flex items-center gap-1.5 text-xs font-medium"
            title="Save app HTML to Google Drive"
          >
            <CloudUpload className="w-4 h-4" />
            <span className="hidden sm:inline">Save to Drive</span>
          </button>

          <a
            href={activeServeUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="min-h-[44px] min-w-[44px] px-3 rounded-xl bg-[#0B1120] border border-slate-800 text-slate-300 hover:text-white inline-flex items-center justify-center"
            title="Open standalone served page"
            aria-label="Open standalone served page"
          >
            <ExternalLink className="w-4 h-4" />
          </a>

          <button
            type="button"
            onClick={onExitToHome}
            className="min-h-[44px] px-3.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-white inline-flex items-center gap-1.5"
            title="Exit preview and return to Home Screen"
          >
            <X className="w-4 h-4" />
            <span>Exit</span>
          </button>
        </div>
      </div>

      {/* Main Split: Installed App Switcher + Live Preview Stage */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* App Switcher Rail */}
        <aside className="lg:col-span-3 bg-[#111827] border border-slate-800 rounded-2xl p-3 space-y-3">
          <div className="text-xs font-semibold text-slate-400 uppercase tracking-wider px-1">
            Installed Apps ({installedApps.length})
          </div>
          <div className="flex lg:flex-col gap-2 overflow-x-auto lg:overflow-x-visible pb-1 lg:pb-0">
            {installedApps.map((app) => {
              const active = !activeServedPage && selectedApp?.id === app.id;
              return (
                <button
                  key={app.id}
                  type="button"
                  onClick={() => {
                    setSelectedServedUrl(null);
                    onSelectAppId(app.id);
                    setReloadNonce(Date.now());
                  }}
                  className={`min-h-[52px] px-3 py-2 rounded-xl border text-left flex items-center gap-3 transition-colors shrink-0 lg:shrink ${
                    active
                      ? 'bg-slate-800 border-slate-600 text-white'
                      : 'bg-[#0B1120] border-slate-800/80 text-slate-300 hover:border-slate-700'
                  }`}
                >
                  <div
                    style={{ backgroundColor: `${app.accentColor}22`, color: app.accentColor }}
                    className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0"
                  >
                    {renderOsAppIcon(app.icon, 'w-4 h-4')}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold truncate">{app.name}</div>
                    <div className="text-[11px] text-slate-400 truncate capitalize">
                      {app.category} {app.mountedOnHome ? '· Mounted' : ''}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {servedPages.length > 0 && (
            <div className="pt-2 border-t border-slate-800 space-y-1.5">
              <div className="text-xs font-semibold text-slate-400 uppercase tracking-wider px-1">
                /workspace/www Pages
              </div>
              <div className="flex lg:flex-col gap-1.5 overflow-x-auto lg:overflow-x-visible">
                {servedPages
                  .filter((p) => !p.serveUrl.startsWith('/serve/apps/'))
                  .map((p) => {
                    const active = activeServedPage?.serveUrl === p.serveUrl;
                    return (
                      <button
                        key={p.serveUrl}
                        type="button"
                        onClick={() => {
                          setSelectedServedUrl(p.serveUrl);
                          setReloadNonce(Date.now());
                        }}
                        className={`min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-mono text-left truncate shrink-0 ${
                          active
                            ? 'bg-slate-800 text-white'
                            : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
                        }`}
                      >
                        {p.serveUrl}
                      </button>
                    );
                  })}
              </div>
            </div>
          )}
        </aside>

        {/* Live Preview + Optional Split Editor + AI Self-Edit */}
        <div className="lg:col-span-9 space-y-4">
          {/* App Controls Bar for Selected Installed App */}
          {selectedApp && !activeServedPage && (
            <div className="bg-[#111827] border border-slate-800 rounded-2xl p-3.5 space-y-3">
              <form onSubmit={handleAiEdit} className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={aiInstruction}
                  onChange={(e) => setAiInstruction(e.target.value)}
                  placeholder={`AI live-edit ${selectedApp.name} (e.g., "Add sound effects and high score reset")...`}
                  className="flex-1 min-h-[44px] px-3.5 rounded-xl bg-[#0B1120] border border-slate-700 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
                />
                <button
                  type="submit"
                  disabled={aiEditing || !aiInstruction.trim()}
                  style={{ backgroundColor: accentColor }}
                  className="min-h-[44px] px-4 rounded-xl text-xs font-semibold text-white inline-flex items-center justify-center gap-1.5 hover:opacity-90 disabled:opacity-50 whitespace-nowrap"
                >
                  {aiEditing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                  <span>{aiEditing ? 'Editing...' : 'AI Edit Live'}</span>
                </button>
              </form>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800/80">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void onToggleMount(selectedApp.id, !selectedApp.mountedOnHome)}
                    className="min-h-[40px] px-3 rounded-lg bg-[#0B1120] border border-slate-800 text-xs font-medium text-slate-200 hover:border-slate-600 inline-flex items-center gap-1.5"
                  >
                    {selectedApp.mountedOnHome ? (
                      <>
                        <PinOff className="w-3.5 h-3.5 text-amber-400" />
                        <span>Unmount Home</span>
                      </>
                    ) : (
                      <>
                        <Pin className="w-3.5 h-3.5 text-emerald-400" />
                        <span>Mount on Home</span>
                      </>
                    )}
                  </button>

                  {selectedApp.githubRepo && (
                    <button
                      type="button"
                      onClick={() => onOpenGitHubEditor(selectedApp)}
                      className="min-h-[40px] px-3 rounded-lg bg-[#0B1120] border border-slate-800 text-xs font-medium text-cyan-300 hover:border-cyan-600 inline-flex items-center gap-1.5"
                    >
                      <GitBranch className="w-3.5 h-3.5" />
                      <span>Edit & Push ({selectedApp.githubRepo})</span>
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => void onUninstallApp(selectedApp.id)}
                  className="min-h-[40px] px-3 rounded-lg text-xs font-medium text-red-400 hover:bg-red-950/50 inline-flex items-center gap-1.5"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Uninstall</span>
                </button>
              </div>
            </div>
          )}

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

          {/* Live Stage (Preview + Optional Side-by-Side Code Editor) */}
          <div className={splitCode ? 'grid grid-cols-1 xl:grid-cols-2 gap-4' : ''}>
            <div className="bg-[#090E1A] border border-slate-800 rounded-2xl p-3 sm:p-4">
              <div className={frameWidthClass}>
                <iframe
                  key={`${activeServeUrl}-${reloadNonce}`}
                  src={`${activeServeUrl}?t=${reloadNonce}`}
                  title={`Live preview of ${activeTitle}`}
                  sandbox="allow-scripts allow-forms"
                  className="w-full h-[64vh] min-h-[480px] bg-[#0B1120] block"
                />
              </div>
            </div>

            {splitCode && (
              <div className="bg-[#111827] border border-slate-800 rounded-2xl flex flex-col overflow-hidden">
                <div className="px-4 py-2.5 border-b border-slate-800 flex items-center justify-between gap-2">
                  <span className="text-xs font-mono text-slate-300 truncate">
                    {activeWorkspacePath}
                  </span>
                  <button
                    type="button"
                    disabled={savingCode || loadingCode}
                    onClick={() => void handleSaveCode()}
                    style={{ backgroundColor: accentColor }}
                    className="min-h-[38px] px-3 rounded-lg text-xs font-semibold text-white inline-flex items-center gap-1.5 hover:opacity-90 disabled:opacity-50"
                  >
                    {savingCode ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                    <span>Save & Reload</span>
                  </button>
                </div>
                {loadingCode ? (
                  <div className="flex-1 min-h-[420px] flex items-center justify-center text-xs text-slate-400">
                    Loading source...
                  </div>
                ) : (
                  <textarea
                    value={codeDraft}
                    onChange={(e) => setCodeDraft(e.target.value)}
                    spellCheck={false}
                    className="flex-1 min-h-[480px] w-full p-4 bg-[#090E1A] text-xs font-mono text-slate-200 focus:outline-none resize-none leading-relaxed"
                  />
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Explicit Confirmation Dialog for Saving App to Google Drive */}
      {confirmDriveUpload && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-[#111827] border border-slate-700 rounded-2xl p-5 space-y-4">
            <h3 className="text-base font-semibold text-white">Save App to Google Drive?</h3>
            <p className="text-sm text-slate-300">
              This will create a new HTML file in your Google Drive containing the current source code of{' '}
              <span className="font-semibold text-white">{activeTitle}</span> ({activeWorkspacePath}).
            </p>
            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                disabled={uploadingDrive}
                onClick={() => setConfirmDriveUpload(false)}
                className="min-h-[44px] px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-sm font-medium text-slate-200"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={uploadingDrive}
                onClick={() => void handleConfirmDriveBackup()}
                style={{ backgroundColor: accentColor }}
                className="min-h-[44px] px-4 rounded-xl text-sm font-semibold text-white inline-flex items-center gap-2 hover:opacity-90 disabled:opacity-60"
              >
                {uploadingDrive && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>Confirm Save</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
