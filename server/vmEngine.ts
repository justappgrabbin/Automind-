import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import type {
  GasAppEntry,
  GasStateSpace,
  SelfUiConfig,
  VmCommandResult,
  VmFsNode,
  VmQuota,
} from '../src/types/linuxvm.ts';

export const VM_QUOTA_BYTES = 256 * 1024 * 1024; // 256 MiB dedicated editable workspace quota
export const VM_ROOT = path.resolve(process.cwd(), '.linuxvm_root');
export const VM_BOOT_TIME = Date.now();

export const vmEvents = new EventEmitter();
vmEvents.setMaxListeners(50);

const DEFAULT_SELF_UI: SelfUiConfig = {
  schemaVersion: '1.0.0',
  title: 'LinuxVM Studio',
  subtitle:
    'Live self-editable control surface rendered directly from /workspace/self_ui.json. Modify via Studio editor, AI prompts, GitHub sync, or external MCP agents.',
  accentColor: '#3b82f6',
  layoutMode: 'grid',
  widgets: [
    {
      id: 'w-automind',
      title: 'AutoMind Agent Runtime',
      description: 'Dedicated Linux workspace prepared for zjunlp/AutoMind repository & 3-stage synthesis.',
      kind: 'automind_status',
      gasAddress: 'gas://ai/automind@v1',
      value: 'Ready to clone',
      unit: 'Python 3 + Git',
    },
    {
      id: 'w-kernel',
      title: 'Kernel & Sandbox',
      description: 'Live Linux gVisor container confined to /workspace with real POSIX toolchain.',
      kind: 'command_output',
      command: 'uname -sr',
      value: `${os.type()} ${os.release()}`,
      unit: os.arch(),
    },
    {
      id: 'w-gas-space',
      title: 'GAS Ontological Namespace',
      description: 'Mounted state space rooted at /mnt/gas and indexed in /etc/gas/state_space.json.',
      kind: 'ontology_card',
      gasAddress: 'gas://system/studio@v1',
      value: '2 Mounted',
      unit: '/mnt/gas',
    },
    {
      id: 'w-notes',
      title: 'Editable Workspace Manifest',
      description: 'Core editable system configuration paths synced across VM, MCP, and GitHub.',
      kind: 'notes',
      body: '/workspace/self_ui.json\n/etc/gas/state_space.json\n/etc/gas/registry.json\n/mnt/gas/ai/automind/ontology.json',
    },
  ],
  actions: [
    {
      id: 'act-clone-automind',
      label: 'Clone zjunlp/AutoMind',
      description: 'Clone https://github.com/zjunlp/AutoMind.git into /workspace/AutoMind using real git.',
      type: 'vm_command',
      payload: 'git clone --depth 1 https://github.com/zjunlp/AutoMind.git /workspace/AutoMind',
      variant: 'primary',
    },
    {
      id: 'act-run-harness',
      label: 'Run AutoMind Check',
      description: 'Execute /workspace/automind_runner.py inside the Linux VM Python 3 runtime.',
      type: 'vm_command',
      payload: 'python3 /workspace/automind_runner.py',
      variant: 'secondary',
    },
    {
      id: 'act-mcp-inspect',
      label: 'Invoke MCP vm_inspect',
      description: 'Call the built-in MCP tool vm_inspect to audit quota, files, and mounted ontologies.',
      type: 'mcp_tool',
      payload: JSON.stringify({ name: 'vm_inspect', arguments: { path: '/workspace' } }),
      variant: 'secondary',
    },
    {
      id: 'act-ai-enhance',
      label: 'AI: Add Disk Audit Card',
      description: 'Ask the selected AI model to live-edit /workspace/self_ui.json and add a disk usage widget.',
      type: 'ai_prompt',
      payload:
        'Add a new command_output widget titled "Workspace Disk Audit" that runs "du -sh /workspace" and add an action button to list files in /workspace/AutoMind.',
      variant: 'secondary',
    },
  ],
  updatedAt: new Date().toISOString(),
  updatedBy: 'system',
};

const DEFAULT_GAS_APPS: GasAppEntry[] = [
  {
    id: 'automind-agent',
    domain: 'ai',
    appSlug: 'automind',
    name: 'AutoMind Data Science Agent',
    description:
      'Adaptive coding agent framework (zjunlp/AutoMind) with domain knowledge retrieval, tree search, and self-adaptive verification.',
    ontologicalAddress: 'gas://ai/automind@v1',
    mountPath: '/mnt/gas/ai/automind/ontology.json',
    routeEndpoint: '/api/ai/automind/run',
    repoUrl: 'https://github.com/zjunlp/AutoMind.git',
    capabilities: ['knowledge-retrieval', 'tree-search', 'python-exec', 'self-adaptive-eval'],
    status: 'routed',
    ownerId: 'system',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'linuxvm-studio',
    domain: 'system',
    appSlug: 'studio',
    name: 'LinuxVM Live Studio',
    description: 'Self-editable declarative Studio UI surface backed by /workspace/self_ui.json.',
    ontologicalAddress: 'gas://system/studio@v1',
    mountPath: '/mnt/gas/system/studio/ontology.json',
    routeEndpoint: '/api/vm/self-ui',
    repoUrl: '',
    capabilities: ['live-ui-render', 'mcp-editable', 'github-sync'],
    status: 'mounted',
    ownerId: 'system',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
];

const STARTER_AUTOMIND_PY = `#!/usr/bin/env python3
"""LinuxVM AutoMind Environment Diagnostic & Starter Harness."""
import json
import os
import platform
import sys

workspace = os.path.dirname(os.path.abspath(__file__))
automind_dir = os.path.join(workspace, "AutoMind")

report = {
    "python_version": sys.version.split()[0],
    "platform": platform.platform(),
    "workspace_dir": workspace,
    "automind_repo_present": os.path.isdir(automind_dir),
    "automind_files": sorted(os.listdir(automind_dir))[:15] if os.path.isdir(automind_dir) else [],
}

print("LinuxVM AutoMind Runtime Check")
print("-" * 40)
print(json.dumps(report, indent=2))
if not report["automind_repo_present"]:
    print("\\nTip: Run 'git clone --depth 1 https://github.com/zjunlp/AutoMind.git /workspace/AutoMind' to install AutoMind.")
`;

const STARTER_README = `# LinuxVM Editable Workspace (/workspace)

Welcome to your internet-accessible, self-serving Linux virtual machine workspace.

## Core System Paths
- /workspace/self_ui.json         Live Studio UI definition (editable by User, AI, MCP, or GitHub)
- /workspace/www/index.html       Self-served live web root (accessible at /serve/index.html)
- /etc/gas/state_space.json       Generative Address System (GAS) active mount graph
- /etc/gas/registry.json          Ontological App Registry mirror
- /mnt/gas/<domain>/<app>/        Mounted ontological app manifests (self-served at /gas/<domain>/<app>)

## AutoMind Quickstart
Clone zjunlp/AutoMind directly inside this real Linux VM:
  git clone --depth 1 https://github.com/zjunlp/AutoMind.git /workspace/AutoMind
  ls -la /workspace/AutoMind
  python3 /workspace/automind_runner.py
`;

const STARTER_WWW_INDEX = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>LinuxVM Self-Served Portal</title>
    <style>
      :root { color-scheme: dark; }
      body {
        margin: 0;
        font-family: system-ui, -apple-system, sans-serif;
        background: #0b1120;
        color: #f1f5f9;
        padding: 2rem;
        line-height: 1.6;
      }
      .card {
        max-width: 720px;
        margin: 0 auto;
        background: #111827;
        border: 1px solid #1f2937;
        border-radius: 12px;
        padding: 1.5rem 2rem;
      }
      h1 { margin: 0 0 0.5rem; font-size: 1.5rem; }
      p { color: #94a3b8; margin: 0 0 1.25rem; font-size: 0.95rem; }
      code {
        font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
        background: #090e1a;
        padding: 0.15rem 0.4rem;
        border-radius: 4px;
        color: #93c5fd;
      }
      ul { padding-left: 1.25rem; color: #cbd5e1; font-size: 0.9rem; }
      li { margin-bottom: 0.4rem; }
    </style>
  </head>
  <body>
    <main class="card">
      <h1>LinuxVM Self-Served Web Root</h1>
      <p>
        This page is served directly from <code>/workspace/www/index.html</code> by the built-in LinuxVM HTTP server.
        Edit it from the Terminal, File Editor, AI Prompt, or MCP <code>vm_serve_page</code> tool to update it live.
      </p>
      <ul>
        <li>Live Web Root: <code>/serve/index.html</code></li>
        <li>Mounted AutoMind Ontology: <code>/gas/ai/automind</code></li>
        <li>Live Studio Ontology: <code>/gas/system/studio</code></li>
        <li>Health Manifest: <code>/health</code></li>
      </ul>
    </main>
  </body>
</html>
`;

/**
 * Normalize and strictly confine any virtual Linux path to VM_ROOT.
 * Prevents path traversal outside the sandboxed VM filesystem.
 */
export function normalizeVirtualPath(inputPath: string, cwd = '/workspace'): string {
  const raw = (inputPath || '').trim() || cwd;
  const joined = raw.startsWith('/') ? raw : path.posix.join(cwd, raw);
  const normalized = path.posix.normalize(joined);
  return normalized.startsWith('/') ? normalized : `/${normalized}`;
}

export function resolveVmPath(virtualPath: string, cwd = '/workspace'): {
  virtualPath: string;
  hostPath: string;
} {
  const normVirtual = normalizeVirtualPath(virtualPath, cwd);
  const relative = normVirtual.replace(/^\/+/, '');
  const resolved = path.resolve(VM_ROOT, relative);
  if (resolved !== VM_ROOT && !resolved.startsWith(VM_ROOT + path.sep)) {
    throw new Error(`Access denied: path '${virtualPath}' escapes VM root.`);
  }
  return { virtualPath: normVirtual, hostPath: resolved };
}

function writeFileConfinedSync(virtualPath: string, content: string): void {
  const { hostPath } = resolveVmPath(virtualPath);
  const dir = path.dirname(hostPath);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(hostPath, content, 'utf8');
}

export function initVmFilesystem(): void {
  const requiredDirs = [
    '/workspace',
    '/workspace/www',
    '/workspace/automind_runs',
    '/etc/gas',
    '/mnt/gas',
    '/home/linuxvm',
    '/tmp',
  ];
  for (const d of requiredDirs) {
    const { hostPath } = resolveVmPath(d);
    fs.mkdirSync(hostPath, { recursive: true });
  }

  const selfUiHost = resolveVmPath('/workspace/self_ui.json').hostPath;
  if (!fs.existsSync(selfUiHost)) {
    writeFileConfinedSync('/workspace/self_ui.json', JSON.stringify(DEFAULT_SELF_UI, null, 2));
  }

  const wwwIndexHost = resolveVmPath('/workspace/www/index.html').hostPath;
  if (!fs.existsSync(wwwIndexHost)) {
    writeFileConfinedSync('/workspace/www/index.html', STARTER_WWW_INDEX);
  }

  const readmeHost = resolveVmPath('/workspace/README.md').hostPath;
  if (!fs.existsSync(readmeHost)) {
    writeFileConfinedSync('/workspace/README.md', STARTER_README);
  }

  const runnerHost = resolveVmPath('/workspace/automind_runner.py').hostPath;
  if (!fs.existsSync(runnerHost)) {
    writeFileConfinedSync('/workspace/automind_runner.py', STARTER_AUTOMIND_PY);
  }

  const registryHost = resolveVmPath('/etc/gas/registry.json').hostPath;
  if (!fs.existsSync(registryHost)) {
    syncGasFilesToVm(DEFAULT_GAS_APPS);
  }
}

export function listServedPages(): Array<{ name: string; path: string; serveUrl: string; size: number; modifiedAt: string }> {
  initVmFilesystem();
  const nodes = listVmTree('/workspace/www', 3);
  const pages: Array<{ name: string; path: string; serveUrl: string; size: number; modifiedAt: string }> = [];
  const walk = (list: VmFsNode[]) => {
    for (const n of list) {
      if (n.type === 'file') {
        const rel = n.path.replace(/^\/workspace\/www\/?/, '');
        pages.push({
          name: rel,
          path: n.path,
          serveUrl: `/serve/${rel}`,
          size: n.size,
          modifiedAt: n.modifiedAt,
        });
      } else if (n.children) {
        walk(n.children);
      }
    }
  };
  walk(nodes);
  return pages;
}

export function resolveServedWebFile(relativeRequestPath: string): {
  hostPath: string;
  virtualPath: string;
  ext: string;
} | null {
  initVmFilesystem();
  const wwwRootHost = resolveVmPath('/workspace/www').hostPath;
  const cleaned = (relativeRequestPath || '').replace(/^\/+/, '') || 'index.html';
  const targetVirtual = `/workspace/www/${cleaned}`;
  const { hostPath, virtualPath } = resolveVmPath(targetVirtual);

  if (hostPath !== wwwRootHost && !hostPath.startsWith(wwwRootHost + path.sep)) {
    return null;
  }

  if (fs.existsSync(hostPath) && fs.statSync(hostPath).isDirectory()) {
    const idxHost = path.join(hostPath, 'index.html');
    if (fs.existsSync(idxHost) && fs.statSync(idxHost).isFile()) {
      return {
        hostPath: idxHost,
        virtualPath: `${virtualPath.replace(/\/+$/, '')}/index.html`,
        ext: '.html',
      };
    }
    return null;
  }

  if (!fs.existsSync(hostPath) || !fs.statSync(hostPath).isFile()) {
    return null;
  }

  return {
    hostPath,
    virtualPath,
    ext: path.extname(hostPath).toLowerCase(),
  };
}

export function exportPortableWorkspaceBundle(): {
  format: 'linuxvm-bundle/v1';
  exportedAt: string;
  selfUi: SelfUiConfig;
  gasRegistry: GasAppEntry[];
  wwwFiles: Array<{ name: string; content: string }>;
} {
  initVmFilesystem();
  const pages = listServedPages().slice(0, 25);
  const wwwFiles: Array<{ name: string; content: string }> = [];
  for (const p of pages) {
    try {
      const f = readVmFile(p.path);
      wwwFiles.push({ name: p.name, content: f.content });
    } catch {
      // skip binary or oversized file
    }
  }
  return {
    format: 'linuxvm-bundle/v1',
    exportedAt: new Date().toISOString(),
    selfUi: readSelfUiConfig(),
    gasRegistry: readGasRegistry(),
    wwwFiles,
  };
}

export function importPortableWorkspaceBundle(bundle: unknown): {
  selfUi: SelfUiConfig;
  gasRegistry: GasAppEntry[];
  restoredWwwCount: number;
  quota: VmQuota;
} {
  if (!bundle || typeof bundle !== 'object') {
    throw new Error('Invalid workspace bundle payload.');
  }
  const obj = bundle as {
    selfUi?: unknown;
    gasRegistry?: unknown;
    wwwFiles?: Array<{ name?: string; content?: string }>;
  };

  const selfUi = obj.selfUi ? saveSelfUiConfig(obj.selfUi, 'user') : readSelfUiConfig();
  const gasSynced = Array.isArray(obj.gasRegistry)
    ? syncGasFilesToVm(obj.gasRegistry as GasAppEntry[])
    : { registry: readGasRegistry(), stateSpace: readGasStateSpace() };

  let restoredWwwCount = 0;
  if (Array.isArray(obj.wwwFiles)) {
    for (const item of obj.wwwFiles.slice(0, 25)) {
      if (typeof item?.name === 'string' && typeof item?.content === 'string') {
        const cleanName = item.name.replace(/^\/+/, '');
        if (!cleanName || cleanName.includes('..')) continue;
        writeVmFile(`/workspace/www/${cleanName}`, item.content, 'user');
        restoredWwwCount += 1;
      }
    }
  }

  return {
    selfUi,
    gasRegistry: gasSynced.registry,
    restoredWwwCount,
    quota: getVmQuota(),
  };
}

export function getVmQuota(): VmQuota {
  initVmFilesystem();
  let usedBytes = 0;
  let fileCount = 0;
  let dirCount = 0;

  function walk(current: string, depth: number): void {
    if (depth > 12) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        dirCount += 1;
        walk(full, depth + 1);
      } else if (entry.isFile()) {
        fileCount += 1;
        try {
          usedBytes += fs.statSync(full).size;
        } catch {
          // ignore transient file
        }
      }
    }
  }

  walk(VM_ROOT, 0);
  const automindHost = resolveVmPath('/workspace/AutoMind').hostPath;
  const automindCloned = fs.existsSync(automindHost) && fs.statSync(automindHost).isDirectory();

  return {
    usedBytes,
    quotaBytes: VM_QUOTA_BYTES,
    usedPercent: Math.min(100, Number(((usedBytes / VM_QUOTA_BYTES) * 100).toFixed(2))),
    fileCount,
    dirCount,
    mountRoot: '/workspace',
    kernel: `${os.type()} ${os.release()} (${os.arch()})`,
    hostname: 'linuxvm-node-01',
    uptimeSeconds: Math.floor((Date.now() - VM_BOOT_TIME) / 1000),
    automindCloned,
  };
}

export function listVmTree(virtualDir = '/', maxDepth = 4): VmFsNode[] {
  initVmFilesystem();
  const { hostPath, virtualPath } = resolveVmPath(virtualDir);
  if (!fs.existsSync(hostPath)) return [];

  function build(dirHost: string, dirVirt: string, depth: number): VmFsNode[] {
    if (depth > maxDepth) return [];
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dirHost, { withFileTypes: true });
    } catch {
      return [];
    }

    const sorted = entries
      .filter((e) => e.name !== '.git')
      .sort((a, b) => {
        if (a.isDirectory() && !b.isDirectory()) return -1;
        if (!a.isDirectory() && b.isDirectory()) return 1;
        return a.name.localeCompare(b.name);
      });

    const nodes: VmFsNode[] = [];
    for (const entry of sorted.slice(0, 120)) {
      if (entry.isSymbolicLink()) continue;
      const childHost = path.join(dirHost, entry.name);
      const childVirt = dirVirt === '/' ? `/${entry.name}` : `${dirVirt}/${entry.name}`;
      let stats: fs.Stats;
      try {
        stats = fs.statSync(childHost);
      } catch {
        continue;
      }
      if (entry.isDirectory()) {
        nodes.push({
          name: entry.name,
          path: childVirt,
          type: 'directory',
          size: 0,
          modifiedAt: stats.mtime.toISOString(),
          children: build(childHost, childVirt, depth + 1),
        });
      } else {
        nodes.push({
          name: entry.name,
          path: childVirt,
          type: 'file',
          size: stats.size,
          modifiedAt: stats.mtime.toISOString(),
        });
      }
    }
    return nodes;
  }

  return build(hostPath, virtualPath, 0);
}

export function readVmFile(virtualPath: string): { path: string; content: string; size: number } {
  initVmFilesystem();
  const { hostPath, virtualPath: normPath } = resolveVmPath(virtualPath);
  if (!fs.existsSync(hostPath)) {
    throw new Error(`File not found: ${normPath}`);
  }
  const stat = fs.statSync(hostPath);
  if (stat.isDirectory()) {
    throw new Error(`Path is a directory: ${normPath}`);
  }
  if (stat.size > 1024 * 1024) {
    throw new Error(`File exceeds 1 MiB inline read limit (${stat.size} bytes): ${normPath}`);
  }
  return {
    path: normPath,
    content: fs.readFileSync(hostPath, 'utf8'),
    size: stat.size,
  };
}

export function writeVmFile(
  virtualPath: string,
  content: string,
  source: SelfUiConfig['updatedBy'] = 'user'
): { path: string; size: number; quota: VmQuota } {
  initVmFilesystem();
  const quotaBefore = getVmQuota();
  const incomingBytes = Buffer.byteLength(content, 'utf8');
  if (incomingBytes > 2 * 1024 * 1024) {
    throw new Error('Single file write limit is 2 MiB.');
  }
  if (quotaBefore.usedBytes + incomingBytes > VM_QUOTA_BYTES) {
    throw new Error(
      `Disk quota exceeded (${Math.round(quotaBefore.usedBytes / 1024 / 1024)} MiB / 256 MiB).`
    );
  }

  const { hostPath, virtualPath: normPath } = resolveVmPath(virtualPath);
  fs.mkdirSync(path.dirname(hostPath), { recursive: true });
  fs.writeFileSync(hostPath, content, 'utf8');

  if (normPath === '/workspace/self_ui.json') {
    vmEvents.emit('self_ui_updated', { source, timestamp: new Date().toISOString() });
  } else if (normPath.startsWith('/etc/gas/') || normPath.startsWith('/mnt/gas/')) {
    vmEvents.emit('gas_updated', { path: normPath, timestamp: new Date().toISOString() });
  } else {
    vmEvents.emit('fs_updated', { path: normPath, timestamp: new Date().toISOString() });
  }

  return {
    path: normPath,
    size: incomingBytes,
    quota: getVmQuota(),
  };
}

export function deleteVmFile(virtualPath: string): { path: string; quota: VmQuota } {
  initVmFilesystem();
  const { hostPath, virtualPath: normPath } = resolveVmPath(virtualPath);
  const protectedPaths = ['/', '/workspace', '/etc', '/etc/gas', '/mnt', '/mnt/gas', '/workspace/self_ui.json'];
  if (protectedPaths.includes(normPath)) {
    throw new Error(`Protected system path cannot be deleted: ${normPath}`);
  }
  if (!fs.existsSync(hostPath)) {
    throw new Error(`Path not found: ${normPath}`);
  }
  fs.rmSync(hostPath, { recursive: true, force: true });
  vmEvents.emit('fs_updated', { path: normPath, timestamp: new Date().toISOString() });
  return { path: normPath, quota: getVmQuota() };
}

export function validateSelfUiConfig(candidate: unknown): SelfUiConfig {
  if (!candidate || typeof candidate !== 'object') {
    throw new Error('self_ui.json must be a JSON object.');
  }
  const obj = candidate as Record<string, unknown>;
  const title = typeof obj.title === 'string' && obj.title.trim() ? obj.title.trim().slice(0, 80) : 'LinuxVM Studio';
  const subtitle =
    typeof obj.subtitle === 'string'
      ? obj.subtitle.trim().slice(0, 320)
      : DEFAULT_SELF_UI.subtitle;
  const accentColor =
    typeof obj.accentColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(obj.accentColor.trim())
      ? obj.accentColor.trim()
      : '#3b82f6';
  const layoutMode =
    obj.layoutMode === 'grid' || obj.layoutMode === 'split' || obj.layoutMode === 'compact'
      ? obj.layoutMode
      : 'grid';

  const rawWidgets = Array.isArray(obj.widgets) ? obj.widgets.slice(0, 16) : [];
  const widgets = rawWidgets
    .filter((w): w is Record<string, unknown> => Boolean(w && typeof w === 'object'))
    .map((w, idx) => ({
      id: typeof w.id === 'string' && w.id.trim() ? w.id.trim().slice(0, 64) : `widget-${idx + 1}`,
      title: typeof w.title === 'string' && w.title.trim() ? w.title.trim().slice(0, 80) : `Widget ${idx + 1}`,
      description: typeof w.description === 'string' ? w.description.trim().slice(0, 220) : '',
      kind: (['metric', 'notes', 'command_output', 'ontology_card', 'automind_status'].includes(
        String(w.kind)
      )
        ? w.kind
        : 'notes') as SelfUiConfig['widgets'][number]['kind'],
      value: typeof w.value === 'string' ? w.value.slice(0, 120) : undefined,
      unit: typeof w.unit === 'string' ? w.unit.slice(0, 48) : undefined,
      command: typeof w.command === 'string' ? w.command.slice(0, 240) : undefined,
      gasAddress: typeof w.gasAddress === 'string' ? w.gasAddress.slice(0, 120) : undefined,
      body: typeof w.body === 'string' ? w.body.slice(0, 1200) : undefined,
    }));

  const rawActions = Array.isArray(obj.actions) ? obj.actions.slice(0, 12) : [];
  const actions = rawActions
    .filter((a): a is Record<string, unknown> => Boolean(a && typeof a === 'object'))
    .map((a, idx) => ({
      id: typeof a.id === 'string' && a.id.trim() ? a.id.trim().slice(0, 64) : `action-${idx + 1}`,
      label: typeof a.label === 'string' && a.label.trim() ? a.label.trim().slice(0, 48) : `Action ${idx + 1}`,
      description: typeof a.description === 'string' ? a.description.trim().slice(0, 200) : '',
      type: (['vm_command', 'mcp_tool', 'ai_prompt'].includes(String(a.type))
        ? a.type
        : 'vm_command') as SelfUiConfig['actions'][number]['type'],
      payload: typeof a.payload === 'string' ? a.payload.slice(0, 1000) : '',
      variant: (['primary', 'secondary', 'danger'].includes(String(a.variant))
        ? a.variant
        : 'secondary') as 'primary' | 'secondary' | 'danger',
    }));

  return {
    schemaVersion: typeof obj.schemaVersion === 'string' ? obj.schemaVersion : '1.0.0',
    title,
    subtitle,
    accentColor,
    layoutMode,
    widgets,
    actions,
    updatedAt: new Date().toISOString(),
    updatedBy: (['system', 'user', 'ai', 'mcp', 'github'].includes(String(obj.updatedBy))
      ? obj.updatedBy
      : 'user') as SelfUiConfig['updatedBy'],
  };
}

export function readSelfUiConfig(): SelfUiConfig {
  initVmFilesystem();
  try {
    const raw = readVmFile('/workspace/self_ui.json').content;
    return validateSelfUiConfig(JSON.parse(raw));
  } catch {
    return DEFAULT_SELF_UI;
  }
}

export function saveSelfUiConfig(
  nextConfig: unknown,
  updatedBy: SelfUiConfig['updatedBy'] = 'user'
): SelfUiConfig {
  const validated = validateSelfUiConfig(nextConfig);
  validated.updatedBy = updatedBy;
  validated.updatedAt = new Date().toISOString();
  writeVmFile('/workspace/self_ui.json', JSON.stringify(validated, null, 2), updatedBy);
  return validated;
}

export function sanitizeSlug(val: string): string {
  return val
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'app';
}

export function readGasRegistry(): GasAppEntry[] {
  initVmFilesystem();
  try {
    const raw = readVmFile('/etc/gas/registry.json').content;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed.apps) ? parsed.apps : DEFAULT_GAS_APPS;
  } catch {
    return DEFAULT_GAS_APPS;
  }
}

export function readGasStateSpace(): GasStateSpace {
  initVmFilesystem();
  try {
    const raw = readVmFile('/etc/gas/state_space.json').content;
    return JSON.parse(raw) as GasStateSpace;
  } catch {
    return {
      version: '1.0.0',
      namespace: 'gas://linuxvm',
      mountRoot: '/mnt/gas',
      updatedAt: new Date().toISOString(),
      nodes: [],
    };
  }
}

export function syncGasFilesToVm(apps: GasAppEntry[]): {
  registry: GasAppEntry[];
  stateSpace: GasStateSpace;
} {
  const normalizedApps: GasAppEntry[] = apps.map((app) => {
    const domain = sanitizeSlug(app.domain || 'apps');
    const appSlug = sanitizeSlug(app.appSlug || app.name || 'service');
    const ontologicalAddress = `gas://${domain}/${appSlug}@v1`;
    const mountPath = `/mnt/gas/${domain}/${appSlug}/ontology.json`;
    return {
      ...app,
      domain,
      appSlug,
      ontologicalAddress,
      mountPath,
      updatedAt: app.updatedAt || new Date().toISOString(),
      createdAt: app.createdAt || new Date().toISOString(),
    };
  });

  // Mount ontology.json files for mounted or routed apps inside /mnt/gas/<domain>/<app>/ontology.json
  for (const app of normalizedApps) {
    if (app.status === 'mounted' || app.status === 'routed') {
      const ontologyDoc = {
        schema: 'gas.ontology/v1',
        ontologicalAddress: app.ontologicalAddress,
        domain: app.domain,
        appSlug: app.appSlug,
        name: app.name,
        description: app.description,
        routeEndpoint: app.routeEndpoint,
        repoUrl: app.repoUrl,
        capabilities: app.capabilities,
        status: app.status,
        mountedAt: app.updatedAt,
      };
      writeFileConfinedSync(app.mountPath, JSON.stringify(ontologyDoc, null, 2));
    }
  }

  const stateSpace: GasStateSpace = {
    version: '1.0.0',
    namespace: 'gas://linuxvm',
    mountRoot: '/mnt/gas',
    updatedAt: new Date().toISOString(),
    nodes: normalizedApps.map((app) => ({
      address: app.ontologicalAddress,
      mountPath: app.mountPath,
      routeEndpoint: app.routeEndpoint,
      status: app.status,
      domain: app.domain,
      appSlug: app.appSlug,
    })),
  };

  writeFileConfinedSync(
    '/etc/gas/registry.json',
    JSON.stringify({ version: '1.0.0', updatedAt: new Date().toISOString(), apps: normalizedApps }, null, 2)
  );
  writeFileConfinedSync('/etc/gas/state_space.json', JSON.stringify(stateSpace, null, 2));
  vmEvents.emit('gas_updated', { count: normalizedApps.length, timestamp: new Date().toISOString() });

  return { registry: normalizedApps, stateSpace };
}

export function upsertGasAppInVm(entry: Partial<GasAppEntry> & { name: string; domain: string; appSlug?: string }): {
  app: GasAppEntry;
  registry: GasAppEntry[];
  stateSpace: GasStateSpace;
} {
  const current = readGasRegistry();
  const domain = sanitizeSlug(entry.domain);
  const appSlug = sanitizeSlug(entry.appSlug || entry.name);
  const id = entry.id && /^[a-zA-Z0-9_-]+$/.test(entry.id) ? entry.id : `${domain}-${appSlug}`;
  const existingIdx = current.findIndex((a) => a.id === id || (a.domain === domain && a.appSlug === appSlug));
  const now = new Date().toISOString();

  const nextApp: GasAppEntry = {
    id,
    domain,
    appSlug,
    name: entry.name.trim().slice(0, 80),
    description: (entry.description || '').trim().slice(0, 300),
    ontologicalAddress: `gas://${domain}/${appSlug}@v1`,
    mountPath: `/mnt/gas/${domain}/${appSlug}/ontology.json`,
    routeEndpoint: (entry.routeEndpoint || `/mnt/gas/${domain}/${appSlug}`).trim().slice(0, 160),
    repoUrl: (entry.repoUrl || '').trim().slice(0, 240),
    capabilities: Array.isArray(entry.capabilities)
      ? entry.capabilities.map((c) => String(c).trim().slice(0, 48)).filter(Boolean).slice(0, 10)
      : ['vm-service'],
    status: entry.status || 'mounted',
    ownerId: entry.ownerId || 'system',
    createdAt: existingIdx >= 0 ? current[existingIdx].createdAt || now : now,
    updatedAt: now,
  };

  const nextList = [...current];
  if (existingIdx >= 0) {
    nextList[existingIdx] = nextApp;
  } else {
    nextList.push(nextApp);
  }

  const synced = syncGasFilesToVm(nextList);
  return { app: nextApp, ...synced };
}

// ============================================================================
// REAL LINUX CONFINED COMMAND EXECUTOR (NO shell: true, NO exec())
// ============================================================================

const REAL_BINARIES: Record<string, string[]> = {
  git: ['/usr/bin/git', '/usr/local/bin/git'],
  python3: ['/usr/bin/python3', '/usr/local/bin/python3'],
  python: ['/usr/bin/python3', '/usr/local/bin/python3'],
  node: ['/usr/local/bin/node', '/usr/bin/node'],
  uname: ['/usr/bin/uname', '/bin/uname'],
  date: ['/usr/bin/date', '/bin/date'],
  id: ['/usr/bin/id', '/bin/id'],
  whoami: ['/usr/bin/whoami', '/bin/whoami'],
  sha256sum: ['/usr/bin/sha256sum'],
  sort: ['/usr/bin/sort'],
  uniq: ['/usr/bin/uniq'],
  diff: ['/usr/bin/diff'],
  tar: ['/usr/bin/tar', '/bin/tar'],
  gzip: ['/usr/bin/gzip', '/bin/gzip'],
  awk: ['/usr/bin/awk'],
  sed: ['/usr/bin/sed', '/bin/sed'],
};

function findRealBinary(cmd: string): string | null {
  const candidates = REAL_BINARIES[cmd];
  if (!candidates) return null;
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

/**
 * POSIX-like command tokenizer supporting single quotes, double quotes, and escapes.
 */
function tokenizeCommand(input: string): string[] {
  const tokens: string[] = [];
  let current = '';
  let quote: "'" | '"' | null = null;
  let escape = false;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (escape) {
      current += ch;
      escape = false;
      continue;
    }
    if (ch === '\\' && quote !== "'") {
      escape = true;
      continue;
    }
    if (quote) {
      if (ch === quote) {
        quote = null;
      } else {
        current += ch;
      }
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      continue;
    }
    if (/\s/.test(ch)) {
      if (current.length > 0) {
        tokens.push(current);
        current = '';
      }
      continue;
    }
    if (ch === '>' || ch === '|') {
      if (current.length > 0) {
        tokens.push(current);
        current = '';
      }
      if (ch === '>' && input[i + 1] === '>') {
        tokens.push('>>');
        i += 1;
      } else {
        tokens.push(ch);
      }
      continue;
    }
    current += ch;
  }
  if (current.length > 0) tokens.push(current);
  return tokens;
}

function validateGitUrl(urlStr: string): string {
  let parsed: URL;
  try {
    parsed = new URL(urlStr);
  } catch {
    throw new Error(`Invalid repository URL: ${urlStr}`);
  }
  if (parsed.protocol !== 'https:') {
    throw new Error('Only https:// git repository URLs are allowed inside LinuxVM.');
  }
  const allowedHosts = ['github.com', 'gitlab.com', 'huggingface.co', 'codeberg.org'];
  if (!allowedHosts.includes(parsed.hostname.toLowerCase())) {
    throw new Error(`Git host '${parsed.hostname}' is not in the LinuxVM allowlist (${allowedHosts.join(', ')}).`);
  }
  return parsed.toString();
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes}B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)}K`;
  return `${(bytes / (1024 * 1024)).toFixed(1)}M`;
}

function runRealBinary(
  binPath: string,
  args: string[],
  cwdHost: string,
  stdinText?: string
): Promise<{ stdout: string; stderr: string; exitCode: number }> {
  return new Promise((resolve) => {
    const sanitizedEnv: NodeJS.ProcessEnv = {
      PATH: '/usr/local/bin:/usr/bin:/bin',
      HOME: resolveVmPath('/home/linuxvm').hostPath,
      USER: 'linuxvm',
      LANG: 'C.UTF-8',
      TERM: 'xterm-256color',
      PYTHONUNBUFFERED: '1',
      GIT_TERMINAL_PROMPT: '0',
    };

    const child = spawn(binPath, args, {
      shell: false,
      cwd: cwdHost,
      env: sanitizedEnv,
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';
    const MAX_OUTPUT = 128 * 1024;
    let timedOut = false;

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
    }, 45_000);

    child.stdout.on('data', (chunk: Buffer) => {
      if (stdout.length < MAX_OUTPUT) {
        stdout += chunk.toString('utf8');
      }
    });

    child.stderr.on('data', (chunk: Buffer) => {
      if (stderr.length < MAX_OUTPUT) {
        stderr += chunk.toString('utf8');
      }
    });

    if (stdinText !== undefined) {
      child.stdin.write(stdinText);
    }
    child.stdin.end();

    child.on('error', (err) => {
      clearTimeout(timer);
      resolve({ stdout, stderr: `${stderr}\n${err.message}`.trim(), exitCode: 1 });
    });

    child.on('close', (code) => {
      clearTimeout(timer);
      if (timedOut) {
        resolve({ stdout, stderr: `${stderr}\nProcess terminated: 45s execution timeout reached.`.trim(), exitCode: 124 });
        return;
      }
      resolve({ stdout, stderr, exitCode: code ?? 0 });
    });
  });
}

function rewriteArgToConfinedHostPath(arg: string, cwdVirt: string): string {
  // Rewrite virtual absolute paths (/workspace/..., /etc/gas/..., /mnt/gas/...) to real host paths strictly inside VM_ROOT
  if (arg.startsWith('/')) {
    return resolveVmPath(arg, cwdVirt).hostPath;
  }
  if (arg.includes('..')) {
    return resolveVmPath(arg, cwdVirt).hostPath;
  }
  return arg;
}

async function executeSingleSegment(
  rawTokens: string[],
  cwdVirt: string,
  stdinText?: string
): Promise<{ stdout: string; stderr: string; exitCode: number; nextCwd: string; uiChanged?: boolean }> {
  if (rawTokens.length === 0) {
    return { stdout: '', stderr: '', exitCode: 0, nextCwd: cwdVirt };
  }

  // Handle output redirection (> or >>) cleanly inside VM_ROOT
  let redirectMode: '>' | '>>' | null = null;
  let redirectTarget: string | null = null;
  const tokens: string[] = [];

  for (let i = 0; i < rawTokens.length; i++) {
    if (rawTokens[i] === '>' || rawTokens[i] === '>>') {
      redirectMode = rawTokens[i] as '>' | '>>';
      redirectTarget = rawTokens[i + 1] || null;
      break;
    }
    tokens.push(rawTokens[i]);
  }

  const cmd = tokens[0];
  const args = tokens.slice(1);
  let stdout = '';
  let stderr = '';
  let exitCode = 0;
  let nextCwd = cwdVirt;
  let uiChanged = false;

  const finalize = () => {
    if (redirectMode && redirectTarget) {
      try {
        const { virtualPath } = resolveVmPath(redirectTarget, nextCwd);
        const existing =
          redirectMode === '>>' && fs.existsSync(resolveVmPath(virtualPath).hostPath)
            ? readVmFile(virtualPath).content
            : '';
        writeVmFile(virtualPath, existing + stdout, 'user');
        if (virtualPath === '/workspace/self_ui.json') uiChanged = true;
        stdout = '';
      } catch (err) {
        stderr = err instanceof Error ? err.message : String(err);
        exitCode = 1;
      }
    }
    // Strip host VM_ROOT prefix from any output so the VM appears as clean root /
    const cleanOut = stdout.split(VM_ROOT).join('');
    const cleanErr = stderr.split(VM_ROOT).join('');
    return { stdout: cleanOut, stderr: cleanErr, exitCode, nextCwd, uiChanged };
  };

  try {
    // 1. Confined Built-in Linux Commands
    switch (cmd) {
      case 'help': {
        stdout = [
          'LinuxVM Real Shell — Confined POSIX & Native Linux Toolchain',
          '',
          'Filesystem:  ls [-la], cd, pwd, cat, mkdir, touch, rm [-rf], cp, mv, echo, find, grep, head, tail, wc, tree, du, df',
          'Real Tools:  git (clone https://github.com/..., status, log, diff), python3, node, uname, date, whoami, sha256sum, sort, uniq, awk, sed',
          'GAS CLI:     gas list | gas inspect <domain/app> | gas state',
          'AutoMind:    git clone --depth 1 https://github.com/zjunlp/AutoMind.git /workspace/AutoMind',
          '',
        ].join('\n');
        return finalize();
      }
      case 'pwd': {
        stdout = `${cwdVirt}\n`;
        return finalize();
      }
      case 'cd': {
        const target = args[0] || '/workspace';
        const { virtualPath, hostPath } = resolveVmPath(target, cwdVirt);
        if (!fs.existsSync(hostPath) || !fs.statSync(hostPath).isDirectory()) {
          stderr = `cd: no such directory: ${target}\n`;
          exitCode = 1;
        } else {
          nextCwd = virtualPath;
        }
        return finalize();
      }
      case 'ls': {
        const flags = args.filter((a) => a.startsWith('-')).join('');
        const showLong = flags.includes('l');
        const showAll = flags.includes('a');
        const targetArg = args.find((a) => !a.startsWith('-')) || cwdVirt;
        const { hostPath, virtualPath } = resolveVmPath(targetArg, cwdVirt);
        if (!fs.existsSync(hostPath)) {
          stderr = `ls: cannot access '${targetArg}': No such file or directory\n`;
          exitCode = 1;
          return finalize();
        }
        const st = fs.statSync(hostPath);
        if (!st.isDirectory()) {
          stdout = showLong
            ? `-rw-r--r-- 1 linuxvm linuxvm ${String(st.size).padStart(8)} ${st.mtime.toISOString().slice(0, 16)} ${virtualPath}\n`
            : `${path.basename(virtualPath)}\n`;
          return finalize();
        }
        const entries = fs
          .readdirSync(hostPath, { withFileTypes: true })
          .filter((e) => showAll || !e.name.startsWith('.'))
          .sort((a, b) => a.name.localeCompare(b.name));

        if (showLong) {
          stdout =
            entries
              .map((e) => {
                const full = path.join(hostPath, e.name);
                const s = fs.statSync(full);
                const mode = e.isDirectory() ? 'drwxr-xr-x' : '-rw-r--r--';
                const label = e.isDirectory() ? `${e.name}/` : e.name;
                return `${mode} 1 linuxvm linuxvm ${String(s.size).padStart(8)} ${s.mtime.toISOString().slice(0, 16).replace('T', ' ')} ${label}`;
              })
              .join('\n') + (entries.length ? '\n' : '');
        } else {
          stdout = entries.map((e) => (e.isDirectory() ? `${e.name}/` : e.name)).join('  ') + (entries.length ? '\n' : '');
        }
        return finalize();
      }
      case 'cat': {
        if (args.length === 0 && stdinText !== undefined) {
          stdout = stdinText;
          return finalize();
        }
        if (args.length === 0) {
          stderr = 'cat: missing file operand\n';
          exitCode = 1;
          return finalize();
        }
        const chunks: string[] = [];
        for (const a of args) {
          const { virtualPath } = resolveVmPath(a, cwdVirt);
          chunks.push(readVmFile(virtualPath).content);
        }
        stdout = chunks.join('');
        if (stdout && !stdout.endsWith('\n')) stdout += '\n';
        return finalize();
      }
      case 'echo': {
        stdout = `${args.join(' ')}\n`;
        return finalize();
      }
      case 'mkdir': {
        const paths = args.filter((a) => !a.startsWith('-'));
        if (paths.length === 0) {
          stderr = 'mkdir: missing operand\n';
          exitCode = 1;
          return finalize();
        }
        for (const p of paths) {
          const { hostPath } = resolveVmPath(p, cwdVirt);
          fs.mkdirSync(hostPath, { recursive: true });
        }
        vmEvents.emit('fs_updated', { timestamp: new Date().toISOString() });
        return finalize();
      }
      case 'touch': {
        if (args.length === 0) {
          stderr = 'touch: missing file operand\n';
          exitCode = 1;
          return finalize();
        }
        for (const p of args) {
          const { hostPath, virtualPath } = resolveVmPath(p, cwdVirt);
          if (!fs.existsSync(hostPath)) {
            writeVmFile(virtualPath, '', 'user');
          } else {
            const now = new Date();
            fs.utimesSync(hostPath, now, now);
          }
        }
        return finalize();
      }
      case 'rm': {
        const targets = args.filter((a) => !a.startsWith('-'));
        if (targets.length === 0) {
          stderr = 'rm: missing operand\n';
          exitCode = 1;
          return finalize();
        }
        for (const t of targets) {
          const { virtualPath } = resolveVmPath(t, cwdVirt);
          deleteVmFile(virtualPath);
        }
        return finalize();
      }
      case 'cp':
      case 'mv': {
        const paths = args.filter((a) => !a.startsWith('-'));
        if (paths.length < 2) {
          stderr = `${cmd}: missing destination file operand\n`;
          exitCode = 1;
          return finalize();
        }
        const src = resolveVmPath(paths[0], cwdVirt);
        let dst = resolveVmPath(paths[1], cwdVirt);
        if (fs.existsSync(dst.hostPath) && fs.statSync(dst.hostPath).isDirectory()) {
          dst = resolveVmPath(path.posix.join(dst.virtualPath, path.basename(src.virtualPath)), cwdVirt);
        }
        fs.mkdirSync(path.dirname(dst.hostPath), { recursive: true });
        if (cmd === 'cp') {
          fs.cpSync(src.hostPath, dst.hostPath, { recursive: true });
        } else {
          fs.renameSync(src.hostPath, dst.hostPath);
        }
        if (dst.virtualPath === '/workspace/self_ui.json') uiChanged = true;
        vmEvents.emit('fs_updated', { timestamp: new Date().toISOString() });
        return finalize();
      }
      case 'head':
      case 'tail': {
        let count = 20;
        let target: string | null = null;
        for (let i = 0; i < args.length; i++) {
          if (args[i] === '-n' && args[i + 1]) {
            count = Math.min(500, Math.max(1, Number(args[i + 1]) || 20));
            i += 1;
          } else if (!args[i].startsWith('-')) {
            target = args[i];
          }
        }
        const text = target ? readVmFile(resolveVmPath(target, cwdVirt).virtualPath).content : stdinText || '';
        const lines = text.split('\n');
        const sliced = cmd === 'head' ? lines.slice(0, count) : lines.slice(-count);
        stdout = `${sliced.join('\n')}\n`;
        return finalize();
      }
      case 'wc': {
        const target = args.find((a) => !a.startsWith('-'));
        const text = target ? readVmFile(resolveVmPath(target, cwdVirt).virtualPath).content : stdinText || '';
        const lines = text ? text.split('\n').length : 0;
        const words = text.trim() ? text.trim().split(/\s+/).length : 0;
        const bytes = Buffer.byteLength(text, 'utf8');
        stdout = `${lines} ${words} ${bytes}${target ? ` ${target}` : ''}\n`;
        return finalize();
      }
      case 'grep': {
        const nonFlags = args.filter((a) => !a.startsWith('-'));
        const ignoreCase = args.some((a) => a.startsWith('-') && a.includes('i'));
        const pattern = nonFlags[0];
        if (!pattern) {
          stderr = 'grep: missing pattern\n';
          exitCode = 1;
          return finalize();
        }
        const target = nonFlags[1];
        const text = target ? readVmFile(resolveVmPath(target, cwdVirt).virtualPath).content : stdinText || '';
        const needle = ignoreCase ? pattern.toLowerCase() : pattern;
        const matches = text
          .split('\n')
          .filter((line) => (ignoreCase ? line.toLowerCase() : line).includes(needle));
        stdout = matches.length ? `${matches.join('\n')}\n` : '';
        exitCode = matches.length ? 0 : 1;
        return finalize();
      }
      case 'find': {
        const target = args.find((a) => !a.startsWith('-')) || cwdVirt;
        const nameIdx = args.indexOf('-name');
        const namePattern = nameIdx >= 0 ? args[nameIdx + 1] : null;
        const nodes = listVmTree(resolveVmPath(target, cwdVirt).virtualPath, 5);
        const results: string[] = [];
        const walk = (list: VmFsNode[]) => {
          for (const n of list) {
            if (!namePattern || n.name.includes(namePattern.replace(/\*/g, ''))) {
              results.push(n.path);
            }
            if (n.children) walk(n.children);
          }
        };
        walk(nodes);
        stdout = results.join('\n') + (results.length ? '\n' : '');
        return finalize();
      }
      case 'tree': {
        const target = args.find((a) => !a.startsWith('-')) || cwdVirt;
        const { virtualPath } = resolveVmPath(target, cwdVirt);
        const nodes = listVmTree(virtualPath, 3);
        const lines: string[] = [virtualPath];
        const render = (list: VmFsNode[], prefix: string) => {
          list.forEach((n, idx) => {
            const isLast = idx === list.length - 1;
            lines.push(`${prefix}${isLast ? '└── ' : '├── '}${n.name}${n.type === 'directory' ? '/' : ''}`);
            if (n.children && n.children.length > 0) {
              render(n.children, `${prefix}${isLast ? '    ' : '│   '}`);
            }
          });
        };
        render(nodes, '');
        stdout = `${lines.join('\n')}\n`;
        return finalize();
      }
      case 'du': {
        const target = args.find((a) => !a.startsWith('-')) || cwdVirt;
        const { hostPath, virtualPath } = resolveVmPath(target, cwdVirt);
        let bytes = 0;
        const countDir = (p: string, depth: number) => {
          if (depth > 10) return;
          const st = fs.statSync(p);
          if (st.isFile()) {
            bytes += st.size;
            return;
          }
          for (const entry of fs.readdirSync(p, { withFileTypes: true })) {
            if (entry.isSymbolicLink()) continue;
            countDir(path.join(p, entry.name), depth + 1);
          }
        };
        if (fs.existsSync(hostPath)) countDir(hostPath, 0);
        stdout = `${formatBytes(bytes)}\t${virtualPath}\n`;
        return finalize();
      }
      case 'df': {
        const q = getVmQuota();
        const avail = Math.max(0, q.quotaBytes - q.usedBytes);
        stdout = [
          'Filesystem      Size    Used   Avail  Use% Mounted on',
          `/dev/linuxvm0  ${formatBytes(q.quotaBytes).padStart(5)}  ${formatBytes(q.usedBytes).padStart(6)}  ${formatBytes(avail).padStart(6)}  ${String(Math.round(q.usedPercent)).padStart(3)}% /workspace`,
          '',
        ].join('\n');
        return finalize();
      }
      case 'gas': {
        const sub = args[0] || 'list';
        if (sub === 'list') {
          const reg = readGasRegistry();
          stdout =
            reg
              .map((a) => `${a.ontologicalAddress.padEnd(28)} ${a.status.padEnd(10)} ${a.mountPath} -> ${a.routeEndpoint}`)
              .join('\n') + '\n';
        } else if (sub === 'state') {
          stdout = `${JSON.stringify(readGasStateSpace(), null, 2)}\n`;
        } else {
          stdout = 'Usage: gas list | gas state\n';
        }
        return finalize();
      }
      case 'env': {
        stdout = [
          'USER=linuxvm',
          'HOME=/home/linuxvm',
          `PWD=${cwdVirt}`,
          'GAS_MOUNT_ROOT=/mnt/gas',
          'STUDIO_UI_CONFIG=/workspace/self_ui.json',
          'SHELL=/bin/linuxvm-sh',
          '',
        ].join('\n');
        return finalize();
      }
      case 'which': {
        const qCmd = args[0];
        if (!qCmd) {
          exitCode = 1;
        } else {
          const found = findRealBinary(qCmd);
          stdout = found ? `${found}\n` : '';
          if (!found) exitCode = 1;
        }
        return finalize();
      }
      case 'clear': {
        stdout = '__CLEAR__';
        return finalize();
      }
      default:
        break;
    }

    // 2. Real Linux Native Binaries (execFile/spawn with shell: false)
    const binPath = findRealBinary(cmd);
    if (!binPath) {
      stderr = `linuxvm-sh: ${cmd}: command not found (type 'help' to see available Linux binaries)\n`;
      exitCode = 127;
      return finalize();
    }

    const cwdHost = resolveVmPath(cwdVirt).hostPath;
    let safeArgs = [...args];

    if (cmd === 'git') {
      const sub = args[0];
      const allowedGitSubs = [
        'clone',
        'status',
        'log',
        'branch',
        'diff',
        'show',
        'ls-files',
        'rev-parse',
        'remote',
        'pull',
        '--version',
      ];
      if (!sub || !allowedGitSubs.includes(sub)) {
        stderr = `git: subcommand '${sub || ''}' is restricted. Allowed: ${allowedGitSubs.join(', ')}\n`;
        exitCode = 1;
        return finalize();
      }
      // Block git config injection flags like -c core.sshCommand or --upload-pack
      if (args.some((a) => a === '-c' || a.startsWith('--upload-pack') || a.startsWith('--config'))) {
        stderr = 'git: unsafe config override flags are blocked.\n';
        exitCode = 1;
        return finalize();
      }
      if (sub === 'clone') {
        const nonFlagArgs = args.slice(1).filter((a) => !a.startsWith('-'));
        const urlArg = nonFlagArgs[0];
        if (!urlArg) {
          stderr = 'git clone: missing repository URL\n';
          exitCode = 1;
          return finalize();
        }
        const safeUrl = validateGitUrl(urlArg);
        const repoName = path.basename(new URL(safeUrl).pathname, '.git') || 'repo';
        const targetVirt = nonFlagArgs[1] || path.posix.join(cwdVirt, repoName);
        const { hostPath: targetHost } = resolveVmPath(targetVirt, cwdVirt);
        if (fs.existsSync(targetHost) && fs.readdirSync(targetHost).length > 0) {
          stderr = `git clone: destination path '${targetVirt}' already exists and is not empty.\n`;
          exitCode = 1;
          return finalize();
        }
        // Always shallow clone to respect 256MB VM quota cleanly
        safeArgs = ['clone', '--depth', '1', safeUrl, targetHost];
      } else {
        safeArgs = args.map((a) => (a.startsWith('/') || a.includes('..') ? rewriteArgToConfinedHostPath(a, cwdVirt) : a));
      }
    } else if (cmd === 'python3' || cmd === 'python' || cmd === 'node') {
      // Rewrite script file paths strictly into VM_ROOT
      safeArgs = args.map((a) => {
        if (a.startsWith('-')) return a;
        if (a.startsWith('/') || a.includes('..')) {
          return rewriteArgToConfinedHostPath(a, cwdVirt);
        }
        return a;
      });
    } else {
      safeArgs = args.map((a) => (a.startsWith('/') || a.includes('..') ? rewriteArgToConfinedHostPath(a, cwdVirt) : a));
    }

    const res = await runRealBinary(binPath, safeArgs, cwdHost, stdinText);
    stdout = res.stdout;
    stderr = res.stderr;
    exitCode = res.exitCode;

    if (cmd === 'git' && args[0] === 'clone' && exitCode === 0) {
      vmEvents.emit('fs_updated', { timestamp: new Date().toISOString() });
    }
    return finalize();
  } catch (err) {
    stderr = `${err instanceof Error ? err.message : String(err)}\n`;
    exitCode = 1;
    return finalize();
  }
}

export async function executeVmCommand(
  command: string,
  cwd = '/workspace'
): Promise<VmCommandResult> {
  initVmFilesystem();
  const started = Date.now();
  const trimmed = (command || '').trim();
  const normCwd = normalizeVirtualPath(cwd, '/workspace');

  if (!trimmed) {
    return {
      command: '',
      cwd: normCwd,
      stdout: '',
      stderr: '',
      exitCode: 0,
      durationMs: 0,
      quota: getVmQuota(),
    };
  }

  // Split by pipe | while respecting quotes
  const allTokens = tokenizeCommand(trimmed);
  const segments: string[][] = [];
  let currentSeg: string[] = [];
  for (const tok of allTokens) {
    if (tok === '|') {
      segments.push(currentSeg);
      currentSeg = [];
    } else {
      currentSeg.push(tok);
    }
  }
  if (currentSeg.length > 0) segments.push(currentSeg);

  let pipeInput: string | undefined = undefined;
  let lastStdout = '';
  let combinedStderr = '';
  let lastExitCode = 0;
  let currentCwd = normCwd;
  let uiChanged = false;

  for (const seg of segments) {
    const res = await executeSingleSegment(seg, currentCwd, pipeInput);
    pipeInput = res.stdout;
    lastStdout = res.stdout;
    if (res.stderr) combinedStderr += (combinedStderr ? '\n' : '') + res.stderr;
    lastExitCode = res.exitCode;
    currentCwd = res.nextCwd;
    if (res.uiChanged) uiChanged = true;
    if (res.exitCode !== 0 && segments.length > 1) break;
  }

  return {
    command: trimmed,
    cwd: currentCwd,
    stdout: lastStdout,
    stderr: combinedStderr,
    exitCode: lastExitCode,
    durationMs: Date.now() - started,
    quota: getVmQuota(),
    uiChanged,
  };
}
