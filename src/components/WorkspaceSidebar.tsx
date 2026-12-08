import React, { useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  FileCode2,
  Folder,
  FolderOpen,
  GitBranch,
  HardDrive,
  RefreshCw,
} from 'lucide-react';
import type { VmFsNode, VmQuota } from '../types/linuxvm';

interface WorkspaceSidebarProps {
  quota: VmQuota | null;
  tree: VmFsNode[];
  selectedFilePath: string | null;
  onSelectFile: (path: string) => void;
  onRefresh: () => void;
  onQuickCloneAutoMind: () => void;
  cloningAutoMind: boolean;
}

function formatBytesHuman(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

const PINNED_SYSTEM_FILES = [
  { label: 'self_ui.json', path: '/workspace/self_ui.json' },
  { label: 'www/index.html', path: '/workspace/www/index.html' },
  { label: 'state_space.json', path: '/etc/gas/state_space.json' },
  { label: 'registry.json', path: '/etc/gas/registry.json' },
  { label: 'automind_runner.py', path: '/workspace/automind_runner.py' },
];

export const WorkspaceSidebar: React.FC<WorkspaceSidebarProps> = ({
  quota,
  tree,
  selectedFilePath,
  onSelectFile,
  onRefresh,
  onQuickCloneAutoMind,
  cloningAutoMind,
}) => {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({
    '/workspace': true,
    '/etc': true,
    '/etc/gas': true,
    '/mnt': true,
    '/mnt/gas': true,
  });

  const toggleDir = (dirPath: string) => {
    setExpanded((prev) => ({ ...prev, [dirPath]: !prev[dirPath] }));
  };

  const renderNodes = (nodes: VmFsNode[], depth = 0) =>
    nodes.map((node) => {
      const isDir = node.type === 'directory';
      const isOpen = Boolean(expanded[node.path]);
      const isSelected = selectedFilePath === node.path;

      return (
        <div key={node.path}>
          <button
            type="button"
            onClick={() => (isDir ? toggleDir(node.path) : onSelectFile(node.path))}
            style={{ paddingLeft: `${depth * 12 + 8}px` }}
            className={`w-full flex items-center gap-1.5 py-1.5 pr-2 text-left text-xs rounded-md transition-colors ${
              isSelected
                ? 'bg-slate-800 text-white font-medium'
                : 'text-slate-300 hover:bg-slate-800/60 hover:text-white'
            }`}
          >
            {isDir ? (
              <>
                {isOpen ? (
                  <ChevronDown className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                )}
                {isOpen ? (
                  <FolderOpen className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                ) : (
                  <Folder className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                )}
              </>
            ) : (
              <>
                <span className="w-3.5 shrink-0" />
                <FileCode2 className="w-3.5 h-3.5 text-slate-500 shrink-0" />
              </>
            )}
            <span className="truncate font-mono">{node.name}</span>
          </button>
          {isDir && isOpen && node.children && node.children.length > 0 && (
            <div>{renderNodes(node.children, depth + 1)}</div>
          )}
        </div>
      );
    });

  const usedPercent = quota ? Math.max(1, quota.usedPercent) : 0;
  const quotaBarColor =
    (quota?.usedPercent ?? 0) > 85
      ? 'bg-red-500'
      : (quota?.usedPercent ?? 0) > 65
        ? 'bg-amber-500'
        : 'bg-blue-500';

  return (
    <aside className="w-64 shrink-0 border-r border-slate-800 bg-[#0F172A] flex flex-col h-full overflow-hidden">
      {/* Disk Quota Meter */}
      <div className="p-4 border-b border-slate-800 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-300">
            <HardDrive className="w-3.5 h-3.5 text-slate-400" />
            <span>Workspace Quota</span>
          </div>
          <button
            type="button"
            onClick={onRefresh}
            title="Refresh filesystem and quota"
            className="p-1 text-slate-400 hover:text-white rounded transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-baseline justify-between text-xs font-mono tabular-nums">
            <span className="text-slate-100 font-medium">
              {quota ? formatBytesHuman(quota.usedBytes) : '—'}
            </span>
            <span className="text-slate-400">
              {quota ? `/ ${formatBytesHuman(quota.quotaBytes)}` : '/ 256 MB'}
            </span>
          </div>
          <div className="h-1.5 w-full bg-slate-800 rounded-full overflow-hidden">
            <div
              className={`h-full ${quotaBarColor} transition-all duration-300`}
              style={{ width: `${Math.min(100, usedPercent)}%` }}
            />
          </div>
          <div className="flex items-center justify-between text-[11px] text-slate-400 font-mono tabular-nums">
            <span>{quota ? `${quota.fileCount} files · ${quota.dirCount} dirs` : 'Loading...'}</span>
            <span>{quota ? `${quota.usedPercent.toFixed(1)}%` : ''}</span>
          </div>
        </div>

        {/* AutoMind Repository Quick Action */}
        <div className="pt-1">
          {quota?.automindCloned ? (
            <button
              type="button"
              onClick={() => onSelectFile('/workspace/AutoMind/README.md')}
              className="w-full flex items-center justify-between px-2.5 py-2 text-xs bg-slate-800/80 hover:bg-slate-800 text-slate-200 rounded-lg border border-slate-700/80 transition-colors"
            >
              <span className="flex items-center gap-2 truncate">
                <GitBranch className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span className="truncate font-mono">/workspace/AutoMind</span>
              </span>
              <span className="text-[11px] text-emerald-400 shrink-0">Cloned</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onQuickCloneAutoMind}
              disabled={cloningAutoMind}
              className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium bg-slate-800 hover:bg-slate-700 disabled:opacity-60 text-slate-100 rounded-lg border border-slate-700 transition-colors whitespace-nowrap"
            >
              <GitBranch className="w-3.5 h-3.5 shrink-0" />
              <span>{cloningAutoMind ? 'Cloning AutoMind...' : 'Clone zjunlp/AutoMind'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Pinned Editable System Configs */}
      <div className="p-3 border-b border-slate-800 space-y-1">
        <div className="px-2 pb-1 text-xs font-medium text-slate-400">Editable System Files</div>
        {PINNED_SYSTEM_FILES.map((file) => {
          const active = selectedFilePath === file.path;
          return (
            <button
              key={file.path}
              type="button"
              onClick={() => onSelectFile(file.path)}
              className={`w-full flex items-center justify-between px-2 py-1.5 text-xs rounded-md transition-colors ${
                active
                  ? 'bg-slate-800 text-white font-medium'
                  : 'text-slate-300 hover:bg-slate-800/60 hover:text-white'
              }`}
            >
              <span className="font-mono truncate">{file.label}</span>
              <span className="text-[11px] text-slate-500 font-mono truncate ml-2">
                {file.path.startsWith('/etc') ? '/etc/gas' : '/workspace'}
              </span>
            </button>
          );
        })}
      </div>

      {/* Full Virtual Filesystem Tree */}
      <div className="flex-1 overflow-y-auto p-3 space-y-1">
        <div className="px-2 pb-1 text-xs font-medium text-slate-400">Virtual Filesystem</div>
        {tree.length === 0 ? (
          <div className="px-2 py-4 text-xs text-slate-500">Loading directory tree...</div>
        ) : (
          renderNodes(tree)
        )}
      </div>
    </aside>
  );
};
