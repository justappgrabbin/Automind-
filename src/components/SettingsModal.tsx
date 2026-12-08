import React from 'react';
import type { User } from '../lib/localAccount';
import {
  Bot,
  CheckCircle2,
  Cpu,
  FolderOpen,
  LayoutGrid,
  LogOut,
  X,
} from 'lucide-react';
import { GoogleSignInButton } from './GoogleSignInButton';
import type { OsDestination } from './HomeScreenTab';
import { PWAInstallButton } from './PWAInstallButton';

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  user: User | null;
  googleAccessToken: string | null;
  aiProvider: string;
  aiModel: string;
  accentColor: string;
  onSignIn: () => Promise<string | null>;
  onSignOut: () => Promise<void>;
  onNavigate: (dest: OsDestination) => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  onClose,
  user,
  googleAccessToken,
  aiProvider,
  aiModel,
  accentColor,
  onSignIn,
  onSignOut,
  onNavigate,
}) => {
  React.useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="LinuxVM Settings"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-md bg-[#111827] border-t sm:border border-slate-800 rounded-t-2xl sm:rounded-2xl overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-white">Settings</h2>
            <p className="text-xs text-slate-400">Account, Google Drive, and OS preferences</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] -mr-2 flex items-center justify-center text-slate-400 hover:text-white rounded-xl"
            aria-label="Close settings"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-5 max-h-[80vh] overflow-y-auto">
          {/* Google Account & Drive Section */}
          <section className="space-y-3">
            <div className="text-xs font-semibold text-slate-400 uppercase tracking-wider">
              Google Account & Drive
            </div>

            <div className="bg-[#0B1120] border border-slate-800 rounded-xl p-4 space-y-3">
              {user ? (
                <>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-white truncate">
                        {user.displayName || 'Google User'}
                      </div>
                      <div className="text-xs text-slate-400 truncate">{user.email}</div>
                    </div>
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                  </div>

                  <div className="text-xs text-slate-400">
                    {googleAccessToken
                      ? 'Google Drive & Picker session active in memory.'
                      : 'Signed in to cloud sync. Reconnect to grant Drive & Picker access for this session.'}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {!googleAccessToken && (
                      <GoogleSignInButton
                        onClick={() => void onSignIn()}
                        label="Connect Google Drive"
                        compact
                      />
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        void onSignOut();
                      }}
                      className="min-h-[40px] px-3.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-slate-200 inline-flex items-center gap-1.5"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      <span>Sign out</span>
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <p className="text-xs text-slate-400 leading-relaxed">
                    Sign in with Google to sync your GAS registry and Studio snapshots across devices and enable Google Drive & Google Picker.
                  </p>
                  <GoogleSignInButton onClick={() => void onSignIn()} />
                </>
              )}
            </div>
          </section>

          {/* OS Quick Configuration Links */}
          <section className="space-y-2.5">
            <div className="text-xs font-semibold text-slate-400 uppercase tracking-wider">
              Workspace Configuration
            </div>

            <div className="grid grid-cols-1 gap-2">
              <button
                type="button"
                onClick={() => {
                  onNavigate('drive');
                  onClose();
                }}
                className="min-h-[46px] px-3.5 rounded-xl bg-[#0B1120] border border-slate-800 hover:border-slate-700 flex items-center justify-between text-left"
              >
                <span className="inline-flex items-center gap-2.5 text-sm text-slate-200 font-medium">
                  <FolderOpen className="w-4 h-4 text-sky-400" />
                  <span>Google Drive & Picker</span>
                </span>
                <span className="text-xs text-slate-500">
                  {googleAccessToken ? 'Connected' : 'Setup'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onNavigate('ai');
                  onClose();
                }}
                className="min-h-[46px] px-3.5 rounded-xl bg-[#0B1120] border border-slate-800 hover:border-slate-700 flex items-center justify-between text-left"
              >
                <span className="inline-flex items-center gap-2.5 text-sm text-slate-200 font-medium">
                  <Bot className="w-4 h-4 text-amber-400" />
                  <span>AI Model & AutoMind</span>
                </span>
                <span className="text-xs font-mono text-slate-500 truncate max-w-[140px]">
                  {aiProvider}/{aiModel}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onNavigate('studio');
                  onClose();
                }}
                className="min-h-[46px] px-3.5 rounded-xl bg-[#0B1120] border border-slate-800 hover:border-slate-700 flex items-center justify-between text-left"
              >
                <span className="inline-flex items-center gap-2.5 text-sm text-slate-200 font-medium">
                  <LayoutGrid className="w-4 h-4 text-indigo-400" />
                  <span>Live Studio UI Schema</span>
                </span>
                <span className="text-xs font-mono text-slate-500">self_ui.json</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onNavigate('platform');
                  onClose();
                }}
                className="min-h-[46px] px-3.5 rounded-xl bg-[#0B1120] border border-slate-800 hover:border-slate-700 flex items-center justify-between text-left"
              >
                <span className="inline-flex items-center gap-2.5 text-sm text-slate-200 font-medium">
                  <Cpu className="w-4 h-4 text-pink-400" />
                  <span>GAS, MCP Server & GitHub</span>
                </span>
                <span className="text-xs font-mono text-slate-500">/mcp</span>
              </button>
            </div>
          </section>

          {/* Install PWA Action (rendered only when browser supports install) */}
          <div className="pt-1 flex justify-end">
            <PWAInstallButton accentColor={accentColor} />
          </div>
        </div>
      </div>
    </div>
  );
};
