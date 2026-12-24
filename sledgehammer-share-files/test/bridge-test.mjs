// End-to-end test without Figma: starts the bridge, connects a fake Figma plugin that runs
// the generated code against a small mock of the Figma API, then drives the MCP server
// over stdio the way VS Code's agent does.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const require = createRequire(import.meta.url);
const { Bridge, isPortFree } = require('../src/bridge.js');
const { PORT, findPortHolder } = require('../src/port.js');
const WebSocket = require('ws');

let failures = 0;
const ok = (cond, label) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}`); if (!cond) failures++; };

// ---- tiny mock of the Figma Plugin API ----
let nid = 0; const all = new Map();
class Node {
  constructor(type) { this.type = type; this.id = `1:${++nid}`; this.name = type; this.children = []; this.x = 0; this.y = 0; this.width = 100; this.height = 100; this.fills = []; this.parent = null; all.set(this.id, this); }
  appendChild(c) { if (c.parent) c.parent.children = c.parent.children.filter((n) => n !== c); c.parent = this; this.children.push(c); }
  insertChild(i, c) { this.appendChild(c); }
  resize(w, h) { this.width = w; this.height = h; }
  resizeWithoutConstraints(w, h) { this.resize(w, h); }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter((n) => n !== this); all.delete(this.id); }
  setBoundVariable() {} async setTextStyleIdAsync() {} setPluginData() {}
  findAll(fn) { const out = []; const walk = (n) => n.children.forEach((c) => { if (fn(c)) out.push(c); walk(c); }); walk(this); return out; }
  findOne(fn) { return this.findAll(fn)[0] || null; }
  async exportAsync() { return new Uint8Array([137, 80, 78, 71]); }
  clone() { const c = new Node(this.type); Object.assign(c, { ...this, id: c.id, children: [], parent: null }); return c; }
}
const page = new Node('PAGE'); page.name = 'Page 1';
const figmaMock = {
  editorType: 'figma', root: { name: 'Test file', children: [page] }, currentPage: page,
  createFrame: () => new Node('FRAME'), createText: () => { const t = new Node('TEXT'); t.characters = ''; return t; },
  createRectangle: () => new Node('RECTANGLE'), createEllipse: () => new Node('ELLIPSE'), createComponent: () => new Node('COMPONENT'),
  createShapeWithText: () => { const n = new Node('SHAPE_WITH_TEXT'); n.text = { characters: '' }; return n; },
  createConnector: () => new Node('CONNECTOR'), createSticky: () => { const n = new Node('STICKY'); n.text = { characters: '' }; return n; },
  createSection: () => new Node('SECTION'),
  createComponentFromNode: (n) => { const c = new Node('COMPONENT'); c.name = n.name; (n.parent || page).appendChild(c); n.remove(); return c; },
  combineAsVariants: (cs, parent) => { const s = new Node('COMPONENT_SET'); parent.appendChild(s); cs.forEach((c) => s.appendChild(c)); return s; },
  createImage: () => ({ hash: 'abc' }), base64Decode: (s) => Buffer.from(s, 'base64'), base64Encode: (b) => Buffer.from(b).toString('base64'),
  loadFontAsync: async () => {}, getNodeByIdAsync: async (id) => all.get(id) || null, getNodeById: (id) => all.get(id) || null,
  getLocalTextStylesAsync: async () => [], createTextStyle: () => ({ id: 'S:1', name: '', fontName: { family: 'Inter', style: 'Regular' } }),
  viewport: { scrollAndZoomIntoView() {}, center: { x: 0, y: 0 } },
  variables: {
    getLocalVariableCollectionsAsync: async () => [], getVariableByIdAsync: async () => null,
    createVariableCollection: (name) => ({ id: 'VC:1', name, modes: [{ modeId: 'm1' }], variableIds: [] }),
    createVariable: (name, col, type) => ({ id: `V:${name}`, name, setValueForMode() {} }),
    setBoundVariableForPaint: (p) => p,
  },
  notify() {}, closePlugin() {},
};
Object.defineProperty(figmaMock, 'currentPage', { value: page, writable: true });
Object.defineProperty(page, 'selection', { value: [], writable: true });

async function runInMock(code, args) {
  const decls = ['var args = ' + JSON.stringify(args) + ';', ...Object.keys(args).filter((k) => /^[A-Za-z_$][\w$]*$/.test(k)).map((k) => `var ${k} = args[${JSON.stringify(k)}];`)];
  const fn = new Function('figma', `return (async function () {\n${decls.join('\n')}\n${code}\n})()`);
  return fn(figmaMock);
}

// ---- start the bridge ----
const port = PORT;
ok(PORT === 51229, 'the one port is 51229');
const bridge = new Bridge({ log: () => {} });
await bridge.start(port);
ok(bridge.running, 'bridge starts on a free port');
ok(!(await isPortFree(port)), 'port shows as taken while running');
let busy = false, holder = null; const second = new Bridge(); try { await second.start(port); } catch (e) { busy = e.code === 'EADDRINUSE'; holder = e.holder; }
ok(busy && bridge.running, 'a busy port is reported, not killed');
ok(holder && holder.pid === process.pid && holder.isThisWindow, `the busy-port error names the process holding it (${holder ? holder.name + ' PID ' + holder.pid : 'none'})`);
ok((await findPortHolder(port)).pid === process.pid, 'findPortHolder finds the holder');

// ---- fake Figma plugin, using the same protocol as figma-plugin/ui.html ----
const plugin = new WebSocket(`ws://127.0.0.1:${port}`);
const executed = [];
await new Promise((r) => plugin.on('open', r));
plugin.send(JSON.stringify({ type: 'register', role: 'plugin', fileName: 'Test file', editorType: 'figma' }));
plugin.on('message', async (data) => {
  const msg = JSON.parse(data.toString());
  if (msg.type !== 'execute') return;
  executed.push(msg.label);
  try { const result = await runInMock(msg.code, msg.args || {}); plugin.send(JSON.stringify({ type: 'result', requestId: msg.requestId, success: true, result: result === undefined ? null : result })); }
  catch (e) { plugin.send(JSON.stringify({ type: 'result', requestId: msg.requestId, success: false, error: process.env.DBG ? e.stack : e.message })); }
});
await new Promise((r) => setTimeout(r, 100));
ok(bridge.figmaConnected, 'Figma plugin registers with the bridge');

// ---- MCP server over stdio ----
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sh-'));
const state = path.join(dir, 'state.json'); fs.writeFileSync(state, JSON.stringify({ port }));
const tokens = path.join(dir, 'tokens.json'); fs.writeFileSync(tokens, '{}\n');
const img = path.join(dir, 'a.png'); fs.writeFileSync(img, Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
const srv = spawn(process.execPath, [new URL('../dist/mcp-server.js', import.meta.url).pathname, '--toolset', 'extended'], { env: { ...process.env, SLEDGEHAMMER_STATE: state, SLEDGEHAMMER_TOKENS: tokens, SLEDGEHAMMER_FIGMA_TOKEN: '' }, stdio: ['pipe', 'pipe', 'pipe'] });
let out = ''; const waiting = new Map(); let rid = 0; let stderr = '';
srv.stderr.on('data', (d) => { stderr += d; });
srv.stdout.on('data', (d) => { out += d; let i; while ((i = out.indexOf('\n')) >= 0) { const line = out.slice(0, i); out = out.slice(i + 1); const m = JSON.parse(line); if (waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); } } });
const rpc = (method, params) => new Promise((resolve) => { const id = ++rid; waiting.set(id, resolve); srv.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n'); });
const call = async (name, args = {}) => { const r = await rpc('tools/call', { name, arguments: args }); const t = r.result.content.find((c) => c.type === 'text'); let v = t && t.text; try { v = JSON.parse(v); } catch {} return { err: !!r.result.isError, v, raw: r.result }; };

const init = await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '0' } });
ok(init.result.serverInfo.name === 'sledgehammer-plus', 'MCP initialize (extended)');
const list = await rpc('tools/list', {});
const names = list.result.tools.map((t) => t.name);
console.log(`      ${names.length} tools: ${names.join(', ')}`);
ok(names.includes('figma_generateLayout') && names.includes('build_tree'), 'core and extended tools are listed');
ok(names.every((n) => /^(figma_|figjam_|executePluginCode$|get_|export_png$|sync_tokens$|build_tree$|generate_|batch$)/.test(n)), 'only the general tools are listed');

let r = await call('figma_status'); ok(!r.err && r.v.figmaConnected && r.v.serverPort === port, 'figma_status sees the plugin and port');
r = await call('figma_createFrame', { name: 'Card', width: 320, height: 200 }); ok(!r.err && r.v.id, `figma_createFrame ${r.err ? r.v : ''}`);
const frameId = r.v.id;
r = await call('figma_createText', { text: 'Hello', parentId: frameId }); ok(!r.err, `figma_createText ${r.err ? r.v : ''}`);
r = await call('figma_createRectangle', { width: 10, height: 10, fillColor: { r: 1, g: 0, b: 0 } }); ok(!r.err, `figma_createRectangle ${r.err ? r.v : ''}`);
r = await call('figma_setFill', { nodeId: frameId, r: 0, g: 0, b: 1 }); ok(!r.err, `figma_setFill ${r.err ? r.v : ''}`);
r = await call('figma_moveNode', { nodeId: frameId, x: 40, y: 50 }); ok(!r.err && r.v.x === 40, `figma_moveNode ${r.err ? r.v : ''}`);
r = await call('figma_resizeNode', { nodeId: frameId, width: 300, height: 180 }); ok(!r.err, `figma_resizeNode ${r.err ? r.v : ''}`);
r = await call('figma_extractText', {}); ok(!r.err && r.v.count >= 1, `figma_extractText ${r.err ? r.v : ''}`);
r = await call('figma_replaceText', { oldText: 'Hello', newText: 'Hi' }); ok(!r.err, `figma_replaceText ${r.err ? JSON.stringify(r.v) : ''}`);
r = await call('figma_generateLayout', { name: 'Stack', width: 400, height: 300, direction: 'VERTICAL', gap: 8, padding: 16, fillColor: '#FFFFFF' }); ok(!r.err, `figma_generateLayout ${r.err ? JSON.stringify(r.v) : ''}`);
r = await call('figma_generateResponsiveLayout', { name: 'Home', breakpoints: [{ name: 'Mobile', width: 390, height: 844 }, { name: 'Desktop', width: 1440, height: 900 }] }); ok(!r.err, `figma_generateResponsiveLayout ${r.err ? JSON.stringify(r.v) : ''}`);
const f1 = (await call('figma_createFrame', { name: 'State=Default' })).v.id; const f2 = (await call('figma_createFrame', { name: 'State=Hover' })).v.id;
r = await call('figma_generateComponentSet', { frameIds: [f1, f2], setName: 'Button' }); ok(!r.err && r.v.componentSetId, `figma_generateComponentSet ${r.err ? JSON.stringify(r.v) : ''}`);
r = await call('figma_generateSlides', { slides: [{ title: 'One', body: 'First' }], themeName: 'mono' }); ok(!r.err, `figma_generateSlides ${r.err ? JSON.stringify(r.v) : ''}`);
r = await call('figma_setImageFill', { nodeId: frameId, filePath: img }); ok(!r.err, `figma_setImageFill ${r.err ? JSON.stringify(r.v) : ''}`);
figmaMock.editorType = 'figjam';
r = await call('figjam_generateDiagram', { mermaidSyntax: 'graph TD\n  A[Start] --> B[End]' }); ok(!r.err, `figjam_generateDiagram ${r.err ? JSON.stringify(r.v) : ''}`);
r = await call('figjam_generateJourneyMap', { stages: ['Discover', 'Buy'], swimmers: ['Customer', 'Staff'] }); ok(!r.err, `figjam_generateJourneyMap ${r.err ? JSON.stringify(r.v) : ''}`);
figmaMock.editorType = 'figma';
r = await call('executePluginCode', { code: 'return figma.root.name + " / " + who;', args: { who: 'agent' } }); ok(!r.err && r.v === 'Test file / agent', 'executePluginCode with args');
r = await call('figma_listPages', { fileId: 'abc' }); ok(r.err && /access token/.test(r.v), 'REST tools ask for the token when none is set');
// extended
r = await call('get_tokens'); ok(!r.err && r.v.color.primary, 'get_tokens falls back to neutral defaults when tokens.json is blank');
r = await call('sync_tokens'); ok(!r.err, `sync_tokens ${r.err ? r.v : ''}`);
for (const preset of ['landing', 'dashboard', 'form', 'mobile']) {
  r = await call('generate_layout', { preset, title: `A ${preset}`, items: ['One', 'Two', 'Three'] }); ok(!r.err && r.v.nodesCreated > 5, `generate_layout ${preset} ${r.err ? r.v : `(${r.v.nodesCreated} nodes)`}`);
}
r = await call('build_tree', { root: { type: 'frame', name: 'Box', layout: 'vertical', gap: 'space.md', padding: 'space.lg', fill: 'color.surface', children: [{ type: 'text', text: 'Title', style: 'h2' }, { type: 'rectangle', height: 40, fill: '#FF0000', sizing: { w: 'fill', h: 'fixed' } }] } });
ok(!r.err && r.v.nodesCreated === 3, `build_tree ${r.err ? r.v : ''}`);
r = await call('generate_component_set', { name: 'Chip', variants: [{ props: { State: 'Default' }, node: { type: 'frame', layout: 'horizontal', padding: 'space.sm', children: [{ type: 'text', text: 'Chip' }] } }, { props: { State: 'Selected' }, node: { type: 'frame', fill: 'color.primary', children: [{ type: 'text', text: 'Chip', fill: 'color.onPrimary' }] } }] });
ok(!r.err, `generate_component_set ${r.err ? r.v : ''}`);
r = await call('generate_journey_map', { title: 'Checkout', stages: ['Browse', 'Pay'], lanes: ['Doing', 'Feeling'], cells: { Doing: { Browse: ['Scrolls'] } } }); ok(!r.err, `generate_journey_map ${r.err ? r.v : ''}`);
r = await call('batch', { steps: [{ command: 'create_node', params: { node: { type: 'frame', name: 'Wrap' } } }, { command: 'create_node', params: { parentId: '$0', node: { type: 'text', text: 'Inside' } } }] }); ok(!r.err && r.v.steps === 2, `batch ${r.err ? r.v : ''}`);
r = await call('get_document_info'); ok(!r.err, `get_document_info ${r.err ? r.v : ''}`);
r = await call('get_node', { nodeId: frameId }); ok(!r.err, `get_node ${r.err ? r.v : ''}`);
r = await call('export_png', { nodeId: frameId }); ok(!r.err && r.raw.content[0].type === 'image', `export_png returns an image ${r.err ? r.v : ''}`);

// plugin disconnect is reported
plugin.close(); await new Promise((r2) => setTimeout(r2, 100));
r = await call('figma_status'); ok(!r.err && r.v.figmaConnected === false, 'status shows Figma disconnected');
r = await call('figma_createFrame', {}); ok(r.err && /isn't connected/.test(r.v), 'a canvas call explains how to connect Figma');
await bridge.stop();
r = await call('figma_status'); ok(r.err && /play button/.test(r.v), 'with the server stopped, tools say to press play');

console.log(`\nStats seen by the bridge: ${JSON.stringify(bridge.stats.byTool)}`);
srv.kill();
if (stderr.trim()) console.log('server stderr:\n' + stderr.trim().split('\n').slice(0, 15).join('\n'));
console.log(failures ? `\n${failures} FAILED` : '\nAll passed');
process.exit(failures ? 1 : 0);
