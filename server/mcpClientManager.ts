import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { readVmFile, writeVmFile, resolveVmPath } from './vmEngine.ts';

export type ExternalMcpMode = 'remote_http' | 'local_http' | 'local_stdio';

export interface ExternalMcpTool {
  name: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
}

export interface ExternalMcpServerRecord {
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
  tools: ExternalMcpTool[];
  updatedAt: string;
}

interface StoredServerConfig {
  id: string;
  name: string;
  mode: ExternalMcpMode;
  url?: string;
  command?: string;
  args?: string[];
  updatedAt: string;
}

const REGISTRY_VIRTUAL_PATH = '/etc/gas/mcp_servers.json';

// In-memory runtime cache (auth tokens kept strictly in memory, never written to disk)
const runtimeAuthTokens = new Map<string, string>();
const runtimeSessionIds = new Map<string, string>();
const runtimeStates = new Map<string, ExternalMcpServerRecord>();

function loadStoredConfigs(): StoredServerConfig[] {
  try {
    const file = readVmFile(REGISTRY_VIRTUAL_PATH);
    const parsed = JSON.parse(file.content);
    if (Array.isArray(parsed)) return parsed;
  } catch {
    // not created yet
  }
  return [];
}

function saveStoredConfigs(configs: StoredServerConfig[]): void {
  writeVmFile(REGISTRY_VIRTUAL_PATH, JSON.stringify(configs, null, 2), 'system');
}

function isPrivateOrMetadataIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    if (parts[0] === 10) return true;
    if (parts[0] === 127) return true;
    if (parts[0] === 0) return true;
    if (parts[0] === 169 && parts[1] === 254) return true; // cloud metadata
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    return false;
  }
  const lower = ip.toLowerCase();
  if (lower === '::1' || lower.startsWith('fe80:') || lower.startsWith('fc') || lower.startsWith('fd')) {
    return true;
  }
  return false;
}

async function validateMcpHttpUrl(rawUrl: string, mode: 'remote_http' | 'local_http'): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('Invalid MCP server URL.');
  }

  if (mode === 'local_http') {
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error('Local HTTP MCP URL must use http:// or https://.');
    }
    const host = parsed.hostname.toLowerCase();
    if (host !== 'localhost' && host !== '127.0.0.1' && host !== '::1') {
      throw new Error('Local HTTP mode only allows localhost or 127.0.0.1.');
    }
    return parsed;
  }

  // Remote HTTP mode: enforce https (or http only if public) and block private/metadata IPs (SSRF protection)
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Remote MCP URL must start with https:// or http://.');
  }
  const host = parsed.hostname.toLowerCase();
  if (host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === 'metadata.google.internal') {
    throw new Error('For localhost URLs, choose "Local HTTP" mode instead of Remote HTTP.');
  }
  if (net.isIP(host) && isPrivateOrMetadataIp(host)) {
    throw new Error('Blocked private or metadata IP address for Remote MCP.');
  }
  try {
    const resolved = await dns.lookup(host, { all: true });
    for (const entry of resolved) {
      if (isPrivateOrMetadataIp(entry.address)) {
        throw new Error('Remote MCP host resolves to a restricted internal/metadata address.');
      }
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes('restricted')) throw err;
    throw new Error(`Unable to resolve remote MCP host: ${host}`);
  }
  return parsed;
}

async function sendHttpJsonRpc(params: {
  serverId: string;
  url: string;
  mode: 'remote_http' | 'local_http';
  authToken?: string;
  method: string;
  rpcParams?: Record<string, unknown>;
  isNotification?: boolean;
}): Promise<Record<string, unknown> | null> {
  const validated = await validateMcpHttpUrl(params.url, params.mode);
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
  };
  if (params.authToken) {
    headers.Authorization = params.authToken.startsWith('Bearer ')
      ? params.authToken
      : `Bearer ${params.authToken}`;
  }
  const existingSid = runtimeSessionIds.get(params.serverId);
  if (existingSid) {
    headers['Mcp-Session-Id'] = existingSid;
  }

  const body: Record<string, unknown> = {
    jsonrpc: '2.0',
    method: params.method,
  };
  if (!params.isNotification) {
    body.id = crypto.randomUUID();
  }
  if (params.rpcParams !== undefined) {
    body.params = params.rpcParams;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const res = await fetch(validated.toString(), {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const sid = res.headers.get('mcp-session-id');
    if (sid) runtimeSessionIds.set(params.serverId, sid);

    if (res.status === 202 || params.isNotification) {
      return null;
    }

    const text = await res.text();
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}: ${text.slice(0, 220)}`);
    }

    const ct = res.headers.get('content-type') || '';
    if (ct.includes('text/event-stream')) {
      const lines = text.split(/\r?\n/);
      for (const line of lines) {
        if (line.startsWith('data:')) {
          const dataStr = line.slice(5).trim();
          if (dataStr) {
            return JSON.parse(dataStr) as Record<string, unknown>;
          }
        }
      }
      throw new Error('SSE response contained no JSON-RPC data event.');
    }

    return JSON.parse(text) as Record<string, unknown>;
  } finally {
    clearTimeout(timer);
  }
}

const ALLOWED_STDIO_BINARIES = new Set(['node', 'python3']);

function resolveLocalStdioCommand(command: string, args: string[]): { bin: string; resolvedArgs: string[]; cwd: string } {
  const bin = command.trim();
  if (!ALLOWED_STDIO_BINARIES.has(bin)) {
    throw new Error('Local stdio MCP servers inside LinuxVM must use "node" or "python3".');
  }
  if (!args.length) {
    throw new Error('Provide a script path inside /workspace (e.g., /workspace/mcp/local-demo-mcp.mjs).');
  }
  const scriptVirt = args[0].trim();
  if (!scriptVirt.startsWith('/workspace/')) {
    throw new Error('Local stdio MCP script must reside inside /workspace/.');
  }
  const { hostPath: hostScriptPath } = resolveVmPath(scriptVirt);
  const safeRest = args.slice(1).map((a) => String(a));
  return {
    bin,
    resolvedArgs: [hostScriptPath, ...safeRest],
    cwd: path.dirname(hostScriptPath),
  };
}

/**
 * Runs a real one-shot stdio JSON-RPC MCP session:
 * initialize -> notifications/initialized -> followUpMethod (tools/list or tools/call).
 */
async function runLocalStdioMcpSequence(params: {
  command: string;
  args: string[];
  followUpMethod: string;
  followUpParams?: Record<string, unknown>;
}): Promise<{ serverInfo?: { name?: string; version?: string }; followUpResult: unknown }> {
  const { bin, resolvedArgs, cwd } = resolveLocalStdioCommand(params.command, params.args);

  return await new Promise((resolve, reject) => {
    const child = spawn(bin, resolvedArgs, {
      cwd,
      stdio: ['pipe', 'pipe', 'pipe'],
      env: {
        PATH: process.env.PATH || '/usr/local/bin:/usr/bin:/bin',
        HOME: cwd,
        NODE_ENV: 'production',
      },
    });

    let stdoutBuf = '';
    let stderrBuf = '';
    let initDone = false;
    let serverInfo: { name?: string; version?: string } | undefined;
    let settled = false;

    const finish = (err: Error | null, value?: { serverInfo?: { name?: string; version?: string }; followUpResult: unknown }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      try {
        child.kill('SIGTERM');
      } catch {
        // ignore
      }
      if (err) reject(err);
      else resolve(value!);
    };

    const timeout = setTimeout(() => {
      finish(new Error(`Local stdio MCP timed out after 10s.${stderrBuf ? ` stderr: ${stderrBuf.slice(0, 200)}` : ''}`));
    }, 10_000);

    child.stderr.on('data', (chunk) => {
      stderrBuf += String(chunk);
    });

    child.on('error', (err) => {
      finish(new Error(`Failed to spawn local MCP process: ${err.message}`));
    });

    child.on('close', (code) => {
      if (!settled) {
        finish(new Error(`Local stdio MCP exited early (code ${code}). ${stderrBuf.slice(0, 240)}`));
      }
    });

    child.stdout.on('data', (chunk) => {
      stdoutBuf += String(chunk);
      const lines = stdoutBuf.split(/\r?\n/);
      stdoutBuf = lines.pop() || '';

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line) continue;
        let msg: { id?: number | string; result?: Record<string, unknown>; error?: { message?: string } };
        try {
          msg = JSON.parse(line);
        } catch {
          continue;
        }
        if (msg.error) {
          finish(new Error(msg.error.message || 'Local stdio MCP returned JSON-RPC error.'));
          return;
        }
        if (!initDone && msg.id === 1) {
          initDone = true;
          serverInfo = msg.result?.serverInfo as { name?: string; version?: string } | undefined;
          // Send initialized notification + follow-up request
          child.stdin.write(
            JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n'
          );
          child.stdin.write(
            JSON.stringify({
              jsonrpc: '2.0',
              id: 2,
              method: params.followUpMethod,
              params: params.followUpParams || {},
            }) + '\n'
          );
        } else if (initDone && msg.id === 2) {
          finish(null, { serverInfo, followUpResult: msg.result });
          return;
        }
      }
    });

    // Kick off MCP initialize handshake
    child.stdin.write(
      JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2025-03-26',
          capabilities: {},
          clientInfo: { name: 'linuxvm-mcp-client', version: '1.1.0' },
        },
      }) + '\n'
    );
  });
}

export function listExternalMcpServers(): ExternalMcpServerRecord[] {
  const stored = loadStoredConfigs();
  return stored.map((cfg) => {
    const cached = runtimeStates.get(cfg.id);
    if (cached) {
      return {
        ...cached,
        hasAuthToken: runtimeAuthTokens.has(cfg.id),
      };
    }
    return {
      ...cfg,
      hasAuthToken: runtimeAuthTokens.has(cfg.id),
      status: 'idle',
      tools: [],
    };
  });
}

export async function connectExternalMcpServer(input: {
  id?: string;
  name: string;
  mode: ExternalMcpMode;
  url?: string;
  command?: string;
  args?: string[];
  authToken?: string;
}): Promise<ExternalMcpServerRecord> {
  const id = input.id || crypto.randomUUID();
  const name = input.name.trim() || 'MCP Server';
  const mode = input.mode;

  if (input.authToken !== undefined) {
    if (input.authToken.trim()) {
      runtimeAuthTokens.set(id, input.authToken.trim());
    } else {
      runtimeAuthTokens.delete(id);
    }
  }
  const effectiveToken = runtimeAuthTokens.get(id);

  // Persist config (excluding authToken for security)
  const stored = loadStoredConfigs();
  const nextConfig: StoredServerConfig = {
    id,
    name,
    mode,
    url: input.url?.trim() || undefined,
    command: input.command?.trim() || undefined,
    args: input.args,
    updatedAt: new Date().toISOString(),
  };
  const idx = stored.findIndex((s) => s.id === id);
  if (idx >= 0) stored[idx] = nextConfig;
  else stored.unshift(nextConfig);
  saveStoredConfigs(stored);

  try {
    if (mode === 'local_stdio') {
      const { serverInfo, followUpResult } = await runLocalStdioMcpSequence({
        command: nextConfig.command || 'node',
        args: nextConfig.args || [],
        followUpMethod: 'tools/list',
      });
      const tools = Array.isArray((followUpResult as { tools?: ExternalMcpTool[] })?.tools)
        ? ((followUpResult as { tools: ExternalMcpTool[] }).tools)
        : [];
      const record: ExternalMcpServerRecord = {
        ...nextConfig,
        hasAuthToken: false,
        status: 'connected',
        serverInfo,
        tools,
      };
      runtimeStates.set(id, record);
      return record;
    }

    if (!nextConfig.url) {
      throw new Error('Server URL is required for HTTP MCP connections.');
    }

    // Streamable HTTP handshake: initialize -> notifications/initialized -> tools/list
    runtimeSessionIds.delete(id);
    const initResp = await sendHttpJsonRpc({
      serverId: id,
      url: nextConfig.url,
      mode,
      authToken: effectiveToken,
      method: 'initialize',
      rpcParams: {
        protocolVersion: '2025-03-26',
        capabilities: {},
        clientInfo: { name: 'linuxvm-mcp-client', version: '1.1.0' },
      },
    });
    if (initResp && initResp.error) {
      const errObj = initResp.error as { message?: string };
      throw new Error(errObj.message || 'MCP initialize failed.');
    }
    const initResult = (initResp?.result || {}) as { serverInfo?: { name?: string; version?: string } };

    // Send initialized notification (ignore errors if remote server doesn't require it)
    try {
      await sendHttpJsonRpc({
        serverId: id,
        url: nextConfig.url,
        mode,
        authToken: effectiveToken,
        method: 'notifications/initialized',
        isNotification: true,
      });
    } catch {
      // non-fatal for servers that skip notification handling
    }

    const listResp = await sendHttpJsonRpc({
      serverId: id,
      url: nextConfig.url,
      mode,
      authToken: effectiveToken,
      method: 'tools/list',
      rpcParams: {},
    });
    if (listResp && listResp.error) {
      const errObj = listResp.error as { message?: string };
      throw new Error(errObj.message || 'MCP tools/list failed.');
    }
    const listResult = (listResp?.result || {}) as { tools?: ExternalMcpTool[] };
    const record: ExternalMcpServerRecord = {
      ...nextConfig,
      hasAuthToken: Boolean(effectiveToken),
      status: 'connected',
      serverInfo: initResult.serverInfo,
      tools: Array.isArray(listResult.tools) ? listResult.tools : [],
    };
    runtimeStates.set(id, record);
    return record;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const failed: ExternalMcpServerRecord = {
      ...nextConfig,
      hasAuthToken: Boolean(effectiveToken),
      status: 'error',
      lastError: msg,
      tools: [],
    };
    runtimeStates.set(id, failed);
    return failed;
  }
}

export async function callExternalMcpTool(params: {
  serverId: string;
  toolName: string;
  arguments: Record<string, unknown>;
}): Promise<unknown> {
  const stored = loadStoredConfigs();
  const cfg = stored.find((s) => s.id === params.serverId);
  if (!cfg) throw new Error('MCP server not found.');

  if (cfg.mode === 'local_stdio') {
    const { followUpResult } = await runLocalStdioMcpSequence({
      command: cfg.command || 'node',
      args: cfg.args || [],
      followUpMethod: 'tools/call',
      followUpParams: {
        name: params.toolName,
        arguments: params.arguments || {},
      },
    });
    return followUpResult;
  }

  if (!cfg.url) throw new Error('MCP server URL missing.');
  const resp = await sendHttpJsonRpc({
    serverId: cfg.id,
    url: cfg.url,
    mode: cfg.mode,
    authToken: runtimeAuthTokens.get(cfg.id),
    method: 'tools/call',
    rpcParams: {
      name: params.toolName,
      arguments: params.arguments || {},
    },
  });
  if (resp && resp.error) {
    const errObj = resp.error as { message?: string };
    throw new Error(errObj.message || 'Remote MCP tool call failed.');
  }
  return resp?.result ?? resp;
}

export function deleteExternalMcpServer(serverId: string): void {
  const stored = loadStoredConfigs().filter((s) => s.id !== serverId);
  saveStoredConfigs(stored);
  runtimeAuthTokens.delete(serverId);
  runtimeSessionIds.delete(serverId);
  runtimeStates.delete(serverId);
}

/**
 * Scaffolds a real editable Local Stdio MCP server inside /workspace/mcp/local-demo-mcp.mjs
 * and connects it immediately so the user can inspect, customize, and run local MCP tools.
 */
export async function createStarterLocalMcpServer(): Promise<ExternalMcpServerRecord> {
  const scriptPath = '/workspace/mcp/local-demo-mcp.mjs';
  const scriptCode = `#!/usr/bin/env node
// Editable Local Stdio MCP Server running inside LinuxVM (/workspace/mcp/local-demo-mcp.mjs)
import os from 'node:os';
import readline from 'node:readline';

const TOOLS = [
  {
    name: 'local_ping',
    description: 'Return live local LinuxVM hostname, uptime, Node version, and timestamp.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'local_echo_transform',
    description: 'Transform text locally (uppercase, reverse, or word_count).',
    inputSchema: {
      type: 'object',
      properties: {
        text: { type: 'string', description: 'Input text to transform' },
        mode: { type: 'string', enum: ['uppercase', 'reverse', 'word_count'] },
      },
      required: ['text'],
    },
  },
];

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on('line', (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  let req;
  try { req = JSON.parse(trimmed); } catch { return; }
  if (req.id === undefined) return; // ignore notifications

  const send = (result) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: req.id, result }) + '\\n');
  const sendErr = (message) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: req.id, error: { code: -32000, message } }) + '\\n');

  if (req.method === 'initialize') {
    return send({
      protocolVersion: req.params?.protocolVersion || '2025-03-26',
      capabilities: { tools: {} },
      serverInfo: { name: 'workspace-local-mcp', version: '1.0.0' },
    });
  }
  if (req.method === 'tools/list') {
    return send({ tools: TOOLS });
  }
  if (req.method === 'tools/call') {
    const name = req.params?.name;
    const args = req.params?.arguments || {};
    if (name === 'local_ping') {
      const payload = {
        ok: true,
        hostname: os.hostname(),
        platform: process.platform,
        nodeVersion: process.version,
        timestamp: new Date().toISOString(),
      };
      return send({ content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }], structuredContent: payload });
    }
    if (name === 'local_echo_transform') {
      const text = String(args.text || '');
      const mode = String(args.mode || 'uppercase');
      const output =
        mode === 'reverse'
          ? text.split('').reverse().join('')
          : mode === 'word_count'
          ? String(text.trim() ? text.trim().split(/\\s+/).length : 0) + ' words'
          : text.toUpperCase();
      return send({ content: [{ type: 'text', text: output }], structuredContent: { mode, output } });
    }
    return sendErr('Unknown tool: ' + name);
  }
  return sendErr('Method not found: ' + req.method);
});
`;

  writeVmFile(scriptPath, scriptCode, 'system');
  return await connectExternalMcpServer({
    id: 'starter-local-stdio-mcp',
    name: 'Workspace Local Stdio MCP',
    mode: 'local_stdio',
    command: 'node',
    args: [scriptPath],
  });
}
