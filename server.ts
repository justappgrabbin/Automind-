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
  getActiveMcpToken,
  getMcpLogs,
  handleMcpJsonRpc,
  invokeMcpTool,
  MCP_TOOLS,
  rotateMcpToken,
  verifyMcpBearerToken,
} from './server/mcpServer.ts';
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
  if (!activeWorkspaceSessions.has(token) && !verifyMcpBearerToken(authHeader)) {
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
  // 2. Built-in Internet-Accessible HTTP MCP Server (/mcp)
  //    Strictly protected by MCP Bearer Token (timingSafeEqual)
  // =========================================================================
  app.get('/mcp', (req, res) => {
    if (!verifyMcpBearerToken(req.headers.authorization)) {
      res.status(401).json({
        error: 'Unauthorized. Provide Authorization: Bearer <LINUXVM_MCP_TOKEN>.',
      });
      return;
    }
    res.json({
      name: 'linuxvm-mcp-server',
      version: '1.0.0',
      protocol: 'MCP JSON-RPC 2.0 over Streamable HTTP',
      endpoint: '/mcp',
      tools: MCP_TOOLS,
    });
  });

  app.post('/mcp', async (req, res) => {
    if (!verifyMcpBearerToken(req.headers.authorization)) {
      res.status(401).json({
        jsonrpc: '2.0',
        id: null,
        error: { code: -32001, message: 'Unauthorized: invalid or missing Bearer token.' },
      });
      return;
    }
    const response = await handleMcpJsonRpc(req.body);
    res.json(response);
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
  // 6. MCP Admin & Test Harness Routes (/api/mcp/*)
  // =========================================================================
  app.get('/api/mcp/config', requireWorkspaceAuth, (req, res) => {
    const baseUrl = process.env.APP_URL || `${req.protocol}://${req.get('host')}`;
    const mcpUrl = `${baseUrl.replace(/\/+$/, '')}/mcp`;
    res.json({
      endpointUrl: mcpUrl,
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
  // 9. Vite Dev Middleware / Standalone Production Self-Serving Assets
  // =========================================================================
  const distDir = path.resolve(process.cwd(), 'dist');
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
