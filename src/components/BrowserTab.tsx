import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  Code2,
  FileText,
  Globe,
  Link2,
  Plus,
  RefreshCw,
  Save,
  Sparkles,
  X,
} from 'lucide-react';
import {
  fetchBrowserBookmarksApi,
  navigateBrowserApi,
  saveBrowserBookmarksApi,
  type BrowserBookmarkItem,
  type BrowserPageData,
} from '../lib/api';

interface BrowserTabState {
  id: string;
  title: string;
  addressInput: string;
  history: string[];
  historyIndex: number;
  loading: boolean;
  error: string | null;
  page: BrowserPageData | null;
  viewMode: 'rendered' | 'reader' | 'links' | 'source';
}

interface BrowserTabProps {
  accentColor: string;
  onSaveSnapshotToVm: (filename: string, content: string) => Promise<void>;
  onSendToAutoMind: (goal: string) => void;
}

function createTab(initialUrl = '/serve/index.html'): BrowserTabState {
  return {
    id: `btab-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    title: initialUrl === '/serve/index.html' ? 'Self-Served Portal' : initialUrl,
    addressInput: initialUrl,
    history: [],
    historyIndex: -1,
    loading: false,
    error: null,
    page: null,
    viewMode: 'rendered',
  };
}

export const BrowserTab: React.FC<BrowserTabProps> = ({
  accentColor,
  onSaveSnapshotToVm,
  onSendToAutoMind,
}) => {
  const [tabs, setTabs] = useState<BrowserTabState[]>(() => [createTab('/serve/index.html')]);
  const [activeTabId, setActiveTabId] = useState<string>(() => tabs[0].id);
  const [bookmarks, setBookmarks] = useState<BrowserBookmarkItem[]>([]);
  const [linkFilter, setLinkFilter] = useState('');
  const [notice, setNotice] = useState<string | null>(null);

  const activeTab = tabs.find((t) => t.id === activeTabId) || tabs[0];

  const updateTab = (tabId: string, updater: (t: BrowserTabState) => BrowserTabState) => {
    setTabs((prev) => prev.map((t) => (t.id === tabId ? updater(t) : t)));
  };

  const navigateTab = async (tabId: string, targetUrl: string, pushHistory = true) => {
    const cleanUrl = targetUrl.trim();
    if (!cleanUrl) return;
    setNotice(null);
    updateTab(tabId, (t) => ({
      ...t,
      addressInput: cleanUrl,
      loading: true,
      error: null,
    }));

    try {
      const page = await navigateBrowserApi(cleanUrl);
      updateTab(tabId, (t) => {
        const nextHistory = pushHistory
          ? [...t.history.slice(0, t.historyIndex + 1), page.finalUrl]
          : t.history;
        const nextIndex = pushHistory ? nextHistory.length - 1 : t.historyIndex;
        const nextViewMode =
          page.renderMode === 'html'
            ? t.viewMode === 'source'
              ? 'source'
              : 'rendered'
            : t.viewMode === 'source'
              ? 'source'
              : 'reader';
        return {
          ...t,
          title: page.title || page.finalUrl,
          addressInput: page.finalUrl,
          history: nextHistory,
          historyIndex: nextIndex,
          loading: false,
          error: null,
          page,
          viewMode: nextViewMode,
        };
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to load URL.';
      updateTab(tabId, (t) => ({
        ...t,
        loading: false,
        error: msg,
      }));
    }
  };

  // Load bookmarks and initial self-served homepage once on mount
  useEffect(() => {
    void fetchBrowserBookmarksApi()
      .then((res) => setBookmarks(res.bookmarks))
      .catch(() => {});
    void navigateTab(tabs[0].id, '/serve/index.html', true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleNewTab = (initialUrl = '/serve/index.html') => {
    const fresh = createTab(initialUrl);
    setTabs((prev) => [...prev, fresh]);
    setActiveTabId(fresh.id);
    void navigateTab(fresh.id, initialUrl, true);
  };

  const handleCloseTab = (tabId: string) => {
    if (tabs.length <= 1) return;
    const idx = tabs.findIndex((t) => t.id === tabId);
    const remaining = tabs.filter((t) => t.id !== tabId);
    setTabs(remaining);
    if (activeTabId === tabId) {
      const next = remaining[Math.max(0, idx - 1)] || remaining[0];
      setActiveTabId(next.id);
    }
  };

  const handleBack = () => {
    if (activeTab.historyIndex <= 0) return;
    const prevIdx = activeTab.historyIndex - 1;
    const prevUrl = activeTab.history[prevIdx];
    updateTab(activeTab.id, (t) => ({ ...t, historyIndex: prevIdx }));
    void navigateTab(activeTab.id, prevUrl, false);
  };

  const handleForward = () => {
    if (activeTab.historyIndex >= activeTab.history.length - 1) return;
    const nextIdx = activeTab.historyIndex + 1;
    const nextUrl = activeTab.history[nextIdx];
    updateTab(activeTab.id, (t) => ({ ...t, historyIndex: nextIdx }));
    void navigateTab(activeTab.id, nextUrl, false);
  };

  const handleReload = () => {
    const url = activeTab.page?.finalUrl || activeTab.addressInput;
    if (url) void navigateTab(activeTab.id, url, false);
  };

  const currentUrl = activeTab.page?.finalUrl || activeTab.addressInput;
  const isBookmarked = bookmarks.some((b) => b.url === currentUrl);

  const handleToggleBookmark = async () => {
    if (!currentUrl) return;
    const next = isBookmarked
      ? bookmarks.filter((b) => b.url !== currentUrl)
      : [
          ...bookmarks,
          {
            id: `bm-${Date.now().toString(36)}`,
            title: (activeTab.page?.title || currentUrl).slice(0, 42),
            url: currentUrl,
          },
        ];
    setBookmarks(next);
    try {
      await saveBrowserBookmarksApi(next);
      setNotice(isBookmarked ? 'Removed bookmark from /workspace/browser_bookmarks.json.' : 'Saved bookmark to /workspace/browser_bookmarks.json.');
    } catch {
      // keep optimistic UI
    }
  };

  const handleSaveCapture = async () => {
    if (!activeTab.page) return;
    const slug = (activeTab.page.title || 'capture')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 36) || 'page';
    const ext = activeTab.page.renderMode === 'json' ? 'json' : activeTab.page.renderMode === 'html' ? 'html' : 'txt';
    const filename = `/workspace/browser_captures/${slug}-${Date.now().toString(36)}.${ext}`;
    await onSaveSnapshotToVm(filename, activeTab.page.rawBody);
    setNotice(`Saved page capture to ${filename}`);
  };

  const handleSendPageToAutoMind = () => {
    if (!activeTab.page) return;
    const excerpt = activeTab.page.readerText.slice(0, 900);
    onSendToAutoMind(
      `Analyze the browsed page "${activeTab.page.title}" (${activeTab.page.finalUrl}) and generate a Python script in /workspace to summarize its key technical findings and structure.\n\nCaptured excerpt:\n${excerpt}`
    );
  };

  const filteredLinks = (activeTab.page?.links || []).filter((l) => {
    if (!linkFilter.trim()) return true;
    const q = linkFilter.toLowerCase();
    return l.text.toLowerCase().includes(q) || l.href.toLowerCase().includes(q);
  });

  return (
    <div className="bg-[#111827] border border-slate-800 rounded-xl overflow-hidden flex flex-col min-h-[680px]">
      {/* Multi-Tab Strip */}
      <div className="flex items-center gap-1 px-2 pt-2 bg-[#090E1A] border-b border-slate-800 overflow-x-auto">
        {tabs.map((tab) => {
          const isCurrent = tab.id === activeTab.id;
          return (
            <div
              key={tab.id}
              onClick={() => setActiveTabId(tab.id)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') setActiveTabId(tab.id);
              }}
              className={`group flex items-center gap-2 px-3 py-2 text-xs rounded-t-lg border-t border-x cursor-pointer max-w-[220px] shrink-0 transition-colors ${
                isCurrent
                  ? 'bg-[#111827] text-white border-slate-700'
                  : 'bg-[#0D1322] text-slate-400 border-transparent hover:text-slate-200'
              }`}
            >
              <Globe className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <span className="truncate font-medium">
                {tab.loading ? 'Loading...' : tab.title}
              </span>
              {tabs.length > 1 && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleCloseTab(tab.id);
                  }}
                  aria-label={`Close ${tab.title}`}
                  className="p-0.5 text-slate-500 hover:text-white rounded shrink-0"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          );
        })}

        <button
          type="button"
          onClick={() => handleNewTab('/serve/index.html')}
          title="Open new browser tab"
          className="p-2 text-slate-400 hover:text-white rounded-md shrink-0"
        >
          <Plus className="w-4 h-4" />
        </button>
      </div>

      {/* Browser Address & Controls Bar */}
      <div className="px-3 py-2.5 bg-[#111827] border-b border-slate-800 flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            disabled={activeTab.historyIndex <= 0}
            onClick={handleBack}
            title="Back"
            className="p-1.5 text-slate-300 hover:text-white hover:bg-slate-800 rounded-md disabled:opacity-35"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            disabled={activeTab.historyIndex >= activeTab.history.length - 1}
            onClick={handleForward}
            title="Forward"
            className="p-1.5 text-slate-300 hover:text-white hover:bg-slate-800 rounded-md disabled:opacity-35"
          >
            <ArrowRight className="w-4 h-4" />
          </button>
          <button
            type="button"
            disabled={activeTab.loading}
            onClick={handleReload}
            title="Reload"
            className="p-1.5 text-slate-300 hover:text-white hover:bg-slate-800 rounded-md disabled:opacity-35"
          >
            <RefreshCw className={`w-4 h-4 ${activeTab.loading ? 'animate-spin' : ''}`} />
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void navigateTab(activeTab.id, activeTab.addressInput, true);
          }}
          className="flex-1 min-w-[220px] flex items-center gap-2"
        >
          <input
            type="text"
            value={activeTab.addressInput}
            onChange={(e) =>
              updateTab(activeTab.id, (t) => ({ ...t, addressInput: e.target.value }))
            }
            placeholder="Enter https://... or /serve/index.html or /gas/ai/automind"
            className="flex-1 px-3 py-1.5 text-xs font-mono bg-[#0B1120] border border-slate-700 focus:border-blue-500 rounded-lg text-slate-100 placeholder:text-slate-500 focus:outline-none"
            spellCheck={false}
          />
          <button
            type="submit"
            disabled={activeTab.loading}
            style={{ backgroundColor: accentColor }}
            className="px-3.5 py-1.5 text-xs font-semibold text-white rounded-lg hover:opacity-90 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            Go
          </button>
        </form>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => void handleToggleBookmark()}
            title={isBookmarked ? 'Remove bookmark' : 'Bookmark this page'}
            className={`p-1.5 rounded-md border transition-colors ${
              isBookmarked
                ? 'bg-slate-800 border-amber-500/60 text-amber-400'
                : 'bg-[#0B1120] border-slate-700 text-slate-400 hover:text-white'
            }`}
          >
            <Bookmark className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            disabled={!activeTab.page}
            onClick={() => void handleSaveCapture()}
            title="Save capture to /workspace/browser_captures/"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium bg-[#0B1120] hover:bg-slate-800 text-slate-200 border border-slate-700 rounded-lg disabled:opacity-40 whitespace-nowrap"
          >
            <Save className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Save to VM</span>
          </button>
          <button
            type="button"
            disabled={!activeTab.page}
            onClick={handleSendPageToAutoMind}
            title="Send page context to AutoMind agent"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium bg-[#0B1120] hover:bg-slate-800 text-slate-200 border border-slate-700 rounded-lg disabled:opacity-40 whitespace-nowrap"
          >
            <Sparkles className="w-3.5 h-3.5 text-blue-400" />
            <span className="hidden sm:inline">Send to AutoMind</span>
          </button>
        </div>
      </div>

      {/* Bookmarks Bar */}
      <div className="px-3 py-2 bg-[#0D1322] border-b border-slate-800/80 flex items-center gap-2 overflow-x-auto">
        {bookmarks.map((bm) => (
          <button
            key={bm.id}
            type="button"
            onClick={() => void navigateTab(activeTab.id, bm.url, true)}
            className="px-2.5 py-1 text-xs text-slate-300 hover:text-white bg-slate-900 hover:bg-slate-800 border border-slate-800 rounded-md whitespace-nowrap shrink-0 transition-colors"
          >
            {bm.title}
          </button>
        ))}
      </div>

      {/* View Mode Switcher & Response Meta */}
      <div className="px-4 py-2 bg-[#0F172A] border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-0.5 bg-[#090E1A] border border-slate-800 rounded-lg">
          {(
            [
              { id: 'rendered', label: 'Rendered', icon: Globe },
              { id: 'reader', label: 'Reader', icon: FileText },
              { id: 'links', label: `Links (${activeTab.page?.links.length ?? 0})`, icon: Link2 },
              { id: 'source', label: 'Source & Headers', icon: Code2 },
            ] as const
          ).map((mode) => {
            const Icon = mode.icon;
            const selected = activeTab.viewMode === mode.id;
            return (
              <button
                key={mode.id}
                type="button"
                onClick={() => updateTab(activeTab.id, (t) => ({ ...t, viewMode: mode.id }))}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs rounded-md transition-colors whitespace-nowrap ${
                  selected
                    ? 'bg-slate-800 text-white font-medium'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{mode.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2 text-xs font-mono text-slate-400 tabular-nums">
          {activeTab.page ? (
            <>
              <span
                className={
                  activeTab.page.status >= 200 && activeTab.page.status < 300
                    ? 'text-emerald-400'
                    : 'text-amber-400'
                }
              >
                HTTP {activeTab.page.status}
              </span>
              <span aria-hidden="true">·</span>
              <span>{activeTab.page.isInternal ? 'LinuxVM Internal' : 'Sandboxed Proxy'}</span>
              <span aria-hidden="true">·</span>
              <span>{activeTab.page.durationMs}ms</span>
            </>
          ) : (
            <span>Ready</span>
          )}
        </div>
      </div>

      {notice && (
        <div className="px-4 py-2 bg-[#0B1120] border-b border-slate-800 text-xs font-mono text-emerald-300 flex items-center justify-between">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="text-slate-400 hover:text-white">
            Dismiss
          </button>
        </div>
      )}

      {/* Main Browser Viewport */}
      <div className="flex-1 bg-[#090E1A] flex flex-col min-h-[480px]">
        {activeTab.error ? (
          <div className="p-8 max-w-xl mx-auto text-center space-y-3 my-auto">
            <h3 className="text-sm font-semibold text-red-400">Navigation Blocked or Failed</h3>
            <p className="text-xs font-mono text-slate-300 break-words">{activeTab.error}</p>
            <p className="text-xs text-slate-500">
              LinuxVM Browser allows public https:// websites plus internal /serve/*, /gas/*, and /health routes while blocking private network SSRF targets.
            </p>
          </div>
        ) : activeTab.loading && !activeTab.page ? (
          <div className="p-8 text-xs font-mono text-slate-400 my-auto text-center">
            Fetching {activeTab.addressInput}...
          </div>
        ) : !activeTab.page ? (
          <div className="p-8 text-xs text-slate-400 my-auto text-center">
            Enter a URL above or pick a bookmark to browse inside LinuxVM.
          </div>
        ) : activeTab.viewMode === 'rendered' && activeTab.page.renderMode === 'html' ? (
          <iframe
            key={`${activeTab.id}-${activeTab.page.finalUrl}-${activeTab.page.durationMs}`}
            srcDoc={activeTab.page.sandboxHtml}
            sandbox="allow-scripts allow-forms"
            title={activeTab.page.title}
            className="w-full flex-1 min-h-[520px] bg-white"
          />
        ) : activeTab.viewMode === 'reader' ||
          (activeTab.viewMode === 'rendered' && activeTab.page.renderMode !== 'html') ? (
          <div className="p-6 overflow-y-auto max-h-[620px] space-y-4">
            <div className="space-y-1 border-b border-slate-800 pb-4">
              <h2 className="text-lg font-semibold text-white">{activeTab.page.title}</h2>
              <div className="text-xs font-mono text-blue-400 break-all">{activeTab.page.finalUrl}</div>
              {activeTab.page.description && (
                <p className="text-xs text-slate-400 pt-1">{activeTab.page.description}</p>
              )}
            </div>
            <pre className="text-xs font-mono text-slate-200 whitespace-pre-wrap leading-relaxed break-words">
              {activeTab.page.readerText || '(No text content extracted)'}
            </pre>
          </div>
        ) : activeTab.viewMode === 'links' ? (
          <div className="p-5 space-y-4 overflow-y-auto max-h-[620px]">
            <input
              type="text"
              value={linkFilter}
              onChange={(e) => setLinkFilter(e.target.value)}
              placeholder="Filter extracted links on this page..."
              className="w-full max-w-md px-3 py-1.5 text-xs bg-[#111827] border border-slate-700 rounded-lg text-white placeholder:text-slate-500"
            />
            {filteredLinks.length === 0 ? (
              <p className="text-xs text-slate-400">No links found on this page.</p>
            ) : (
              <div className="divide-y divide-slate-800/70 border border-slate-800 rounded-lg bg-[#0D1322]">
                {filteredLinks.map((link, idx) => (
                  <div
                    key={`${link.href}-${idx}`}
                    className="px-3.5 py-2.5 flex items-center justify-between gap-3 hover:bg-slate-800/40"
                  >
                    <button
                      type="button"
                      onClick={() => void navigateTab(activeTab.id, link.href, true)}
                      className="text-left min-w-0 flex-1"
                    >
                      <div className="text-xs font-medium text-slate-100 truncate">{link.text}</div>
                      <div className="text-[11px] font-mono text-slate-500 truncate">{link.href}</div>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleNewTab(link.href)}
                      className="text-[11px] text-blue-400 hover:text-blue-300 shrink-0 whitespace-nowrap"
                    >
                      New tab
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="p-5 space-y-4 overflow-y-auto max-h-[620px]">
            <div className="space-y-2">
              <h3 className="text-xs font-semibold text-slate-300">Response Headers</h3>
              <pre className="p-3 text-[11px] font-mono bg-[#0D1322] border border-slate-800 rounded-lg text-slate-300 overflow-x-auto">
                {JSON.stringify(activeTab.page.headers, null, 2)}
              </pre>
            </div>
            <div className="space-y-2">
              <h3 className="text-xs font-semibold text-slate-300">Raw Source ({activeTab.page.contentType})</h3>
              <pre className="p-3 text-[11px] font-mono bg-[#0D1322] border border-slate-800 rounded-lg text-slate-300 whitespace-pre-wrap overflow-x-auto max-h-[400px]">
                {activeTab.page.rawBody}
              </pre>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
