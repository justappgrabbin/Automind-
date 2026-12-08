import React, { useState } from 'react';
import { Download, Share, Smartphone, WifiOff, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  accentColor?: string;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ accentColor = '#3b82f6' }) => {
  const { canInstall, isInstalled, isIOS, promptInstall } = usePWAInstall();
  const [showIosGuide, setShowIosGuide] = useState(false);

  if (isInstalled) return null;
  if (!canInstall && !isIOS) return null;

  return (
    <>
      <button
        type="button"
        onClick={() => {
          if (canInstall) {
            void promptInstall();
          } else if (isIOS) {
            setShowIosGuide(true);
          }
        }}
        style={{ backgroundColor: accentColor }}
        className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 text-xs font-semibold text-white rounded-xl hover:opacity-90 transition-opacity whitespace-nowrap"
      >
        {canInstall ? <Download className="w-4 h-4 shrink-0" /> : <Smartphone className="w-4 h-4 shrink-0" />}
        <span>Install LinuxVM OS</span>
      </button>

      {showIosGuide && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-end sm:items-center justify-center p-4">
          <div className="w-full max-w-sm bg-[#111827] border border-slate-700 rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-white">Install on iPhone or iPad</h3>
              <button
                type="button"
                onClick={() => setShowIosGuide(false)}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center text-slate-400 hover:text-white rounded-lg"
                aria-label="Close install guide"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <ol className="space-y-3 text-sm text-slate-300">
              <li className="flex items-start gap-2.5">
                <span className="font-mono text-blue-400 font-semibold">1.</span>
                <span>
                  Tap the <Share className="inline w-4 h-4 text-blue-400 mx-0.5" /> Share button in Safari.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="font-mono text-blue-400 font-semibold">2.</span>
                <span>Scroll down and choose Add to Home Screen.</span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="font-mono text-blue-400 font-semibold">3.</span>
                <span>Tap Add to launch LinuxVM as a full-screen standalone OS.</span>
              </li>
            </ol>
          </div>
        </div>
      )}
    </>
  );
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div className="bg-amber-950/90 border-b border-amber-700/60 px-4 py-2 text-xs text-amber-100 flex items-center justify-center gap-2">
      <WifiOff className="w-4 h-4 shrink-0 text-amber-400" />
      <span>Offline mode active — cached LinuxVM shell is available.</span>
    </div>
  );
};
