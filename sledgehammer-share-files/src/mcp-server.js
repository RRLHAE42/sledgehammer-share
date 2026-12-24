// Sledgehammer MCP server (stdio). VS Code's agent (or Claude Code, or any MCP client) starts it.
// It talks to the Sledgehammer server that the VS Code play button starts, over a local
// WebSocket, and that server talks to the Sledgehammer plugin in Figma.
//
//   node mcp-server.js --toolset core|extended
//   Always connects to port 51229 (see port.js); nothing picks another port.
//   env SLEDGEHAMMER_STATE        path to state.json written by the extension
//   env SLEDGEHAMMER_TOKENS       path to tokens.json (design tokens, blank on install)
//   env SLEDGEHAMMER_FIGMA_TOKEN  Figma personal access token, only for the REST read tools
const fs = require('fs');
const WebSocket = require('ws');
const core = require('./tools-core.ts');
const extended = require('./tools-extended');
const DEFAULT_TOKENS = require('./default-tokens');
const RUNTIME = require('./sh-runtime.js.txt');
const { setExecutor } = require('./tools/pluginBridgeTools.ts');
const { PORT } = require('./port');

const argv = process.argv.slice(2);
const flag = argv.indexOf('--toolset');
const toolset = flag >= 0 && String(argv[flag + 1]).toLowerCase() === 'extended' ? 'extended' : 'core';
const VERSION = '0.1.2';
const SUPPORTED = ['2025-06-18', '2025-03-26', '2024-11-05'];

const tools = toolset === 'extended' ? [...core.tools, ...extended.tools] : core.tools;
const byName = new Map(tools.map((t) => [t.name, t]));

function currentPort() { return PORT; }

// ---------- bridge client ----------
let ws = null;
let connecting = null;
let seq = 0;
const waiting = new Map();

function connect() {
  if (ws && ws.readyState === 1) return Promise.resolve();
  if (connecting) return connecting;
  const port = currentPort();
  connecting = new Promise((resolve, reject) => {
    const sock = new WebSocket(`ws://127.0.0.1:${port}`, { maxPayload: 64 * 1024 * 1024 });
    const fail = () => {
      connecting = null;
      reject(new Error(`The Sledgehammer server isn't running on port ${port}. Press the Sledgehammer play button in VS Code's bottom bar, then try again.`));
    };
    sock.once('error', fail);
    sock.once('open', () => {
      sock.off('error', fail);
      sock.on('error', () => {});
      sock.send(JSON.stringify({ type: 'hello', role: 'agent', toolset }));
      ws = sock; connecting = null; resolve();
    });
    sock.on('message', (data) => {
      let msg; try { msg = JSON.parse(data.toString()); } catch { return; }
      if ((msg.type === 'result' || msg.type === 'status') && waiting.has(msg.id)) {
        const w = waiting.get(msg.id); waiting.delete(msg.id); clearTimeout(w.timer);
        if (msg.error) w.reject(new Error(msg.error)); else w.resolve(msg.type === 'status' ? msg : msg.result);
      }
    });
    sock.on('close', () => {
      if (ws === sock) ws = null;
      for (const w of waiting.values()) { clearTimeout(w.timer); w.reject(new Error('Lost the connection to the Sledgehammer server.')); }
      waiting.clear();
    });
  });
  return connecting;
}

async function send(msg, timeoutMs) {
  await connect();
  const id = `m${++seq}`;
  return new Promise((resolve, reject) => {
    // The bridge times out the Figma side; this is a backstop a little later.
    const timer = setTimeout(() => { waiting.delete(id); reject(new Error('No answer from the Sledgehammer server.')); }, timeoutMs + 5000);
    waiting.set(id, { resolve, reject, timer });
    ws.send(JSON.stringify({ ...msg, id }));
  });
}

let currentLabel = 'executePluginCode';
function exec(code, args, timeoutMs = 30000, label = currentLabel) {
  return send({ type: 'execute', code, args: args || {}, label, timeoutMs }, timeoutMs);
}
setExecutor((code, args, timeoutMs) => exec(code, args, timeoutMs));

function isObj(v) { return v && typeof v === 'object' && !Array.isArray(v); }
function merge(base, over) {
  const out = { ...base };
  for (const [k, v] of Object.entries(over || {})) out[k] = isObj(v) && isObj(base[k]) ? merge(base[k], v) : v;
  return out;
}

const ctx = {
  toolset,
  exec,
  figma: (command, params, timeoutMs = 60000) => exec(RUNTIME, { __cmd: command, __params: params || {} }, timeoutMs, command),
  status: () => send({ type: 'status' }, 5000),
  figmaToken: () => process.env.SLEDGEHAMMER_FIGMA_TOKEN || '',
  tokens: () => {
    let user = {};
    const p = process.env.SLEDGEHAMMER_TOKENS;
    if (p) { try { const t = fs.readFileSync(p, 'utf8').trim(); if (t) user = JSON.parse(t); } catch { /* blank or invalid: use defaults */ } }
    return merge(DEFAULT_TOKENS, user);
  },
};

// ---------- MCP over stdio (newline-delimited JSON-RPC) ----------
function write(msg) { process.stdout.write(JSON.stringify(msg) + '\n'); }
function reply(id, result) { write({ jsonrpc: '2.0', id, result }); }
function replyError(id, code, message) { write({ jsonrpc: '2.0', id, error: { code, message } }); }

function toContent(out) {
  if (out && out.__image) return [{ type: 'image', data: out.data, mimeType: out.mimeType || 'image/png' }, { type: 'text', text: out.note || 'Exported image.' }];
  return [{ type: 'text', text: typeof out === 'string' ? out : JSON.stringify(out === undefined ? null : out, null, 2) }];
}

const INSTRUCTIONS = {
  core: 'Sledgehammer: design in the Figma file that is open in Figma. Call figma_status first if unsure the plugin is connected. Use the figma_generate* and figjam_generate* macros when one fits, the figma_create*/move/resize/setFill primitives for small edits, and executePluginCode for anything else (full Figma Plugin API).',
  extended: 'Sledgehammer+ (extended): everything in core, plus tools that build whole structures in one call, wired to design tokens. Prefer build_tree, generate_layout, generate_component_set and generate_journey_map over many single-node calls; run sync_tokens once per file so fills and spacing bind to Figma variables; use export_png to check what you built. Token names such as color.primary or space.md work wherever a value is asked for.',
};

async function handle(msg) {
  const { id, method, params = {} } = msg;
  const isRequest = id !== undefined && id !== null;
  try {
    switch (method) {
      case 'initialize': {
        const v = SUPPORTED.includes(params.protocolVersion) ? params.protocolVersion : SUPPORTED[0];
        return reply(id, {
          protocolVersion: v,
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: toolset === 'extended' ? 'sledgehammer-plus' : 'sledgehammer', version: VERSION },
          instructions: INSTRUCTIONS[toolset],
        });
      }
      case 'notifications/initialized':
      case 'notifications/cancelled':
        return;
      case 'ping':
        return reply(id, {});
      case 'tools/list':
        return reply(id, { tools: tools.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })) });
      case 'tools/call': {
        const tool = byName.get(params.name);
        if (!tool) return replyError(id, -32602, `Unknown tool: ${params.name}`);
        try {
          currentLabel = params.name;
          const out = await tool.run(params.arguments || {}, ctx);
          return reply(id, { content: toContent(out) });
        } catch (e) {
          return reply(id, { content: [{ type: 'text', text: String((e && e.message) || e) }], isError: true });
        }
      }
      default:
        if (isRequest) return replyError(id, -32601, `Method not found: ${method}`);
    }
  } catch (e) {
    if (isRequest) replyError(id, -32603, String((e && e.message) || e));
  }
}

console.log = (...a) => console.error(...a); // stdout carries JSON-RPC only
let buf = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  buf += chunk;
  let i;
  while ((i = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
    if (!line) continue;
    let msg; try { msg = JSON.parse(line); } catch { write({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }); continue; }
    if (Array.isArray(msg)) msg.forEach(handle); else handle(msg);
  }
});
process.stdin.on('end', () => process.exit(0));
