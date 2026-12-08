import dns from 'node:dns/promises';
import fs from 'node:fs';
import net from 'node:net';
import {
  readGasRegistry,
  readVmFile,
  resolveServedWebFile,
  sanitizeSlug,
  writeVmFile,
} from './vmEngine.ts';

export interface BrowserLink {
  text: string;
  href: string;
}

export interface BrowserBookmark {
  id: string;
  title: string;
  url: string;
}

export interface BrowserPageResponse {
  requestedUrl: string;
  finalUrl: string;
  status: number;
  statusText: string;
  contentType: string;
  title: string;
  description: string;
  renderMode: 'html' | 'json' | 'text';
  sandboxHtml: string;
  readerText: string;
  rawBody: string;
  links: BrowserLink[];
  headers: Record<string, string>;
  durationMs: number;
  isInternal: boolean;
}

const DEFAULT_BOOKMARKS: BrowserBookmark[] = [
  { id: 'bm-serve', title: 'Self-Served Portal', url: '/serve/index.html' },
  { id: 'bm-automind-gh', title: 'zjunlp/AutoMind', url: 'https://github.com/zjunlp/AutoMind' },
  { id: 'bm-gas-automind', title: 'GAS AutoMind', url: '/gas/ai/automind' },
  { id: 'bm-health', title: 'VM Health', url: '/health' },
  { id: 'bm-hn', title: 'Hacker News', url: 'https://news.ycombinator.com' },
  { id: 'bm-wiki', title: 'Linux (Wikipedia)', url: 'https://en.wikipedia.org/wiki/Linux' },
];

export function readBrowserBookmarks(): BrowserBookmark[] {
  try {
    const raw = readVmFile('/workspace/browser_bookmarks.json').content;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed.slice(0, 40);
  } catch {
    // initialize default bookmarks
    try {
      writeVmFile('/workspace/browser_bookmarks.json', JSON.stringify(DEFAULT_BOOKMARKS, null, 2), 'system');
    } catch {
      // ignore
    }
  }
  return DEFAULT_BOOKMARKS;
}

export function saveBrowserBookmarks(bookmarks: BrowserBookmark[]): BrowserBookmark[] {
  const cleaned = bookmarks
    .filter((b) => b && typeof b.url === 'string' && b.url.trim().length > 0)
    .slice(0, 40)
    .map((b, i) => ({
      id: typeof b.id === 'string' && b.id.trim() ? b.id.trim().slice(0, 48) : `bm-${i + 1}`,
      title: typeof b.title === 'string' && b.title.trim() ? b.title.trim().slice(0, 64) : b.url.slice(0, 48),
      url: b.url.trim().slice(0, 400),
    }));
  writeVmFile('/workspace/browser_bookmarks.json', JSON.stringify(cleaned, null, 2), 'user');
  return cleaned;
}

/**
 * Strict IPv4 & IPv6 SSRF guard blocking loopback, RFC1918 private,
 * link-local / cloud metadata, CGNAT, and unspecified addresses.
 */
function isBlockedIp(ip: string): boolean {
  const clean = ip.toLowerCase().trim();
  if (net.isIPv4(clean)) {
    const parts = clean.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
    const [a, b] = parts;
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 10) return true; // 10.0.0.0/8
    if (a === 127) return true; // 127.0.0.0/8 loopback
    if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
    if (a === 192 && b === 168) return true; // 192.168.0.0/16
    if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
    if (a >= 224) return true; // multicast & reserved
    return false;
  }

  if (net.isIPv6(clean)) {
    if (clean === '::' || clean === '::1') return true;
    if (clean.startsWith('fe80:') || clean.startsWith('fc') || clean.startsWith('fd')) return true;
    if (clean.startsWith('::ffff:')) {
      const mappedV4 = clean.slice('::ffff:'.length);
      if (net.isIPv4(mappedV4)) return isBlockedIp(mappedV4);
    }
    return false;
  }

  return true;
}

async function assertPublicHttpUrl(urlStr: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(urlStr);
  } catch {
    throw new Error(`Invalid URL: ${urlStr}`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Blocked URL protocol '${parsed.protocol}'. Only http:// and https:// are allowed.`);
  }
  if (parsed.username || parsed.password) {
    throw new Error('URLs with embedded credentials are not allowed.');
  }

  const hostname = parsed.hostname.toLowerCase();
  if (
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname === 'metadata.google.internal'
  ) {
    throw new Error(`Access to private or local host '${hostname}' is blocked.`);
  }

  if (net.isIP(hostname)) {
    if (isBlockedIp(hostname)) {
      throw new Error(`Access to private/loopback IP '${hostname}' is blocked.`);
    }
    return parsed;
  }

  let addresses: Array<{ address: string; family: number }>;
  try {
    addresses = await dns.lookup(hostname, { all: true });
  } catch {
    throw new Error(`DNS lookup failed for '${hostname}'.`);
  }
  if (!addresses.length) {
    throw new Error(`Could not resolve host '${hostname}'.`);
  }
  for (const entry of addresses) {
    if (isBlockedIp(entry.address)) {
      throw new Error(`Resolved address for '${hostname}' is in a restricted private range.`);
    }
  }
  return parsed;
}

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&#x27;/gi, "'");
}

function extractHtmlInsights(html: string, baseUrl: string): {
  title: string;
  description: string;
  readerText: string;
  links: BrowserLink[];
  sandboxHtml: string;
} {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? decodeHtmlEntities(titleMatch[1].replace(/\s+/g, ' ').trim()).slice(0, 140) : baseUrl;

  const descMatch = html.match(
    /<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["'][^>]*>/i
  );
  const description = descMatch ? decodeHtmlEntities(descMatch[1].trim()).slice(0, 280) : '';

  // Extract safe hyperlinks (http/https only)
  const links: BrowserLink[] = [];
  const seen = new Set<string>();
  const linkRegex = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let match: RegExpExecArray | null;
  while ((match = linkRegex.exec(html)) !== null && links.length < 80) {
    const rawHref = match[1].trim();
    if (!rawHref || rawHref.startsWith('#') || rawHref.startsWith('javascript:') || rawHref.startsWith('mailto:')) {
      continue;
    }
    try {
      const resolved = new URL(rawHref, baseUrl);
      if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') continue;
      const hrefStr = resolved.toString();
      if (seen.has(hrefStr)) continue;
      seen.add(hrefStr);
      const label = decodeHtmlEntities(match[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
      links.push({
        text: (label || resolved.pathname || hrefStr).slice(0, 120),
        href: hrefStr,
      });
    } catch {
      // skip malformed href
    }
  }

  // Extract clean reader text
  const stripped = html
    .replace(/<script\b[\s\S]*?<\/script>/gi, '\n')
    .replace(/<style\b[\s\S]*?<\/style>/gi, '\n')
    .replace(/<noscript\b[\s\S]*?<\/noscript>/gi, '\n')
    .replace(/<svg\b[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<(?:p|div|li|br|h[1-6]|tr|section|article)\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');
  const readerText = decodeHtmlEntities(stripped)
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join('\n\n')
    .slice(0, 24000);

  // Prepare sandboxed HTML with <base href> and stripped meta CSP frame-ancestors
  const safeBase = baseUrl.replace(/"/g, '&quot;');
  let prepared = html
    .replace(/<meta[^>]+http-equiv=["']?content-security-policy["']?[^>]*>/gi, '')
    .replace(/<meta[^>]+http-equiv=["']?x-frame-options["']?[^>]*>/gi, '');

  const baseTag = `<base href="${safeBase}" target="_blank" />`;
  if (/<head\b[^>]*>/i.test(prepared)) {
    prepared = prepared.replace(/<head\b[^>]*>/i, (m) => `${m}\n${baseTag}`);
  } else {
    prepared = `${baseTag}\n${prepared}`;
  }

  return { title, description, readerText, links, sandboxHtml: prepared };
}

function renderInternalPage(rawInput: string, started: number): BrowserPageResponse {
  const normalized = rawInput.replace(/^linuxvm:\/\//i, '/');
  const cleanPath = normalized.startsWith('/') ? normalized : `/${normalized}`;

  if (cleanPath === '/health') {
    const body = JSON.stringify(
      {
        status: 'ok',
        selfServing: true,
        browser: 'LinuxVM Built-in Browser',
        endpoints: ['/serve/index.html', '/gas/ai/automind', '/gas/system/studio', '/mcp'],
      },
      null,
      2
    );
    return {
      requestedUrl: rawInput,
      finalUrl: '/health',
      status: 200,
      statusText: 'OK',
      contentType: 'application/json; charset=utf-8',
      title: 'LinuxVM /health',
      description: 'Self-serving VM health manifest',
      renderMode: 'json',
      sandboxHtml: '',
      readerText: body,
      rawBody: body,
      links: [
        { text: 'Self-Served Portal', href: '/serve/index.html' },
        { text: 'GAS AutoMind', href: '/gas/ai/automind' },
        { text: 'GAS Studio', href: '/gas/system/studio' },
      ],
      headers: { 'content-type': 'application/json; charset=utf-8', 'x-linuxvm-internal': 'true' },
      durationMs: Date.now() - started,
      isInternal: true,
    };
  }

  if (cleanPath.startsWith('/gas/')) {
    const parts = cleanPath.replace(/^\/gas\//, '').split('/').filter(Boolean);
    const domain = sanitizeSlug(parts[0] || '');
    const appSlug = sanitizeSlug(parts[1] || '');
    const entry = readGasRegistry().find((a) => a.domain === domain && a.appSlug === appSlug);
    if (!entry) {
      const errBody = JSON.stringify({ error: `GAS service gas://${domain}/${appSlug}@v1 not found.` }, null, 2);
      return {
        requestedUrl: rawInput,
        finalUrl: cleanPath,
        status: 404,
        statusText: 'Not Found',
        contentType: 'application/json',
        title: `404 — ${cleanPath}`,
        description: '',
        renderMode: 'json',
        sandboxHtml: '',
        readerText: errBody,
        rawBody: errBody,
        links: [],
        headers: { 'content-type': 'application/json' },
        durationMs: Date.now() - started,
        isInternal: true,
      };
    }
    let ontology: unknown = null;
    try {
      ontology = JSON.parse(readVmFile(entry.mountPath).content);
    } catch {
      ontology = entry;
    }
    const body = JSON.stringify(
      {
        selfServed: true,
        ontologicalAddress: entry.ontologicalAddress,
        mountPath: entry.mountPath,
        routeEndpoint: entry.routeEndpoint,
        status: entry.status,
        ontology,
      },
      null,
      2
    );
    return {
      requestedUrl: rawInput,
      finalUrl: cleanPath,
      status: 200,
      statusText: 'OK',
      contentType: 'application/json; charset=utf-8',
      title: `${entry.name} (${entry.ontologicalAddress})`,
      description: entry.description,
      renderMode: 'json',
      sandboxHtml: '',
      readerText: body,
      rawBody: body,
      links: entry.repoUrl ? [{ text: `Repository: ${entry.repoUrl}`, href: entry.repoUrl }] : [],
      headers: { 'content-type': 'application/json; charset=utf-8', 'x-gas-address': entry.ontologicalAddress },
      durationMs: Date.now() - started,
      isInternal: true,
    };
  }

  // Default internal route: /serve/*
  const rel = cleanPath.replace(/^\/serve\/?/, '') || 'index.html';
  const resolved = resolveServedWebFile(rel);
  if (!resolved) {
    const msg = `404 Not Found: ${cleanPath} does not exist inside /workspace/www.`;
    return {
      requestedUrl: rawInput,
      finalUrl: cleanPath,
      status: 404,
      statusText: 'Not Found',
      contentType: 'text/plain',
      title: `404 — ${cleanPath}`,
      description: '',
      renderMode: 'text',
      sandboxHtml: '',
      readerText: msg,
      rawBody: msg,
      links: [{ text: 'Open /serve/index.html', href: '/serve/index.html' }],
      headers: { 'content-type': 'text/plain' },
      durationMs: Date.now() - started,
      isInternal: true,
    };
  }

  const rawBody = fs.readFileSync(resolved.hostPath, 'utf8');
  if (resolved.ext === '.html' || resolved.ext === '.htm') {
    const insights = extractHtmlInsights(rawBody, 'https://linuxvm.local/serve/');
    return {
      requestedUrl: rawInput,
      finalUrl: `/serve/${rel}`,
      status: 200,
      statusText: 'OK',
      contentType: 'text/html; charset=utf-8',
      title: insights.title || `/serve/${rel}`,
      description: insights.description,
      renderMode: 'html',
      sandboxHtml: rawBody,
      readerText: insights.readerText,
      rawBody,
      links: insights.links,
      headers: {
        'content-type': 'text/html; charset=utf-8',
        'x-linuxvm-file': resolved.virtualPath,
      },
      durationMs: Date.now() - started,
      isInternal: true,
    };
  }

  return {
    requestedUrl: rawInput,
    finalUrl: `/serve/${rel}`,
    status: 200,
    statusText: 'OK',
    contentType: resolved.ext === '.json' ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8',
    title: `/serve/${rel}`,
    description: '',
    renderMode: resolved.ext === '.json' ? 'json' : 'text',
    sandboxHtml: '',
    readerText: rawBody,
    rawBody,
    links: [],
    headers: { 'x-linuxvm-file': resolved.virtualPath },
    durationMs: Date.now() - started,
    isInternal: true,
  };
}

export async function navigateBrowserUrl(rawInput: string): Promise<BrowserPageResponse> {
  const started = Date.now();
  const trimmed = (rawInput || '').trim();
  if (!trimmed) {
    throw new Error('Enter a URL (e.g. https://github.com/zjunlp/AutoMind or /serve/index.html).');
  }

  // Handle internal LinuxVM routes safely without outbound network requests
  if (
    trimmed.startsWith('/serve') ||
    trimmed.startsWith('/gas/') ||
    trimmed === '/health' ||
    trimmed.startsWith('linuxvm://')
  ) {
    return renderInternalPage(trimmed, started);
  }

  const normalizedUrl = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let currentUrl = await assertPublicHttpUrl(normalizedUrl);
  let res: Response | null = null;
  const maxRedirects = 5;

  for (let hop = 0; hop <= maxRedirects; hop++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12_000);
    try {
      res = await fetch(currentUrl.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) LinuxVM-Browser/1.0 Safari/537.36',
          Accept: 'text/html,application/xhtml+xml,application/json,text/plain;q=0.9,*/*;q=0.8',
          'Accept-Language': 'en-US,en;q=0.9',
        },
      });
    } finally {
      clearTimeout(timer);
    }

    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location');
      if (!loc) break;
      const nextUrl = new URL(loc, currentUrl).toString();
      currentUrl = await assertPublicHttpUrl(nextUrl);
      continue;
    }
    break;
  }

  if (!res) {
    throw new Error('No response received from remote server.');
  }

  const contentType = res.headers.get('content-type') || 'text/plain; charset=utf-8';
  const headers: Record<string, string> = {};
  res.headers.forEach((v, k) => {
    if (['content-type', 'cache-control', 'server', 'etag', 'last-modified', 'content-length'].includes(k.toLowerCase())) {
      headers[k] = v;
    }
  });

  // Cap response read at 2 MB to protect memory
  const buf = Buffer.from(await res.arrayBuffer());
  const rawBody = buf.subarray(0, 2 * 1024 * 1024).toString('utf8');
  const finalUrl = currentUrl.toString();

  if (contentType.includes('application/json')) {
    let pretty = rawBody;
    try {
      pretty = JSON.stringify(JSON.parse(rawBody), null, 2);
    } catch {
      // keep raw
    }
    return {
      requestedUrl: rawInput,
      finalUrl,
      status: res.status,
      statusText: res.statusText || 'OK',
      contentType,
      title: finalUrl,
      description: '',
      renderMode: 'json',
      sandboxHtml: '',
      readerText: pretty.slice(0, 24000),
      rawBody: pretty.slice(0, 200000),
      links: [],
      headers,
      durationMs: Date.now() - started,
      isInternal: false,
    };
  }

  if (contentType.includes('text/html') || contentType.includes('application/xhtml+xml')) {
    const insights = extractHtmlInsights(rawBody, finalUrl);
    return {
      requestedUrl: rawInput,
      finalUrl,
      status: res.status,
      statusText: res.statusText || 'OK',
      contentType,
      title: insights.title,
      description: insights.description,
      renderMode: 'html',
      sandboxHtml: insights.sandboxHtml,
      readerText: insights.readerText,
      rawBody: rawBody.slice(0, 200000),
      links: insights.links,
      headers,
      durationMs: Date.now() - started,
      isInternal: false,
    };
  }

  return {
    requestedUrl: rawInput,
    finalUrl,
    status: res.status,
    statusText: res.statusText || 'OK',
    contentType,
    title: finalUrl,
    description: '',
    renderMode: 'text',
    sandboxHtml: '',
    readerText: rawBody.slice(0, 24000),
    rawBody: rawBody.slice(0, 200000),
    links: [],
    headers,
    durationMs: Date.now() - started,
    isInternal: false,
  };
}
