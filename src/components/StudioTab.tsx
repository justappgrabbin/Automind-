import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Cloud,
  Code2,
  Copy,
  Download,
  FileCode2,
  Globe,
  Play,
  Plus,
  RefreshCw,
  Send,
  SlidersHorizontal,
  Trash2,
  Terminal,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import type { ServedPageInfo } from '../lib/api';
import type {
  AiProviderId,
  SelfUiConfig,
  StudioAction,
  StudioWidget,
  VmQuota,
} from '../types/linuxvm';

interface StudioTabProps {
  config: SelfUiConfig;
  quota: VmQuota | null;
  servedPages: ServedPageInfo[];
  aiProvider: AiProviderId;
  aiModel: string;
  onSaveConfig: (next: SelfUiConfig) => Promise<void>;
  onAiEditConfig: (instruction: string) => Promise<string>;
  onRunAction: (action: StudioAction) => Promise<string>;
  onOpenFile: (path: string) => void;
  onCreateServedPage: (filename: string) => Promise<void>;
  onExportBundle: () => Promise<void>;
  onImportBundle: (jsonText: string) => Promise<string>;
  onCloudSaveSnapshot?: () => Promise<void>;
  isSignedIn: boolean;
}

const ACCENT_SWATCHES = ['#3b82f6', '#10b981', '#0ea5e9', '#f59e0b', '#e11d48', '#8b5cf6'];

export const StudioTab: React.FC<StudioTabProps> = ({
  config,
  quota,
  servedPages,
  aiProvider,
  aiModel,
  onSaveConfig,
  onAiEditConfig,
  onRunAction,
  onOpenFile,
  onCreateServedPage,
  onExportBundle,
  onImportBundle,
  onCloudSaveSnapshot,
  isSignedIn,
}) => {
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [aiNotice, setAiNotice] = useState<string | null>(null);

  const [editorMode, setEditorMode] = useState<'none' | 'visual' | 'json'>('none');
  const [draftConfig, setDraftConfig] = useState<SelfUiConfig>(config);
  const [rawJson, setRawJson] = useState(() => JSON.stringify(config, null, 2));
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [cloudSaved, setCloudSaved] = useState(false);

  const [runningActionId, setRunningActionId] = useState<string | null>(null);
  const [actionOutput, setActionOutput] = useState<{ label: string; output: string } | null>(null);

  // Self-serving web host preview & bundle controls
  const [previewPath, setPreviewPath] = useState('/serve/index.html');
  const [previewNonce, setPreviewNonce] = useState(0);
  const [newPageName, setNewPageName] = useState('');
  const [creatingPage, setCreatingPage] = useState(false);
  const [copiedServeUrl, setCopiedServeUrl] = useState(false);
  const [bundleNotice, setBundleNotice] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setDraftConfig(config);
    setRawJson(JSON.stringify(config, null, 2));
  }, [config]);

  const handleAiEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!aiPrompt.trim() || aiBusy) return;
    setAiBusy(true);
    setAiNotice(null);
    try {
      const summary = await onAiEditConfig(aiPrompt.trim());
      setAiNotice(summary);
      setAiPrompt('');
    } catch (err) {
      setAiNotice(err instanceof Error ? err.message : 'AI edit failed.');
    } finally {
      setAiBusy(false);
    }
  };

  const handleActionClick = async (action: StudioAction) => {
    setRunningActionId(action.id);
    setActionOutput(null);
    try {
      const out = await onRunAction(action);
      setActionOutput({ label: action.label, output: out });
    } catch (err) {
      setActionOutput({
        label: action.label,
        output: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setRunningActionId(null);
    }
  };

  const handleSaveVisual = async () => {
    setSaving(true);
    setSaveError(null);
    try {
      await onSaveConfig({ ...draftConfig, updatedBy: 'user' });
      setEditorMode('none');
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Failed to save self_ui.json');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveRawJson = async () => {
    setSaving(true);
    setSaveError(null);
    try {
      const parsed = JSON.parse(rawJson) as SelfUiConfig;
      await onSaveConfig({ ...parsed, updatedBy: 'user' });
      setEditorMode('none');
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Invalid JSON in self_ui.json');
    } finally {
      setSaving(false);
    }
  };

  const handleAddWidget = () => {
    const nextWidget: StudioWidget = {
      id: `w-${Date.now().toString(36)}`,
      title: 'Custom Metric Card',
      description: 'Live widget stored in /workspace/self_ui.json.',
      kind: 'metric',
      value: 'Nominal',
      unit: '/workspace',
    };
    setDraftConfig((prev) => ({ ...prev, widgets: [...prev.widgets, nextWidget] }));
  };

  const handleAddAction = () => {
    const nextAction: StudioAction = {
      id: `act-${Date.now().toString(36)}`,
      label: 'List Workspace',
      description: 'Inspect /workspace contents via Linux shell.',
      type: 'vm_command',
      payload: 'ls -la /workspace',
      variant: 'secondary',
    };
    setDraftConfig((prev) => ({ ...prev, actions: [...prev.actions, nextAction] }));
  };

  const handleCloudBackup = async () => {
    if (!onCloudSaveSnapshot) return;
    await onCloudSaveSnapshot();
    setCloudSaved(true);
    setTimeout(() => setCloudSaved(false), 2500);
  };

  const accent = config.accentColor || '#3b82f6';
  const gridCols =
    config.layoutMode === 'compact'
      ? 'grid-cols-1 md:grid-cols-3'
      : config.layoutMode === 'split'
        ? 'grid-cols-1 lg:grid-cols-2'
        : 'grid-cols-1 md:grid-cols-2';

  return (
    <div className="space-y-6">
      {/* Studio Header Banner rendered from /workspace/self_ui.json */}
      <section className="bg-[#111827] border border-slate-800 rounded-xl p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
          <div className="space-y-2 max-w-2xl">
            <div className="flex items-center gap-2 text-xs text-slate-400 font-mono">
              <span>/workspace/self_ui.json</span>
              <span aria-hidden="true">·</span>
              <span>Updated by {config.updatedBy}</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{new Date(config.updatedAt).toLocaleTimeString()}</span>
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-white">{config.title}</h1>
            <p className="text-sm text-slate-300 leading-relaxed">{config.subtitle}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setEditorMode(editorMode === 'visual' ? 'none' : 'visual')}
              className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                editorMode === 'visual'
                  ? 'bg-slate-800 text-white border-slate-600'
                  : 'bg-slate-900 text-slate-200 border-slate-700 hover:bg-slate-800'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>Visual Editor</span>
            </button>

            <button
              type="button"
              onClick={() => setEditorMode(editorMode === 'json' ? 'none' : 'json')}
              className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                editorMode === 'json'
                  ? 'bg-slate-800 text-white border-slate-600'
                  : 'bg-slate-900 text-slate-200 border-slate-700 hover:bg-slate-800'
              }`}
            >
              <Code2 className="w-3.5 h-3.5" />
              <span>Edit JSON</span>
            </button>

            {isSignedIn && onCloudSaveSnapshot && (
              <button
                type="button"
                onClick={handleCloudBackup}
                className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 text-slate-200 transition-colors whitespace-nowrap"
              >
                {cloudSaved ? (
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                ) : (
                  <Cloud className="w-3.5 h-3.5 text-slate-400" />
                )}
                <span>{cloudSaved ? 'Saved to Cloud' : 'Save Cloud Snapshot'}</span>
              </button>
            )}
          </div>
        </div>

        {/* Live AI Self-Edit Prompt Bar */}
        <form onSubmit={handleAiEdit} className="pt-4 border-t border-slate-800/80 space-y-2">
          <div className="flex flex-col sm:flex-row gap-2">
            <div className="relative flex-1">
              <Wand2 className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={aiPrompt}
                onChange={(e) => setAiPrompt(e.target.value)}
                placeholder={`Live-edit Studio UI with ${aiProvider} (${aiModel}) — e.g. "Change accent to #10b981 and add a Python version check button"`}
                className="w-full pl-10 pr-4 py-2.5 text-sm bg-[#0B1120] border border-slate-700 focus:border-blue-500 rounded-lg text-slate-100 placeholder:text-slate-500 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={aiBusy || !aiPrompt.trim()}
              style={{ backgroundColor: accent }}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white rounded-lg hover:opacity-90 disabled:opacity-50 transition-opacity whitespace-nowrap shrink-0"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{aiBusy ? 'Applying AI Edit...' : 'Live Edit with AI'}</span>
            </button>
          </div>
          {aiNotice && (
            <p className="text-xs text-slate-300 font-mono">{aiNotice}</p>
          )}
        </form>
      </section>

      {/* Inline Visual or Raw JSON Editor Panel */}
      {editorMode !== 'none' && (
        <section className="bg-[#111827] border border-slate-700 rounded-xl p-6 space-y-5">
          <div className="flex items-center justify-between border-b border-slate-800 pb-3">
            <h2 className="text-sm font-semibold text-white">
              {editorMode === 'visual' ? 'Visual Studio Editor' : 'Direct /workspace/self_ui.json Editor'}
            </h2>
            <button
              type="button"
              onClick={() => setEditorMode('none')}
              className="p-1 text-slate-400 hover:text-white rounded"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {editorMode === 'visual' ? (
            <div className="space-y-5">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <label className="space-y-1.5 block">
                  <span className="text-xs font-medium text-slate-300">Studio Title</span>
                  <input
                    type="text"
                    value={draftConfig.title}
                    onChange={(e) => setDraftConfig({ ...draftConfig, title: e.target.value })}
                    className="w-full px-3 py-2 text-sm bg-[#0B1120] border border-slate-700 rounded-lg text-white"
                  />
                </label>

                <div className="space-y-1.5">
                  <span className="text-xs font-medium text-slate-300 block">Accent Color & Layout</span>
                  <div className="flex items-center gap-3 flex-wrap">
                    <div className="flex items-center gap-1.5">
                      {ACCENT_SWATCHES.map((hex) => (
                        <button
                          key={hex}
                          type="button"
                          onClick={() => setDraftConfig({ ...draftConfig, accentColor: hex })}
                          style={{ backgroundColor: hex }}
                          className={`w-6 h-6 rounded-md transition-transform ${
                            draftConfig.accentColor === hex ? 'ring-2 ring-white scale-110' : 'opacity-80 hover:opacity-100'
                          }`}
                          aria-label={`Set accent color ${hex}`}
                        />
                      ))}
                    </div>
                    <select
                      value={draftConfig.layoutMode}
                      onChange={(e) =>
                        setDraftConfig({
                          ...draftConfig,
                          layoutMode: e.target.value as SelfUiConfig['layoutMode'],
                        })
                      }
                      className="px-2.5 py-1.5 text-xs bg-[#0B1120] border border-slate-700 rounded-lg text-slate-200"
                    >
                      <option value="grid">Grid (2-col)</option>
                      <option value="split">Split</option>
                      <option value="compact">Compact (3-col)</option>
                    </select>
                  </div>
                </div>
              </div>

              <label className="space-y-1.5 block">
                <span className="text-xs font-medium text-slate-300">Subtitle</span>
                <input
                  type="text"
                  value={draftConfig.subtitle}
                  onChange={(e) => setDraftConfig({ ...draftConfig, subtitle: e.target.value })}
                  className="w-full px-3 py-2 text-sm bg-[#0B1120] border border-slate-700 rounded-lg text-white"
                />
              </label>

              {/* Widgets Quick Management */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-slate-300">
                    Widgets ({draftConfig.widgets.length})
                  </span>
                  <button
                    type="button"
                    onClick={handleAddWidget}
                    className="inline-flex items-center gap-1 text-xs text-blue-400 hover:text-blue-300"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add Widget
                  </button>
                </div>
                <div className="space-y-2">
                  {draftConfig.widgets.map((w, idx) => (
                    <div
                      key={w.id}
                      className="grid grid-cols-1 md:grid-cols-12 gap-2 items-center bg-[#0B1120] p-2.5 rounded-lg border border-slate-800"
                    >
                      <input
                        type="text"
                        value={w.title}
                        onChange={(e) => {
                          const next = [...draftConfig.widgets];
                          next[idx] = { ...w, title: e.target.value };
                          setDraftConfig({ ...draftConfig, widgets: next });
                        }}
                        className="md:col-span-4 px-2.5 py-1.5 text-xs bg-slate-900 border border-slate-700 rounded text-white"
                        placeholder="Title"
                      />
                      <input
                        type="text"
                        value={w.value || w.body || ''}
                        onChange={(e) => {
                          const next = [...draftConfig.widgets];
                          next[idx] =
                            w.kind === 'notes'
                              ? { ...w, body: e.target.value }
                              : { ...w, value: e.target.value };
                          setDraftConfig({ ...draftConfig, widgets: next });
                        }}
                        className="md:col-span-5 px-2.5 py-1.5 text-xs bg-slate-900 border border-slate-700 rounded text-slate-200 font-mono"
                        placeholder="Value or body"
                      />
                      <select
                        value={w.kind}
                        onChange={(e) => {
                          const next = [...draftConfig.widgets];
                          next[idx] = { ...w, kind: e.target.value as StudioWidget['kind'] };
                          setDraftConfig({ ...draftConfig, widgets: next });
                        }}
                        className="md:col-span-2 px-2 py-1.5 text-xs bg-slate-900 border border-slate-700 rounded text-slate-200"
                      >
                        <option value="metric">Metric</option>
                        <option value="notes">Notes</option>
                        <option value="command_output">Command</option>
                        <option value="ontology_card">GAS Node</option>
                        <option value="automind_status">AutoMind</option>
                      </select>
                      <button
                        type="button"
                        onClick={() =>
                          setDraftConfig({
                            ...draftConfig,
                            widgets: draftConfig.widgets.filter((item) => item.id !== w.id),
                          })
                        }
                        className="md:col-span-1 justify-self-end p-1.5 text-slate-400 hover:text-red-400"
                        aria-label="Remove widget"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              {/* Actions Quick Management */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-slate-300">
                    Executable Actions ({draftConfig.actions.length})
                  </span>
                  <button
                    type="button"
                    onClick={handleAddAction}
                    className="inline-flex items-center gap-1 text-xs text-blue-400 hover:text-blue-300"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add Action
                  </button>
                </div>
                <div className="space-y-2">
                  {draftConfig.actions.map((a, idx) => (
                    <div
                      key={a.id}
                      className="grid grid-cols-1 md:grid-cols-12 gap-2 items-center bg-[#0B1120] p-2.5 rounded-lg border border-slate-800"
                    >
                      <input
                        type="text"
                        value={a.label}
                        onChange={(e) => {
                          const next = [...draftConfig.actions];
                          next[idx] = { ...a, label: e.target.value };
                          setDraftConfig({ ...draftConfig, actions: next });
                        }}
                        className="md:col-span-3 px-2.5 py-1.5 text-xs bg-slate-900 border border-slate-700 rounded text-white"
                        placeholder="Button label"
                      />
                      <select
                        value={a.type}
                        onChange={(e) => {
                          const next = [...draftConfig.actions];
                          next[idx] = { ...a, type: e.target.value as StudioAction['type'] };
                          setDraftConfig({ ...draftConfig, actions: next });
                        }}
                        className="md:col-span-2 px-2 py-1.5 text-xs bg-slate-900 border border-slate-700 rounded text-slate-200"
                      >
                        <option value="vm_command">VM Command</option>
                        <option value="mcp_tool">MCP Tool</option>
                        <option value="ai_prompt">AI Prompt</option>
                      </select>
                      <input
                        type="text"
                        value={a.payload}
                        onChange={(e) => {
                          const next = [...draftConfig.actions];
                          next[idx] = { ...a, payload: e.target.value };
                          setDraftConfig({ ...draftConfig, actions: next });
                        }}
                        className="md:col-span-6 px-2.5 py-1.5 text-xs bg-slate-900 border border-slate-700 rounded text-slate-200 font-mono"
                        placeholder="Command, JSON MCP payload, or AI prompt"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setDraftConfig({
                            ...draftConfig,
                            actions: draftConfig.actions.filter((item) => item.id !== a.id),
                          })
                        }
                        className="md:col-span-1 justify-self-end p-1.5 text-slate-400 hover:text-red-400"
                        aria-label="Remove action"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              {saveError && <p className="text-xs text-red-400 font-mono">{saveError}</p>}
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditorMode('none')}
                  className="px-4 py-2 text-xs font-medium text-slate-300 hover:text-white"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleSaveVisual}
                  style={{ backgroundColor: draftConfig.accentColor }}
                  className="px-4 py-2 text-xs font-semibold text-white rounded-lg hover:opacity-90 disabled:opacity-50"
                >
                  {saving ? 'Saving...' : 'Write /workspace/self_ui.json'}
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <textarea
                value={rawJson}
                onChange={(e) => setRawJson(e.target.value)}
                rows={16}
                spellCheck={false}
                className="w-full p-4 text-xs font-mono bg-[#0B1120] border border-slate-700 rounded-lg text-slate-100 focus:outline-none focus:border-blue-500"
              />
              {saveError && <p className="text-xs text-red-400 font-mono">{saveError}</p>}
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditorMode('none')}
                  className="px-4 py-2 text-xs font-medium text-slate-300 hover:text-white"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleSaveRawJson}
                  style={{ backgroundColor: accent }}
                  className="px-4 py-2 text-xs font-semibold text-white rounded-lg hover:opacity-90 disabled:opacity-50"
                >
                  {saving ? 'Saving...' : 'Apply JSON Live'}
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      {/* Executable Action Controls rendered from self_ui.json */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-200">Executable Studio Actions</h2>
          <span className="text-xs text-slate-400 font-mono tabular-nums">
            {config.actions.length} bound actions
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
          {config.actions.map((action) => {
            const isPrimary = action.variant === 'primary';
            const isRunning = runningActionId === action.id;
            return (
              <button
                key={action.id}
                type="button"
                disabled={Boolean(runningActionId)}
                onClick={() => handleActionClick(action)}
                style={isPrimary ? { borderColor: accent } : undefined}
                className="text-left p-4 bg-[#111827] hover:bg-[#162033] border border-slate-800 rounded-xl transition-colors flex flex-col justify-between gap-3 disabled:opacity-60"
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-white truncate">{action.label}</span>
                    <Play
                      className="w-3.5 h-3.5 shrink-0"
                      style={{ color: isPrimary ? accent : '#94a3b8' }}
                    />
                  </div>
                  <p className="text-xs text-slate-400 line-clamp-2 leading-relaxed">
                    {action.description}
                  </p>
                </div>
                <div className="flex items-center justify-between text-[11px] font-mono text-slate-500 pt-2 border-t border-slate-800/80">
                  <span>{action.type.replace('_', ' ')}</span>
                  <span>{isRunning ? 'Running...' : 'Run'}</span>
                </div>
              </button>
            );
          })}
        </div>

        {actionOutput && (
          <div className="bg-[#090E1A] border border-slate-800 rounded-xl p-4 space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-medium text-slate-300">
                <Terminal className="w-3.5 h-3.5 text-slate-400" />
                <span>Action Output · {actionOutput.label}</span>
              </div>
              <button
                type="button"
                onClick={() => setActionOutput(null)}
                className="text-xs text-slate-400 hover:text-white"
              >
                Dismiss
              </button>
            </div>
            <pre className="text-xs font-mono text-slate-200 whitespace-pre-wrap overflow-x-auto max-h-64">
              {actionOutput.output}
            </pre>
          </div>
        )}
      </section>

      {/* Dynamic Studio Widget Cards rendered from self_ui.json */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-200">Live Studio Widgets</h2>
          <span className="text-xs text-slate-400 font-mono tabular-nums">
            {config.widgets.length} cards · {config.layoutMode} layout
          </span>
        </div>

        <div className={`grid ${gridCols} gap-4`}>
          {config.widgets.map((widget) => {
            const dynamicValue =
              widget.kind === 'automind_status' && quota
                ? quota.automindCloned
                  ? 'Cloned in /workspace/AutoMind'
                  : 'Ready to clone'
                : widget.value;

            return (
              <div
                key={widget.id}
                className="bg-[#111827] border border-slate-800 rounded-xl p-5 flex flex-col justify-between gap-4"
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-400 font-mono">
                    <span>{widget.kind.replace('_', ' ')}</span>
                    {widget.gasAddress && <span className="truncate">{widget.gasAddress}</span>}
                  </div>
                  <h3 className="text-base font-semibold text-white">{widget.title}</h3>
                  {widget.description && (
                    <p className="text-xs text-slate-400 leading-relaxed">{widget.description}</p>
                  )}
                </div>

                {widget.body ? (
                  <pre className="text-xs font-mono text-slate-300 bg-[#0B1120] border border-slate-800/80 rounded-lg p-3 whitespace-pre-wrap overflow-x-auto">
                    {widget.body}
                  </pre>
                ) : (
                  <div className="flex items-baseline justify-between gap-3 pt-3 border-t border-slate-800/80">
                    <span
                      className="text-lg font-semibold font-mono tabular-nums truncate"
                      style={{ color: widget.kind === 'automind_status' && quota?.automindCloned ? '#10b981' : '#f8fafc' }}
                    >
                      {dynamicValue || 'Active'}
                    </span>
                    {widget.unit && (
                      <span className="text-xs text-slate-400 font-mono shrink-0">{widget.unit}</span>
                    )}
                  </div>
                )}

                {widget.command && (
                  <button
                    type="button"
                    onClick={() =>
                      handleActionClick({
                        id: `w-cmd-${widget.id}`,
                        label: widget.title,
                        description: '',
                        type: 'vm_command',
                        payload: widget.command || '',
                      })
                    }
                    className="self-start text-xs font-mono text-slate-400 hover:text-white transition-colors"
                  >
                    Run {widget.command} →
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Self-Serving Web Host (/workspace/www -> /serve/*) & Portable Workspace Bundle */}
      <section className="bg-[#111827] border border-slate-800 rounded-xl p-6 space-y-5">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Globe className="w-4 h-4 text-slate-400" />
              <h2 className="text-sm font-semibold text-white">
                Self-Serving Web Host & Portable Workspace
              </h2>
            </div>
            <p className="text-xs text-slate-400">
              Files inside /workspace/www are self-served directly over HTTP at /serve/*. Export or restore the entire workspace bundle anytime.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={async () => {
                setBundleNotice(null);
                await onExportBundle();
                setBundleNotice('Downloaded portable linuxvm-workspace-bundle.json.');
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-slate-900 hover:bg-slate-800 text-slate-200 border border-slate-700 rounded-lg whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export Bundle</span>
            </button>

            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                try {
                  const text = await file.text();
                  const msg = await onImportBundle(text);
                  setBundleNotice(msg);
                  setPreviewNonce((n) => n + 1);
                } catch (err) {
                  setBundleNotice(err instanceof Error ? err.message : 'Import failed.');
                } finally {
                  e.target.value = '';
                }
              }}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-slate-900 hover:bg-slate-800 text-slate-200 border border-slate-700 rounded-lg whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Import Bundle</span>
            </button>
          </div>
        </div>

        {bundleNotice && (
          <p className="text-xs font-mono text-emerald-300 bg-[#0B1120] border border-slate-800 rounded-lg px-3 py-2">
            {bundleNotice}
          </p>
        )}

        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
          {/* Hosted File List & New Page Form */}
          <div className="xl:col-span-5 space-y-3">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const clean = newPageName.trim().replace(/^\/+/, '');
                if (!clean || creatingPage) return;
                setCreatingPage(true);
                try {
                  const fname = clean.includes('.') ? clean : `${clean}.html`;
                  await onCreateServedPage(fname);
                  setPreviewPath(`/serve/${fname}`);
                  setPreviewNonce((n) => n + 1);
                  setNewPageName('');
                } finally {
                  setCreatingPage(false);
                }
              }}
              className="flex gap-2"
            >
              <input
                type="text"
                value={newPageName}
                onChange={(e) => setNewPageName(e.target.value)}
                placeholder="New page (e.g. dashboard.html)"
                className="flex-1 px-3 py-1.5 text-xs font-mono bg-[#0B1120] border border-slate-700 rounded-lg text-white placeholder:text-slate-500"
              />
              <button
                type="submit"
                disabled={creatingPage || !newPageName.trim()}
                style={{ backgroundColor: accent }}
                className="px-3 py-1.5 text-xs font-semibold text-white rounded-lg hover:opacity-90 disabled:opacity-50 whitespace-nowrap"
              >
                {creatingPage ? 'Creating...' : 'Create Page'}
              </button>
            </form>

            <div className="divide-y divide-slate-800/80 border border-slate-800 rounded-lg bg-[#0B1120]">
              {servedPages.length === 0 ? (
                <div className="p-4 text-xs text-slate-400">
                  No pages inside /workspace/www yet.
                </div>
              ) : (
                servedPages.map((page) => {
                  const active = previewPath === page.serveUrl;
                  return (
                    <div
                      key={page.path}
                      className={`p-3 flex items-center justify-between gap-2 ${
                        active ? 'bg-slate-800/60' : ''
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setPreviewPath(page.serveUrl);
                          setPreviewNonce((n) => n + 1);
                        }}
                        className="text-left min-w-0 flex-1"
                      >
                        <div className="text-xs font-mono text-slate-100 truncate">
                          {page.serveUrl}
                        </div>
                        <div className="text-[11px] font-mono text-slate-500 tabular-nums">
                          {page.path} · {page.size} B
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenFile(page.path)}
                        title={`Edit ${page.path}`}
                        className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-300 hover:text-white bg-slate-900 border border-slate-700 rounded shrink-0"
                      >
                        <FileCode2 className="w-3 h-3" />
                        <span>Edit</span>
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Live Sandboxed HTTP Preview */}
          <div className="xl:col-span-7 border border-slate-800 rounded-lg overflow-hidden bg-[#090E1A] flex flex-col">
            <div className="px-3 py-2 border-b border-slate-800 bg-[#0F172A] flex items-center justify-between gap-2">
              <span className="text-xs font-mono text-slate-300 truncate">
                {typeof window !== 'undefined' ? `${window.location.origin}${previewPath}` : previewPath}
              </span>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={async () => {
                    const full = `${window.location.origin}${previewPath}`;
                    try {
                      await navigator.clipboard.writeText(full);
                      setCopiedServeUrl(true);
                      setTimeout(() => setCopiedServeUrl(false), 1800);
                    } catch {
                      // ignore clipboard restriction
                    }
                  }}
                  className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-white"
                >
                  {copiedServeUrl ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedServeUrl ? 'Copied' : 'Copy URL'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewNonce((n) => n + 1)}
                  title="Reload preview"
                  className="p-1 text-slate-400 hover:text-white rounded"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
            <iframe
              key={`${previewPath}-${previewNonce}`}
              src={`${previewPath}?v=${previewNonce}`}
              sandbox="allow-scripts"
              title="LinuxVM Self-Served Web Preview"
              className="w-full h-72 bg-[#0B1120]"
            />
          </div>
        </div>
      </section>
    </div>
  );
};
