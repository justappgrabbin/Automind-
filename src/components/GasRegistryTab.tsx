import React, { useState } from 'react';
import { Cloud, FileCode2, Globe, Layers, Plus, RefreshCw, Trash2 } from 'lucide-react';
import type { GasAppEntry, GasAppStatus, GasStateSpace } from '../types/linuxvm';

interface GasRegistryTabProps {
  apps: GasAppEntry[];
  stateSpace: GasStateSpace | null;
  isSignedIn: boolean;
  userEmail: string | null;
  onSignIn: () => void;
  onRegisterApp: (entry: {
    name: string;
    domain: string;
    appSlug: string;
    description: string;
    routeEndpoint: string;
    repoUrl: string;
    capabilities: string[];
    status: GasAppStatus;
  }) => Promise<void>;
  onUpdateStatus: (app: GasAppEntry, nextStatus: GasAppStatus) => Promise<void>;
  onDeleteApp: (app: GasAppEntry) => Promise<void>;
  onInspectFile: (path: string) => void;
  onSyncCloudToVm: () => Promise<void>;
  accentColor: string;
}

export const GasRegistryTab: React.FC<GasRegistryTabProps> = ({
  apps,
  stateSpace,
  isSignedIn,
  userEmail,
  onSignIn,
  onRegisterApp,
  onUpdateStatus,
  onDeleteApp,
  onInspectFile,
  onSyncCloudToVm,
  accentColor,
}) => {
  const [name, setName] = useState('');
  const [domain, setDomain] = useState('agents');
  const [appSlug, setAppSlug] = useState('');
  const [description, setDescription] = useState('');
  const [routeEndpoint, setRouteEndpoint] = useState('');
  const [repoUrl, setRepoUrl] = useState('');
  const [capsText, setCapsText] = useState('vm-service, mcp-callable');
  const [status, setStatus] = useState<GasAppStatus>('mounted');
  const [filter, setFilter] = useState<'all' | GasAppStatus>('all');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [probeResult, setProbeResult] = useState<{ url: string; body: string } | null>(null);

  const probeGasRoute = async (app: GasAppEntry) => {
    const url = `/gas/${app.domain}/${app.appSlug}`;
    try {
      const res = await fetch(url);
      const text = await res.text();
      setProbeResult({ url, body: `HTTP ${res.status}\n${text}` });
    } catch (err) {
      setProbeResult({ url, body: err instanceof Error ? err.message : String(err) });
    }
  };

  const previewDomain = domain.toLowerCase().replace(/[^a-z0-9-]+/g, '-') || 'domain';
  const previewSlug =
    (appSlug || name).toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '') || 'service';
  const previewAddress = `gas://${previewDomain}/${previewSlug}@v1`;
  const previewMount = `/mnt/gas/${previewDomain}/${previewSlug}/ontology.json`;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !domain.trim() || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      await onRegisterApp({
        name: name.trim(),
        domain: previewDomain,
        appSlug: previewSlug,
        description: description.trim(),
        routeEndpoint: routeEndpoint.trim() || `/mnt/gas/${previewDomain}/${previewSlug}`,
        repoUrl: repoUrl.trim(),
        capabilities: capsText
          .split(',')
          .map((c) => c.trim())
          .filter(Boolean)
          .slice(0, 10),
        status,
      });
      setName('');
      setAppSlug('');
      setDescription('');
      setRouteEndpoint('');
      setRepoUrl('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const filteredApps = filter === 'all' ? apps : apps.filter((a) => a.status === filter);

  return (
    <div className="space-y-6">
      {/* Header & Cloud Persistence Strip */}
      <section className="bg-[#111827] border border-slate-800 rounded-xl p-6 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-lg font-semibold text-white">
            Generative Address System (GAS) Ontological App Registry
          </h1>
          <p className="text-xs text-slate-400">
            Every registered service receives an ontological address before mounting at /mnt/gas/&lt;domain&gt;/&lt;app&gt;/ontology.json and indexing into /etc/gas/state_space.json.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {isSignedIn ? (
            <>
              <span className="text-xs font-mono text-emerald-400">
                Cloud Synced · {userEmail}
              </span>
              <button
                type="button"
                onClick={() => void onSyncCloudToVm()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-100 rounded-lg border border-slate-700 whitespace-nowrap"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Sync Cloud → VM</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={onSignIn}
              style={{ backgroundColor: accentColor }}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white rounded-lg hover:opacity-90 whitespace-nowrap"
            >
              <Cloud className="w-3.5 h-3.5" />
              <span>Sign in with Google for Cloud Sync</span>
            </button>
          )}
        </div>
      </section>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* Register & Assign Ontological Address Form */}
        <form
          onSubmit={handleSubmit}
          className="xl:col-span-5 bg-[#111827] border border-slate-800 rounded-xl p-6 space-y-4"
        >
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-slate-400" />
            <h2 className="text-sm font-semibold text-white">Assign Ontological Address & Mount</h2>
          </div>

          <div className="bg-[#0B1120] border border-slate-800 rounded-lg p-3 space-y-1 font-mono text-xs">
            <div className="text-slate-400">Assigned Address</div>
            <div className="text-blue-400 truncate">{previewAddress}</div>
            <div className="text-slate-500 text-[11px] truncate">Mount: {previewMount}</div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1 block">
              <span className="text-xs text-slate-300">Domain</span>
              <input
                type="text"
                value={domain}
                onChange={(e) => setDomain(e.target.value)}
                required
                placeholder="ai, agents, data"
                className="w-full px-3 py-2 text-xs font-mono bg-[#0B1120] border border-slate-700 rounded-lg text-white"
              />
            </label>
            <label className="space-y-1 block">
              <span className="text-xs text-slate-300">App Slug</span>
              <input
                type="text"
                value={appSlug}
                onChange={(e) => setAppSlug(e.target.value)}
                placeholder="auto-derived"
                className="w-full px-3 py-2 text-xs font-mono bg-[#0B1120] border border-slate-700 rounded-lg text-white"
              />
            </label>
          </div>

          <label className="space-y-1 block">
            <span className="text-xs text-slate-300">App / Service Name</span>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              placeholder="e.g. Vector Indexer Daemon"
              className="w-full px-3 py-2 text-xs bg-[#0B1120] border border-slate-700 rounded-lg text-white"
            />
          </label>

          <label className="space-y-1 block">
            <span className="text-xs text-slate-300">Description</span>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Ontological role inside the LinuxVM state space"
              className="w-full px-3 py-2 text-xs bg-[#0B1120] border border-slate-700 rounded-lg text-white"
            />
          </label>

          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1 block">
              <span className="text-xs text-slate-300">Route Endpoint</span>
              <input
                type="text"
                value={routeEndpoint}
                onChange={(e) => setRouteEndpoint(e.target.value)}
                placeholder="/api/..."
                className="w-full px-3 py-2 text-xs font-mono bg-[#0B1120] border border-slate-700 rounded-lg text-white"
              />
            </label>
            <label className="space-y-1 block">
              <span className="text-xs text-slate-300">Initial Mount State</span>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as GasAppStatus)}
                className="w-full px-3 py-2 text-xs bg-[#0B1120] border border-slate-700 rounded-lg text-white"
              >
                <option value="registered">Registered</option>
                <option value="mounted">Mounted</option>
                <option value="routed">Routed</option>
              </select>
            </label>
          </div>

          <label className="space-y-1 block">
            <span className="text-xs text-slate-300">Repository URL (optional)</span>
            <input
              type="url"
              value={repoUrl}
              onChange={(e) => setRepoUrl(e.target.value)}
              placeholder="https://github.com/..."
              className="w-full px-3 py-2 text-xs font-mono bg-[#0B1120] border border-slate-700 rounded-lg text-white"
            />
          </label>

          <label className="space-y-1 block">
            <span className="text-xs text-slate-300">Capabilities (comma-separated, max 10)</span>
            <input
              type="text"
              value={capsText}
              onChange={(e) => setCapsText(e.target.value)}
              className="w-full px-3 py-2 text-xs font-mono bg-[#0B1120] border border-slate-700 rounded-lg text-white"
            />
          </label>

          {error && <p className="text-xs text-red-400 font-mono">{error}</p>}

          <button
            type="submit"
            disabled={submitting || !name.trim()}
            style={{ backgroundColor: accentColor }}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white rounded-lg hover:opacity-90 disabled:opacity-50"
          >
            <Plus className="w-4 h-4" />
            <span>{submitting ? 'Mounting Ontology...' : 'Register & Mount in /mnt/gas'}</span>
          </button>
        </form>

        {/* Registered Apps Table + State Space Preview */}
        <div className="xl:col-span-7 space-y-5">
          <div className="bg-[#111827] border border-slate-800 rounded-xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-sm font-semibold text-white">
                Registered Ontological Services ({filteredApps.length})
              </h2>
              <div className="flex items-center gap-1 p-1 bg-[#0B1120] border border-slate-800 rounded-lg">
                {(['all', 'routed', 'mounted', 'registered', 'suspended'] as const).map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setFilter(tab)}
                    className={`px-2.5 py-1 text-xs rounded-md capitalize transition-colors ${
                      filter === tab
                        ? 'bg-slate-800 text-white font-medium'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {tab}
                  </button>
                ))}
              </div>
            </div>

            {filteredApps.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-400">
                No GAS services match the current filter. Register an app on the left to mount its ontology.
              </div>
            ) : (
              <div className="divide-y divide-slate-800/80">
                {filteredApps.map((app) => (
                  <div key={app.id} className="py-4 first:pt-0 last:pb-0 space-y-2">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-2 text-sm font-semibold text-white">
                          <span className="truncate">{app.name}</span>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-slate-400">
                          <span className="text-blue-400">{app.ontologicalAddress}</span>
                          <span aria-hidden="true">·</span>
                          <span>{app.mountPath}</span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <select
                          value={app.status}
                          onChange={(e) =>
                            void onUpdateStatus(app, e.target.value as GasAppStatus)
                          }
                          className="px-2 py-1 text-xs font-mono bg-[#0B1120] border border-slate-700 rounded text-slate-200"
                        >
                          <option value="registered">registered</option>
                          <option value="mounted">mounted</option>
                          <option value="routed">routed</option>
                          <option value="suspended">suspended</option>
                        </select>
                        <button
                          type="button"
                          onClick={() => onInspectFile(app.mountPath)}
                          title="Inspect ontology.json"
                          className="p-1.5 text-slate-400 hover:text-white rounded"
                        >
                          <FileCode2 className="w-4 h-4" />
                        </button>
                        {app.ownerId !== 'system' && (
                          <button
                            type="button"
                            onClick={() => void onDeleteApp(app)}
                            title="Delete app"
                            className="p-1.5 text-slate-400 hover:text-red-400 rounded"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>
                    {app.description && (
                      <p className="text-xs text-slate-400 leading-relaxed">{app.description}</p>
                    )}
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-slate-500">
                      <div className="flex flex-wrap items-center gap-2">
                        <span>Self-Served: /gas/{app.domain}/{app.appSlug}</span>
                        <span aria-hidden="true">·</span>
                        <span>Route: {app.routeEndpoint}</span>
                        {app.capabilities.length > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{app.capabilities.join(' / ')}</span>
                          </>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => void probeGasRoute(app)}
                        className="inline-flex items-center gap-1 text-blue-400 hover:text-blue-300"
                      >
                        <Globe className="w-3 h-3" />
                        <span>Probe /gas/{app.domain}/{app.appSlug}</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {probeResult && (
              <div className="mt-4 bg-[#090E1A] border border-slate-800 rounded-lg p-3 space-y-1.5">
                <div className="flex items-center justify-between text-xs font-mono text-slate-300">
                  <span>GET {probeResult.url}</span>
                  <button
                    type="button"
                    onClick={() => setProbeResult(null)}
                    className="text-slate-400 hover:text-white"
                  >
                    Close
                  </button>
                </div>
                <pre className="text-[11px] font-mono text-emerald-300 whitespace-pre-wrap overflow-x-auto max-h-40">
                  {probeResult.body}
                </pre>
              </div>
            )}
          </div>

          {/* Live /etc/gas/state_space.json inspector */}
          <div className="bg-[#111827] border border-slate-800 rounded-xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-slate-200 font-mono">
                /etc/gas/state_space.json
              </h3>
              <button
                type="button"
                onClick={() => onInspectFile('/etc/gas/state_space.json')}
                className="text-xs text-blue-400 hover:text-blue-300"
              >
                Open in File Editor →
              </button>
            </div>
            <pre className="text-[11px] font-mono text-slate-300 bg-[#090E1A] border border-slate-800 rounded-lg p-3.5 overflow-x-auto max-h-56">
              {stateSpace ? JSON.stringify(stateSpace, null, 2) : '{}'}
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
};
