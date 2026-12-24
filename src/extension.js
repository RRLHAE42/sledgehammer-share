// Sledgehammer for VS Code: first-run setup, a play button in the status bar that runs the
// Sledgehammer server, and the agent tools (MCP) registered with VS Code automatically.
const vscode = require('vscode');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Bridge } = require('./bridge');
const { PORT, findPortHolder, describeHolder } = require('./port');
const DEFAULT_TOKENS = require('./default-tokens');
const { wizardHtml } = require('./wizard');

const SECRET_KEY = 'sledgehammer.figmaToken';
let bridge, statusItem, log, ctxRef, mcpChanged, storage;

function cfg() { return vscode.workspace.getConfiguration('sledgehammer'); }
function paths() {
  return {
    tokens: path.join(storage, 'tokens.json'),
    state: path.join(storage, 'state.json'),
    plugin: path.join(storage, 'figma-plugin'),
    server: path.join(ctxRef.extensionPath, 'dist', 'mcp-server.js'),
  };
}

// ---------- activation ----------
async function activate(context) {
  ctxRef = context;
  storage = context.globalStorageUri.fsPath;
  fs.mkdirSync(storage, { recursive: true });
  log = vscode.window.createOutputChannel('Sledgehammer', { log: true });
  bridge = new Bridge({ log: (m) => log.info(m), onChange: refreshStatus });
  prepareFiles(context);

  statusItem = vscode.window.createStatusBarItem('sledgehammer.server', vscode.StatusBarAlignment.Left, 100);
  statusItem.name = 'Sledgehammer server';
  statusItem.command = 'sledgehammer.toggleServer';
  refreshStatus();
  statusItem.show();

  const reg = (id, fn) => context.subscriptions.push(vscode.commands.registerCommand(id, fn));
  reg('sledgehammer.setup', () => openWizard());
  reg('sledgehammer.toggleServer', () => (bridge.running ? stopServer() : startServer()));
  reg('sledgehammer.startServer', () => startServer());
  reg('sledgehammer.stopServer', () => stopServer());
  reg('sledgehammer.showLog', () => log.show());
  reg('sledgehammer.showStats', () => showStats());
  reg('sledgehammer.revealPlugin', () => vscode.commands.executeCommand('revealFileInOS', vscode.Uri.file(path.join(paths().plugin, 'manifest.json'))));
  reg('sledgehammer.editTokens', () => vscode.window.showTextDocument(vscode.Uri.file(paths().tokens)));
  reg('sledgehammer.writeMcpConfig', () => writeMcpConfig());
  reg('sledgehammer.resetSetup', () => resetSetup());
  reg('sledgehammer.checkPort', () => checkPort());
  context.subscriptions.push(statusItem, log, { dispose: () => bridge.stop() });

  registerMcp(context);
  context.subscriptions.push(vscode.workspace.onDidChangeConfiguration((e) => {
    if (e.affectsConfiguration('sledgehammer')) { refreshStatus(); if (mcpChanged) mcpChanged.fire(); }
  }));

  const oldPort = cfg().get('port');
  if (oldPort !== undefined && Number(oldPort) !== PORT) log.info(`Your settings still have sledgehammer.port set to ${oldPort}. That setting is no longer used: Sledgehammer always runs on port ${PORT}.`);

  if (!context.globalState.get('sledgehammer.setupDone')) openWizard();
}

function deactivate() {
  try { fs.rmSync(paths().state, { force: true }); } catch { /* ignore */ }
  return bridge && bridge.stop();
}

// Copy the Figma plugin to a fixed folder (so Figma's import survives extension updates),
// and create the blank tokens file on first run.
function prepareFiles(context) {
  const p = paths();
  const version = context.extension.packageJSON.version;
  if (context.globalState.get('sledgehammer.pluginVersion') !== version || !fs.existsSync(path.join(p.plugin, 'manifest.json'))) {
    fs.mkdirSync(p.plugin, { recursive: true });
    for (const f of ['manifest.json', 'main.js', 'ui.html']) fs.copyFileSync(path.join(context.extensionPath, 'figma-plugin', f), path.join(p.plugin, f));
    context.globalState.update('sledgehammer.pluginVersion', version);
  }
  if (!fs.existsSync(p.tokens)) fs.writeFileSync(p.tokens, '{}\n');
  try { fs.rmSync(p.state, { force: true }); } catch { /* stale from a crash */ }
}

// ---------- status bar (the play button) ----------
function refreshStatus() {
  if (!statusItem) return;
  if (!bridge.running) {
    statusItem.text = '$(play) Sledgehammer';
    statusItem.tooltip = `Start the Sledgehammer server on port ${PORT} so the agent can design in Figma`;
    statusItem.backgroundColor = undefined;
    return;
  }
  const figma = bridge.figmaConnected;
  statusItem.text = `$(debug-stop) Sledgehammer on ${bridge.port} ${figma ? '$(pass-filled) Figma' : '$(circle-large-outline) waiting for Figma'}`;
  const md = new vscode.MarkdownString(
    `**Sledgehammer is running on port ${bridge.port}**\n\n` +
    (figma ? `Figma plugin connected${bridge.figmaInfo && bridge.figmaInfo.fileName ? `: ${bridge.figmaInfo.fileName}` : ''}` : 'Waiting for Figma: open **Plugins > Development > Sledgehammer**. It connects by itself.') +
    `\n\nAgents connected: ${bridge.agents.size}\n\nClick to stop.`);
  statusItem.tooltip = md;
  statusItem.backgroundColor = figma ? undefined : new vscode.ThemeColor('statusBarItem.warningBackground');
}

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

// The port is taken. Say who holds it and offer to stop it. Never move to another port.
// Returns true to try again, false to give up.
async function handleBusyPort(holder) {
  const who = describeHolder(holder);
  log.warn(`Port ${PORT} is held by ${who}`);
  if (holder && holder.isVSCode && !holder.isThisWindow) {
    const pick = await vscode.window.showWarningMessage(
      `Port ${PORT} is held by another VS Code window: ${who}. If Sledgehammer is running there, stop it with the Sledgehammer button in that window's bottom bar, then press Try again.`,
      'Try again', 'Show log');
    if (pick === 'Show log') log.show();
    return pick === 'Try again';
  }
  // Never offer to stop this VS Code window itself.
  const stopLabel = holder && !holder.isThisWindow ? `Stop ${holder.name} (PID ${holder.pid})` : undefined;
  const buttons = stopLabel ? [stopLabel, 'Try again', 'Show log'] : ['Try again', 'Show log'];
  const pick = await vscode.window.showWarningMessage(
    `Port ${PORT} is held by ${who}. Sledgehammer only uses ${PORT}, so that program has to let go of it first. Often it's an older Sledgehammer server that's still running.`,
    ...buttons);
  if (pick === 'Show log') { log.show(); return false; }
  if (pick === 'Try again') return true;
  if (!stopLabel || pick !== stopLabel) return false;
  const sure = await vscode.window.showWarningMessage(
    `Stop ${holder.name} (PID ${holder.pid})? Anything unsaved in that program is lost.`,
    { modal: true, detail: holder.command || undefined }, 'Stop it');
  if (sure !== 'Stop it') return false;
  try { process.kill(holder.pid, 'SIGTERM'); log.info(`Stopped PID ${holder.pid} (${holder.name}) at your request`); }
  catch (e) { vscode.window.showErrorMessage(`Couldn't stop PID ${holder.pid}: ${e.message}`); log.error(String(e)); return false; }
  for (let i = 0; i < 10 && (await findPortHolder(PORT)); i++) await sleep(300);
  return true;
}

async function startServer() {
  if (bridge.running) return;
  if (!ctxRef.globalState.get('sledgehammer.setupDone')) { openWizard(); return; }
  for (;;) {
    try {
      await bridge.start(PORT);
      break;
    } catch (e) {
      if (e.code !== 'EADDRINUSE') { vscode.window.showErrorMessage(`Sledgehammer couldn't start: ${e.message}`); log.error(String(e)); return; }
      if (!(await handleBusyPort(e.holder))) { refreshStatus(); return; }
    }
  }
  fs.writeFileSync(paths().state, JSON.stringify({ port: PORT, startedAt: new Date().toISOString() }));
  if (mcpChanged) mcpChanged.fire();
  refreshStatus();
  vscode.window.showInformationMessage(`Sledgehammer is running on port ${PORT}. In Figma, open Plugins > Development > Sledgehammer. It connects by itself.`, 'Show log')
    .then((p) => { if (p) log.show(); });
}

// "Who is using port 51229?" Read-only.
async function checkPort() {
  if (bridge.running) { vscode.window.showInformationMessage(`This VS Code window's Sledgehammer is running on port ${PORT}.`); return; }
  const h = await findPortHolder(PORT);
  if (!h) { vscode.window.showInformationMessage(`Port ${PORT} is free. Press the Sledgehammer button in the bottom bar to start.`); return; }
  log.info(`Port ${PORT} is held by ${describeHolder(h)}`);
  const pick = await vscode.window.showInformationMessage(`Port ${PORT} is held by ${describeHolder(h)}.`, 'Start Sledgehammer', 'Show log');
  if (pick === 'Show log') log.show();
  if (pick === 'Start Sledgehammer') startServer();
}

async function stopServer() {
  await bridge.stop();
  try { fs.rmSync(paths().state, { force: true }); } catch { /* ignore */ }
  refreshStatus();
}

function showStats() {
  const s = bridge.stats;
  const lines = [
    `Sledgehammer session stats (since the server started)`,
    `  Tool calls sent to Figma: ${s.calls}`,
    `  Errors: ${s.errors}`,
    `  Nodes created (extended tools): ${s.nodesCreated}`,
    `  Bytes to Figma: ${s.bytesToFigma}, from Figma: ${s.bytesFromFigma}`,
    ...Object.entries(s.byTool).sort((a, b) => b[1] - a[1]).map(([k, v]) => `    ${k}: ${v}`),
  ];
  log.info(lines.join('\n'));
  log.show();
}

// ---------- agent tools (MCP) ----------
function serverDefinitions() {
  const p = paths();
  const sets = cfg().get('toolsets', ['core', 'extended']);
  const env = { ELECTRON_RUN_AS_NODE: '1', SLEDGEHAMMER_STATE: p.state, SLEDGEHAMMER_TOKENS: p.tokens };
  const version = ctxRef.extension.packageJSON.version;
  const defs = [];
  if (sets.includes('core')) defs.push(new vscode.McpStdioServerDefinition('Sledgehammer', process.execPath, [p.server, '--toolset', 'core'], env, version));
  if (sets.includes('extended')) defs.push(new vscode.McpStdioServerDefinition('Sledgehammer+ (extended)', process.execPath, [p.server, '--toolset', 'extended'], env, version));
  return defs;
}

function registerMcp(context) {
  if (!vscode.lm || typeof vscode.lm.registerMcpServerDefinitionProvider !== 'function') {
    log.warn('This VS Code has no MCP provider API. Use "Sledgehammer: Add tools to an MCP config file" instead.');
    return;
  }
  mcpChanged = new vscode.EventEmitter();
  context.subscriptions.push(mcpChanged, vscode.lm.registerMcpServerDefinitionProvider('sledgehammer', {
    onDidChangeMcpServerDefinitions: mcpChanged.event,
    provideMcpServerDefinitions: async () => (context.globalState.get('sledgehammer.setupDone') ? serverDefinitions() : []),
    resolveMcpServerDefinition: async (def) => {
      // The Figma token stays in VS Code's secret storage; it is handed to the tool process only.
      const token = (await context.secrets.get(SECRET_KEY)) || '';
      def.env = { ...(def.env || {}), SLEDGEHAMMER_FIGMA_TOKEN: token };
      return def;
    },
  }));
}

async function writeMcpConfig() {
  const folder = vscode.workspace.workspaceFolders && vscode.workspace.workspaceFolders[0];
  if (!folder) { vscode.window.showWarningMessage('Open a folder first, so Sledgehammer knows where to write the config.'); return; }
  const pick = await vscode.window.showQuickPick([
    { label: 'Claude Code', description: '.mcp.json in this folder', file: '.mcp.json', key: 'mcpServers' },
    { label: 'VS Code (manual)', description: '.vscode/mcp.json, only if the automatic tools are not showing', file: path.join('.vscode', 'mcp.json'), key: 'servers' },
  ], { title: 'Add the Sledgehammer tools to which config?' });
  if (!pick) return;
  const file = path.join(folder.uri.fsPath, pick.file);
  let json = {};
  if (fs.existsSync(file)) {
    try { json = JSON.parse(fs.readFileSync(file, 'utf8') || '{}'); } catch { vscode.window.showErrorMessage(`${pick.file} isn't valid JSON, so Sledgehammer left it alone.`); return; }
  }
  const p = paths();
  json[pick.key] = json[pick.key] || {};
  for (const ts of cfg().get('toolsets', ['core', 'extended'])) {
    json[pick.key][ts === 'core' ? 'sledgehammer' : 'sledgehammer-plus'] = {
      ...(pick.key === 'servers' ? { type: 'stdio' } : {}),
      command: process.execPath,
      args: [p.server, '--toolset', ts],
      env: { ELECTRON_RUN_AS_NODE: '1', SLEDGEHAMMER_STATE: p.state, SLEDGEHAMMER_TOKENS: p.tokens },
    };
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(json, null, 2) + '\n');
  vscode.window.showInformationMessage(`Added Sledgehammer to ${pick.file}. The Figma token isn't written there; the REST read tools need it as SLEDGEHAMMER_FIGMA_TOKEN in that agent's environment. Run this again after updating the extension.`);
}

// ---------- first-run setup wizard ----------
let panel;
async function openWizard() {
  if (panel) { panel.reveal(); return; }
  panel = vscode.window.createWebviewPanel('sledgehammer.setup', 'Set up Sledgehammer', vscode.ViewColumn.One, { enableScripts: true, retainContextWhenHidden: true });
  const nonce = crypto.randomBytes(16).toString('base64');
  panel.webview.html = wizardHtml(panel.webview.cspSource, nonce);
  panel.onDidDispose(() => { panel = undefined; });
  panel.webview.onDidReceiveMessage(async (m) => {
    const p = paths();
    try {
      if (m.cmd === 'ready') {
        panel.webview.postMessage({
          cmd: 'init', port: PORT,
          toolsets: cfg().get('toolsets', ['core', 'extended']), hasToken: !!(await ctxRef.secrets.get(SECRET_KEY)),
          pluginPath: path.join(p.plugin, 'manifest.json'), tokensPath: p.tokens, tokensBlank: isBlank(p.tokens),
        });
      } else if (m.cmd === 'revealPlugin') {
        vscode.commands.executeCommand('revealFileInOS', vscode.Uri.file(path.join(p.plugin, 'manifest.json')));
      } else if (m.cmd === 'copyPluginPath') {
        await vscode.env.clipboard.writeText(path.join(p.plugin, 'manifest.json'));
        panel.webview.postMessage({ cmd: 'note', text: 'Copied the manifest path.' });
      } else if (m.cmd === 'openTokens') {
        vscode.window.showTextDocument(vscode.Uri.file(p.tokens), { viewColumn: vscode.ViewColumn.Beside });
      } else if (m.cmd === 'exampleTokens') {
        if (!isBlank(p.tokens)) {
          const ok = await vscode.window.showWarningMessage('tokens.json already has values. Replace them with the starter example?', { modal: true }, 'Replace');
          if (ok !== 'Replace') return;
        }
        fs.writeFileSync(p.tokens, JSON.stringify(DEFAULT_TOKENS, null, 2) + '\n');
        panel.webview.postMessage({ cmd: 'note', text: 'tokens.json now holds the starter example. Edit any value to make it yours.' });
      } else if (m.cmd === 'save') {
        const target = vscode.ConfigurationTarget.Global;
        await cfg().update('toolsets', m.toolsets && m.toolsets.length ? m.toolsets : ['core'], target);
        if (m.tokenAction === 'set' && m.token) await ctxRef.secrets.store(SECRET_KEY, String(m.token).trim());
        if (m.tokenAction === 'clear') await ctxRef.secrets.delete(SECRET_KEY);
        await ctxRef.globalState.update('sledgehammer.setupDone', true);
        if (mcpChanged) mcpChanged.fire();
        panel.dispose();
        log.info('Setup saved');
        if (m.start) startServer();
        else vscode.window.showInformationMessage('Sledgehammer is set up. Press the Sledgehammer play button in the bottom bar when you want to design in Figma.');
      }
    } catch (e) {
      log.error(String(e));
      if (panel) panel.webview.postMessage({ cmd: 'note', text: String(e.message || e), error: true });
    }
  });
}

function isBlank(file) {
  try { const t = fs.readFileSync(file, 'utf8').trim(); return !t || t === '{}'; } catch { return true; }
}

async function resetSetup() {
  const ok = await vscode.window.showWarningMessage('Reset Sledgehammer? This clears the saved Figma token and setup, and empties tokens.json.', { modal: true }, 'Reset');
  if (ok !== 'Reset') return;
  await stopServer();
  await ctxRef.secrets.delete(SECRET_KEY);
  await ctxRef.globalState.update('sledgehammer.setupDone', false);
  fs.writeFileSync(paths().tokens, '{}\n');
  if (mcpChanged) mcpChanged.fire();
  openWizard();
}

module.exports = { activate, deactivate };
