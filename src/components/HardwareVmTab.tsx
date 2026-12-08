import React, { useEffect, useRef, useState } from 'react';
import { V86, type V86Options } from 'v86';
import {
  Cpu,
  Download,
  ExternalLink,
  FileUp,
  GitBranch,
  HardDrive,
  Keyboard,
  Loader2,
  Monitor,
  Pause,
  Play,
  Power,
  RotateCcw,
  Save,
  Send,
  Terminal,
  Upload,
  X,
} from 'lucide-react';

type BootProfileId = 'linux68' | 'freedos' | 'custom';
type CustomMediaType = 'cdrom' | 'hda' | 'fda' | 'bzimage';
type ViewMode = 'split' | 'vga' | 'serial';

interface HardwareVmTabProps {
  accentColor: string;
  onExitToHome: () => void;
  onCloneQemuWasm: () => Promise<void>;
}

const MEMORY_OPTIONS = [
  { label: '64 MB', bytes: 64 * 1024 * 1024 },
  { label: '128 MB', bytes: 128 * 1024 * 1024 },
  { label: '256 MB', bytes: 256 * 1024 * 1024 },
];

export const HardwareVmTab: React.FC<HardwareVmTabProps> = ({
  accentColor,
  onExitToHome,
  onCloneQemuWasm,
}) => {
  const [profile, setProfile] = useState<BootProfileId>('linux68');
  const [memoryBytes, setMemoryBytes] = useState<number>(128 * 1024 * 1024);
  const [viewMode, setViewMode] = useState<ViewMode>('split');

  // Custom ISO / Disk / Kernel state
  const [customMediaType, setCustomMediaType] = useState<CustomMediaType>('cdrom');
  const [customFileName, setCustomFileName] = useState<string | null>(null);
  const [customFileBuffer, setCustomFileBuffer] = useState<ArrayBuffer | null>(null);

  // Emulator lifecycle state
  const [vmState, setVmState] = useState<'stopped' | 'booting' | 'running' | 'paused'>('stopped');
  const [serialLog, setSerialLog] = useState<string>('');
  const [commandInput, setCommandInput] = useState<string>('');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [cloningQemu, setCloningQemu] = useState(false);

  // 9p Guest file injection state
  const [guestFilename, setGuestFilename] = useState('hello.sh');
  const [guestFileContent, setGuestFileContent] = useState(
    '#!/bin/sh\necho "Hello from LinuxVM host 9p share!"\nuname -a\n'
  );

  const emulatorRef = useRef<V86 | null>(null);
  const screenRef = useRef<HTMLDivElement | null>(null);
  const serialEndRef = useRef<HTMLDivElement | null>(null);
  const serialBufferRef = useRef<string>('');

  const destroyEmulator = async () => {
    const inst = emulatorRef.current;
    emulatorRef.current = null;
    if (inst) {
      try {
        await inst.destroy();
      } catch {
        // ignore cleanup error
      }
    }
    setVmState('stopped');
  };

  useEffect(() => {
    return () => {
      const inst = emulatorRef.current;
      emulatorRef.current = null;
      if (inst) {
        void inst.destroy().catch(() => {});
      }
    };
  }, []);

  useEffect(() => {
    serialEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [serialLog]);

  const handleBootVm = async () => {
    setErrorMsg(null);
    setStatusMsg(null);

    if (profile === 'custom' && !customFileBuffer) {
      setErrorMsg('Select a .iso, .img, or bzImage file before booting custom media.');
      return;
    }

    await destroyEmulator();
    setVmState('booting');
    serialBufferRef.current = '';
    setSerialLog('Initializing SeaBIOS + VGA BIOS + x86-to-WASM CPU...\n');

    try {
      const options: V86Options = {
        wasm_path: '/v86/v86.wasm',
        memory_size: memoryBytes,
        vga_memory_size: 8 * 1024 * 1024,
        screen_container: screenRef.current,
        bios: { url: '/v86/seabios.bin' },
        vga_bios: { url: '/v86/vgabios.bin' },
        autostart: true,
        disable_speaker: true,
      };

      if (profile === 'linux68') {
        options.bzimage = { url: '/v86/buildroot-bzimage68.bin' };
        options.cmdline =
          'tsc=reliable mitigations=off random.trust_cpu=on console=ttyS0 console=tty0';
        options.filesystem = {};
      } else if (profile === 'freedos') {
        options.fda = { url: '/v86/freedos722.img' };
      } else if (profile === 'custom' && customFileBuffer) {
        // Clone ArrayBuffer so rebooting keeps a valid copy
        const bufCopy = customFileBuffer.slice(0);
        if (customMediaType === 'cdrom') options.cdrom = { buffer: bufCopy };
        if (customMediaType === 'hda') options.hda = { buffer: bufCopy };
        if (customMediaType === 'fda') options.fda = { buffer: bufCopy };
        if (customMediaType === 'bzimage') {
          options.bzimage = { buffer: bufCopy };
          options.cmdline = 'tsc=reliable mitigations=off console=ttyS0 console=tty0';
          options.filesystem = {};
        }
      }

      const emulator = new V86(options);
      emulatorRef.current = emulator;

      let flushTimer: number | null = null;
      const flushSerial = () => {
        flushTimer = null;
        // Keep last 24KB of serial output responsive
        if (serialBufferRef.current.length > 24000) {
          serialBufferRef.current = serialBufferRef.current.slice(-24000);
        }
        setSerialLog(serialBufferRef.current);
      };

      emulator.add_listener('serial0-output-byte', (byte: number) => {
        const ch = String.fromCharCode(byte);
        if (ch === '\r') return;
        serialBufferRef.current += ch;
        if (flushTimer === null) {
          flushTimer = window.setTimeout(flushSerial, 50);
        }
      });

      emulator.add_listener('emulator-ready', () => {
        setVmState('running');
        setStatusMsg(
          profile === 'linux68'
            ? 'Booting real Linux 6.8 x86 kernel on SeaBIOS. Wait ~5–10s for the root# prompt.'
            : profile === 'freedos'
              ? 'FreeDOS booted on emulated x86 hardware. Click the VGA screen to type.'
              : `Booted custom media (${customFileName}) on emulated x86 hardware.`
        );
      });
    } catch (err) {
      setVmState('stopped');
      setErrorMsg(err instanceof Error ? err.message : 'Failed to initialize x86 VM.');
    }
  };

  const handleTogglePause = async () => {
    const inst = emulatorRef.current;
    if (!inst) return;
    if (vmState === 'running') {
      await inst.stop();
      setVmState('paused');
    } else if (vmState === 'paused') {
      await inst.run();
      setVmState('running');
    }
  };

  const handleRestart = () => {
    const inst = emulatorRef.current;
    if (!inst) return;
    inst.restart();
    setStatusMsg('Sent hardware reset signal to x86 CPU.');
  };

  const handleSaveSnapshot = async () => {
    const inst = emulatorRef.current;
    if (!inst) return;
    setErrorMsg(null);
    try {
      const state = await inst.save_state();
      const blob = new Blob([state], { type: 'application/octet-stream' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `linuxvm-x86-${profile}.v86state`;
      a.click();
      URL.revokeObjectURL(url);
      setStatusMsg(`Saved VM RAM & CPU state snapshot (${(state.byteLength / (1024 * 1024)).toFixed(1)} MB).`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save VM snapshot.');
    }
  };

  const handleRestoreSnapshot = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const inst = emulatorRef.current;
    if (!file || !inst) return;
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        if (reader.result instanceof ArrayBuffer) {
          await inst.restore_state(reader.result);
          setVmState('running');
          setStatusMsg(`Restored live x86 RAM & CPU snapshot from ${file.name}.`);
        }
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Failed to restore snapshot.');
      }
    };
    reader.readAsArrayBuffer(file);
  };

  const handleSendInput = (e: React.FormEvent) => {
    e.preventDefault();
    const inst = emulatorRef.current;
    if (!inst) return;
    const line = `${commandInput}\n`;
    if (profile === 'linux68' || (profile === 'custom' && customMediaType === 'bzimage')) {
      inst.serial0_send(line);
    } else {
      inst.keyboard_send_text(line);
    }
    setCommandInput('');
  };

  const sendSpecialKey = (kind: 'ctrlc' | 'enter' | 'tab' | 'esc' | 'cad') => {
    const inst = emulatorRef.current;
    if (!inst) return;
    if (kind === 'ctrlc') {
      inst.serial0_send('\x03');
      inst.keyboard_send_scancodes([0x1d, 0x2e, 0xae, 0x9d]);
    } else if (kind === 'enter') {
      inst.serial0_send('\n');
      inst.keyboard_send_scancodes([0x1c, 0x9c]);
    } else if (kind === 'tab') {
      inst.serial0_send('\t');
      inst.keyboard_send_scancodes([0x0f, 0x8f]);
    } else if (kind === 'esc') {
      inst.serial0_send('\x1b');
      inst.keyboard_send_scancodes([0x01, 0x81]);
    } else if (kind === 'cad') {
      // Ctrl + Alt + Del
      inst.keyboard_send_scancodes([0x1d, 0x38, 0xe0, 0x53, 0xe0, 0xd3, 0xb8, 0x9d]);
      setStatusMsg('Sent Ctrl+Alt+Del to emulated PS/2 keyboard.');
    }
  };

  const handleInject9pFile = async () => {
    const inst = emulatorRef.current;
    if (!inst || profile !== 'linux68') return;
    setErrorMsg(null);
    try {
      const cleanName = guestFilename.replace(/^\/+/, '').replace(/[^a-zA-Z0-9._/-]/g, '_') || 'note.txt';
      const bytes = new TextEncoder().encode(guestFileContent);
      await inst.create_file(`/${cleanName}`, bytes);
      setStatusMsg(
        `Injected /${cleanName} into 9p share. Inside Linux 6.8 run: mount -t 9p host9p /mnt && cat /mnt/${cleanName}`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '9p file injection failed.');
    }
  };

  const handleCustomFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (reader.result instanceof ArrayBuffer) {
        setCustomFileName(file.name);
        setCustomFileBuffer(reader.result);
        setProfile('custom');
        if (file.name.toLowerCase().endsWith('.iso')) setCustomMediaType('cdrom');
        else if (file.name.toLowerCase().includes('bzimage')) setCustomMediaType('bzimage');
        else setCustomMediaType('hda');
        setStatusMsg(`Loaded ${file.name} (${(file.size / (1024 * 1024)).toFixed(2)} MB). Tap Boot VM to start.`);
      }
    };
    reader.readAsArrayBuffer(file);
  };

  const isCrossOriginIsolated =
    typeof window !== 'undefined' && Boolean(window.crossOriginIsolated);

  return (
    <div className="space-y-5">
      {/* Header & Power Controls */}
      <section className="bg-[#111827] border border-slate-800 rounded-2xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="text-lg font-bold text-white flex items-center gap-2">
              <Cpu className="w-5 h-5 text-blue-400" />
              <span>Hardware x86 Virtual Machine (WebAssembly BIOS + Kernel)</span>
            </h1>
            <p className="text-xs text-slate-400 mt-0.5">
              Full emulated x86 PC with SeaBIOS, VGA framebuffer, PS/2 keyboard, Serial UART, and real root Linux 6.8 kernel running directly in your browser.
            </p>
          </div>
          <button
            type="button"
            onClick={onExitToHome}
            className="min-h-[42px] px-3.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-white inline-flex items-center justify-center gap-1.5 self-start sm:self-auto"
          >
            <X className="w-4 h-4" />
            <span>Exit</span>
          </button>
        </div>

        {/* Profile & RAM Configuration */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
          <div className="md:col-span-5 flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setProfile('linux68')}
              className={`min-h-[42px] px-3 rounded-xl border text-xs font-semibold transition-colors ${
                profile === 'linux68'
                  ? 'bg-blue-600/20 border-blue-500 text-white'
                  : 'bg-[#0B1120] border-slate-800 text-slate-400 hover:text-white'
              }`}
            >
              Linux 6.8 (Root)
            </button>
            <button
              type="button"
              onClick={() => setProfile('freedos')}
              className={`min-h-[42px] px-3 rounded-xl border text-xs font-semibold transition-colors ${
                profile === 'freedos'
                  ? 'bg-blue-600/20 border-blue-500 text-white'
                  : 'bg-[#0B1120] border-slate-800 text-slate-400 hover:text-white'
              }`}
            >
              FreeDOS
            </button>
            <label
              className={`min-h-[42px] px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                profile === 'custom'
                  ? 'bg-blue-600/20 border-blue-500 text-white'
                  : 'bg-[#0B1120] border-slate-800 text-slate-400 hover:text-white'
              }`}
            >
              <FileUp className="w-3.5 h-3.5" />
              <span>{customFileName ? customFileName.slice(0, 16) : 'Load ISO / IMG'}</span>
              <input
                type="file"
                accept=".iso,.img,.bin,.raw"
                onChange={handleCustomFileUpload}
                className="sr-only"
              />
            </label>
          </div>

          <div className="md:col-span-3 flex items-center gap-2">
            <select
              value={memoryBytes}
              onChange={(e) => setMemoryBytes(Number(e.target.value))}
              className="flex-1 min-h-[42px] px-3 rounded-xl bg-[#0B1120] border border-slate-700 text-xs font-mono text-white"
              aria-label="VM RAM size"
            >
              {MEMORY_OPTIONS.map((m) => (
                <option key={m.label} value={m.bytes}>
                  RAM: {m.label}
                </option>
              ))}
            </select>
            {profile === 'custom' && (
              <select
                value={customMediaType}
                onChange={(e) => setCustomMediaType(e.target.value as CustomMediaType)}
                className="min-h-[42px] px-2.5 rounded-xl bg-[#0B1120] border border-slate-700 text-xs font-mono text-white"
                aria-label="Custom media slot"
              >
                <option value="cdrom">CD-ROM (.iso)</option>
                <option value="hda">Hard Disk (hda)</option>
                <option value="fda">Floppy (fda)</option>
                <option value="bzimage">Linux bzImage</option>
              </select>
            )}
          </div>

          <div className="md:col-span-4 flex flex-wrap items-center justify-end gap-2">
            {vmState === 'stopped' ? (
              <button
                type="button"
                onClick={() => void handleBootVm()}
                style={{ backgroundColor: accentColor }}
                className="flex-1 sm:flex-initial min-h-[42px] px-5 rounded-xl text-xs font-semibold text-white inline-flex items-center justify-center gap-2 hover:opacity-90"
              >
                <Power className="w-4 h-4" />
                <span>Boot x86 VM</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => void handleTogglePause()}
                  className="min-h-[42px] px-3 rounded-xl bg-[#0B1120] border border-slate-700 text-xs font-medium text-slate-200 inline-flex items-center gap-1.5"
                >
                  {vmState === 'paused' ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                  <span>{vmState === 'paused' ? 'Resume' : 'Pause'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleRestart}
                  className="min-h-[42px] px-3 rounded-xl bg-[#0B1120] border border-slate-700 text-xs font-medium text-slate-200 inline-flex items-center gap-1.5"
                  title="Hard Reset"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset</span>
                </button>
                <button
                  type="button"
                  onClick={() => void destroyEmulator()}
                  className="min-h-[42px] px-3 rounded-xl bg-red-950/60 border border-red-900 text-xs font-semibold text-red-200 inline-flex items-center gap-1.5"
                >
                  <Power className="w-3.5 h-3.5" />
                  <span>Power Off</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Display Mode + Snapshots Toolbar */}
        <div className="pt-3 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex items-center p-1 bg-[#0B1120] border border-slate-800 rounded-xl">
            <button
              type="button"
              onClick={() => setViewMode('split')}
              className={`min-h-[36px] px-3 rounded-lg text-xs font-medium ${
                viewMode === 'split' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              VGA + Serial
            </button>
            <button
              type="button"
              onClick={() => setViewMode('vga')}
              className={`min-h-[36px] px-3 rounded-lg text-xs font-medium inline-flex items-center gap-1 ${
                viewMode === 'vga' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              <Monitor className="w-3.5 h-3.5" />
              <span>VGA</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('serial')}
              className={`min-h-[36px] px-3 rounded-lg text-xs font-medium inline-flex items-center gap-1 ${
                viewMode === 'serial' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              <Terminal className="w-3.5 h-3.5" />
              <span>Serial</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={vmState === 'stopped'}
              onClick={() => void handleSaveSnapshot()}
              className="min-h-[38px] px-3 rounded-lg bg-[#0B1120] border border-slate-800 hover:border-slate-600 text-xs font-medium text-slate-200 inline-flex items-center gap-1.5 disabled:opacity-40"
            >
              <Save className="w-3.5 h-3.5" />
              <span>Save Snapshot</span>
            </button>
            <label
              className={`min-h-[38px] px-3 rounded-lg bg-[#0B1120] border border-slate-800 hover:border-slate-600 text-xs font-medium text-slate-200 inline-flex items-center gap-1.5 ${
                vmState === 'stopped' ? 'opacity-40 pointer-events-none' : 'cursor-pointer'
              }`}
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Restore Snapshot</span>
              <input
                type="file"
                accept=".v86state,.bin"
                onChange={handleRestoreSnapshot}
                className="sr-only"
              />
            </label>
            <button
              type="button"
              disabled={vmState === 'stopped'}
              onClick={() => sendSpecialKey('cad')}
              className="min-h-[38px] px-3 rounded-lg bg-[#0B1120] border border-slate-800 hover:border-slate-600 text-xs font-mono text-slate-300 disabled:opacity-40"
            >
              Ctrl+Alt+Del
            </button>
          </div>
        </div>
      </section>

      {(statusMsg || errorMsg) && (
        <div
          className={`px-4 py-2.5 rounded-xl text-xs font-mono border ${
            errorMsg
              ? 'bg-red-950/50 border-red-900 text-red-200'
              : 'bg-blue-950/40 border-blue-900 text-blue-200'
          }`}
        >
          {errorMsg || statusMsg}
        </div>
      )}

      {/* Live VGA Display & Serial UART Console */}
      <div
        className={
          viewMode === 'split'
            ? 'grid grid-cols-1 xl:grid-cols-2 gap-4'
            : 'grid grid-cols-1 gap-4'
        }
      >
        {/* Hardware VGA Screen (kept mounted so v86 always has its DOM target) */}
        <section
          className={`bg-[#090E1A] border border-slate-800 rounded-2xl overflow-hidden flex flex-col ${
            viewMode === 'serial' ? 'hidden' : ''
          }`}
        >
          <div className="px-4 py-2.5 bg-[#111827] border-b border-slate-800 flex items-center justify-between text-xs font-mono text-slate-300">
            <span className="inline-flex items-center gap-2">
              <Monitor className="w-3.5 h-3.5 text-blue-400" />
              <span>VGA Hardware Display</span>
            </span>
            <span className="text-slate-500 capitalize">{vmState}</span>
          </div>

          <div className="p-3 min-h-[360px] flex items-center justify-center overflow-auto bg-black">
            {vmState === 'stopped' && (
              <div className="text-center space-y-3 py-10 px-4">
                <HardDrive className="w-9 h-9 text-slate-600 mx-auto" />
                <div className="text-sm font-medium text-slate-300">
                  x86 Hardware VM Powered Off
                </div>
                <p className="text-xs text-slate-500 max-w-sm">
                  Tap <strong>Boot x86 VM</strong> above to start SeaBIOS and boot Linux 6.8, FreeDOS, or your own ISO/disk image.
                </p>
              </div>
            )}
            <div
              ref={screenRef}
              className={vmState === 'stopped' ? 'hidden' : 'outline-none cursor-text'}
              tabIndex={0}
            >
              <div
                style={{
                  whiteSpace: 'pre',
                  font: '13px ui-monospace, SFMono-Regular, Menlo, monospace',
                  lineHeight: '15px',
                  color: '#e2e8f0',
                }}
              />
              <canvas style={{ display: 'none', maxWidth: '100%' }} />
            </div>
          </div>
        </section>

        {/* Serial UART0 Console + Touch Command Input */}
        <section
          className={`bg-[#090E1A] border border-slate-800 rounded-2xl overflow-hidden flex flex-col ${
            viewMode === 'vga' ? 'hidden' : ''
          }`}
        >
          <div className="px-4 py-2.5 bg-[#111827] border-b border-slate-800 flex items-center justify-between text-xs font-mono text-slate-300">
            <span className="inline-flex items-center gap-2">
              <Terminal className="w-3.5 h-3.5 text-emerald-400" />
              <span>Serial Console (ttyS0)</span>
            </span>
            <span className="text-slate-500">root shell</span>
          </div>

          <div className="flex-1 p-3.5 h-[360px] overflow-y-auto font-mono text-xs text-emerald-300 whitespace-pre-wrap leading-relaxed bg-[#060912]">
            {serialLog || 'Serial UART0 idle — boot Linux 6.8 to watch kernel dmesg and interact with the root shell here.'}
            <div ref={serialEndRef} />
          </div>

          {/* Mobile & Desktop Quick Input + Touch Control Keys */}
          <div className="p-3 bg-[#111827] border-t border-slate-800 space-y-2">
            <form onSubmit={handleSendInput} className="flex gap-2">
              <input
                type="text"
                disabled={vmState === 'stopped'}
                value={commandInput}
                onChange={(e) => setCommandInput(e.target.value)}
                placeholder="Type Linux command (e.g. uname -a, cat /proc/cpuinfo, ls /)..."
                className="flex-1 min-h-[42px] px-3 rounded-xl bg-[#0B1120] border border-slate-700 text-xs font-mono text-white placeholder:text-slate-500 focus:outline-none focus:border-blue-500 disabled:opacity-50"
              />
              <button
                type="submit"
                disabled={vmState === 'stopped'}
                style={{ backgroundColor: accentColor }}
                className="min-h-[42px] px-4 rounded-xl text-xs font-semibold text-white inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Send</span>
              </button>
            </form>

            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-slate-500 inline-flex items-center gap-1 mr-1">
                <Keyboard className="w-3 h-3" />
                Keys:
              </span>
              {(['enter', 'ctrlc', 'tab', 'esc'] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  disabled={vmState === 'stopped'}
                  onClick={() => sendSpecialKey(k)}
                  className="min-h-[34px] px-2.5 rounded-lg bg-[#0B1120] border border-slate-800 hover:border-slate-600 text-[11px] font-mono text-slate-300 disabled:opacity-40"
                >
                  {k === 'ctrlc' ? 'Ctrl+C' : k.toUpperCase()}
                </button>
              ))}
              {['uname -a', 'cat /proc/cpuinfo', 'free -m'].map((cmd) => (
                <button
                  key={cmd}
                  type="button"
                  disabled={vmState === 'stopped'}
                  onClick={() => emulatorRef.current?.serial0_send(`${cmd}\n`)}
                  className="min-h-[34px] px-2.5 rounded-lg bg-[#0B1120] border border-slate-800 hover:border-slate-600 text-[11px] font-mono text-blue-300 disabled:opacity-40"
                >
                  {cmd}
                </button>
              ))}
            </div>
          </div>
        </section>
      </div>

      {/* Host-to-Guest 9p File Transfer + QEMU-Wasm Hub */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* 9p File Share into Linux 6.8 */}
        <section className="bg-[#111827] border border-slate-800 rounded-2xl p-4 space-y-3">
          <div>
            <h2 className="text-sm font-semibold text-white">Inject File into Guest Linux (9p Share)</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Drop a script or file into the booted Linux 6.8 VM, then run <code className="text-blue-300">mount -t 9p host9p /mnt</code> inside the VM.
            </p>
          </div>
          <div className="flex gap-2">
            <input
              type="text"
              value={guestFilename}
              onChange={(e) => setGuestFilename(e.target.value)}
              className="flex-1 min-h-[40px] px-3 rounded-xl bg-[#0B1120] border border-slate-700 text-xs font-mono text-white"
              placeholder="hello.sh"
            />
            <button
              type="button"
              disabled={vmState === 'stopped' || profile !== 'linux68'}
              onClick={() => void handleInject9pFile()}
              className="min-h-[40px] px-3.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-white disabled:opacity-40 whitespace-nowrap"
            >
              Inject to 9p
            </button>
          </div>
          <textarea
            rows={3}
            value={guestFileContent}
            onChange={(e) => setGuestFileContent(e.target.value)}
            className="w-full p-3 rounded-xl bg-[#090E1A] border border-slate-800 text-xs font-mono text-slate-200 focus:outline-none focus:border-blue-500"
          />
        </section>

        {/* QEMU-Wasm (ktock/qemu-wasm) Companion Card */}
        <section className="bg-[#111827] border border-slate-800 rounded-2xl p-4 space-y-3 flex flex-col justify-between">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-white">QEMU-Wasm (ktock/qemu-wasm)</h2>
              <span className="text-[11px] font-mono text-slate-400">
                COOP/COEP: {isCrossOriginIsolated ? 'Isolated' : 'Iframe Mode'}
              </span>
            </div>
            <p className="text-xs text-slate-400 leading-relaxed">
              The built-in x86 VM above runs directly here via WebAssembly without needing cross-origin isolation. For multi-architecture QEMU-Wasm (x86_64, AArch64, RISC-V via pthreads/SharedArrayBuffer), launch the standalone QEMU-Wasm runner or clone <code className="text-cyan-300">ktock/qemu-wasm</code> into your Linux workspace.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <a
              href="https://ktock.github.io/qemu-wasm-demo/"
              target="_blank"
              rel="noopener noreferrer"
              style={{ backgroundColor: accentColor }}
              className="min-h-[42px] px-4 rounded-xl text-xs font-semibold text-white inline-flex items-center gap-1.5 hover:opacity-90"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Launch QEMU-Wasm Demo</span>
            </a>
            <button
              type="button"
              disabled={cloningQemu}
              onClick={async () => {
                setCloningQemu(true);
                try {
                  await onCloneQemuWasm();
                } finally {
                  setCloningQemu(false);
                }
              }}
              className="min-h-[42px] px-3.5 rounded-xl bg-[#0B1120] border border-slate-700 hover:border-slate-500 text-xs font-medium text-slate-200 inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              {cloningQemu ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <GitBranch className="w-3.5 h-3.5" />
              )}
              <span>{cloningQemu ? 'Cloning...' : 'Clone ktock/qemu-wasm'}</span>
            </button>
            <a
              href="/v86/buildroot-bzimage68.bin"
              download="buildroot-bzimage68.bin"
              className="min-h-[42px] px-3 rounded-xl bg-[#0B1120] border border-slate-800 text-xs text-slate-300 hover:text-white inline-flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Kernel Image</span>
            </a>
          </div>
        </section>
      </div>
    </div>
  );
};
