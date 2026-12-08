import React, { useEffect, useRef, useState } from 'react';
import { FileCode2, Play, Save, Terminal as TerminalIcon, Trash2, X } from 'lucide-react';
import type { VmCommandResult } from '../types/linuxvm';

export interface TerminalEntry {
  id: string;
  command: string;
  cwd: string;
  stdout: string;
  stderr: string;
  exitCode: number;
  durationMs: number;
}

interface TerminalTabProps {
  entries: TerminalEntry[];
  cwd: string;
  running: boolean;
  onExecute: (command: string) => Promise<VmCommandResult | void>;
  onClear: () => void;
  activeFile: { path: string; content: string; size: number } | null;
  onSaveFile: (path: string, content: string) => Promise<void>;
  onDeleteFile: (path: string) => Promise<void>;
  onCloseFile: () => void;
  accentColor: string;
}

const QUICK_COMMANDS = [
  {
    label: 'Clone AutoMind',
    cmd: 'git clone --depth 1 https://github.com/zjunlp/AutoMind.git /workspace/AutoMind',
  },
  { label: 'Run AutoMind Check', cmd: 'python3 /workspace/automind_runner.py' },
  { label: 'ls -la /workspace', cmd: 'ls -la /workspace' },
  { label: 'gas list', cmd: 'gas list' },
  { label: 'df -h', cmd: 'df -h' },
  { label: 'uname -a', cmd: 'uname -a' },
];

export const TerminalTab: React.FC<TerminalTabProps> = ({
  entries,
  cwd,
  running,
  onExecute,
  onClear,
  activeFile,
  onSaveFile,
  onDeleteFile,
  onCloseFile,
  accentColor,
}) => {
  const [input, setInput] = useState('');
  const [historyIndex, setHistoryIndex] = useState(-1);
  const [fileDraft, setFileDraft] = useState('');
  const [fileSaving, setFileSaving] = useState(false);
  const [fileMsg, setFileMsg] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [entries, running]);

  useEffect(() => {
    if (activeFile) {
      setFileDraft(activeFile.content);
      setFileMsg(null);
    }
  }, [activeFile]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cmd = input.trim();
    if (!cmd || running) return;
    setInput('');
    setHistoryIndex(-1);
    await onExecute(cmd);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    const cmdHistory = entries.map((item) => item.command).filter(Boolean).reverse();
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      const nextIdx = Math.min(cmdHistory.length - 1, historyIndex + 1);
      if (nextIdx >= 0 && cmdHistory[nextIdx]) {
        setHistoryIndex(nextIdx);
        setInput(cmdHistory[nextIdx]);
      }
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      const nextIdx = historyIndex - 1;
      if (nextIdx < 0) {
        setHistoryIndex(-1);
        setInput('');
      } else if (cmdHistory[nextIdx]) {
        setHistoryIndex(nextIdx);
        setInput(cmdHistory[nextIdx]);
      }
    }
  };

  const handleSave = async () => {
    if (!activeFile) return;
    setFileSaving(true);
    setFileMsg(null);
    try {
      await onSaveFile(activeFile.path, fileDraft);
      setFileMsg('Saved to VM disk');
      setTimeout(() => setFileMsg(null), 2500);
    } catch (err) {
      setFileMsg(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setFileSaving(false);
    }
  };

  return (
    <div className={`grid grid-cols-1 ${activeFile ? 'xl:grid-cols-12' : ''} gap-5 h-full`}>
      {/* Interactive Linux Terminal Console */}
      <div
        className={`${
          activeFile ? 'xl:col-span-7' : 'w-full'
        } bg-[#090E1A] border border-slate-800 rounded-xl flex flex-col min-h-[600px] overflow-hidden`}
      >
        <div className="px-4 py-3 border-b border-slate-800 bg-[#111827] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-200">
            <TerminalIcon className="w-4 h-4 text-slate-400" />
            <span>LinuxVM Console</span>
            <span className="text-slate-500">·</span>
            <span className="font-mono text-slate-400">{cwd}</span>
          </div>

          <button
            type="button"
            onClick={onClear}
            className="text-xs text-slate-400 hover:text-white transition-colors"
          >
            Clear console
          </button>
        </div>

        {/* Quick Command Strip */}
        <div className="px-4 py-2.5 border-b border-slate-800/80 bg-[#0D1322] flex items-center gap-2 overflow-x-auto">
          {QUICK_COMMANDS.map((q) => (
            <button
              key={q.label}
              type="button"
              disabled={running}
              onClick={() => void onExecute(q.cmd)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-mono text-slate-300 bg-slate-900 hover:bg-slate-800 border border-slate-700/80 rounded-md whitespace-nowrap shrink-0 disabled:opacity-50 transition-colors"
            >
              <Play className="w-3 h-3 text-slate-400" />
              <span>{q.label}</span>
            </button>
          ))}
        </div>

        {/* Output Buffer */}
        <div
          ref={scrollRef}
          className="flex-1 overflow-y-auto p-4 font-mono text-xs space-y-4 leading-relaxed"
        >
          {entries.length === 0 ? (
            <div className="text-slate-400 space-y-1.5">
              <p className="text-slate-200">LinuxVM real shell ready (gVisor Linux x86_64 · Python 3 · Git · Node.js).</p>
              <p>Type <span className="text-slate-100">help</span> or click <span className="text-slate-100">Clone AutoMind</span> above to pull https://github.com/zjunlp/AutoMind.git into /workspace/AutoMind.</p>
            </div>
          ) : (
            entries.map((entry) => (
              <div key={entry.id} className="space-y-1">
                <div className="flex items-center justify-between gap-2 text-slate-300">
                  <div className="truncate">
                    <span className="text-emerald-400">linuxvm@node-01</span>
                    <span className="text-slate-500">:</span>
                    <span className="text-blue-400">{entry.cwd}</span>
                    <span className="text-slate-500">$ </span>
                    <span className="text-white">{entry.command}</span>
                  </div>
                  <span className="text-[11px] text-slate-500 tabular-nums shrink-0">
                    exit {entry.exitCode} · {entry.durationMs}ms
                  </span>
                </div>
                {entry.stdout && (
                  <pre className="text-slate-200 whitespace-pre-wrap break-words pl-0">
                    {entry.stdout}
                  </pre>
                )}
                {entry.stderr && (
                  <pre className="text-red-400 whitespace-pre-wrap break-words pl-0">
                    {entry.stderr}
                  </pre>
                )}
              </div>
            ))
          )}

          {running && (
            <div className="text-slate-400 font-mono">Executing command inside LinuxVM...</div>
          )}
        </div>

        {/* Prompt Input */}
        <form
          onSubmit={handleSubmit}
          className="px-4 py-3 border-t border-slate-800 bg-[#0D1322] flex items-center gap-2"
        >
          <span className="font-mono text-xs text-blue-400 shrink-0">{cwd}$</span>
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            disabled={running}
            placeholder="Enter Linux command (git, python3, node, ls, cat, gas list)..."
            className="flex-1 bg-transparent text-xs font-mono text-white placeholder:text-slate-500 focus:outline-none"
            autoComplete="off"
            spellCheck={false}
          />
          <button
            type="submit"
            disabled={running || !input.trim()}
            style={{ backgroundColor: accentColor }}
            className="px-3 py-1.5 text-xs font-medium text-white rounded-md hover:opacity-90 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            Run
          </button>
        </form>
      </div>

      {/* Inline File Inspector & Live Editor */}
      {activeFile && (
        <div className="xl:col-span-5 bg-[#111827] border border-slate-800 rounded-xl flex flex-col min-h-[600px] overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <FileCode2 className="w-4 h-4 text-slate-400 shrink-0" />
              <span className="text-xs font-mono text-slate-100 truncate">{activeFile.path}</span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {activeFile.path !== '/workspace/self_ui.json' &&
                !activeFile.path.startsWith('/etc/gas/') && (
                  <button
                    type="button"
                    onClick={() => void onDeleteFile(activeFile.path)}
                    title="Delete file"
                    className="p-1.5 text-slate-400 hover:text-red-400 rounded transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              <button
                type="button"
                onClick={onCloseFile}
                title="Close editor"
                className="p-1.5 text-slate-400 hover:text-white rounded transition-colors"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <textarea
            value={fileDraft}
            onChange={(e) => setFileDraft(e.target.value)}
            spellCheck={false}
            className="flex-1 w-full p-4 bg-[#090E1A] text-xs font-mono text-slate-200 focus:outline-none resize-none leading-relaxed"
          />

          <div className="px-4 py-3 border-t border-slate-800 flex items-center justify-between gap-3">
            <span className="text-xs font-mono text-slate-400 truncate">
              {fileMsg || `${new Blob([fileDraft]).size} bytes`}
            </span>
            <button
              type="button"
              disabled={fileSaving}
              onClick={handleSave}
              style={{ backgroundColor: accentColor }}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white rounded-lg hover:opacity-90 disabled:opacity-50 whitespace-nowrap"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{fileSaving ? 'Saving...' : 'Save to VM'}</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
