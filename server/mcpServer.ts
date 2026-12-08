import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { McpLogEntry } from '../src/types/linuxvm.ts';
import { navigateBrowserUrl } from './browserEngine.ts';
import { listInstalledOsApps, selfBuildOsApp } from './osAppsEngine.ts';
import {
  executeVmCommand,
  getVmQuota,
  listVmTree,
  readGasRegistry,
  readGasStateSpace,
  readSelfUiConfig,
  readVmFile,
  saveSelfUiConfig,
  upsertGasAppInVm,
  writeVmFile,
} from './vmEngine.ts';

const TOKEN_STORE_DIR = path.resolve(process.cwd(), '.linuxvm_state');
const TOKEN_STORE_FILE = path.join(TOKEN_STORE_DIR, 'mcp_token.secret');

function loadOrCreateMcpToken(): string {
  if (process.env.LINUXVM_MCP_TOKEN && process.env.LINUXVM_MCP_TOKEN.trim().length >= 16) {
    return process.env.LINUXVM_MCP_TOKEN.trim();
  }
  try {
    if (fs.existsSync(TOKEN_STORE_FILE)) {
      const saved = fs.readFileSync(TOKEN_STORE_FILE, 'utf8').trim();
      if (saved.length >= 16) return saved;
    }
  } catch {
    // ignore read failure and generate fresh token
  }
  const fresh = `lvm_mcp_${crypto.randomBytes(24).toString('hex')}`;
  try {
    fs.mkdirSync(TOKEN_STORE_DIR, { recursive: true });
    fs.writeFileSync(TOKEN_STORE_FILE, fresh, { encoding: 'utf8', mode: 0o600 });
  } catch {
    // ignore persist failure on read-only fs
  }
  return fresh;
}

// Persistent Bearer token (env override -> local secret file -> generated)
let activeMcpToken: string = loadOrCreateMcpToken();

const mcpLogs: McpLogEntry[] = [];
const activeSessions = new Set<string>();

function recordMcpLog(entry: Omit<McpLogEntry, 'id' | 'timestamp'>): void {
  mcpLogs.unshift({
    id: crypto.randomUUID(),
    timestamp: new Date().toISOString(),
    ...entry,
  });
  if (mcpLogs.length > 60) mcpLogs.pop();
}

export function getActiveMcpToken(): string {
  return activeMcpToken;
}

export function rotateMcpToken(): string {
  activeMcpToken = `lvm_mcp_${crypto.randomBytes(24).toString('hex')}`;
  try {
    fs.mkdirSync(TOKEN_STORE_DIR, { recursive: true });
    fs.writeFileSync(TOKEN_STORE_FILE, activeMcpToken, { encoding: 'utf8', mode: 0o600 });
  } catch {
    // ignore
  }
  recordMcpLog({
    method: 'system/rotate_token',
    status: 'ok',
    summary: 'MCP Bearer token rotated & saved.',
  });
  return activeMcpToken;
}

export function getMcpLogs(): McpLogEntry[] {
  return mcpLogs;
}

export function createMcpSession(): string {
  const id = crypto.randomUUID();
  activeSessions.add(id);
  return id;
}

export function deleteMcpSession(sessionId: string | undefined): boolean {
  if (!sessionId) return false;
  return activeSessions.delete(sessionId);
}

export function verifyMcpAuth(
  authHeader: string | undefined,
  queryToken?: string
): boolean {
  let provided = '';
  if (authHeader && authHeader.startsWith('Bearer ')) {
    provided = authHeader.slice('Bearer '.length).trim();
  } else if (queryToken && typeof queryToken === 'string') {
    provided = queryToken.trim();
  }
  if (!provided) return false;
  const expectedBuf = Buffer.from(activeMcpToken, 'utf8');
  const providedBuf = Buffer.from(provided, 'utf8');
  if (expectedBuf.length !== providedBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, providedBuf);
}

// Backwards-compatible alias
export function verifyMcpBearerToken(authHeader: string | undefined): boolean {
  return verifyMcpAuth(authHeader);
}

export const MCP_TOOLS = [
  {
    name: 'vm_inspect',
    description: 'Inspect LinuxVM kernel, disk quota meter, workspace files, and mounted GAS apps.',
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Virtual directory path to inspect (default: /workspace)' },
      },
    },
  },
  {
    name: 'vm_exec',
    description: 'Execute a confined Linux command inside the LinuxVM workspace (supports git, python3, node, ls, cat, etc.).',
    inputSchema: {
      type: 'object',
      properties: {
        command: { type: 'string', description: 'Command string to execute inside LinuxVM' },
        cwd: { type: 'string', description: 'Working directory (default: /workspace)' },
      },
      required: ['command'],
    },
  },
  {
    name: 'vm_read_file',
    description: 'Read a file from the LinuxVM editable filesystem (e.g., /workspace/self_ui.json or /etc/gas/state_space.json).',
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Virtual file path' },
      },
      required: ['path'],
    },
  },
  {
    name: 'vm_write_file',
    description: 'Write content to a file inside /workspace or /etc/gas while respecting the 256 MiB quota.',
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Virtual file path' },
        content: { type: 'string', description: 'File contents' },
      },
      required: ['path', 'content'],
    },
  },
  {
    name: 'studio_get_ui',
    description: 'Read the live Studio UI schema from /workspace/self_ui.json.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'studio_edit_ui',
    description:
      'Live-edit /workspace/self_ui.json to change the Studio title, accentColor, add widgets, or add executable action buttons.',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        subtitle: { type: 'string' },
        accentColor: { type: 'string', description: 'Hex color like #10b981' },
        layoutMode: { type: 'string', enum: ['grid', 'split', 'compact'] },
        addWidget: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            title: { type: 'string' },
            description: { type: 'string' },
            kind: { type: 'string' },
            value: { type: 'string' },
            unit: { type: 'string' },
            command: { type: 'string' },
            body: { type: 'string' },
          },
        },
        addAction: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            label: { type: 'string' },
            description: { type: 'string' },
            type: { type: 'string', enum: ['vm_command', 'mcp_tool', 'ai_prompt'] },
            payload: { type: 'string' },
            variant: { type: 'string', enum: ['primary', 'secondary', 'danger'] },
          },
        },
        replaceConfig: { type: 'object', description: 'Optional complete SelfUiConfig replacement' },
      },
    },
  },
  {
    name: 'gas_list_registry',
    description: 'List all apps registered in the Generative Address System (GAS) and their /mnt/gas mount paths.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'gas_register_app',
    description:
      'Assign an ontological address (gas://<domain>/<appSlug>@v1), write /mnt/gas/<domain>/<appSlug>/ontology.json, and update /etc/gas/registry.json.',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string' },
        domain: { type: 'string' },
        appSlug: { type: 'string' },
        description: { type: 'string' },
        routeEndpoint: { type: 'string' },
        repoUrl: { type: 'string' },
        capabilities: { type: 'array', items: { type: 'string' } },
        status: { type: 'string', enum: ['registered', 'mounted', 'routed', 'suspended'] },
      },
      required: ['name', 'domain'],
    },
  },
  {
    name: 'vm_serve_page',
    description:
      'Publish or update a live self-served web page or JSON file inside /workspace/www/<filename>, immediately reachable at /serve/<filename>.',
    inputSchema: {
      type: 'object',
      properties: {
        filename: { type: 'string', description: 'Filename relative to /workspace/www (e.g. index.html or status.json)' },
        content: { type: 'string', description: 'HTML, CSS, JS, or JSON content to serve' },
      },
      required: ['filename', 'content'],
    },
  },
  {
    name: 'vm_browse',
    description:
      'Browse a public http/https webpage or internal LinuxVM route (/serve/..., /gas/...) and return title, status, extracted readable text, and links.',
    inputSchema: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'Target URL (e.g. https://github.com/zjunlp/AutoMind or /serve/index.html)' },
      },
      required: ['url'],
    },
  },
  {
    name: 'os_list_apps',
    description: 'List all installed LinuxVM OS apps, games, Paper-to-Code demos, and GitHub apps mounted on the Home Screen.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'os_self_build_app',
    description: 'Self-build a complete mobile-first HTML5 app or game from a prompt, serve it at /serve/apps/<slug>/index.html, and mount it on the OS Home Screen.',
    inputSchema: {
      type: 'object',
      properties: {
        prompt: { type: 'string', description: 'Description of the app or game to build' },
        name: { type: 'string', description: 'Optional display name for the Home Screen tile' },
      },
      required: ['prompt'],
    },
  },
];

export async function invokeMcpTool(
  toolName: string,
  args: Record<string, unknown> = {}
): Promise<unknown> {
  switch (toolName) {
    case 'vm_inspect': {
      const target = typeof args.path === 'string' ? args.path : '/workspace';
      return {
        quota: getVmQuota(),
        files: listVmTree(target, 2),
        gasStateSpace: readGasStateSpace(),
      };
    }
    case 'vm_exec': {
      const command = typeof args.command === 'string' ? args.command : '';
      const cwd = typeof args.cwd === 'string' ? args.cwd : '/workspace';
      if (!command.trim()) throw new Error('vm_exec requires a non-empty command string.');
      return await executeVmCommand(command, cwd);
    }
    case 'vm_read_file': {
      const target = typeof args.path === 'string' ? args.path : '';
      if (!target) throw new Error('vm_read_file requires path.');
      return readVmFile(target);
    }
    case 'vm_write_file': {
      const target = typeof args.path === 'string' ? args.path : '';
      const content = typeof args.content === 'string' ? args.content : '';
      if (!target) throw new Error('vm_write_file requires path.');
      return writeVmFile(target, content, 'mcp');
    }
    case 'studio_get_ui': {
      return readSelfUiConfig();
    }
    case 'studio_edit_ui': {
      const current = readSelfUiConfig();
      if (args.replaceConfig && typeof args.replaceConfig === 'object') {
        return saveSelfUiConfig(args.replaceConfig, 'mcp');
      }
      const next = {
        ...current,
        title: typeof args.title === 'string' ? args.title : current.title,
        subtitle: typeof args.subtitle === 'string' ? args.subtitle : current.subtitle,
        accentColor: typeof args.accentColor === 'string' ? args.accentColor : current.accentColor,
        layoutMode:
          args.layoutMode === 'grid' || args.layoutMode === 'split' || args.layoutMode === 'compact'
            ? args.layoutMode
            : current.layoutMode,
        widgets: [...current.widgets],
        actions: [...current.actions],
      };
      if (args.addWidget && typeof args.addWidget === 'object') {
        next.widgets.push(args.addWidget as typeof current.widgets[number]);
      }
      if (args.addAction && typeof args.addAction === 'object') {
        next.actions.push(args.addAction as typeof current.actions[number]);
      }
      return saveSelfUiConfig(next, 'mcp');
    }
    case 'gas_list_registry': {
      return {
        apps: readGasRegistry(),
        stateSpace: readGasStateSpace(),
      };
    }
    case 'gas_register_app': {
      const name = typeof args.name === 'string' ? args.name : '';
      const domain = typeof args.domain === 'string' ? args.domain : '';
      if (!name || !domain) throw new Error('gas_register_app requires name and domain.');
      return upsertGasAppInVm({
        name,
        domain,
        appSlug: typeof args.appSlug === 'string' ? args.appSlug : undefined,
        description: typeof args.description === 'string' ? args.description : '',
        routeEndpoint: typeof args.routeEndpoint === 'string' ? args.routeEndpoint : undefined,
        repoUrl: typeof args.repoUrl === 'string' ? args.repoUrl : '',
        capabilities: Array.isArray(args.capabilities) ? args.capabilities.map(String) : ['mcp-registered'],
        status:
          args.status === 'registered' ||
          args.status === 'mounted' ||
          args.status === 'routed' ||
          args.status === 'suspended'
            ? args.status
            : 'mounted',
        ownerId: 'mcp-agent',
      });
    }
    case 'vm_serve_page': {
      const filename = typeof args.filename === 'string' ? args.filename.replace(/^\/+/, '').trim() : '';
      const content = typeof args.content === 'string' ? args.content : '';
      if (!filename || filename.includes('..')) {
        throw new Error('vm_serve_page requires a safe filename relative to /workspace/www.');
      }
      const written = writeVmFile(`/workspace/www/${filename}`, content, 'mcp');
      return {
        ...written,
        serveUrl: `/serve/${filename}`,
      };
    }
    case 'vm_browse': {
      const targetUrl = typeof args.url === 'string' ? args.url : '';
      if (!targetUrl.trim()) throw new Error('vm_browse requires a url.');
      const page = await navigateBrowserUrl(targetUrl);
      return {
        finalUrl: page.finalUrl,
        status: page.status,
        title: page.title,
        description: page.description,
        readerText: page.readerText.slice(0, 6000),
        links: page.links.slice(0, 25),
      };
    }
    case 'os_list_apps': {
      return { apps: listInstalledOsApps() };
    }
    case 'os_self_build_app': {
      const prompt = typeof args.prompt === 'string' ? args.prompt : '';
      const name = typeof args.name === 'string' ? args.name : undefined;
      if (!prompt.trim()) throw new Error('os_self_build_app requires a prompt.');
      return await selfBuildOsApp({
        prompt,
        name,
        provider: 'gemini',
        model: 'gemini-4-hydrogen',
      });
    }
    default:
      throw new Error(`Unknown MCP tool: ${toolName}`);
  }
}

export interface McpRpcHandleResult {
  isNotification: boolean;
  isInitialize?: boolean;
  payload: Record<string, unknown> | null;
}

export async function handleMcpJsonRpcDetailed(body: unknown): Promise<McpRpcHandleResult> {
  if (!body || typeof body !== 'object') {
    return {
      isNotification: false,
      payload: {
        jsonrpc: '2.0',
        id: null,
        error: { code: -32600, message: 'Invalid JSON-RPC request.' },
      },
    };
  }
  const req = body as {
    jsonrpc?: string;
    id?: string | number | null;
    method?: string;
    params?: Record<string, unknown>;
  };
  const hasId = Object.prototype.hasOwnProperty.call(req, 'id') && req.id !== undefined;
  const id = req.id ?? null;
  const method = req.method || '';

  // JSON-RPC notifications have no id and MUST NOT return a response body over Streamable HTTP
  if (!hasId || method.startsWith('notifications/')) {
    if (method === 'notifications/initialized') {
      recordMcpLog({ method, status: 'ok', summary: 'Client confirmed MCP session initialized.' });
    }
    return {
      isNotification: true,
      payload: null,
    };
  }

  try {
    if (method === 'initialize') {
      const clientProtocol =
        typeof req.params?.protocolVersion === 'string' ? req.params.protocolVersion : '2025-03-26';
      recordMcpLog({ method, status: 'ok', summary: `MCP client initialized (${clientProtocol}).` });
      return {
        isNotification: false,
        isInitialize: true,
        payload: {
          jsonrpc: '2.0',
          id,
          result: {
            protocolVersion: clientProtocol,
            capabilities: {
              tools: { listChanged: true },
              resources: { listChanged: true },
              prompts: { listChanged: false },
            },
            serverInfo: {
              name: 'linuxvm-mcp-server',
              version: '1.1.0',
            },
          },
        },
      };
    }

    if (method === 'ping') {
      return { isNotification: false, payload: { jsonrpc: '2.0', id, result: {} } };
    }

    if (method === 'tools/list') {
      recordMcpLog({ method, status: 'ok', summary: `Listed ${MCP_TOOLS.length} MCP tools.` });
      return {
        isNotification: false,
        payload: {
          jsonrpc: '2.0',
          id,
          result: { tools: MCP_TOOLS },
        },
      };
    }

    if (method === 'prompts/list') {
      return {
        isNotification: false,
        payload: {
          jsonrpc: '2.0',
          id,
          result: { prompts: [] },
        },
      };
    }

    if (method === 'resources/list') {
      return {
        isNotification: false,
        payload: {
          jsonrpc: '2.0',
          id,
          result: {
            resources: [
              {
                uri: 'linuxvm:///workspace/self_ui.json',
                name: 'Studio Self UI',
                mimeType: 'application/json',
              },
              {
                uri: 'linuxvm:///etc/gas/state_space.json',
                name: 'GAS State Space',
                mimeType: 'application/json',
              },
              {
                uri: 'linuxvm:///etc/gas/registry.json',
                name: 'GAS Registry',
                mimeType: 'application/json',
              },
            ],
          },
        },
      };
    }

    if (method === 'resources/read') {
      const uri = String(req.params?.uri || '');
      const virtPath = uri.replace(/^linuxvm:\/\//, '');
      const file = readVmFile(virtPath);
      return {
        isNotification: false,
        payload: {
          jsonrpc: '2.0',
          id,
          result: {
            contents: [{ uri, mimeType: 'application/json', text: file.content }],
          },
        },
      };
    }

    if (method === 'tools/call') {
      const toolName = String(req.params?.name || '');
      const toolArgs = (req.params?.arguments || {}) as Record<string, unknown>;
      const data = await invokeMcpTool(toolName, toolArgs);
      recordMcpLog({
        method,
        toolName,
        status: 'ok',
        summary: `Executed ${toolName}`,
      });
      return {
        isNotification: false,
        payload: {
          jsonrpc: '2.0',
          id,
          result: {
            content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
            structuredContent: data,
          },
        },
      };
    }

    return {
      isNotification: false,
      payload: {
        jsonrpc: '2.0',
        id,
        error: { code: -32601, message: `Method not found: ${method}` },
      },
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    recordMcpLog({
      method,
      toolName: typeof req.params?.name === 'string' ? req.params.name : undefined,
      status: 'error',
      summary: msg,
    });
    return {
      isNotification: false,
      payload: {
        jsonrpc: '2.0',
        id,
        error: { code: -32000, message: msg },
      },
    };
  }
}

export async function handleMcpJsonRpc(body: unknown): Promise<Record<string, unknown>> {
  const res = await handleMcpJsonRpcDetailed(body);
  return res.payload || { jsonrpc: '2.0', id: null, result: {} };
}

/**
 * Generates a zero-dependency Node.js 18+ local stdio MCP server bridge script.
 * Works with Claude Desktop, Cursor, Windsurf, VS Code, or any stdio MCP client.
 * Connects over HTTP/HTTPS to either a remote LinuxVM URL or local http://localhost:3000/mcp.
 */
export function buildStdioBridgeScript(defaultEndpointUrl: string): string {
  return `#!/usr/bin/env node
/**
 * LinuxVM Local Stdio-to-HTTP MCP Bridge
 * Zero-dependency Node.js 18+ script for Claude Desktop, Cursor, Windsurf & local MCP clients.
 *
 * Usage:
 *   LINUXVM_MCP_URL="${defaultEndpointUrl}" \\
 *   LINUXVM_MCP_TOKEN="<YOUR_TOKEN>" \\
 *   node linuxvm-mcp-stdio.mjs
 */

import readline from 'node:readline';

const ENDPOINT = process.env.LINUXVM_MCP_URL || ${JSON.stringify(defaultEndpointUrl)};
const TOKEN = process.env.LINUXVM_MCP_TOKEN || '';

if (!TOKEN) {
  process.stderr.write('[linuxvm-mcp] Warning: LINUXVM_MCP_TOKEN is empty. Set it in your MCP client env.\\n');
}

let sessionId = null;

const rl = readline.createInterface({
  input: process.stdin,
  crlfDelay: Infinity,
});

rl.on('line', async (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  let parsed;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return;
  }

  try {
    const headers = {
      'Content-Type': 'application/json',
      'Accept': 'application/json, text/event-stream',
    };
    if (TOKEN) headers['Authorization'] = \`Bearer \${TOKEN}\`;
    if (sessionId) headers['Mcp-Session-Id'] = sessionId;

    const res = await fetch(ENDPOINT, {
      method: 'POST',
      headers,
      body: JSON.stringify(parsed),
    });

    const sid = res.headers.get('mcp-session-id');
    if (sid) sessionId = sid;

    if (res.status === 202) return;

    const text = await res.text();
    if (!text.trim()) return;

    // Handle SSE or JSON responses cleanly
    const ct = res.headers.get('content-type') || '';
    if (ct.includes('text/event-stream')) {
      for (const chunk of text.split('\\n')) {
        if (chunk.startsWith('data:')) {
          const dataStr = chunk.slice(5).trim();
          if (dataStr) process.stdout.write(dataStr + '\\n');
        }
      }
    } else {
      process.stdout.write(text.trim() + '\\n');
    }
  } catch (err) {
    if (parsed && parsed.id !== undefined) {
      const errResp = {
        jsonrpc: '2.0',
        id: parsed.id,
        error: {
          code: -32000,
          message: err instanceof Error ? err.message : String(err),
        },
      };
      process.stdout.write(JSON.stringify(errResp) + '\\n');
    }
  }
});
`;
}
