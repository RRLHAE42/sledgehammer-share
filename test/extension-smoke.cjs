// Smoke test of the VS Code side with a stub of the vscode API: activation, first-run
// wizard, saving setup, the play button on the fixed port 51229, a busy port, and the MCP server definitions.
const Module = require('module'); const fs = require('fs'); const os = require('os'); const path = require('path'); const net = require('net');
let failures = 0; const ok = (c, l) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}`); if (!c) failures++; };
const store = mkdtemp(); function mkdtemp() { return fs.mkdtempSync(path.join(os.tmpdir(), 'shx-')); }
const config = {}; const secrets = {}; const gstate = {}; const shown = []; let webviewHandler, posted = [], providers = {}, statusItem, inputAnswers = [], warnAnswers = [];
class EventEmitter { constructor() { this.l = []; this.event = (f) => this.l.push(f); } fire() { this.l.forEach((f) => f()); } dispose() {} }
class McpStdioServerDefinition { constructor(label, command, args, env, version) { Object.assign(this, { label, command, args, env, version }); } }
const vscode = {
  EventEmitter, McpStdioServerDefinition, StatusBarAlignment: { Left: 1 }, ViewColumn: { One: 1, Beside: 2 }, ConfigurationTarget: { Global: 1 },
  ThemeColor: class { constructor(id) { this.id = id; } }, MarkdownString: class { constructor(v) { this.value = v; } },
  Uri: { file: (p) => ({ fsPath: p }) },
  env: { clipboard: { writeText: async () => {} } },
  lm: { registerMcpServerDefinitionProvider: (id, p) => { providers[id] = p; return { dispose() {} }; } },
  workspace: { getConfiguration: () => ({ get: (k, d) => (k in config ? config[k] : d), update: async (k, v) => { config[k] = v; } }), onDidChangeConfiguration: () => ({ dispose() {} }), workspaceFolders: undefined },
  commands: { registry: {}, registerCommand(id, fn) { this.registry[id] = fn; return { dispose() {} }; }, executeCommand: async () => {} },
  window: {
    createOutputChannel: () => ({ info: (m) => shown.push(m), warn: (m) => shown.push(m), error: (m) => shown.push(m), show() {}, dispose() {} }),
    createStatusBarItem: () => (statusItem = { show() {}, dispose() {} }),
    createWebviewPanel: () => ({ webview: { cspSource: 'vscode-resource:', html: '', onDidReceiveMessage: (f) => (webviewHandler = f), postMessage: (m) => posted.push(m) }, onDidDispose() {}, reveal() {}, dispose() { webviewHandler = null; } }),
    showInformationMessage: async (m) => { shown.push(m); }, showErrorMessage: async (m) => { shown.push('ERR ' + m); },
    showWarningMessage: async (m) => { shown.push('WARN ' + m); return warnAnswers.shift(); },
    showInputBox: async (o) => { const a = inputAnswers.shift(); if (a !== undefined && o.validateInput) { const e = o.validateInput(a); if (e) return undefined; } return a; },
    showTextDocument: async () => {}, showQuickPick: async () => undefined,
  },
};
const orig = Module._load; Module._load = function (req, ...rest) { return req === 'vscode' ? vscode : orig.call(this, req, ...rest); };
const ext = require('../dist/extension.js');
const pkg = require('../package.json');
const context = {
  globalStorageUri: { fsPath: store }, extensionPath: path.resolve(__dirname, '..'), subscriptions: [], extension: { packageJSON: pkg },
  globalState: { get: (k) => gstate[k], update: async (k, v) => { gstate[k] = v; } },
  secrets: { get: async (k) => secrets[k], store: async (k, v) => { secrets[k] = v; }, delete: async (k) => { delete secrets[k]; } },
};
(async () => {
  await ext.activate(context);
  ok(fs.readFileSync(path.join(store, 'tokens.json'), 'utf8').trim() === '{}', 'tokens.json starts blank');
  ok(fs.existsSync(path.join(store, 'figma-plugin', 'manifest.json')), 'Figma plugin copied to a fixed folder');
  ok(typeof webviewHandler === 'function', 'setup wizard opens on first run');
  ok(statusItem.text === '$(play) Sledgehammer', 'play button shows in the status bar');
  ok((await providers.sledgehammer.provideMcpServerDefinitions()).length === 0, 'no agent tools offered before setup');
  await webviewHandler({ cmd: 'ready' });
  ok(posted.some((m) => m.cmd === 'init' && m.port === 51229 && m.tokensBlank), 'wizard shows the fixed port 51229 and blank tokens');
  ok(!('sledgehammer.port' in pkg.contributes.configuration.properties) && !('sledgehammer.askPortEachRun' in pkg.contributes.configuration.properties), 'no port settings to change');
  const port = 51229;
  config.port = 7777; config.askPortEachRun = true; // leftovers from an older version are ignored
  await webviewHandler({ cmd: 'save', start: false, toolsets: ['core', 'extended'], token: 'figd_TEST', tokenAction: 'set' });
  ok(gstate['sledgehammer.setupDone'] === true, 'setup saved');
  ok(secrets['sledgehammer.figmaToken'] === 'figd_TEST', 'Figma token kept in secret storage');
  ok(!JSON.stringify(config).includes('figd_') && !fs.readdirSync(store).some((f) => f.endsWith('.json') && fs.readFileSync(path.join(store, f), 'utf8').includes('figd_')), 'token not written to settings or files');
  const defs = await providers.sledgehammer.provideMcpServerDefinitions();
  ok(defs.length === 2 && defs[1].args.includes('extended') && defs[0].env.ELECTRON_RUN_AS_NODE === '1', 'two agent tool servers registered (core, extended)');
  ok(!('SLEDGEHAMMER_PORT' in defs[0].env), 'agent tools get no port override');
  ok(!JSON.stringify(defs).includes('figd_'), 'token not in listed definitions');
  const resolved = await providers.sledgehammer.resolveMcpServerDefinition(defs[0]);
  ok(resolved.env.SLEDGEHAMMER_FIGMA_TOKEN === 'figd_TEST', 'token handed to the tool process only when it starts');
  // play
  inputAnswers = ['40000'];
  await vscode.commands.registry['sledgehammer.toggleServer']();
  ok(statusItem.text.includes('on 51229') && inputAnswers.length === 1, 'play starts on 51229 without asking, even with an old port setting');
  ok(JSON.parse(fs.readFileSync(path.join(store, 'state.json'))).port === port, 'state file says 51229');
  await vscode.commands.registry['sledgehammer.toggleServer']();
  ok(statusItem.text === '$(play) Sledgehammer' && !fs.existsSync(path.join(store, 'state.json')), 'second press stops it');
  // busy port: something else holds it
  const blocker = net.createServer().listen(port, '127.0.0.1'); await new Promise((r) => blocker.on('listening', r));
  shown.length = 0; warnAnswers = [undefined];
  await vscode.commands.registry['sledgehammer.startServer']();
  const warning = shown.find((m) => m.startsWith('WARN'));
  ok(warning && /Port 51229 is held by/.test(warning) && /PID \d+/.test(warning), `busy port: names the program holding it (${warning})`);
  ok(statusItem.text === '$(play) Sledgehammer' && !shown.some((m) => /51230/.test(m)), 'busy port: does not move to another port');
  ok(blocker.listening, 'the other program keeps its port unless you choose to stop it');
  ok(!shown.some((m) => /Stop node/.test(m)), 'never offers to stop this VS Code window itself');
  // an older server in another process holds the port: you can choose to stop it
  blocker.close(); await new Promise((r) => setTimeout(r, 100));
  const { spawn } = require('child_process');
  const old = spawn(process.execPath, ['-e', "require('net').createServer().listen(51229,'127.0.0.1',()=>console.log('up'))"], { stdio: ['ignore', 'pipe', 'ignore'] });
  await new Promise((r) => old.stdout.once('data', r));
  let offered = null;
  vscode.window.showWarningMessage = async (m, ...rest) => { shown.push('WARN ' + m); const b = rest.filter((x) => typeof x === 'string'); if (!offered) { offered = b; return b.find((x) => x.startsWith('Stop ')); } return 'Stop it'; };
  await vscode.commands.registry['sledgehammer.startServer']();
  ok(offered && offered[0] === `Stop node (PID ${old.pid})`, `busy port: offers to stop the named process (${offered && offered[0]})`);
  ok(statusItem.text.includes('on 51229'), 'after you confirm, it stops that process and starts on 51229');
  await vscode.commands.registry['sledgehammer.stopServer']();
  await new Promise((r) => { if (old.exitCode !== null || old.signalCode) r(); else old.once('exit', r); });
  vscode.window.showWarningMessage = async (m) => { shown.push('WARN ' + m); return warnAnswers.shift(); };
  const blocker2 = net.createServer().listen(port, '127.0.0.1'); await new Promise((r) => blocker2.on('listening', r));
  // who is using the port
  shown.length = 0;
  await vscode.commands.registry['sledgehammer.checkPort']();
  ok(shown.some((m) => /Port 51229 is held by .*PID \d+/.test(m)), 'Who is using port 51229? names the holder');
  blocker2.close(); await new Promise((r) => setTimeout(r, 100));
  shown.length = 0;
  await vscode.commands.registry['sledgehammer.checkPort']();
  ok(shown.some((m) => /Port 51229 is free/.test(m)), 'and says when it is free');
  // the Figma plugin has no port to pick
  const ui = fs.readFileSync(path.join(store, 'figma-plugin', 'ui.html'), 'utf8');
  const main = fs.readFileSync(path.join(store, 'figma-plugin', 'main.js'), 'utf8');
  ok(!/<input[^>]*id="port"/.test(ui) && /var PORT = 51229/.test(ui) && !/7777|51230/.test(ui + main) && !/setAsync\('sledgehammer.port'/.test(main), 'Figma plugin always connects to 51229 and saves no port');
  await ext.deactivate();
  console.log(failures ? `\n${failures} FAILED` : '\nAll passed');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
