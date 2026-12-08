import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  Code2,
  Eye,
  FileUp,
  FlaskConical,
  FolderOpen,
  Globe,
  Loader2,
  Play,
  Terminal,
} from 'lucide-react';
import { navigateBrowserApi, paperToCodeApi } from '../lib/api';
import { downloadGoogleDriveTextFile, openGoogleDrivePicker } from '../lib/googleDrive';
import type { AiProviderId, InstalledOsApp, PaperToCodeResult } from '../types/linuxvm';

interface PaperToCodeTabProps {
  aiProvider: AiProviderId;
  aiModel: string;
  userApiKey: string;
  accentColor: string;
  googleAccessToken: string | null;
  externalPaperDraft?: { title: string; text: string } | null;
  onConsumeExternalDraft?: () => void;
  onRequireGoogleSignIn: () => Promise<string | null>;
  onOpenPreview: (app: InstalledOsApp) => void;
  onOpenVmFile: (vmPath: string) => void;
  onPaperSynthesized: () => Promise<void>;
}

const SAMPLE_PAPERS = [
  {
    label: 'AutoMind Agent (Tree Search)',
    title: 'AutoMind: Adaptive Knowledgeable Agent for Automated Data Science',
    text: `AutoMind addresses automated data science engineering via three core mechanisms:
1. Expert Knowledge Base Retrieval: retrieves domain tricks and evaluation strategies relevant to the dataset and metric.
2. Agentic Tree Search: maintains a search tree of candidate solution nodes where each node stores code, validation score, and execution feedback. Uses Upper Confidence Bound (UCB) selection to balance exploring new feature engineering ideas vs refining top-scoring solutions.
3. Self-Adaptive Coding Strategy: dynamically adjusts debugging vs algorithmic exploration based on validation score improvements and error traces.`,
  },
  {
    label: 'Scaled Dot-Product Attention',
    title: 'Attention Is All You Need — Scaled Dot-Product Attention',
    text: `We compute the attention function on a set of queries simultaneously, packed together into a matrix Q. The keys and values are also packed together into matrices K and V. We compute the matrix of outputs as:
Attention(Q, K, V) = softmax((Q * K^T) / sqrt(d_k)) * V.
Scaling by 1 / sqrt(d_k) counteracts the effect of large dot products pushing the softmax function into regions where it has extremely small gradients. Multi-head attention projects Q, K, V into h subspaces in parallel and concatenates the attended outputs.`,
  },
];

export const PaperToCodeTab: React.FC<PaperToCodeTabProps> = ({
  aiProvider,
  aiModel,
  userApiKey,
  accentColor,
  googleAccessToken,
  externalPaperDraft,
  onConsumeExternalDraft,
  onRequireGoogleSignIn,
  onOpenPreview,
  onOpenVmFile,
  onPaperSynthesized,
}) => {
  const [paperUrl, setPaperUrl] = useState('');
  const [paperTitle, setPaperTitle] = useState('');
  const [paperText, setPaperText] = useState('');
  const [fetchingUrl, setFetchingUrl] = useState(false);
  const [pickingDrive, setPickingDrive] = useState(false);
  const [synthesizing, setSynthesizing] = useState(false);
  const [activePane, setActivePane] = useState<'reader' | 'code' | 'demo'>('reader');
  const [result, setResult] = useState<PaperToCodeResult | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (externalPaperDraft) {
      setPaperTitle(externalPaperDraft.title);
      setPaperText(externalPaperDraft.text);
      setActivePane('reader');
      onConsumeExternalDraft?.();
    }
  }, [externalPaperDraft, onConsumeExternalDraft]);

  const handleFetchUrl = async () => {
    if (!paperUrl.trim() || fetchingUrl) return;
    setFetchingUrl(true);
    setErrorMsg(null);
    try {
      const page = await navigateBrowserApi(paperUrl.trim());
      setPaperTitle(page.title || paperTitle);
      setPaperText(page.readerText || page.rawBody.slice(0, 14000));
      setActivePane('reader');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to fetch paper URL.');
    } finally {
      setFetchingUrl(false);
    }
  };

  const handlePickFromDrive = async () => {
    setPickingDrive(true);
    setErrorMsg(null);
    try {
      let token = googleAccessToken;
      if (!token) {
        token = await onRequireGoogleSignIn();
      }
      if (!token) throw new Error('Sign in with Google to pick a paper from Google Drive.');
      const picked = await openGoogleDrivePicker(token);
      if (picked) {
        const text = await downloadGoogleDriveTextFile(token, picked);
        setPaperTitle(picked.name);
        setPaperText(text.slice(0, 20000));
        setActivePane('reader');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not load document from Google Drive.');
    } finally {
      setPickingDrive(false);
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setPaperTitle(file.name.replace(/\.[^.]+$/, ''));
      setPaperText(String(reader.result || '').slice(0, 20000));
      setActivePane('reader');
    };
    reader.readAsText(file);
  };

  const handleSynthesize = async () => {
    if ((!paperText.trim() && !paperUrl.trim()) || synthesizing) return;
    setSynthesizing(true);
    setErrorMsg(null);
    try {
      const res = await paperToCodeApi({
        url: paperUrl.trim() || undefined,
        text: paperText.trim() || undefined,
        title: paperTitle.trim() || undefined,
        provider: aiProvider,
        model: aiModel,
        userApiKey: userApiKey || undefined,
      });
      setResult(res.result);
      setActivePane('code');
      await onPaperSynthesized();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Paper-to-Code synthesis failed.');
    } finally {
      setSynthesizing(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Paper Input & Loader Bar */}
      <section className="bg-[#111827] border border-slate-800 rounded-2xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="text-lg font-bold text-white">Read & Paper-to-Code Notebook</h1>
            <p className="text-xs text-slate-400 mt-0.5">
              Load an arXiv URL, Google Drive document, or pasted paper text to generate runnable Python 3 in LinuxVM and mount a live interactive demo on your Home Screen.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={pickingDrive}
              onClick={() => void handlePickFromDrive()}
              className="min-h-[42px] px-3.5 rounded-xl bg-[#0B1120] border border-slate-700 hover:border-slate-500 text-xs font-medium text-sky-300 inline-flex items-center gap-1.5"
            >
              {pickingDrive ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FolderOpen className="w-3.5 h-3.5" />}
              <span>Pick from Drive</span>
            </button>
            <label className="min-h-[42px] px-3.5 rounded-xl bg-[#0B1120] border border-slate-700 hover:border-slate-500 text-xs font-medium text-slate-200 inline-flex items-center gap-1.5 cursor-pointer">
              <FileUp className="w-3.5 h-3.5" />
              <span>Upload .txt/.md</span>
              <input
                type="file"
                accept=".txt,.md,.tex,.json"
                onChange={handleFileUpload}
                className="sr-only"
              />
            </label>
          </div>
        </div>

        {/* Fetch URL Bar */}
        <div className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <Globe className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="url"
              value={paperUrl}
              onChange={(e) => setPaperUrl(e.target.value)}
              placeholder="https://arxiv.org/abs/2506.10974 or any paper webpage URL..."
              className="w-full min-h-[44px] pl-10 pr-3.5 rounded-xl bg-[#0B1120] border border-slate-700 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
            />
          </div>
          <button
            type="button"
            disabled={fetchingUrl || !paperUrl.trim()}
            onClick={() => void handleFetchUrl()}
            className="min-h-[44px] px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-white inline-flex items-center justify-center gap-1.5 disabled:opacity-50 whitespace-nowrap"
          >
            {fetchingUrl ? <Loader2 className="w-4 h-4 animate-spin" /> : <BookOpen className="w-4 h-4" />}
            <span>Read URL</span>
          </button>
        </div>

        {/* Sample Paper Presets */}
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-slate-500">Quick papers:</span>
          {SAMPLE_PAPERS.map((sp) => (
            <button
              key={sp.label}
              type="button"
              onClick={() => {
                setPaperTitle(sp.title);
                setPaperText(sp.text);
                setPaperUrl('');
                setActivePane('reader');
              }}
              className="text-xs text-slate-300 hover:text-white bg-[#0B1120] border border-slate-800 hover:border-slate-600 rounded-lg px-2.5 py-1.5 transition-colors"
            >
              {sp.label}
            </button>
          ))}
        </div>

        {errorMsg && (
          <div className="px-3.5 py-2 rounded-xl bg-red-950/50 border border-red-900 text-xs font-mono text-red-200">
            {errorMsg}
          </div>
        )}
      </section>

      {/* Notebook Workspace Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center p-1 bg-[#111827] border border-slate-800 rounded-xl">
          <button
            type="button"
            onClick={() => setActivePane('reader')}
            className={`min-h-[40px] px-3.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 ${
              activePane === 'reader' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-white'
            }`}
          >
            <BookOpen className="w-4 h-4" />
            <span>Reader & Notes</span>
          </button>
          <button
            type="button"
            disabled={!result}
            onClick={() => setActivePane('code')}
            className={`min-h-[40px] px-3.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-40 ${
              activePane === 'code' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-white'
            }`}
          >
            <Code2 className="w-4 h-4" />
            <span>Python & VM Run</span>
          </button>
          <button
            type="button"
            disabled={!result}
            onClick={() => setActivePane('demo')}
            className={`min-h-[40px] px-3.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-40 ${
              activePane === 'demo' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-white'
            }`}
          >
            <Eye className="w-4 h-4" />
            <span>Mounted Demo</span>
          </button>
        </div>

        <button
          type="button"
          disabled={synthesizing || (!paperText.trim() && !paperUrl.trim())}
          onClick={() => void handleSynthesize()}
          style={{ backgroundColor: accentColor }}
          className="min-h-[44px] px-5 rounded-xl text-xs font-semibold text-white inline-flex items-center gap-2 hover:opacity-90 disabled:opacity-50"
        >
          {synthesizing ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Converting Paper → Python + Demo...</span>
            </>
          ) : (
            <>
              <FlaskConical className="w-4 h-4" />
              <span>Run Paper-to-Code</span>
            </>
          )}
        </button>
      </div>

      {/* PANE 1: PAPER READER & NOTEBOOK */}
      {activePane === 'reader' && (
        <section className="bg-[#111827] border border-slate-800 rounded-2xl p-5 space-y-3">
          <input
            type="text"
            value={paperTitle}
            onChange={(e) => setPaperTitle(e.target.value)}
            placeholder="Paper title..."
            className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#0B1120] border border-slate-800 text-base font-semibold text-white placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
          />
          <textarea
            rows={12}
            value={paperText}
            onChange={(e) => setPaperText(e.target.value)}
            placeholder="Fetch a URL above, pick a document from Google Drive, choose a sample paper, or paste the paper abstract & algorithm here..."
            className="w-full p-4 rounded-xl bg-[#090E1A] border border-slate-800 text-sm text-slate-200 leading-relaxed placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
          />
        </section>
      )}

      {/* PANE 2: GENERATED PYTHON & LIVE LINUXVM VERIFICATION */}
      {activePane === 'code' && result && (
        <div className="space-y-4">
          <section className="bg-[#111827] border border-slate-800 rounded-2xl p-5 space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-white">{result.title}</h2>
                <p className="text-xs text-slate-300 mt-1 leading-relaxed">{result.summary}</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => onOpenVmFile(result.pythonPath)}
                  className="min-h-[40px] px-3 rounded-xl bg-[#0B1120] border border-slate-700 text-xs font-medium text-slate-200 inline-flex items-center gap-1.5"
                >
                  <Terminal className="w-3.5 h-3.5" />
                  <span>Open in Editor</span>
                </button>
                <button
                  type="button"
                  onClick={() => onOpenPreview(result.app)}
                  style={{ backgroundColor: accentColor }}
                  className="min-h-[40px] px-3.5 rounded-xl text-xs font-semibold text-white inline-flex items-center gap-1.5"
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>Full App Preview</span>
                </button>
              </div>
            </div>

            <div className="pt-2 border-t border-slate-800">
              <div className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-2">
                Algorithm Steps
              </div>
              <ol className="list-decimal list-inside space-y-1 text-xs text-slate-300">
                {result.keyAlgorithmSteps.map((step, i) => (
                  <li key={i}>{step}</li>
                ))}
              </ol>
            </div>
          </section>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <section className="bg-[#111827] border border-slate-800 rounded-2xl overflow-hidden flex flex-col">
              <div className="px-4 py-2.5 border-b border-slate-800 flex items-center justify-between text-xs font-mono text-slate-300">
                <span>{result.pythonPath}</span>
                <span className="text-slate-500">Python 3</span>
              </div>
              <pre className="p-4 text-xs font-mono text-slate-200 bg-[#090E1A] overflow-auto max-h-[420px] leading-relaxed">
                {result.pythonCode}
              </pre>
            </section>

            <section className="bg-[#111827] border border-slate-800 rounded-2xl overflow-hidden flex flex-col">
              <div className="px-4 py-2.5 border-b border-slate-800 flex items-center justify-between text-xs font-mono">
                <span className="inline-flex items-center gap-1.5 text-slate-300">
                  <Play className="w-3.5 h-3.5 text-emerald-400" />
                  <span>LinuxVM Execution Output</span>
                </span>
                <span
                  className={
                    result.executionExitCode === 0 ? 'text-emerald-400' : 'text-red-400'
                  }
                >
                  exit {result.executionExitCode}
                </span>
              </div>
              <pre className="p-4 text-xs font-mono text-emerald-300 bg-[#090E1A] overflow-auto max-h-[420px] whitespace-pre-wrap leading-relaxed">
                {result.executionStdout || result.executionStderr || '(no output)'}
              </pre>
            </section>
          </div>
        </div>
      )}

      {/* PANE 3: LIVE MOUNTED INTERACTIVE DEMO */}
      {activePane === 'demo' && result && (
        <section className="bg-[#111827] border border-slate-800 rounded-2xl overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-sm font-semibold text-white">{result.app.name}</div>
              <div className="text-xs font-mono text-slate-400">
                Mounted on Home Screen · {result.app.serveUrl}
              </div>
            </div>
            <button
              type="button"
              onClick={() => onOpenPreview(result.app)}
              style={{ backgroundColor: accentColor }}
              className="min-h-[40px] px-3.5 rounded-xl text-xs font-semibold text-white inline-flex items-center gap-1.5"
            >
              <Eye className="w-3.5 h-3.5" />
              <span>Open in App Preview</span>
            </button>
          </div>
          <iframe
            src={result.app.serveUrl}
            title={`Interactive demo for ${result.title}`}
            sandbox="allow-scripts allow-forms"
            className="w-full h-[62vh] min-h-[460px] bg-[#0B1120] block"
          />
        </section>
      )}
    </div>
  );
};
