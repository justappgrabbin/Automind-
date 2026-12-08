#!/usr/bin/env node
// Editable Local Stdio MCP Server running inside LinuxVM (/workspace/mcp/local-demo-mcp.mjs)
import os from 'node:os';
import readline from 'node:readline';

const TOOLS = [
  {
    name: 'local_ping',
    description: 'Return live local LinuxVM hostname, uptime, Node version, and timestamp.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'local_echo_transform',
    description: 'Transform text locally (uppercase, reverse, or word_count).',
    inputSchema: {
      type: 'object',
      properties: {
        text: { type: 'string', description: 'Input text to transform' },
        mode: { type: 'string', enum: ['uppercase', 'reverse', 'word_count'] },
      },
      required: ['text'],
    },
  },
];

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on('line', (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  let req;
  try { req = JSON.parse(trimmed); } catch { return; }
  if (req.id === undefined) return; // ignore notifications

  const send = (result) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: req.id, result }) + '\n');
  const sendErr = (message) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: req.id, error: { code: -32000, message } }) + '\n');

  if (req.method === 'initialize') {
    return send({
      protocolVersion: req.params?.protocolVersion || '2025-03-26',
      capabilities: { tools: {} },
      serverInfo: { name: 'workspace-local-mcp', version: '1.0.0' },
    });
  }
  if (req.method === 'tools/list') {
    return send({ tools: TOOLS });
  }
  if (req.method === 'tools/call') {
    const name = req.params?.name;
    const args = req.params?.arguments || {};
    if (name === 'local_ping') {
      const payload = {
        ok: true,
        hostname: os.hostname(),
        platform: process.platform,
        nodeVersion: process.version,
        timestamp: new Date().toISOString(),
      };
      return send({ content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }], structuredContent: payload });
    }
    if (name === 'local_echo_transform') {
      const text = String(args.text || '');
      const mode = String(args.mode || 'uppercase');
      const output =
        mode === 'reverse'
          ? text.split('').reverse().join('')
          : mode === 'word_count'
          ? String(text.trim() ? text.trim().split(/\s+/).length : 0) + ' words'
          : text.toUpperCase();
      return send({ content: [{ type: 'text', text: output }], structuredContent: { mode, output } });
    }
    return sendErr('Unknown tool: ' + name);
  }
  return sendErr('Method not found: ' + req.method);
});
