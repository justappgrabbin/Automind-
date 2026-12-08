import React, { useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileCode2,
  GitBranch,
  Globe,
  Laptop,
  Loader2,
  Play,
  Plug,
  Plus,
  RefreshCw,
  RotateCcw,
  Server,
  Terminal,
  Trash2,
  Upload,
  XCircle,
} from 'lucide-react';
import {
  callExternalMcpToolApi,
  connectExternalMcpServerApi,
  createStarterLocalMcpApi,
  deleteExternalMcpServerApi,
  downloadMcpStdioBridgeApi,
  listExternalMcpServersApi,
  runMcpSelfTestApi,
  writeMcpStdioToWorkspaceApi,
  type ExternalMcpMode,
  type ExternalMcpServer,
  type McpConfigPayload,
  type McpSelfTestResult,
} from '../lib/api';
import type { GitHubSyncConfig } from '../types/linuxvm';

interface McpGitHubTabProps {
  mcpConfig: McpConfigPayload | null;
  onRotateMcpToken: () => Promise<void>;
  onInvokeMcpTool: (name: string, args: Record<string, unknown>) => Promise<unknown>;
  onWorkspaceChanged?: () => Promise<void>;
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
  onWorkspaceChanged,
  githubConfig,
  githubToken,
  onChangeGitHubConfig,
  onChangeGitHubToken,
  onCheckGitHub,
  onPushGitHub,
  onPullGitHub,
  accentColor,
}) => {
  // Inbound Server State (Remote vs Local)
  const [serverScope, setServerScope] = useState<'remote' | 'local'>('remote');
  const [revealToken, setRevealToken] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [clientFormat, setClientFormat] = useState<'claude' | 'cursor' | 'vscode' | 'stdio' | 'curl'>('claude');
  const [stdioNotice, setStdioNotice] = useState<string | null>(null);

  // Live Self-Test State
  const [selfTestBusy, setSelfTestBusy] = useState(false);
  const [selfTestResult, setSelfTestResult] = useState<McpSelfTestResult | null>(null);

  // Built-in Tool Tester State
  const [selectedTool, setSelectedTool] = useState('vm_inspect');
  const [toolArgsJson, setToolArgsJson] = useState('{\n  "path": "/workspace"\n}');
  const [toolResult, setToolResult] = useState<string | null>(null);
  const [toolBusy, setToolBusy] = useState(false);

  // Outbound External MCP Hub State (Connect to Remote & Local MCP servers)
  const [externalServers, setExternalServers] = useState<ExternalMcpServer[]>([]);
  const [loadingExternal, setLoadingExternal] = useState(false);
  const [newServerMode, setNewServerMode] = useState<ExternalMcpMode>('remote_http');
  const [newServerName, setNewServerName] = useState('');
  const [newServerUrl, setNewServerUrl] = useState('');
  const [newServerToken, setNewServerToken] = useState('');
  const [newServerCommand, setNewServerCommand] = useState<'node' | 'python3'>('node');
  const [newServerScript, setNewServerScript] = useState('/workspace/mcp/local-demo-mcp.mjs');
  const [connectingExternal, setConnectingExternal] = useState(false);
  const [externalError, setExternalError] = useState<string | null>(null);

  // External Server Tool Runner
  const [activeExtServerId, setActiveExtServerId] = useState<string | null>(null);
  const [activeExtTool, setActiveExtTool] = useState<string>('');
  const [activeExtArgs, setActiveExtArgs] = useState<string>('{}');
  const [extCallBusy, setExtCallBusy] = useState(false);
  const [extCallResult, setExtCallResult] = useState<string | null>(null);

  // GitHub Sync State
  const [commitMsg, setCommitMsg] = useState('LinuxVM live self-edit: update self_ui.json');
  const [includeGas, setIncludeGas] = useState(true);
  const [ghBusy, setGhBusy] = useState<'check' | 'push' | 'pull' | null>(null);
  const [ghNotice, setGhNotice] = useState<string | null>(null);

  const remoteHttpUrl =
    mcpConfig?.endpointUrl ||
    `${typeof window !== 'undefined' ? window.location.origin : ''}/mcp`;
  const remoteSseUrl =
    mcpConfig?.sseEndpointUrl ||
    `${typeof window !== 'undefined' ? window.location.origin : ''}/mcp/sse`;
  const localHttpUrl = mcpConfig?.localEndpointUrl || 'http://localhost:3000/mcp';
  const localSseUrl = mcpConfig?.localSseEndpointUrl || 'http://localhost:3000/mcp/sse';

  const activeHttpUrl = serverScope === 'remote' ? remoteHttpUrl : localHttpUrl;
  const activeSseUrl = serverScope === 'remote' ? remoteSseUrl : localSseUrl;
  const bearerToken = mcpConfig?.bearerToken || '';

  const refreshExternalServers = async () => {
    setLoadingExternal(true);
    try {
      const res = await listExternalMcpServersApi();
      setExternalServers(res.servers);
    } catch {
      // ignore initial load error if unauthenticated
    } finally {
      setLoadingExternal(false);
    }
  };

  useEffect(() => {
    void refreshExternalServers();
  }, []);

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
      // Claude Desktop spawns stdio processes; mcp-remote bridges remote or local HTTP MCP cleanly
      return JSON.stringify(
        {
          mcpServers: {
            linuxvm: {
              command: 'npx',
              args: [
                '-y',
                'mcp-remote',
                activeHttpUrl,
                '--header',
                `Authorization: Bearer ${shownToken}`,
              ],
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
              url: activeHttpUrl,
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
    if (clientFormat === 'vscode') {
      return JSON.stringify(
        {
          servers: {
            linuxvm: {
              type: 'http',
              url: activeHttpUrl,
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
    if (clientFormat === 'stdio') {
      return JSON.stringify(
        {
          mcpServers: {
            linuxvm: {
              command: 'node',
              args: ['/path/to/linuxvm-mcp-stdio.mjs'],
              env: {
                LINUXVM_MCP_URL: activeHttpUrl,
                LINUXVM_MCP_TOKEN: shownToken,
              },
            },
          },
        },
        null,
        2
      );
    }
    return [
      `# 1. Initialize Streamable HTTP MCP session`,
      `curl -i -X POST "${activeHttpUrl}" \\`,
      `  -H "Content-Type: application/json" \\`,
      `  -H "Accept: application/json, text/event-stream" \\`,
      `  -H "Authorization: Bearer ${shownToken}" \\`,
      `  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-03-26","capabilities":{},"clientInfo":{"name":"curl","version":"1.0"}}}'`,
      ``,
      `# 2. List all LinuxVM MCP tools`,
      `curl -X POST "${activeHttpUrl}" \\`,
      `  -H "Content-Type: application/json" \\`,
      `  -H "Authorization: Bearer ${shownToken}" \\`,
      `  -d '{"jsonrpc":"2.0","id":2,"method":"tools/list","params":{}}'`,
    ].join('\n');
  };

  const handleRunSelfTest = async () => {
    setSelfTestBusy(true);
    setSelfTestResult(null);
    try {
      const result = await runMcpSelfTestApi();
      setSelfTestResult(result);
    } catch (err) {
      setSelfTestResult({
        ok: false,
        error: err instanceof Error ? err.message : String(err),
        steps: [],
      });
    } finally {
      setSelfTestBusy(false);
    }
  };

  const handleDownloadStdioBridge = async () => {
    setStdioNotice(null);
    try {
      const script = await downloadMcpStdioBridgeApi(serverScope);
      const blob = new Blob([script], { type: 'text/javascript;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'linuxvm-mcp-stdio.mjs';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setStdioNotice(
        `Downloaded linuxvm-mcp-stdio.mjs configured for ${serverScope === 'remote' ? 'Remote HTTPS' : 'Local localhost:3000'}.`
      );
    } catch (err) {
      setStdioNotice(err instanceof Error ? err.message : 'Download failed.');
    }
  };

  const handleWriteStdioToWorkspace = async () => {
    setStdioNotice(null);
    try {
      const res = await writeMcpStdioToWorkspaceApi(serverScope);
      setStdioNotice(`Saved local stdio bridge inside VM at ${res.path}.`);
      if (onWorkspaceChanged) await onWorkspaceChanged();
    } catch (err) {
      setStdioNotice(err instanceof Error ? err.message : 'Failed to write bridge script.');
    }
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

  const handleConnectExternal = async (e: React.FormEvent) => {
    e.preventDefault();
    setExternalError(null);
    setConnectingExternal(true);
    try {
      const name =
        newServerName.trim() ||
        (newServerMode === 'local_stdio'
          ? 'Local Stdio MCP'
          : newServerMode === 'local_http'
          ? 'Local HTTP MCP'
          : 'Remote HTTP MCP');

      const res = await connectExternalMcpServerApi({
        name,
        mode: newServerMode,
        url: newServerMode === 'local_stdio' ? undefined : newServerUrl.trim(),
        command: newServerMode === 'local_stdio' ? newServerCommand : undefined,
        args: newServerMode === 'local_stdio' ? [newServerScript.trim()] : undefined,
        authToken: newServerToken.trim() || undefined,
      });
      setExternalServers(res.servers);
      if (res.server.status === 'connected') {
        setActiveExtServerId(res.server.id);
        setActiveExtTool(res.server.tools[0]?.name || '');
        setActiveExtArgs('{}');
        setExtCallResult(null);
        setNewServerName('');
        setNewServerToken('');
      } else if (res.server.lastError) {
        setExternalError(res.server.lastError);
      }
    } catch (err) {
      setExternalError(err instanceof Error ? err.message : String(err));
    } finally {
      setConnectingExternal(false);
    }
  };

  const handleCreateStarterLocal = async () => {
    setExternalError(null);
    setConnectingExternal(true);
    try {
      const res = await createStarterLocalMcpApi();
      setExternalServers(res.servers);
      setActiveExtServerId(res.server.id);
      setActiveExtTool(res.server.tools[0]?.name || 'local_ping');
      setActiveExtArgs('{}');
      setExtCallResult(null);
      if (onWorkspaceChanged) await onWorkspaceChanged();
    } catch (err) {
      setExternalError(err instanceof Error ? err.message : String(err));
    } finally {
      setConnectingExternal(false);
    }
  };

  const handleConnectSelfLoopback = async () => {
    setExternalError(null);
    setConnectingExternal(true);
    try {
      const res = await connectExternalMcpServerApi({
        id: 'self-local-http-mcp',
        name: 'This LinuxVM (Local Loopback)',
        mode: 'local_http',
        url: localHttpUrl,
        authToken: bearerToken,
      });
      setExternalServers(res.servers);
      setActiveExtServerId(res.server.id);
      setActiveExtTool(res.server.tools[0]?.name || 'vm_inspect');
      setActiveExtArgs('{\n  "path": "/workspace"\n}');
      setExtCallResult(null);
    } catch (err) {
      setExternalError(err instanceof Error ? err.message : String(err));
    } finally {
      setConnectingExternal(false);
    }
  };

  const handleCallExternalTool = async () => {
    if (!activeExtServerId || !activeExtTool) return;
    setExtCallBusy(true);
    setExtCallResult(null);
    try {
      const parsed = activeExtArgs.trim() ? JSON.parse(activeExtArgs) : {};
      const res = await callExternalMcpToolApi(activeExtServerId, activeExtTool, parsed);
      setExtCallResult(JSON.stringify(res.result, null, 2));
    } catch (err) {
      setExtCallResult(err instanceof Error ? err.message : String(err));
    } finally {
      setExtCallBusy(false);
    }
  };

  const handleDeleteExternal = async (id: string) => {
    try {
      const res = await deleteExternalMcpServerApi(id);
      setExternalServers(res.servers);
      if (activeExtServerId === id) {
        setActiveExtServerId(null);
        setExtCallResult(null);
      }
    } catch {
      // ignore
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

  const activeExtServer = externalServers.find((s) => s.id === activeExtServerId) || null;

  return (
    <div className="space-y-6">
      {/* ===================================================================== */}
      {/* SECTION 1: THIS APP AS A LOCAL & REMOTE MCP SERVER                    */}
      {/* ===================================================================== */}
      <section className="bg-[#111827] border border-slate-800 rounded-xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Server className="w-4 h-4 text-emerald-400" />
              <h1 className="text-lg font-semibold text-white">
                LinuxVM MCP Server (Remote HTTPS & Local Stdio/HTTP)
              </h1>
            </div>
            <p className="text-xs text-slate-400 max-w-3xl">
              Your built-in MCP server is live right now over Streamable HTTP (<span className="font-mono text-slate-200">/mcp</span>) and Legacy SSE (<span className="font-mono text-slate-200">/mcp/sse</span>), with a persistent Bearer token and downloadable local <span className="font-mono text-slate-200">stdio</span> bridge for Claude Desktop, Cursor, VS Code, or local agents.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={selfTestBusy}
              onClick={() => void handleRunSelfTest()}
              style={{ backgroundColor: accentColor }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white rounded-lg hover:opacity-90 disabled:opacity-50 whitespace-nowrap"
            >
              {selfTestBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
              <span>{selfTestBusy ? 'Testing...' : 'Run Live MCP Self-Test'}</span>
            </button>
            <button
              type="button"
              onClick={() => void onRotateMcpToken()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg border border-slate-700 whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Rotate Token</span>
            </button>
          </div>
        </div>

        {/* Live Self-Test Diagnostics */}
        {selfTestResult && (
          <div
            className={`p-3.5 rounded-lg border text-xs space-y-2 ${
              selfTestResult.ok
                ? 'bg-emerald-950/30 border-emerald-500/40 text-emerald-200'
                : 'bg-rose-950/30 border-rose-500/40 text-rose-200'
            }`}
          >
            <div className="flex items-center justify-between font-medium">
              <span className="inline-flex items-center gap-1.5">
                {selfTestResult.ok ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                ) : (
                  <XCircle className="w-4 h-4 text-rose-400" />
                )}
                <span>
                  {selfTestResult.ok
                    ? `All MCP Streamable HTTP protocol checks passed (${selfTestResult.totalMs} ms)`
                    : `Self-test failed: ${selfTestResult.error || 'See steps below'}`}
                </span>
              </span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-1.5">
              {selfTestResult.steps.map((s) => (
                <div
                  key={s.step}
                  className="flex items-center justify-between gap-2 bg-[#0B1120]/80 border border-slate-800 rounded px-2.5 py-1.5 font-mono text-[11px]"
                >
                  <span className="truncate text-slate-200">
                    {s.ok ? '✓' : '✗'} {s.step}
                  </span>
                  <span className="text-slate-400 shrink-0">
                    {s.detail} ({s.ms}ms)
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Remote vs Local Mode Switcher */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
          <div className="flex items-center gap-1 p-1 bg-[#0B1120] border border-slate-800 rounded-lg w-fit">
            <button
              type="button"
              onClick={() => setServerScope('remote')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-md transition-colors ${
                serverScope === 'remote'
                  ? 'bg-slate-800 text-white font-medium'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Globe className="w-3.5 h-3.5" />
              <span>Remote Cloud URL</span>
            </button>
            <button
              type="button"
              onClick={() => setServerScope('local')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-md transition-colors ${
                serverScope === 'local'
                  ? 'bg-slate-800 text-white font-medium'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Laptop className="w-3.5 h-3.5" />
              <span>Local (localhost:3000 & Stdio)</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleDownloadStdioBridge()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-100 rounded-lg border border-slate-700"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download Local Stdio Bridge (.mjs)</span>
            </button>
            <button
              type="button"
              onClick={() => void handleWriteStdioToWorkspace()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-slate-900 hover:bg-slate-800 text-slate-300 rounded-lg border border-slate-700"
            >
              <FileCode2 className="w-3.5 h-3.5" />
              <span>Save to /workspace/mcp/</span>
            </button>
          </div>
        </div>

        {stdioNotice && (
          <p className="text-xs font-mono text-emerald-300 bg-[#0B1120] border border-emerald-500/30 rounded-lg px-3.5 py-2">
            {stdioNotice}
          </p>
        )}

        {/* Endpoint & Token Cards */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-3.5">
          <div className="bg-[#0B1120] border border-slate-800 rounded-lg p-3.5 space-y-1.5">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Streamable HTTP Endpoint</span>
              <button
                type="button"
                onClick={() => void copyText('http-endpoint', activeHttpUrl)}
                className="inline-flex items-center gap-1 text-slate-300 hover:text-white"
              >
                {copiedId === 'http-endpoint' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedId === 'http-endpoint' ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
            <div className="font-mono text-xs text-slate-100 break-all">{activeHttpUrl}</div>
          </div>

          <div className="bg-[#0B1120] border border-slate-800 rounded-lg p-3.5 space-y-1.5">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Legacy SSE Endpoint</span>
              <button
                type="button"
                onClick={() => void copyText('sse-endpoint', `${activeSseUrl}?token=${bearerToken}`)}
                className="inline-flex items-center gap-1 text-slate-300 hover:text-white"
              >
                {copiedId === 'sse-endpoint' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedId === 'sse-endpoint' ? 'Copied w/ token' : 'Copy'}</span>
              </button>
            </div>
            <div className="font-mono text-xs text-slate-100 break-all">{activeSseUrl}</div>
          </div>

          <div className="bg-[#0B1120] border border-slate-800 rounded-lg p-3.5 space-y-1.5">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Persistent Bearer Token</span>
              <div className="flex items-center gap-2.5">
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
              {revealToken ? bearerToken : 'lvm_mcp_••••••••••••••••••••••••••••••••'}
            </div>
          </div>
        </div>

        {/* Client Config Snippets + Built-in Tool Tester */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 pt-1">
          <div className="xl:col-span-6 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1 p-1 bg-[#0B1120] border border-slate-800 rounded-lg">
                {(
                  [
                    { id: 'claude', label: 'Claude Desktop' },
                    { id: 'cursor', label: 'Cursor' },
                    { id: 'vscode', label: 'VS Code' },
                    { id: 'stdio', label: 'Local Stdio' },
                    { id: 'curl', label: 'cURL' },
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
                    buildClientConfigSnippet().replaceAll('<YOUR_LINUXVM_MCP_TOKEN>', bearerToken)
                  )
                }
                className="inline-flex items-center gap-1.5 text-xs text-blue-400 hover:text-blue-300"
              >
                {copiedId === 'snippet' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedId === 'snippet' ? 'Copied with token' : 'Copy with token'}</span>
              </button>
            </div>
            <pre className="p-4 text-xs font-mono bg-[#090E1A] border border-slate-800 rounded-lg text-slate-200 overflow-x-auto leading-relaxed">
              {buildClientConfigSnippet()}
            </pre>
            <p className="text-[11px] text-slate-400 leading-relaxed">
              {clientFormat === 'claude' &&
                'Paste into claude_desktop_config.json (macOS: ~/Library/Application Support/Claude/claude_desktop_config.json). Uses mcp-remote so Claude Desktop connects seamlessly to HTTP MCP.'}
              {clientFormat === 'cursor' &&
                'Paste into ~/.cursor/mcp.json or .cursor/mcp.json in your project to give Cursor live tools inside LinuxVM.'}
              {clientFormat === 'vscode' &&
                'Paste into .vscode/mcp.json for GitHub Copilot Agent Mode in VS Code.'}
              {clientFormat === 'stdio' &&
                'Download linuxvm-mcp-stdio.mjs above, point args to where you saved it, and run locally with zero npm dependencies (Node 18+).'}
              {clientFormat === 'curl' &&
                'Run directly from any terminal to test the Streamable HTTP MCP endpoint over HTTPS or localhost.'}
            </p>
          </div>

          {/* Interactive Built-in MCP Tool Invoker */}
          <div className="xl:col-span-6 space-y-3">
            <div className="text-xs font-medium text-slate-300">
              Test Built-in LinuxVM MCP Tools ({mcpConfig?.tools.length || 0} tools)
            </div>
            <div className="flex items-center justify-between gap-2">
              <select
                value={selectedTool}
                onChange={(e) => {
                  const next = e.target.value;
                  setSelectedTool(next);
                  if (next === 'vm_inspect') setToolArgsJson('{\n  "path": "/workspace"\n}');
                  else if (next === 'vm_exec') setToolArgsJson('{\n  "command": "ls -la /workspace"\n}');
                  else if (next === 'vm_read_file') setToolArgsJson('{\n  "path": "/workspace/self_ui.json"\n}');
                  else if (next === 'studio_edit_ui')
                    setToolArgsJson('{\n  "accentColor": "#10b981",\n  "title": "LinuxVM MCP Studio"\n}');
                  else if (next === 'gas_register_app')
                    setToolArgsJson(
                      '{\n  "name": "MCP Agent Node",\n  "domain": "agents",\n  "appSlug": "mcp-node",\n  "status": "mounted"\n}'
                    );
                  else if (next === 'vm_browse')
                    setToolArgsJson('{\n  "url": "/serve/index.html"\n}');
                  else if (next === 'os_self_build_app')
                    setToolArgsJson('{\n  "name": "Quick Counter",\n  "prompt": "Build a clean mobile tap counter"\n}');
                  else setToolArgsJson('{}');
                }}
                className="flex-1 min-w-0 px-3 py-2 text-xs font-mono bg-[#0B1120] border border-slate-700 rounded-lg text-white"
              >
                {(mcpConfig?.tools || []).map((t) => (
                  <option key={t.name} value={t.name}>
                    {t.name} — {t.description.slice(0, 44)}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={toolBusy}
                onClick={handleRunTool}
                style={{ backgroundColor: accentColor }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white rounded-lg hover:opacity-90 disabled:opacity-50 whitespace-nowrap"
              >
                <Play className="w-3.5 h-3.5" />
                <span>{toolBusy ? 'Invoking...' : 'Invoke'}</span>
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
              <pre className="p-3 text-[11px] font-mono bg-[#090E1A] border border-slate-800 rounded-lg text-emerald-300 overflow-x-auto max-h-48">
                {toolResult}
              </pre>
            )}
          </div>
        </div>
      </section>

      {/* ===================================================================== */}
      {/* SECTION 2: CONNECT EXTERNAL LOCAL & REMOTE MCP SERVERS (CLIENT HUB)   */}
      {/* ===================================================================== */}
      <section className="bg-[#111827] border border-slate-800 rounded-xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Plug className="w-4 h-4 text-blue-400" />
              <h2 className="text-base font-semibold text-white">
                Connect Local & Remote MCP Servers (Client Hub)
              </h2>
            </div>
            <p className="text-xs text-slate-400">
              Connect LinuxVM as an MCP client to any remote HTTPS MCP server, local HTTP MCP server on localhost, or local <span className="font-mono text-slate-200">stdio</span> MCP script running inside <span className="font-mono text-slate-200">/workspace</span>.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={connectingExternal}
              onClick={() => void handleCreateStarterLocal()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 border border-emerald-500/40 rounded-lg whitespace-nowrap"
            >
              <Terminal className="w-3.5 h-3.5" />
              <span>Create & Connect Local Stdio MCP</span>
            </button>
            <button
              type="button"
              disabled={connectingExternal}
              onClick={() => void handleConnectSelfLoopback()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-lg whitespace-nowrap"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Connect Self Loopback</span>
            </button>
          </div>
        </div>

        {/* Add External Server Form */}
        <form onSubmit={handleConnectExternal} className="bg-[#0B1120] border border-slate-800 rounded-xl p-4 space-y-4">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'remote_http', label: 'Remote HTTPS MCP', icon: Globe },
                { id: 'local_http', label: 'Local HTTP (localhost)', icon: Laptop },
                { id: 'local_stdio', label: 'Local Stdio (/workspace)', icon: Terminal },
              ] as const
            ).map((opt) => {
              const Icon = opt.icon;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setNewServerMode(opt.id);
                    if (opt.id === 'local_http' && !newServerUrl) {
                      setNewServerUrl('http://localhost:3000/mcp');
                    } else if (opt.id === 'remote_http' && newServerUrl.startsWith('http://localhost')) {
                      setNewServerUrl('');
                    }
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg border transition-colors ${
                    newServerMode === opt.id
                      ? 'bg-slate-800 text-white border-slate-600 font-medium'
                      : 'bg-slate-950/60 text-slate-400 border-slate-800 hover:text-slate-200'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
            <label className="md:col-span-3 space-y-1 block">
              <span className="text-xs text-slate-300">Server Name</span>
              <input
                type="text"
                value={newServerName}
                onChange={(e) => setNewServerName(e.target.value)}
                placeholder={newServerMode === 'local_stdio' ? 'My Local MCP' : 'Remote Agent MCP'}
                className="w-full px-3 py-2 text-xs bg-[#090E1A] border border-slate-700 rounded-lg text-white"
              />
            </label>

            {newServerMode === 'local_stdio' ? (
              <>
                <label className="md:col-span-2 space-y-1 block">
                  <span className="text-xs text-slate-300">Runtime</span>
                  <select
                    value={newServerCommand}
                    onChange={(e) => setNewServerCommand(e.target.value as 'node' | 'python3')}
                    className="w-full px-3 py-2 text-xs font-mono bg-[#090E1A] border border-slate-700 rounded-lg text-white"
                  >
                    <option value="node">node</option>
                    <option value="python3">python3</option>
                  </select>
                </label>
                <label className="md:col-span-5 space-y-1 block">
                  <span className="text-xs text-slate-300">Script Path in /workspace</span>
                  <input
                    type="text"
                    value={newServerScript}
                    onChange={(e) => setNewServerScript(e.target.value)}
                    placeholder="/workspace/mcp/local-demo-mcp.mjs"
                    className="w-full px-3 py-2 text-xs font-mono bg-[#090E1A] border border-slate-700 rounded-lg text-white"
                  />
                </label>
              </>
            ) : (
              <>
                <label className="md:col-span-4 space-y-1 block">
                  <span className="text-xs text-slate-300">
                    {newServerMode === 'remote_http' ? 'Remote MCP URL (https://...)' : 'Local MCP URL (http://localhost:...)'}
                  </span>
                  <input
                    type="text"
                    value={newServerUrl}
                    onChange={(e) => setNewServerUrl(e.target.value)}
                    placeholder={
                      newServerMode === 'remote_http'
                        ? 'https://your-mcp-server.example.com/mcp'
                        : 'http://localhost:3000/mcp'
                    }
                    className="w-full px-3 py-2 text-xs font-mono bg-[#090E1A] border border-slate-700 rounded-lg text-white"
                  />
                </label>
                <label className="md:col-span-3 space-y-1 block">
                  <span className="text-xs text-slate-300">Bearer Token (optional, memory only)</span>
                  <input
                    type="password"
                    value={newServerToken}
                    onChange={(e) => setNewServerToken(e.target.value)}
                    placeholder="Bearer token"
                    autoComplete="off"
                    className="w-full px-3 py-2 text-xs font-mono bg-[#090E1A] border border-slate-700 rounded-lg text-white"
                  />
                </label>
              </>
            )}

            <div className="md:col-span-2">
              <button
                type="submit"
                disabled={connectingExternal}
                style={{ backgroundColor: accentColor }}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white rounded-lg hover:opacity-90 disabled:opacity-50"
              >
                {connectingExternal ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                <span>Connect</span>
              </button>
            </div>
          </div>

          {externalError && (
            <p className="text-xs font-mono text-rose-300 bg-rose-950/30 border border-rose-500/30 rounded-lg px-3 py-2">
              {externalError}
            </p>
          )}
        </form>

        {/* Connected External Servers List + Live Tool Runner */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-5 space-y-2">
            {loadingExternal && externalServers.length === 0 ? (
              <div className="text-xs text-slate-400 p-4 border border-slate-800 rounded-lg">
                Loading MCP connections...
              </div>
            ) : externalServers.length === 0 ? (
              <div className="text-xs text-slate-400 p-4 border border-dashed border-slate-800 rounded-lg space-y-1.5">
                <p className="text-slate-300 font-medium">No external MCP servers connected yet.</p>
                <p>
                  Click <span className="text-emerald-300">Create & Connect Local Stdio MCP</span> above to launch a real editable local MCP server inside <span className="font-mono">/workspace/mcp/</span>, or add any remote HTTPS MCP URL.
                </p>
              </div>
            ) : (
              externalServers.map((srv) => {
                const selected = activeExtServerId === srv.id;
                return (
                  <div
                    key={srv.id}
                    onClick={() => {
                      setActiveExtServerId(srv.id);
                      setActiveExtTool(srv.tools[0]?.name || '');
                      setActiveExtArgs('{}');
                      setExtCallResult(null);
                    }}
                    className={`cursor-pointer p-3 rounded-lg border transition-colors ${
                      selected
                        ? 'bg-slate-800/80 border-blue-500/60'
                        : 'bg-[#0B1120] border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span
                            className={`w-2 h-2 rounded-full shrink-0 ${
                              srv.status === 'connected'
                                ? 'bg-emerald-400'
                                : srv.status === 'error'
                                ? 'bg-rose-400'
                                : 'bg-slate-500'
                            }`}
                          />
                          <span className="text-xs font-semibold text-white truncate">{srv.name}</span>
                        </div>
                        <div className="mt-1 font-mono text-[11px] text-slate-400 truncate">
                          {srv.mode === 'local_stdio'
                            ? `${srv.command} ${(srv.args || []).join(' ')}`
                            : srv.url}
                        </div>
                        <div className="mt-1 text-[11px] text-slate-400">
                          {srv.mode === 'local_stdio'
                            ? 'Local Stdio'
                            : srv.mode === 'local_http'
                            ? 'Local HTTP'
                            : 'Remote HTTPS'}{' '}
                          · {srv.tools.length} tool{srv.tools.length === 1 ? '' : 's'}
                        </div>
                        {srv.lastError && (
                          <p className="mt-1 text-[11px] text-rose-300 break-words">{srv.lastError}</p>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={(ev) => {
                          ev.stopPropagation();
                          void handleDeleteExternal(srv.id);
                        }}
                        title="Remove server"
                        className="p-1.5 text-slate-400 hover:text-rose-400 rounded-md hover:bg-slate-900"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <div className="lg:col-span-7 bg-[#0B1120] border border-slate-800 rounded-lg p-4 space-y-3">
            {activeExtServer ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold text-white">{activeExtServer.name}</div>
                    <div className="text-[11px] text-slate-400 font-mono">
                      {activeExtServer.serverInfo?.name
                        ? `${activeExtServer.serverInfo.name} v${activeExtServer.serverInfo.version || '1.0'}`
                        : activeExtServer.mode}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={extCallBusy || !activeExtTool}
                    onClick={() => void handleCallExternalTool()}
                    style={{ backgroundColor: accentColor }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white rounded-lg hover:opacity-90 disabled:opacity-50"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>{extCallBusy ? 'Calling...' : 'Call External Tool'}</span>
                  </button>
                </div>

                {activeExtServer.tools.length > 0 ? (
                  <>
                    <select
                      value={activeExtTool}
                      onChange={(e) => setActiveExtTool(e.target.value)}
                      className="w-full px-3 py-2 text-xs font-mono bg-[#090E1A] border border-slate-700 rounded-lg text-white"
                    >
                      {activeExtServer.tools.map((t) => (
                        <option key={t.name} value={t.name}>
                          {t.name}
                          {t.description ? ` — ${t.description.slice(0, 56)}` : ''}
                        </option>
                      ))}
                    </select>
                    <textarea
                      value={activeExtArgs}
                      onChange={(e) => setActiveExtArgs(e.target.value)}
                      rows={4}
                      spellCheck={false}
                      placeholder='{"text": "hello world", "mode": "uppercase"}'
                      className="w-full p-3 text-xs font-mono bg-[#090E1A] border border-slate-800 rounded-lg text-slate-200 focus:outline-none focus:border-blue-500"
                    />
                  </>
                ) : (
                  <p className="text-xs text-slate-400">
                    This server reported 0 tools or is not currently connected. Re-connect with valid credentials to refresh its tool list.
                  </p>
                )}

                {extCallResult && (
                  <pre className="p-3 text-[11px] font-mono bg-[#090E1A] border border-slate-800 rounded-lg text-emerald-300 overflow-x-auto max-h-52">
                    {extCallResult}
                  </pre>
                )}
              </>
            ) : (
              <div className="h-full min-h-[140px] flex items-center justify-center text-xs text-slate-500 text-center px-4">
                Select a connected Local or Remote MCP server on the left to inspect and run its tools.
              </div>
            )}
          </div>
        </div>
      </section>

      {/* ===================================================================== */}
      {/* SECTION 3: GITHUB SELF-EDIT & UPDATE LOOP                             */}
      {/* ===================================================================== */}
      <section className="bg-[#111827] border border-slate-800 rounded-xl p-5 sm:p-6 space-y-5">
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
