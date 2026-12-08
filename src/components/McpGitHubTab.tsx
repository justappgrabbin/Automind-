import React, { useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Eye,
  EyeOff,
  GitBranch,
  Play,
  RefreshCw,
  RotateCcw,
  Upload,
} from 'lucide-react';
import type { McpConfigPayload } from '../lib/api';
import type { GitHubSyncConfig } from '../types/linuxvm';

interface McpGitHubTabProps {
  mcpConfig: McpConfigPayload | null;
  onRotateMcpToken: () => Promise<void>;
  onInvokeMcpTool: (name: string, args: Record<string, unknown>) => Promise<unknown>;
  githubConfig: GitHubSyncConfig;
  githubToken: string;
  onChangeGitHubConfig: (patch: Partial<GitHubSyncConfig>) => void;
  onChangeGitHubToken: (token: string) => void;
  onCheckGitHub: () => Promise<void>;
  onPushGitHub: (commitMessage: string, includeGas: boolean) => Promise<string>;
  onPullGitHub: () => Promise<string>;
  accentColor: string;
}

export const McpGitHubTab: React.FC<McpGitHubTabProps> = ({
  mcpConfig,
  onRotateMcpToken,
  onInvokeMcpTool,
  githubConfig,
  githubToken,
  onChangeGitHubConfig,
  onChangeGitHubToken,
  onCheckGitHub,
  onPushGitHub,
  onPullGitHub,
  accentColor,
}) => {
  const [revealToken, setRevealToken] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [clientFormat, setClientFormat] = useState<'claude' | 'cursor' | 'curl'>('claude');

  const [selectedTool, setSelectedTool] = useState('vm_inspect');
  const [toolArgsJson, setToolArgsJson] = useState('{\n  "path": "/workspace"\n}');
  const [toolResult, setToolResult] = useState<string | null>(null);
  const [toolBusy, setToolBusy] = useState(false);

  const [commitMsg, setCommitMsg] = useState('LinuxVM live self-edit: update self_ui.json');
  const [includeGas, setIncludeGas] = useState(true);
  const [ghBusy, setGhBusy] = useState<'check' | 'push' | 'pull' | null>(null);
  const [ghNotice, setGhNotice] = useState<string | null>(null);

  const endpointUrl =
    mcpConfig?.endpointUrl ||
    `${typeof window !== 'undefined' ? window.location.origin : ''}/mcp`;
  const bearerToken = mcpConfig?.bearerToken || '';

  const copyText = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      // clipboard blocked in sandbox
    }
  };

  const buildClientConfigSnippet = () => {
    const shownToken = revealToken ? bearerToken : '<YOUR_LINUXVM_MCP_TOKEN>';
    if (clientFormat === 'claude') {
      return JSON.stringify(
        {
          mcpServers: {
            linuxvm: {
              url: endpointUrl,
              transport: 'streamable-http',
              headers: {
                Authorization: `Bearer ${shownToken}`,
              },
            },
          },
        },
        null,
        2
      );
    }
    if (clientFormat === 'cursor') {
      return JSON.stringify(
        {
          mcpServers: {
            linuxvm: {
              type: 'http',
              url: endpointUrl,
              headers: {
                Authorization: `Bearer ${shownToken}`,
              },
            },
          },
        },
        null,
        2
      );
    }
    return [
      `curl -X POST "${endpointUrl}" \\`,
      `  -H "Content-Type: application/json" \\`,
      `  -H "Authorization: Bearer ${shownToken}" \\`,
      `  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"vm_inspect","arguments":{"path":"/workspace"}}}'`,
    ].join('\n');
  };

  const handleRunTool = async () => {
    setToolBusy(true);
    setToolResult(null);
    try {
      const parsedArgs = toolArgsJson.trim() ? JSON.parse(toolArgsJson) : {};
      const res = await onInvokeMcpTool(selectedTool, parsedArgs);
      setToolResult(JSON.stringify(res, null, 2));
    } catch (err) {
      setToolResult(err instanceof Error ? err.message : String(err));
    } finally {
      setToolBusy(false);
    }
  };

  const handleGitHubAction = async (mode: 'check' | 'push' | 'pull') => {
    setGhBusy(mode);
    setGhNotice(null);
    try {
      if (mode === 'check') {
        await onCheckGitHub();
        setGhNotice('Checked remote branch commits and latest release.');
      } else if (mode === 'push') {
        const msg = await onPushGitHub(commitMsg, includeGas);
        setGhNotice(msg);
      } else {
        const msg = await onPullGitHub();
        setGhNotice(msg);
      }
    } catch (err) {
      setGhNotice(err instanceof Error ? err.message : 'GitHub operation failed.');
    } finally {
      setGhBusy(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Section 1: Built-in HTTP MCP Server (/mcp) */}
      <section className="bg-[#111827] border border-slate-800 rounded-xl p-6 space-y-5">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          <div className="space-y-1">
            <h1 className="text-lg font-semibold text-white">
              Inbound HTTP MCP Server (/mcp)
            </h1>
            <p className="text-xs text-slate-400">
              Connect Claude Desktop, Cursor, or external AI agents over Streamable HTTP JSON-RPC 2.0 with Bearer-token auth to inspect the VM, manage GAS ontologies, and live-edit /workspace/self_ui.json.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void onRotateMcpToken()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg border border-slate-700 whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Rotate Bearer Token</span>
          </button>
        </div>

        {/* Endpoint & Token Row */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="bg-[#0B1120] border border-slate-800 rounded-lg p-3.5 space-y-1.5">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>MCP HTTP Endpoint</span>
              <button
                type="button"
                onClick={() => void copyText('endpoint', endpointUrl)}
                className="inline-flex items-center gap-1 text-slate-300 hover:text-white"
              >
                {copiedId === 'endpoint' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedId === 'endpoint' ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
            <div className="font-mono text-xs text-slate-100 break-all">{endpointUrl}</div>
          </div>

          <div className="bg-[#0B1120] border border-slate-800 rounded-lg p-3.5 space-y-1.5">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Bearer Authentication Token</span>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setRevealToken((r) => !r)}
                  className="inline-flex items-center gap-1 text-slate-300 hover:text-white"
                >
                  {revealToken ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  <span>{revealToken ? 'Mask' : 'Reveal'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void copyText('token', bearerToken)}
                  className="inline-flex items-center gap-1 text-slate-300 hover:text-white"
                >
                  {copiedId === 'token' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedId === 'token' ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
            </div>
            <div className="font-mono text-xs text-slate-100 break-all">
              {revealToken ? bearerToken : 'lvm_mcp_••••••••••••••••••••••••••••••••••••••••'}
            </div>
          </div>
        </div>

        {/* Copyable mcp.json & Live Tool Tester */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 pt-2">
          <div className="xl:col-span-6 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1 p-1 bg-[#0B1120] border border-slate-800 rounded-lg">
                {(
                  [
                    { id: 'claude', label: 'Claude Desktop' },
                    { id: 'cursor', label: 'Cursor mcp.json' },
                    { id: 'curl', label: 'cURL Test' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setClientFormat(item.id)}
                    className={`px-2.5 py-1 text-xs rounded-md transition-colors ${
                      clientFormat === item.id
                        ? 'bg-slate-800 text-white font-medium'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() =>
                  void copyText(
                    'snippet',
                    buildClientConfigSnippet().replace('<YOUR_LINUXVM_MCP_TOKEN>', bearerToken)
                  )
                }
                className="inline-flex items-center gap-1.5 text-xs text-blue-400 hover:text-blue-300"
              >
                {copiedId === 'snippet' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedId === 'snippet' ? 'Copied with token' : 'Copy config'}</span>
              </button>
            </div>
            <pre className="p-4 text-xs font-mono bg-[#090E1A] border border-slate-800 rounded-lg text-slate-200 overflow-x-auto leading-relaxed">
              {buildClientConfigSnippet()}
            </pre>
          </div>

          {/* Interactive MCP Tool Invoker */}
          <div className="xl:col-span-6 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <select
                value={selectedTool}
                onChange={(e) => {
                  const next = e.target.value;
                  setSelectedTool(next);
                  if (next === 'vm_inspect') setToolArgsJson('{\n  "path": "/workspace"\n}');
                  else if (next === 'vm_exec') setToolArgsJson('{\n  "command": "ls -la /workspace"\n}');
                  else if (next === 'studio_edit_ui')
                    setToolArgsJson('{\n  "accentColor": "#10b981",\n  "title": "LinuxVM MCP Studio"\n}');
                  else if (next === 'gas_register_app')
                    setToolArgsJson(
                      '{\n  "name": "MCP Agent Node",\n  "domain": "agents",\n  "appSlug": "mcp-node",\n  "status": "mounted"\n}'
                    );
                  else setToolArgsJson('{}');
                }}
                className="flex-1 px-3 py-1.5 text-xs font-mono bg-[#0B1120] border border-slate-700 rounded-lg text-white"
              >
                {(mcpConfig?.tools || []).map((t) => (
                  <option key={t.name} value={t.name}>
                    {t.name} — {t.description.slice(0, 48)}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={toolBusy}
                onClick={handleRunTool}
                style={{ backgroundColor: accentColor }}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white rounded-lg hover:opacity-90 disabled:opacity-50 whitespace-nowrap"
              >
                <Play className="w-3.5 h-3.5" />
                <span>{toolBusy ? 'Invoking...' : 'Invoke Tool'}</span>
              </button>
            </div>

            <textarea
              value={toolArgsJson}
              onChange={(e) => setToolArgsJson(e.target.value)}
              rows={5}
              spellCheck={false}
              className="w-full p-3 text-xs font-mono bg-[#090E1A] border border-slate-800 rounded-lg text-slate-200 focus:outline-none focus:border-blue-500"
            />

            {toolResult && (
              <pre className="p-3 text-[11px] font-mono bg-[#090E1A] border border-slate-800 rounded-lg text-emerald-300 overflow-x-auto max-h-40">
                {toolResult}
              </pre>
            )}
          </div>
        </div>
      </section>

      {/* Section 2: GitHub Self-Edit & Update Loop */}
      <section className="bg-[#111827] border border-slate-800 rounded-xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <GitBranch className="w-4 h-4 text-slate-400" />
              <h2 className="text-base font-semibold text-white">GitHub Self-Edit & Update Loop</h2>
            </div>
            <p className="text-xs text-slate-400">
              Push live /workspace/self_ui.json edits to your GitHub repository, detect new commits or releases, and pull updated configurations with one click.
            </p>
          </div>
          {githubConfig.latestRemoteSha && (
            <div className="text-xs font-mono text-slate-400">
              HEAD {githubConfig.latestRemoteSha.slice(0, 7)}
              {githubConfig.latestReleaseTag ? ` · ${githubConfig.latestReleaseTag}` : ''}
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          <label className="space-y-1 block">
            <span className="text-xs text-slate-300">GitHub Repository (owner/repo)</span>
            <input
              type="text"
              value={githubConfig.repo}
              onChange={(e) => onChangeGitHubConfig({ repo: e.target.value })}
              placeholder="username/linuxvm-config"
              className="w-full px-3 py-2 text-xs font-mono bg-[#0B1120] border border-slate-700 rounded-lg text-white"
            />
          </label>
          <label className="space-y-1 block">
            <span className="text-xs text-slate-300">Branch</span>
            <input
              type="text"
              value={githubConfig.branch}
              onChange={(e) => onChangeGitHubConfig({ branch: e.target.value })}
              placeholder="main"
              className="w-full px-3 py-2 text-xs font-mono bg-[#0B1120] border border-slate-700 rounded-lg text-white"
            />
          </label>
          <label className="space-y-1 block">
            <span className="text-xs text-slate-300">Config Path in Repo</span>
            <input
              type="text"
              value={githubConfig.filePath}
              onChange={(e) => onChangeGitHubConfig({ filePath: e.target.value })}
              placeholder="self_ui.json"
              className="w-full px-3 py-2 text-xs font-mono bg-[#0B1120] border border-slate-700 rounded-lg text-white"
            />
          </label>
          <label className="space-y-1 block">
            <span className="text-xs text-slate-300">Personal Access Token (memory only)</span>
            <input
              type="password"
              value={githubToken}
              onChange={(e) => onChangeGitHubToken(e.target.value)}
              placeholder="ghp_... or github_pat_..."
              autoComplete="off"
              className="w-full px-3 py-2 text-xs font-mono bg-[#0B1120] border border-slate-700 rounded-lg text-white"
            />
          </label>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-end pt-2 border-t border-slate-800/80">
          <label className="lg:col-span-6 space-y-1 block">
            <span className="text-xs text-slate-300">Commit Message</span>
            <input
              type="text"
              value={commitMsg}
              onChange={(e) => setCommitMsg(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-[#0B1120] border border-slate-700 rounded-lg text-white"
            />
          </label>

          <label className="lg:col-span-2 flex items-center gap-2 text-xs text-slate-300 pb-2 cursor-pointer">
            <input
              type="checkbox"
              checked={includeGas}
              onChange={(e) => setIncludeGas(e.target.checked)}
              className="rounded border-slate-600 bg-slate-900"
            />
            <span>Include GAS JSON</span>
          </label>

          <div className="lg:col-span-4 flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              disabled={Boolean(ghBusy) || !githubConfig.repo.trim()}
              onClick={() => void handleGitHubAction('check')}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-100 rounded-lg border border-slate-700 disabled:opacity-50 whitespace-nowrap"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>{ghBusy === 'check' ? 'Checking...' : 'Check Updates'}</span>
            </button>
            <button
              type="button"
              disabled={Boolean(ghBusy) || !githubConfig.repo.trim()}
              onClick={() => void handleGitHubAction('pull')}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-100 rounded-lg border border-slate-700 disabled:opacity-50 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{ghBusy === 'pull' ? 'Pulling...' : 'Pull Latest'}</span>
            </button>
            <button
              type="button"
              disabled={Boolean(ghBusy) || !githubConfig.repo.trim() || !githubToken.trim()}
              style={{ backgroundColor: accentColor }}
              onClick={() => void handleGitHubAction('push')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white rounded-lg hover:opacity-90 disabled:opacity-50 whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>{ghBusy === 'push' ? 'Pushing...' : 'Push Live Edit'}</span>
            </button>
          </div>
        </div>

        {ghNotice && (
          <p className="text-xs font-mono text-slate-300 bg-[#0B1120] border border-slate-800 rounded-lg px-3.5 py-2.5">
            {ghNotice}
          </p>
        )}
      </section>
    </div>
  );
};
