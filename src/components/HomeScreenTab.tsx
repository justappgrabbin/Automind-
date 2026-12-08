import React, { useState } from 'react';
import {
  BarChart3,
  BookOpen,
  Bot,
  Clock,
  Cpu,
  Eye,
  FlaskConical,
  FolderOpen,
  Gamepad2,
  GitBranch,
  Globe,
  Grid2X2,
  HardDrive,
  LayoutGrid,
  Loader2,
  Plug,
  Plus,
  Sparkles,
  Store,
  Terminal,
  Zap,
} from 'lucide-react';
import type { InstalledOsApp, VmQuota } from '../types/linuxvm';
import { PWAInstallButton } from './PWAInstallButton';

export type OsDestination =
  | 'home'
  | 'hwvm'
  | 'preview'
  | 'paper'
  | 'apps'
  | 'drive'
  | 'terminal'
  | 'browser'
  | 'studio'
  | 'ai'
  | 'mcp'
  | 'platform';

interface HomeScreenTabProps {
  installedApps: InstalledOsApp[];
  quota: VmQuota | null;
  accentColor: string;
  aiProvider: string;
  aiModel: string;
  onLaunchAppPreview: (app: InstalledOsApp) => void;
  onNavigate: (dest: OsDestination) => void;
  onQuickSelfBuild: (prompt: string) => Promise<InstalledOsApp>;
}

export function renderOsAppIcon(icon: string, className = 'w-6 h-6') {
  switch (icon) {
    case 'grid':
      return <Grid2X2 className={className} />;
    case 'gamepad':
      return <Gamepad2 className={className} />;
    case 'zap':
      return <Zap className={className} />;
    case 'book':
      return <BookOpen className={className} />;
    case 'clock':
      return <Clock className={className} />;
    case 'chart':
      return <BarChart3 className={className} />;
    case 'flask':
      return <FlaskConical className={className} />;
    case 'github':
      return <GitBranch className={className} />;
    case 'sparkles':
      return <Sparkles className={className} />;
    default:
      return <LayoutGrid className={className} />;
  }
}

const SYSTEM_TILES: Array<{
  id: OsDestination;
  label: string;
  subtitle: string;
  icon: React.ReactNode;
  color: string;
}> = [
  {
    id: 'hwvm',
    label: 'x86 Hardware VM',
    subtitle: 'Linux 6.8 · BIOS · ISO',
    icon: <Cpu className="w-6 h-6" />,
    color: '#2563eb',
  },
  {
    id: 'mcp',
    label: 'MCP Server',
    subtitle: 'Local & Remote Hub',
    icon: <Plug className="w-6 h-6" />,
    color: '#059669',
  },
  {
    id: 'preview',
    label: 'App Preview',
    subtitle: 'Mobile & split preview',
    icon: <Eye className="w-6 h-6" />,
    color: '#3b82f6',
  },
  {
    id: 'paper',
    label: 'Paper → Code',
    subtitle: 'Read & run papers',
    icon: <FlaskConical className="w-6 h-6" />,
    color: '#8b5cf6',
  },
  {
    id: 'apps',
    label: 'Store & Build',
    subtitle: 'Games, AI & GitHub',
    icon: <Store className="w-6 h-6" />,
    color: '#10b981',
  },
  {
    id: 'drive',
    label: 'Google Drive',
    subtitle: 'Picker & VM sync',
    icon: <FolderOpen className="w-6 h-6" />,
    color: '#0ea5e9',
  },
  {
    id: 'terminal',
    label: 'Linux Shell',
    subtitle: 'Python, Git & files',
    icon: <Terminal className="w-6 h-6" />,
    color: '#64748b',
  },
  {
    id: 'browser',
    label: 'VM Browser',
    subtitle: 'Sandboxed web view',
    icon: <Globe className="w-6 h-6" />,
    color: '#06b6d4',
  },
  {
    id: 'studio',
    label: 'Live Studio',
    subtitle: 'self_ui.json surface',
    icon: <LayoutGrid className="w-6 h-6" />,
    color: '#6366f1',
  },
  {
    id: 'ai',
    label: 'AutoMind AI',
    subtitle: '3-stage agent runs',
    icon: <Bot className="w-6 h-6" />,
    color: '#f59e0b',
  },
  {
    id: 'platform',
    label: 'GAS & MCP',
    subtitle: 'Ontology & GitHub',
    icon: <Cpu className="w-6 h-6" />,
    color: '#ec4899',
  },
];

const QUICK_PROMPTS = [
  'Build a touch Minesweeper game with flags and timer',
  'Build a Kanban notebook with drag-free tap columns',
  'Build a Neon Pong arcade game with touch paddle',
];

export const HomeScreenTab: React.FC<HomeScreenTabProps> = ({
  installedApps,
  quota,
  accentColor,
  aiProvider,
  aiModel,
  onLaunchAppPreview,
  onNavigate,
  onQuickSelfBuild,
}) => {
  const [buildPrompt, setBuildPrompt] = useState('');
  const [building, setBuilding] = useState(false);
  const [buildError, setBuildError] = useState<string | null>(null);

  const mountedApps = installedApps.filter((a) => a.mountedOnHome);
  const usedMb = quota ? (quota.usedBytes / (1024 * 1024)).toFixed(1) : '0.0';
  const totalMb = quota ? Math.round(quota.quotaBytes / (1024 * 1024)) : 256;

  const handleBuildSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!buildPrompt.trim() || building) return;
    setBuilding(true);
    setBuildError(null);
    try {
      const app = await onQuickSelfBuild(buildPrompt.trim());
      setBuildPrompt('');
      onLaunchAppPreview(app);
    } catch (err) {
      setBuildError(err instanceof Error ? err.message : 'Self-build failed.');
    } finally {
      setBuilding(false);
    }
  };

  return (
    <div className="space-y-7">
      {/* Notebook / OS Hero Header */}
      <section className="bg-[#111827] border border-slate-800 rounded-2xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-white">
              LinuxVM Notebook OS
            </h1>
            <p className="text-sm text-slate-400">
              Launch mounted apps, convert papers to runnable code, edit GitHub repos, or build new games directly on your Home Screen.
            </p>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <PWAInstallButton accentColor={accentColor} />
          </div>
        </div>

        {/* Self-Building Command Prompt */}
        <form onSubmit={handleBuildSubmit} className="space-y-2.5">
          <div className="flex flex-col sm:flex-row gap-2.5">
            <input
              type="text"
              value={buildPrompt}
              onChange={(e) => setBuildPrompt(e.target.value)}
              placeholder="Self-build any game, notebook tool, or interactive app..."
              className="flex-1 min-h-[46px] px-4 rounded-xl bg-[#0B1120] border border-slate-700 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
            />
            <button
              type="submit"
              disabled={building || !buildPrompt.trim()}
              style={{ backgroundColor: accentColor }}
              className="min-h-[46px] px-5 rounded-xl text-sm font-semibold text-white inline-flex items-center justify-center gap-2 hover:opacity-90 disabled:opacity-50 transition-opacity whitespace-nowrap shrink-0"
            >
              {building ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Building App...</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4" />
                  <span>Build & Mount</span>
                </>
              )}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {QUICK_PROMPTS.map((qp) => (
              <button
                key={qp}
                type="button"
                onClick={() => setBuildPrompt(qp)}
                className="text-xs text-slate-400 hover:text-slate-200 bg-[#0B1120] border border-slate-800 hover:border-slate-700 rounded-lg px-2.5 py-1.5 transition-colors text-left"
              >
                {qp}
              </button>
            ))}
          </div>

          {buildError && (
            <p className="text-xs font-mono text-red-400">{buildError}</p>
          )}
        </form>

        {/* Compact VM Quota Bar */}
        <div className="pt-2 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-400">
          <div className="flex items-center gap-2 font-mono tabular-nums">
            <HardDrive className="w-3.5 h-3.5 text-slate-500" />
            <span>
              /workspace {usedMb} / {totalMb} MiB
            </span>
            <span className="text-slate-600">·</span>
            <span>{mountedApps.length} mounted on Home</span>
          </div>
          <div className="font-mono text-slate-500">
            AI Builder: {aiProvider} / {aiModel}
          </div>
        </div>
      </section>

      {/* Mounted Apps & Games Home Screen Grid */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-white">Mounted on Home Screen</h2>
            <p className="text-xs text-slate-400">
              Tap any tile to launch live in the App Preview & Runner.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('apps')}
            className="min-h-[40px] px-3 text-xs font-medium text-slate-200 bg-[#111827] hover:bg-slate-800 border border-slate-800 rounded-xl inline-flex items-center gap-1.5 transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Install Apps</span>
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3">
          {mountedApps.map((app) => (
            <button
              key={app.id}
              type="button"
              onClick={() => onLaunchAppPreview(app)}
              className="group min-h-[118px] p-4 rounded-2xl bg-[#111827] border border-slate-800 hover:border-slate-600 active:scale-[0.98] transition-all flex flex-col items-center justify-center text-center gap-2.5"
            >
              <div
                style={{ backgroundColor: `${app.accentColor}22`, color: app.accentColor }}
                className="w-12 h-12 rounded-2xl flex items-center justify-center group-hover:scale-105 transition-transform"
              >
                {renderOsAppIcon(app.icon, 'w-6 h-6')}
              </div>
              <div className="w-full min-w-0">
                <div className="text-sm font-semibold text-white truncate">{app.name}</div>
                <div className="text-[11px] text-slate-400 truncate capitalize">
                  {app.category === 'self-built' ? 'Self-Built' : app.category}
                </div>
              </div>
            </button>
          ))}

          {/* Add / Install Tile */}
          <button
            type="button"
            onClick={() => onNavigate('apps')}
            className="min-h-[118px] p-4 rounded-2xl bg-[#0B1120] border border-dashed border-slate-700 hover:border-slate-500 transition-colors flex flex-col items-center justify-center text-center gap-2 text-slate-400 hover:text-white"
          >
            <div className="w-11 h-11 rounded-2xl bg-slate-900 flex items-center justify-center">
              <Plus className="w-5 h-5" />
            </div>
            <span className="text-xs font-medium">Add App / GitHub</span>
          </button>
        </div>
      </section>

      {/* Core OS Modules Grid */}
      <section className="space-y-3">
        <div>
          <h2 className="text-base font-semibold text-white">System Workspace</h2>
          <p className="text-xs text-slate-400">
            Notebook tools, Drive Picker, real Linux shell, and autonomous agents.
          </p>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
          {SYSTEM_TILES.map((tile) => (
            <button
              key={tile.id}
              type="button"
              onClick={() => onNavigate(tile.id)}
              className="min-h-[88px] p-4 rounded-2xl bg-[#111827] border border-slate-800 hover:border-slate-600 active:scale-[0.98] transition-all flex items-center gap-3.5 text-left"
            >
              <div
                style={{ backgroundColor: `${tile.color}20`, color: tile.color }}
                className="w-11 h-11 rounded-xl flex items-center justify-center shrink-0"
              >
                {tile.icon}
              </div>
              <div className="min-w-0">
                <div className="text-sm font-semibold text-white truncate">{tile.label}</div>
                <div className="text-xs text-slate-400 truncate">{tile.subtitle}</div>
              </div>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
};
