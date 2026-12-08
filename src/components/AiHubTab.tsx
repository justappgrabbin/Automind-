import React, { useEffect, useState } from 'react';
import { CheckCircle2, FileCode2, Play, XCircle } from 'lucide-react';
import { AI_PROVIDER_PRESETS } from '../lib/api';
import type { CloudAutoMindRunItem } from '../lib/localAccount';
import type { AiProviderId, AutoMindRun } from '../types/linuxvm';

interface AiHubTabProps {
  provider: AiProviderId;
  model: string;
  userApiKey: string;
  localEndpoint: string;
  externalGoal?: string | null;
  onSelectProvider: (provider: AiProviderId, defaultModel: string) => void;
  onChangeModel: (model: string) => void;
  onChangeUserApiKey: (key: string) => void;
  onChangeLocalEndpoint: (url: string) => void;
  onRunAutoMind: (goal: string) => Promise<AutoMindRun>;
  onOpenArtifact: (path: string) => void;
  cloudHistory: CloudAutoMindRunItem[];
  accentColor: string;
}

const SAMPLE_GOALS = [
  'Inspect the LinuxVM workspace and /workspace/AutoMind (if cloned), benchmark Python math/statistics operations, and output a structured JSON diagnostic report.',
  'Generate a synthetic tabular dataset, run k-fold cross-validated linear regression using pure Python standard library, and verify RMSE convergence.',
  'Audit /etc/gas/state_space.json and /workspace/self_ui.json consistency and print a summary table of active nodes and widgets.',
];

export const AiHubTab: React.FC<AiHubTabProps> = ({
  provider,
  model,
  userApiKey,
  localEndpoint,
  externalGoal,
  onSelectProvider,
  onChangeModel,
  onChangeUserApiKey,
  onChangeLocalEndpoint,
  onRunAutoMind,
  onOpenArtifact,
  cloudHistory,
  accentColor,
}) => {
  const [goal, setGoal] = useState(SAMPLE_GOALS[0]);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [latestRun, setLatestRun] = useState<AutoMindRun | null>(null);

  useEffect(() => {
    if (externalGoal && externalGoal.trim()) {
      setGoal(externalGoal);
    }
  }, [externalGoal]);

  const activePreset = AI_PROVIDER_PRESETS.find((p) => p.id === provider) || AI_PROVIDER_PRESETS[0];

  const handleRun = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!goal.trim() || running) return;
    setRunning(true);
    setError(null);
    try {
      const result = await onRunAutoMind(goal.trim());
      setLatestRun(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'AutoMind workflow failed.');
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Outbound BYO AI Model Selector */}
      <section className="bg-[#111827] border border-slate-800 rounded-xl p-6 space-y-5">
        <div className="space-y-1">
          <h1 className="text-lg font-semibold text-white">Bring Your Own AI — Outbound Model Selector</h1>
          <p className="text-xs text-slate-400">
            Select an outbound provider for live Studio UI edits and 3-stage AutoMind runs. Gemini runs server-side automatically.
          </p>
        </div>

        {/* 1-Tap Provider Presets */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
          {AI_PROVIDER_PRESETS.map((preset) => {
            const selected = preset.id === provider;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => onSelectProvider(preset.id, preset.defaultModel)}
                style={selected ? { borderColor: accentColor } : undefined}
                className={`px-3 py-2.5 rounded-lg border text-left transition-colors ${
                  selected
                    ? 'bg-slate-800 text-white'
                    : 'bg-[#0B1120] border-slate-800 text-slate-300 hover:border-slate-700 hover:text-white'
                }`}
              >
                <div className="text-xs font-semibold truncate">{preset.label}</div>
                <div className="text-[11px] font-mono text-slate-400 truncate mt-0.5">
                  {preset.transport === 'server_gemini'
                    ? 'Managed'
                    : preset.transport === 'browser_local'
                      ? 'Localhost'
                      : 'BYO Key'}
                </div>
              </button>
            );
          })}
        </div>

        {/* Model Configuration Row */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-slate-800/80">
          <label className="space-y-1.5 block">
            <span className="text-xs font-medium text-slate-300">Model Identifier</span>
            <div className="flex gap-2">
              <select
                value={activePreset.models.includes(model) ? model : '__custom__'}
                onChange={(e) => {
                  if (e.target.value !== '__custom__') onChangeModel(e.target.value);
                }}
                className="px-3 py-2 text-xs font-mono bg-[#0B1120] border border-slate-700 rounded-lg text-slate-100"
              >
                {activePreset.models.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
                <option value="__custom__">Custom...</option>
              </select>
              <input
                type="text"
                value={model}
                onChange={(e) => onChangeModel(e.target.value)}
                className="flex-1 px-3 py-2 text-xs font-mono bg-[#0B1120] border border-slate-700 rounded-lg text-slate-100"
                placeholder="Model name"
              />
            </div>
          </label>

          {activePreset.requiresUserApiKey ? (
            <label className="space-y-1.5 block">
              <span className="text-xs font-medium text-slate-300">
                {activePreset.label} API Key (session memory only)
              </span>
              <input
                type="password"
                value={userApiKey}
                onChange={(e) => onChangeUserApiKey(e.target.value)}
                placeholder={`Enter your ${activePreset.label} key...`}
                className="w-full px-3 py-2 text-xs font-mono bg-[#0B1120] border border-slate-700 rounded-lg text-slate-100 placeholder:text-slate-500"
                autoComplete="off"
              />
            </label>
          ) : activePreset.transport === 'browser_local' ? (
            <label className="space-y-1.5 block">
              <span className="text-xs font-medium text-slate-300">
                Local OpenAI-Compatible Endpoint (Browser Direct)
              </span>
              <input
                type="text"
                value={localEndpoint || activePreset.endpointHint}
                onChange={(e) => onChangeLocalEndpoint(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono bg-[#0B1120] border border-slate-700 rounded-lg text-slate-100"
              />
            </label>
          ) : (
            <div className="space-y-1.5">
              <span className="text-xs font-medium text-slate-300 block">Connection</span>
              <div className="px-3 py-2 text-xs font-mono bg-[#0B1120] border border-slate-800 rounded-lg text-slate-300">
                Server-side @google/genai · Ready ({activePreset.endpointHint})
              </div>
            </div>
          )}
        </div>
      </section>

      {/* 3-Stage AutoMind Agent Workflow */}
      <section className="bg-[#111827] border border-slate-800 rounded-xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-white">3-Stage AutoMind Agent Workflow</h2>
            <p className="text-xs text-slate-400">
              Domain knowledge retrieval → agentic tree-search Python synthesis in /workspace/automind_runs → live execution & self-adaptive verification inside LinuxVM.
            </p>
          </div>
          <span className="text-xs font-mono text-slate-400 shrink-0">
            gas://ai/automind@v1
          </span>
        </div>

        <form onSubmit={handleRun} className="space-y-3">
          <textarea
            value={goal}
            onChange={(e) => setGoal(e.target.value)}
            rows={3}
            placeholder="Describe an engineering, data science, or Linux workspace task for AutoMind..."
            className="w-full p-3.5 text-sm bg-[#0B1120] border border-slate-700 focus:border-blue-500 rounded-lg text-slate-100 placeholder:text-slate-500 focus:outline-none"
          />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              {SAMPLE_GOALS.map((sample, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => setGoal(sample)}
                  className="px-2.5 py-1 text-xs text-slate-300 bg-slate-900 hover:bg-slate-800 border border-slate-700/80 rounded-md transition-colors"
                >
                  Preset {idx + 1}
                </button>
              ))}
            </div>
            <button
              type="submit"
              disabled={running || !goal.trim()}
              style={{ backgroundColor: accentColor }}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white rounded-lg hover:opacity-90 disabled:opacity-50 whitespace-nowrap"
            >
              <Play className="w-3.5 h-3.5" />
              <span>{running ? 'Running 3-Stage Pipeline...' : 'Run AutoMind Workflow'}</span>
            </button>
          </div>
          {error && <p className="text-xs text-red-400 font-mono">{error}</p>}
        </form>

        {/* 3-Stage Output Visualization */}
        {latestRun && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 pt-2">
            {latestRun.stages.map((stage) => (
              <div
                key={stage.stage}
                className="bg-[#0B1120] border border-slate-800 rounded-xl p-4 flex flex-col justify-between gap-3"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs font-mono text-slate-400">
                    <span>Stage 0{stage.stage}</span>
                    <span className="inline-flex items-center gap-1">
                      {stage.status === 'completed' ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                      ) : (
                        <XCircle className="w-3.5 h-3.5 text-red-400" />
                      )}
                      <span className="tabular-nums">
                        {stage.durationMs ? `${stage.durationMs}ms` : stage.status}
                      </span>
                    </span>
                  </div>
                  <h3 className="text-sm font-semibold text-white">{stage.name}</h3>
                  <p className="text-xs text-slate-300 leading-relaxed">{stage.summary}</p>
                </div>

                <pre className="text-[11px] font-mono text-slate-400 bg-[#070B14] border border-slate-800/80 rounded-lg p-3 whitespace-pre-wrap overflow-x-auto max-h-52">
                  {stage.details}
                </pre>

                {stage.artifactPath && (
                  <button
                    type="button"
                    onClick={() => onOpenArtifact(stage.artifactPath!)}
                    className="inline-flex items-center gap-1.5 text-xs font-mono text-blue-400 hover:text-blue-300 self-start"
                  >
                    <FileCode2 className="w-3.5 h-3.5" />
                    <span>Open {stage.artifactPath}</span>
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Cloud AutoMind Run History */}
      {cloudHistory.length > 0 && (
        <section className="bg-[#111827] border border-slate-800 rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-white">Persisted AutoMind Run History</h2>
            <span className="text-xs font-mono text-slate-400 tabular-nums">
              {cloudHistory.length} runs synced
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400 font-medium">
                  <th className="py-2 pr-4">Goal</th>
                  <th className="py-2 pr-4">Model</th>
                  <th className="py-2 pr-4">Artifact</th>
                  <th className="py-2 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {cloudHistory.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-800/40">
                    <td className="py-2.5 pr-4 text-slate-200 max-w-md truncate">{item.goal}</td>
                    <td className="py-2.5 pr-4 font-mono text-slate-400 whitespace-nowrap">
                      {item.provider} / {item.model}
                    </td>
                    <td className="py-2.5 pr-4 font-mono">
                      <button
                        type="button"
                        onClick={() => onOpenArtifact(item.artifactPath)}
                        className="text-blue-400 hover:text-blue-300 truncate max-w-[200px] block"
                      >
                        {item.artifactPath}
                      </button>
                    </td>
                    <td className="py-2.5 text-right font-mono">
                      <span
                        className={
                          item.status === 'completed' ? 'text-emerald-400' : 'text-red-400'
                        }
                      >
                        {item.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
};
