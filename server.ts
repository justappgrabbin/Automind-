import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import {
  deleteVmFile,
  executeVmCommand,
  exportPortableWorkspaceBundle,
  getVmQuota,
  importPortableWorkspaceBundle,
  initVmFilesystem,
  listServedPages,
  listVmTree,
  readGasRegistry,
  readGasStateSpace,
  readSelfUiConfig,
  readVmFile,
  resolveServedWebFile,
  sanitizeSlug,
  saveSelfUiConfig,
  syncGasFilesToVm,
  upsertGasAppInVm,
  vmEvents,
  writeVmFile,
} from './server/vmEngine.ts';
import {
  buildStdioBridgeScript,
  createMcpSession,
  deleteMcpSession,
  getActiveMcpToken,
  getMcpLogs,
  handleMcpJsonRpcDetailed,
  invokeMcpTool,
  MCP_TOOLS,
  rotateMcpToken,
  verifyMcpAuth,
} from './server/mcpServer.ts';
import {
  callExternalMcpTool,
  connectExternalMcpServer,
  createStarterLocalMcpServer,
  deleteExternalMcpServer,
  listExternalMcpServers,
  type ExternalMcpMode,
} from './server/mcpClientManager.ts';
import { aiEditSelfUi, callOutboundAi, runAutoMindWorkflow } from './server/aiRouter.ts';
import {
  navigateBrowserUrl,
  readBrowserBookmarks,
  saveBrowserBookmarks,
  type BrowserBookmark,
} from './server/browserEngine.ts';
import { checkGitHubUpdates, pullSelfUiFromGitHub, pushSelfUiToGitHub } from './server/githubSync.ts';
import {
  aiEditInstalledApp,
  commitGitHubAppFile,
  installCatalogApp,
  installGitHubApp,
  listCatalogApps,
  listGitHubAppFiles,
  listInstalledOsApps,
  readInstalledAppFile,
  saveInstalledAppFile,
  selfBuildOsApp,
  synthesizePaperToCode,
  toggleAppHomeMount,
  uninstallOsApp,
} from './server/osAppsEngine.ts';
import type { AiProviderId, GasAppEntry, OsAppCategory } from './src/types/linuxvm.ts';

const PORT = 3000;
const isProd = process.env.NODE_ENV === 'production';

// Per-process in-memory workspace session tokens (issued only to verified same-origin browser sessions)
const activeWorkspaceSessions = new Set<string>();
const MAX_SESSIONS = 200;

function issueSessionToken(): string {
  const token = `lvm_sess_${crypto.randomBytes(24).toString('hex')}`;
  if (activeWorkspaceSessions.size >= MAX_SESSIONS) {
    const oldest = activeWorkspaceSessions.values().next().value;
    if (oldest) activeWorkspaceSessions.delete(oldest);
  }
  activeWorkspaceSessions.add(token);
  return token;
}

function isSameOriginOrLocal(req: express.Request): boolean {
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    const originHost = new URL(origin).host;
    const forwardedHost = (req.headers['x-forwarded-host'] as string | undefined)?.split(',')[0]?.trim();
    const host = forwardedHost || req.headers.host || '';
    if (originHost === host) return true;
    if (originHost.startsWith('localhost:') || originHost.startsWith('127.0.0.1:')) return true;
  } catch {
    return false;
  }
  return false;
}

function requireWorkspaceAuth(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
): void {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required. Missing Bearer session token.' });
    return;
  }
  const token = authHeader.slice('Bearer '.length).trim();
  if (!activeWorkspaceSessions.has(token) && !verifyMcpAuth(authHeader)) {
    res.status(401).json({ error: 'Invalid or expired workspace session token.' });
    return;
  }
  next();
}

async function startServer() {
  initVmFilesystem();

  const app = express();
  app.set('trust proxy', true);
  app.use(express.json({ limit: '2mb' }));

  const SERVE_MIME_TYPES: Record<string, string> = {
    '.html': 'text/html; charset=utf-8',
    '.htm': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.mjs': 'application/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.txt': 'text/plain; charset=utf-8',
    '.md': 'text/markdown; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.xml': 'application/xml; charset=utf-8',
    '.csv': 'text/csv; charset=utf-8',
  };

  // =========================================================================
  // 0. Self-Serving Health, Live Web Root (/serve/*) & GAS Router (/gas/*)
  // =========================================================================
  app.get('/health', (_req, res) => {
    const quota = getVmQuota();
    const stateSpace = readGasStateSpace();
    const servedPages = listServedPages();
    res.json({
      status: 'ok',
      selfServing: true,
      mode: isProd ? 'production-standalone' : 'dev-integrated',
      kernel: quota.kernel,
      uptimeSeconds: quota.uptimeSeconds,
      workspaceUsedBytes: quota.usedBytes,
      workspaceQuotaBytes: quota.quotaBytes,
      automindCloned: quota.automindCloned,
      servedPagesCount: servedPages.length,
      mountedGasNodes: stateSpace.nodes.filter((n) => n.status === 'mounted' || n.status === 'routed').length,
      endpoints: {
        studio: '/',
        webRoot: '/serve/index.html',
        mcp: '/mcp',
        gasPrefix: '/gas/<domain>/<app>',
      },
    });
  });

  app.get(['/serve', '/serve/*'], (req, res) => {
    try {
      const relPath = req.path.replace(/^\/serve\/?/, '') || 'index.html';
      const resolved = resolveServedWebFile(relPath);
      if (!resolved) {
        res.status(404).type('text/plain').send(`LinuxVM /serve: file not found (${relPath})`);
        return;
      }
      const mime = SERVE_MIME_TYPES[resolved.ext] || 'application/octet-stream';
      res.setHeader('Content-Type', mime);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      // Sandbox user-authored HTML served from /workspace/www so it stays isolated from host origin
      if (resolved.ext === '.html' || resolved.ext === '.htm' || resolved.ext === '.svg') {
        res.setHeader('Content-Security-Policy', "sandbox allow-scripts; default-src 'self' 'unsafe-inline' data:;");
      }
      res.send(fs.readFileSync(resolved.hostPath));
    } catch {
      res.status(400).type('text/plain').send('Invalid /serve path.');
    }
  });

  app.get('/gas/:domain/:app', (req, res) => {
    const domain = sanitizeSlug(req.params.domain || '');
    const appSlug = sanitizeSlug(req.params.app || '');
    const registry = readGasRegistry();
    const entry = registry.find((a) => a.domain === domain && a.appSlug === appSlug);
    if (!entry) {
      res.status(404).json({
        error: `GAS ontological address gas://${domain}/${appSlug}@v1 is not registered.`,
      });
      return;
    }
    if (entry.status === 'suspended') {
      res.status(503).json({
        error: `GAS service ${entry.ontologicalAddress} is currently suspended.`,
      });
      return;
    }
    let ontology: unknown = null;
    try {
      ontology = JSON.parse(readVmFile(entry.mountPath).content);
    } catch {
      ontology = {
        ontologicalAddress: entry.ontologicalAddress,
        mountPath: entry.mountPath,
        status: entry.status,
      };
    }
    res.json({
      selfServed: true,
      ontologicalAddress: entry.ontologicalAddress,
      mountPath: entry.mountPath,
      routeEndpoint: entry.routeEndpoint,
      status: entry.status,
      ontology,
    });
  });

  // =========================================================================
  // 1. Session Handshake (Same-Origin Verified In-Memory Bearer Token)
  // =========================================================================
  app.post('/api/session/init', (req, res) => {
    if (!isSameOriginOrLocal(req)) {
      res.status(403).json({ error: 'Cross-origin session initialization rejected.' });
      return;
    }
    const token = issueSessionToken();
    res.json({
      token,
      appUrl: process.env.APP_URL || `${req.protocol}://${req.get('host')}`,
      quota: getVmQuota(),
    });
  });

  // =========================================================================
  // 2. Built-in Local & Remote MCP Server (/mcp Streamable HTTP + /mcp/sse)
  //    CORS-enabled & strictly protected by persistent Bearer Token
  // =========================================================================
  const mcpSseStreams = new Map<string, express.Response>();

  const applyMcpCors = (res: express.Response) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Content-Type, Authorization, Accept, Mcp-Session-Id, MCP-Protocol-Version'
    );
    res.setHeader('Access-Control-Expose-Headers', 'Mcp-Session-Id');
  };

  app.options(['/mcp', '/mcp/sse', '/mcp/messages'], (_req, res) => {
    applyMcpCors(res);
    res.status(204).end();
  });

  app.get('/mcp', (req, res) => {
    applyMcpCors(res);
    const queryToken = typeof req.query.token === 'string' ? req.query.token : undefined;
    if (!verifyMcpAuth(req.headers.authorization, queryToken)) {
      res.status(401).json({
        error: 'Unauthorized. Provide Authorization: Bearer <LINUXVM_MCP_TOKEN>.',
      });
      return;
    }

    // Streamable HTTP optional SSE notification channel when client sends Accept: text/event-stream
    if ((req.headers.accept || '').includes('text/event-stream')) {
      const sessionId =
        (typeof req.headers['mcp-session-id'] === 'string' && req.headers['mcp-session-id']) ||
        createMcpSession();
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
        'Mcp-Session-Id': sessionId,
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Expose-Headers': 'Mcp-Session-Id',
      });
      res.write(`: linuxvm-mcp-streamable-sse connected (${sessionId})\n\n`);
      const keepAlive = setInterval(() => {
        try {
          res.write(': ping\n\n');
        } catch {
          clearInterval(keepAlive);
        }
      }, 25_000);
      req.on('close', () => {
        clearInterval(keepAlive);
      });
      return;
    }

    res.json({
      name: 'linuxvm-mcp-server',
      version: '1.1.0',
      protocol: 'MCP JSON-RPC 2.0 (Streamable HTTP 2025-03-26 & Legacy HTTP+SSE)',
      endpoints: {
        streamableHttp: '/mcp',
        legacySse: '/mcp/sse',
        legacyMessages: '/mcp/messages',
      },
      tools: MCP_TOOLS,
    });
  });

  app.post('/mcp', async (req, res) => {
    applyMcpCors(res);
    const queryToken = typeof req.query.token === 'string' ? req.query.token : undefined;
    if (!verifyMcpAuth(req.headers.authorization, queryToken)) {
      res.status(401).json({
        jsonrpc: '2.0',
        id: null,
        error: { code: -32001, message: 'Unauthorized: invalid or missing Bearer token.' },
      });
      return;
    }

    // Support JSON-RPC batch arrays or single messages
    if (Array.isArray(req.body)) {
      const outputs: Record<string, unknown>[] = [];
      let assignedSession: string | null = null;
      for (const item of req.body) {
        const result = await handleMcpJsonRpcDetailed(item);
        if (result.isInitialize) {
          assignedSession = createMcpSession();
        }
        if (!result.isNotification && result.payload) {
          outputs.push(result.payload);
        }
      }
      if (assignedSession) res.setHeader('Mcp-Session-Id', assignedSession);
      if (outputs.length === 0) {
        res.status(202).end();
        return;
      }
      res.json(outputs);
      return;
    }

    const handled = await handleMcpJsonRpcDetailed(req.body);
    if (handled.isInitialize) {
      const sid = createMcpSession();
      res.setHeader('Mcp-Session-Id', sid);
    } else if (typeof req.headers['mcp-session-id'] === 'string') {
      res.setHeader('Mcp-Session-Id', req.headers['mcp-session-id']);
    }

    if (handled.isNotification || !handled.payload) {
      res.status(202).end();
      return;
    }
    res.json(handled.payload);
  });

  app.delete('/mcp', (req, res) => {
    applyMcpCors(res);
    const queryToken = typeof req.query.token === 'string' ? req.query.token : undefined;
    if (!verifyMcpAuth(req.headers.authorization, queryToken)) {
      res.status(401).json({ error: 'Unauthorized.' });
      return;
    }
    const sid = typeof req.headers['mcp-session-id'] === 'string' ? req.headers['mcp-session-id'] : undefined;
    deleteMcpSession(sid);
    res.json({ ok: true });
  });

  // Legacy MCP HTTP+SSE Transport (/mcp/sse + /mcp/messages) for SSE-only clients
  app.get('/mcp/sse', (req, res) => {
    applyMcpCors(res);
    const queryToken = typeof req.query.token === 'string' ? req.query.token : undefined;
    if (!verifyMcpAuth(req.headers.authorization, queryToken)) {
      res.status(401).json({ error: 'Unauthorized. Provide Authorization: Bearer <token> or ?token=.' });
      return;
    }
    const sessionId = createMcpSession();
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
      'Access-Control-Allow-Origin': '*',
    });
    mcpSseStreams.set(sessionId, res);
    const postPath = queryToken
      ? `/mcp/messages?sessionId=${encodeURIComponent(sessionId)}&token=${encodeURIComponent(queryToken)}`
      : `/mcp/messages?sessionId=${encodeURIComponent(sessionId)}`;
    res.write(`event: endpoint\ndata: ${postPath}\n\n`);

    const keepAlive = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {
        clearInterval(keepAlive);
      }
    }, 25_000);

    req.on('close', () => {
      clearInterval(keepAlive);
      mcpSseStreams.delete(sessionId);
      deleteMcpSession(sessionId);
    });
  });

  app.post('/mcp/messages', async (req, res) => {
    applyMcpCors(res);
    const queryToken = typeof req.query.token === 'string' ? req.query.token : undefined;
    if (!verifyMcpAuth(req.headers.authorization, queryToken)) {
      res.status(401).json({ error: 'Unauthorized.' });
      return;
    }
    const sessionId = typeof req.query.sessionId === 'string' ? req.query.sessionId : '';
    const sseRes = mcpSseStreams.get(sessionId);
    const handled = await handleMcpJsonRpcDetailed(req.body);
    if (sseRes && !handled.isNotification && handled.payload) {
      sseRes.write(`event: message\ndata: ${JSON.stringify(handled.payload)}\n\n`);
      res.status(202).json({ ok: true });
      return;
    }
    if (handled.isNotification || !handled.payload) {
      res.status(202).end();
      return;
    }
    res.json(handled.payload);
  });

  // =========================================================================
  // 3. Real-Time SSE Stream for Live Studio UI & Filesystem Updates
  // =========================================================================
  app.get('/api/vm/events', (req, res) => {
    const token = typeof req.query.token === 'string' ? req.query.token : '';
    if (!activeWorkspaceSessions.has(token)) {
      res.status(401).json({ error: 'Unauthorized SSE stream.' });
      return;
    }
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    });
    res.write(`event: connected\ndata: ${JSON.stringify({ ok: true })}\n\n`);

    const onSelfUi = (payload: unknown) => {
      res.write(`event: self_ui_updated\ndata: ${JSON.stringify(payload)}\n\n`);
    };
    const onFs = (payload: unknown) => {
      res.write(`event: fs_updated\ndata: ${JSON.stringify(payload)}\n\n`);
    };
    const onGas = (payload: unknown) => {
      res.write(`event: gas_updated\ndata: ${JSON.stringify(payload)}\n\n`);
    };

    vmEvents.on('self_ui_updated', onSelfUi);
    vmEvents.on('fs_updated', onFs);
    vmEvents.on('gas_updated', onGas);

    const heartbeat = setInterval(() => {
      res.write(': keepalive\n\n');
    }, 25000);

    req.on('close', () => {
      clearInterval(heartbeat);
      vmEvents.off('self_ui_updated', onSelfUi);
      vmEvents.off('fs_updated', onFs);
      vmEvents.off('gas_updated', onGas);
    });
  });

  // =========================================================================
  // 4. Protected VM Workspace & Filesystem Routes (/api/vm/*)
  // =========================================================================
  app.get('/api/vm/status', requireWorkspaceAuth, (_req, res) => {
    res.json({
      quota: getVmQuota(),
      tree: listVmTree('/', 4),
      selfUi: readSelfUiConfig(),
      gasRegistry: readGasRegistry(),
      gasStateSpace: readGasStateSpace(),
      servedPages: listServedPages(),
    });
  });

  app.get('/api/vm/export', requireWorkspaceAuth, (_req, res) => {
    res.json(exportPortableWorkspaceBundle());
  });

  app.post('/api/vm/import', requireWorkspaceAuth, (req, res) => {
    try {
      const result = importPortableWorkspaceBundle(req.body);
      res.json({
        ...result,
        tree: listVmTree('/', 4),
        gasStateSpace: readGasStateSpace(),
        servedPages: listServedPages(),
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.get('/api/vm/file', requireWorkspaceAuth, (req, res) => {
    try {
      const filePath = typeof req.query.path === 'string' ? req.query.path : '';
      if (!filePath) {
        res.status(400).json({ error: 'Missing path query parameter.' });
        return;
      }
      res.json(readVmFile(filePath));
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.put('/api/vm/file', requireWorkspaceAuth, (req, res) => {
    try {
      const { path: filePath, content } = req.body as { path?: string; content?: string };
      if (typeof filePath !== 'string' || typeof content !== 'string') {
        res.status(400).json({ error: 'Both path and content strings are required.' });
        return;
      }
      if (filePath === '/workspace/self_ui.json') {
        const parsed = JSON.parse(content);
        const saved = saveSelfUiConfig(parsed, 'user');
        res.json({ path: filePath, quota: getVmQuota(), selfUi: saved });
        return;
      }
      const result = writeVmFile(filePath, content, 'user');
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.delete('/api/vm/file', requireWorkspaceAuth, (req, res) => {
    try {
      const filePath = typeof req.query.path === 'string' ? req.query.path : '';
      if (!filePath) {
        res.status(400).json({ error: 'Missing path query parameter.' });
        return;
      }
      res.json(deleteVmFile(filePath));
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/vm/exec', requireWorkspaceAuth, async (req, res) => {
    try {
      const { command, cwd } = req.body as { command?: string; cwd?: string };
      if (typeof command !== 'string') {
        res.status(400).json({ error: 'Command string is required.' });
        return;
      }
      const result = await executeVmCommand(command, typeof cwd === 'string' ? cwd : '/workspace');
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.get('/api/vm/self-ui', requireWorkspaceAuth, (_req, res) => {
    res.json(readSelfUiConfig());
  });

  app.put('/api/vm/self-ui', requireWorkspaceAuth, (req, res) => {
    try {
      const saved = saveSelfUiConfig(req.body, 'user');
      res.json({ config: saved, quota: getVmQuota() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  // =========================================================================
  // 5. GAS Ontological Registry VM Mount Routes (/api/gas/*)
  // =========================================================================
  app.get('/api/gas', requireWorkspaceAuth, (_req, res) => {
    res.json({
      apps: readGasRegistry(),
      stateSpace: readGasStateSpace(),
    });
  });

  app.post('/api/gas/register', requireWorkspaceAuth, (req, res) => {
    try {
      const body = req.body as Partial<GasAppEntry> & { name?: string; domain?: string };
      if (!body.name || !body.domain) {
        res.status(400).json({ error: 'name and domain are required.' });
        return;
      }
      const result = upsertGasAppInVm({
        ...body,
        name: body.name,
        domain: body.domain,
      });
      res.json({ ...result, quota: getVmQuota() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/gas/sync-vm', requireWorkspaceAuth, (req, res) => {
    try {
      const { apps } = req.body as { apps?: GasAppEntry[] };
      if (!Array.isArray(apps)) {
        res.status(400).json({ error: 'apps array is required.' });
        return;
      }
      const synced = syncGasFilesToVm(apps);
      res.json({ ...synced, quota: getVmQuota() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  // =========================================================================
  // 6. MCP Admin, Self-Test, Local Stdio Bridge & Outbound Client Hub (/api/mcp/*)
  // =========================================================================
  app.get('/api/mcp/config', requireWorkspaceAuth, (req, res) => {
    const rawBase = process.env.APP_URL || `${req.protocol}://${req.get('host')}`;
    const cleanBase = rawBase.replace(/\/+$/, '');
    res.json({
      endpointUrl: `${cleanBase}/mcp`,
      sseEndpointUrl: `${cleanBase}/mcp/sse`,
      localEndpointUrl: `http://localhost:${PORT}/mcp`,
      localSseEndpointUrl: `http://localhost:${PORT}/mcp/sse`,
      bearerToken: getActiveMcpToken(),
      tools: MCP_TOOLS,
      logs: getMcpLogs(),
    });
  });

  app.post('/api/mcp/rotate-token', requireWorkspaceAuth, (_req, res) => {
    res.json({ bearerToken: rotateMcpToken(), logs: getMcpLogs() });
  });

  app.post('/api/mcp/invoke', requireWorkspaceAuth, async (req, res) => {
    try {
      const { name, arguments: toolArgs } = req.body as {
        name?: string;
        arguments?: Record<string, unknown>;
      };
      if (!name) {
        res.status(400).json({ error: 'MCP tool name is required.' });
        return;
      }
      const result = await invokeMcpTool(name, toolArgs || {});
      res.json({ result, quota: getVmQuota(), selfUi: readSelfUiConfig(), logs: getMcpLogs() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.get('/api/mcp/download-stdio', requireWorkspaceAuth, (req, res) => {
    const target = req.query.target === 'local' ? 'local' : 'remote';
    const rawBase = process.env.APP_URL || `${req.protocol}://${req.get('host')}`;
    const defaultUrl =
      target === 'local' ? `http://localhost:${PORT}/mcp` : `${rawBase.replace(/\/+$/, '')}/mcp`;
    const script = buildStdioBridgeScript(defaultUrl);
    res.setHeader('Content-Type', 'text/javascript; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="linuxvm-mcp-stdio.mjs"');
    res.send(script);
  });

  app.post('/api/mcp/write-stdio-workspace', requireWorkspaceAuth, (req, res) => {
    try {
      const rawBase = process.env.APP_URL || `${req.protocol}://${req.get('host')}`;
      const target = req.body?.target === 'local' ? 'local' : 'remote';
      const defaultUrl =
        target === 'local' ? `http://localhost:${PORT}/mcp` : `${rawBase.replace(/\/+$/, '')}/mcp`;
      const script = buildStdioBridgeScript(defaultUrl);
      const written = writeVmFile('/workspace/mcp/linuxvm-mcp-stdio.mjs', script, 'system');
      res.json({ path: written.path, quota: getVmQuota() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/mcp/self-test', requireWorkspaceAuth, async (_req, res) => {
    const started = Date.now();
    const localUrl = `http://127.0.0.1:${PORT}/mcp`;
    const token = getActiveMcpToken();
    const steps: Array<{ step: string; ok: boolean; detail: string; ms: number }> = [];
    try {
      const t1 = Date.now();
      const initRes = await fetch(localUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'initialize',
          params: {
            protocolVersion: '2025-03-26',
            capabilities: {},
            clientInfo: { name: 'linuxvm-self-test', version: '1.0.0' },
          },
        }),
      });
      const sessionId = initRes.headers.get('mcp-session-id') || '';
      const initJson = (await initRes.json()) as { result?: { serverInfo?: { name?: string; version?: string } } };
      steps.push({
        step: 'POST /mcp (initialize)',
        ok: initRes.ok && Boolean(initJson.result?.serverInfo?.name),
        detail: `${initJson.result?.serverInfo?.name || 'unknown'} v${initJson.result?.serverInfo?.version || '?'} · Session ${sessionId.slice(0, 8)}`,
        ms: Date.now() - t1,
      });

      const t2 = Date.now();
      const notifRes = await fetch(localUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'Mcp-Session-Id': sessionId,
        },
        body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
      });
      steps.push({
        step: 'POST /mcp (notifications/initialized)',
        ok: notifRes.status === 202,
        detail: `HTTP ${notifRes.status} Accepted`,
        ms: Date.now() - t2,
      });

      const t3 = Date.now();
      const listRes = await fetch(localUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'Mcp-Session-Id': sessionId,
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }),
      });
      const listJson = (await listRes.json()) as { result?: { tools?: unknown[] } };
      const toolCount = Array.isArray(listJson.result?.tools) ? listJson.result.tools.length : 0;
      steps.push({
        step: 'POST /mcp (tools/list)',
        ok: listRes.ok && toolCount > 0,
        detail: `Discovered ${toolCount} MCP tools`,
        ms: Date.now() - t3,
      });

      const t4 = Date.now();
      const callRes = await fetch(localUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'Mcp-Session-Id': sessionId,
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 3,
          method: 'tools/call',
          params: { name: 'vm_inspect', arguments: { path: '/workspace' } },
        }),
      });
      const callJson = (await callRes.json()) as { result?: { content?: unknown[] } };
      steps.push({
        step: 'POST /mcp (tools/call vm_inspect)',
        ok: callRes.ok && Array.isArray(callJson.result?.content),
        detail: 'Returned live LinuxVM quota & workspace tree',
        ms: Date.now() - t4,
      });

      res.json({
        ok: steps.every((s) => s.ok),
        totalMs: Date.now() - started,
        steps,
        logs: getMcpLogs(),
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : String(err),
        steps,
      });
    }
  });

  // Outbound Local (stdio / localhost HTTP) & Remote (HTTPS Streamable HTTP) MCP Servers Hub
  app.get('/api/mcp/servers', requireWorkspaceAuth, (_req, res) => {
    res.json({ servers: listExternalMcpServers() });
  });

  app.post('/api/mcp/servers/connect', requireWorkspaceAuth, async (req, res) => {
    try {
      const { id, name, mode, url, command, args, authToken } = req.body as {
        id?: string;
        name?: string;
        mode?: ExternalMcpMode;
        url?: string;
        command?: string;
        args?: string[];
        authToken?: string;
      };
      if (!name || !mode) {
        res.status(400).json({ error: 'Server name and mode (remote_http | local_http | local_stdio) are required.' });
        return;
      }
      const server = await connectExternalMcpServer({
        id,
        name,
        mode,
        url,
        command,
        args,
        authToken,
      });
      res.json({ server, servers: listExternalMcpServers() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/mcp/servers/starter-local', requireWorkspaceAuth, async (_req, res) => {
    try {
      const server = await createStarterLocalMcpServer();
      res.json({ server, servers: listExternalMcpServers(), quota: getVmQuota() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/mcp/servers/:id/call', requireWorkspaceAuth, async (req, res) => {
    try {
      const { toolName, arguments: toolArgs } = req.body as {
        toolName?: string;
        arguments?: Record<string, unknown>;
      };
      if (!toolName) {
        res.status(400).json({ error: 'toolName is required.' });
        return;
      }
      const result = await callExternalMcpTool({
        serverId: req.params.id,
        toolName,
        arguments: toolArgs || {},
      });
      res.json({ result });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.delete('/api/mcp/servers/:id', requireWorkspaceAuth, (req, res) => {
    deleteExternalMcpServer(req.params.id);
    res.json({ servers: listExternalMcpServers() });
  });

  // =========================================================================
  // 7. Outbound BYO AI & 3-Stage AutoMind Routes (/api/ai/*)
  // =========================================================================
  app.post('/api/ai/chat', requireWorkspaceAuth, async (req, res) => {
    try {
      const { provider, model, prompt, systemInstruction, userApiKey } = req.body as {
        provider?: AiProviderId;
        model?: string;
        prompt?: string;
        systemInstruction?: string;
        userApiKey?: string;
      };
      if (!prompt || typeof prompt !== 'string') {
        res.status(400).json({ error: 'Prompt string is required.' });
        return;
      }
      const reply = await callOutboundAi({
        provider: provider || 'gemini',
        model: model || 'gemini-4-hydrogen',
        systemInstruction:
          systemInstruction ||
          'You are a concise systems engineer assisting inside the LinuxVM workspace.',
        prompt,
        userApiKey,
      });
      res.json({ reply });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/ai/edit-ui', requireWorkspaceAuth, async (req, res) => {
    try {
      const { instruction, provider, model, userApiKey } = req.body as {
        instruction?: string;
        provider?: AiProviderId;
        model?: string;
        userApiKey?: string;
      };
      if (!instruction || typeof instruction !== 'string') {
        res.status(400).json({ error: 'Edit instruction is required.' });
        return;
      }
      const result = await aiEditSelfUi({
        instruction,
        provider: provider || 'gemini',
        model: model || 'gemini-4-hydrogen',
        userApiKey,
      });
      res.json({ ...result, quota: getVmQuota() });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/ai/automind/run', requireWorkspaceAuth, async (req, res) => {
    try {
      const { goal, provider, model, userApiKey } = req.body as {
        goal?: string;
        provider?: AiProviderId;
        model?: string;
        userApiKey?: string;
      };
      if (!goal || typeof goal !== 'string') {
        res.status(400).json({ error: 'Goal string is required for AutoMind run.' });
        return;
      }
      const run = await runAutoMindWorkflow({
        goal,
        provider: provider || 'gemini',
        model: model || 'gemini-4-hydrogen',
        userApiKey,
      });
      res.json({ run, quota: getVmQuota(), tree: listVmTree('/', 4) });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  // =========================================================================
  // 8. GitHub Self-Edit & Update Loop Routes (/api/github/*)
  // =========================================================================
  app.post('/api/github/check', requireWorkspaceAuth, async (req, res) => {
    try {
      const { repo, branch, filePath, token, lastSyncedSha } = req.body as {
        repo?: string;
        branch?: string;
        filePath?: string;
        token?: string;
        lastSyncedSha?: string | null;
      };
      const result = await checkGitHubUpdates({
        repo: repo || '',
        branch: branch || 'main',
        filePath: filePath || 'self_ui.json',
        token,
        lastSyncedSha,
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/github/push', requireWorkspaceAuth, async (req, res) => {
    try {
      const { repo, branch, filePath, token, commitMessage, includeGasConfig } = req.body as {
        repo?: string;
        branch?: string;
        filePath?: string;
        token?: string;
        commitMessage?: string;
        includeGasConfig?: boolean;
      };
      const result = await pushSelfUiToGitHub({
        repo: repo || '',
        branch: branch || 'main',
        filePath: filePath || 'self_ui.json',
        token: token || '',
        commitMessage,
        includeGasConfig: Boolean(includeGasConfig),
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/github/pull', requireWorkspaceAuth, async (req, res) => {
    try {
      const { repo, branch, filePath, token } = req.body as {
        repo?: string;
        branch?: string;
        filePath?: string;
        token?: string;
      };
      const result = await pullSelfUiFromGitHub({
        repo: repo || '',
        branch: branch || 'main',
        filePath: filePath || 'self_ui.json',
        token,
      });
      res.json({ ...result, quota: getVmQuota() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  // =========================================================================
  // 8b. Built-in LinuxVM Browser Proxy & Bookmarks (/api/browser/*)
  // =========================================================================
  app.post('/api/browser/navigate', requireWorkspaceAuth, async (req, res) => {
    try {
      const { url } = req.body as { url?: string };
      if (typeof url !== 'string' || !url.trim()) {
        res.status(400).json({ error: 'URL string is required.' });
        return;
      }
      const page = await navigateBrowserUrl(url);
      res.json(page);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.get('/api/browser/bookmarks', requireWorkspaceAuth, (_req, res) => {
    res.json({ bookmarks: readBrowserBookmarks() });
  });

  app.put('/api/browser/bookmarks', requireWorkspaceAuth, (req, res) => {
    try {
      const { bookmarks } = req.body as { bookmarks?: BrowserBookmark[] };
      if (!Array.isArray(bookmarks)) {
        res.status(400).json({ error: 'bookmarks array is required.' });
        return;
      }
      const saved = saveBrowserBookmarks(bookmarks);
      res.json({ bookmarks: saved, quota: getVmQuota() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  // =========================================================================
  // 8c. LinuxVM OS Apps, Games, Self-Builder, Paper-to-Code & GitHub App Editor
  // =========================================================================
  app.get('/api/os/apps', requireWorkspaceAuth, (_req, res) => {
    res.json({
      apps: listInstalledOsApps(),
      catalog: listCatalogApps(),
      quota: getVmQuota(),
    });
  });

  app.get('/api/os/catalog', requireWorkspaceAuth, (_req, res) => {
    res.json({ catalog: listCatalogApps() });
  });

  app.post('/api/os/install', requireWorkspaceAuth, (req, res) => {
    try {
      const { slug } = req.body as { slug?: string };
      if (!slug || typeof slug !== 'string') {
        res.status(400).json({ error: 'Catalog app slug is required.' });
        return;
      }
      const result = installCatalogApp(slug);
      res.json({ ...result, quota: getVmQuota(), tree: listVmTree('/', 4) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/os/toggle-mount', requireWorkspaceAuth, (req, res) => {
    try {
      const { appId, mountedOnHome } = req.body as { appId?: string; mountedOnHome?: boolean };
      if (!appId) {
        res.status(400).json({ error: 'appId is required.' });
        return;
      }
      const result = toggleAppHomeMount(appId, Boolean(mountedOnHome));
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.delete('/api/os/apps/:appId', requireWorkspaceAuth, (req, res) => {
    try {
      const result = uninstallOsApp(req.params.appId);
      res.json({ ...result, quota: getVmQuota(), tree: listVmTree('/', 4) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/os/self-build', requireWorkspaceAuth, async (req, res) => {
    try {
      const { prompt, name, category, provider, model, userApiKey } = req.body as {
        prompt?: string;
        name?: string;
        category?: OsAppCategory;
        provider?: AiProviderId;
        model?: string;
        userApiKey?: string;
      };
      if (!prompt || typeof prompt !== 'string') {
        res.status(400).json({ error: 'prompt is required to self-build an app.' });
        return;
      }
      const result = await selfBuildOsApp({
        prompt,
        name,
        category,
        provider: provider || 'gemini',
        model: model || 'gemini-4-hydrogen',
        userApiKey,
      });
      res.json({ ...result, quota: getVmQuota(), tree: listVmTree('/', 4) });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/os/ai-edit', requireWorkspaceAuth, async (req, res) => {
    try {
      const { appId, instruction, relPath, provider, model, userApiKey } = req.body as {
        appId?: string;
        instruction?: string;
        relPath?: string;
        provider?: AiProviderId;
        model?: string;
        userApiKey?: string;
      };
      if (!appId || !instruction) {
        res.status(400).json({ error: 'appId and instruction are required.' });
        return;
      }
      const result = await aiEditInstalledApp({
        appId,
        instruction,
        relPath,
        provider: provider || 'gemini',
        model: model || 'gemini-4-hydrogen',
        userApiKey,
      });
      res.json({ ...result, apps: listInstalledOsApps(), quota: getVmQuota() });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/os/paper-to-code', requireWorkspaceAuth, async (req, res) => {
    try {
      const { url, text, title, provider, model, userApiKey } = req.body as {
        url?: string;
        text?: string;
        title?: string;
        provider?: AiProviderId;
        model?: string;
        userApiKey?: string;
      };
      const result = await synthesizePaperToCode({
        url,
        text,
        title,
        provider: provider || 'gemini',
        model: model || 'gemini-4-hydrogen',
        userApiKey,
      });
      res.json({
        result,
        apps: listInstalledOsApps(),
        quota: getVmQuota(),
        tree: listVmTree('/', 4),
      });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/os/github-install', requireWorkspaceAuth, async (req, res) => {
    try {
      const { repo, branch, token } = req.body as {
        repo?: string;
        branch?: string;
        token?: string;
      };
      if (!repo || typeof repo !== 'string') {
        res.status(400).json({ error: 'GitHub repo (owner/repo) is required.' });
        return;
      }
      const result = await installGitHubApp({ repo, branch, token });
      res.json({ ...result, quota: getVmQuota(), tree: listVmTree('/', 4) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.get('/api/os/apps/:appId/files', requireWorkspaceAuth, (req, res) => {
    try {
      res.json(listGitHubAppFiles(req.params.appId));
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.get('/api/os/apps/:appId/file', requireWorkspaceAuth, (req, res) => {
    try {
      const relPath = typeof req.query.path === 'string' ? req.query.path : '';
      if (!relPath) {
        res.status(400).json({ error: 'Missing path query parameter.' });
        return;
      }
      res.json(readInstalledAppFile(req.params.appId, relPath));
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.put('/api/os/apps/:appId/file', requireWorkspaceAuth, (req, res) => {
    try {
      const { relPath, content } = req.body as { relPath?: string; content?: string };
      if (!relPath || typeof content !== 'string') {
        res.status(400).json({ error: 'relPath and content are required.' });
        return;
      }
      const result = saveInstalledAppFile(req.params.appId, relPath, content);
      res.json({ ...result, apps: listInstalledOsApps() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/os/apps/:appId/github-commit', requireWorkspaceAuth, async (req, res) => {
    try {
      const { relPath, content, commitMessage, token } = req.body as {
        relPath?: string;
        content?: string;
        commitMessage?: string;
        token?: string;
      };
      if (!relPath || typeof content !== 'string' || !token) {
        res.status(400).json({ error: 'relPath, content, and GitHub PAT token are required.' });
        return;
      }
      const result = await commitGitHubAppFile({
        appId: req.params.appId,
        relPath,
        content,
        commitMessage: commitMessage || `Update ${relPath} from LinuxVM`,
        token,
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  // =========================================================================
  // 9. Hardware VM Static Assets (/v86/*) + Vite Dev / Production Self-Serving
  // =========================================================================
  const distDir = path.resolve(process.cwd(), 'dist');
  const publicV86Dir = path.resolve(process.cwd(), 'public', 'v86');
  const distV86Dir = path.resolve(distDir, 'v86');
  const v86StaticDir = fs.existsSync(publicV86Dir) ? publicV86Dir : distV86Dir;
  if (fs.existsSync(v86StaticDir)) {
    app.use(
      '/v86',
      express.static(v86StaticDir, {
        fallthrough: false,
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('.wasm')) {
            res.setHeader('Content-Type', 'application/wasm');
          } else if (filePath.endsWith('.bin') || filePath.endsWith('.img')) {
            res.setHeader('Content-Type', 'application/octet-stream');
          }
          res.setHeader('Cache-Control', 'public, max-age=86400');
        },
      })
    );
  }

  const serveProductionDist = isProd || !fs.existsSync(path.resolve(process.cwd(), 'vite.config.ts'));

  if (!serveProductionDist) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexPath = path.join(distDir, 'index.html');
      if (fs.existsSync(indexPath)) {
        res.sendFile(indexPath);
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(
      `LinuxVM self-serving server running on http://0.0.0.0:${PORT} (${serveProductionDist ? 'standalone production' : 'dev middleware'})`
    );
  });
}

startServer().catch((err) => {
  console.error('Failed to start LinuxVM server:', err);
  process.exit(1);
});
