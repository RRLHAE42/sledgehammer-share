// The first-run setup screen (a VS Code webview). Plain HTML; talks to extension.js by messages.
function wizardHtml(cspSource, nonce) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${cspSource} 'nonce-${nonce}'; script-src 'nonce-${nonce}';" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<style nonce="${nonce}">
  body { font-family: var(--vscode-font-family); color: var(--vscode-foreground); padding: 8px 24px 40px; max-width: 760px; }
  h1 { font-size: 20px; font-weight: 600; margin: 16px 0 4px; }
  .lead { color: var(--vscode-descriptionForeground); margin: 0 0 20px; }
  section { border: 1px solid var(--vscode-panel-border); border-radius: 6px; padding: 14px 16px; margin-bottom: 14px; }
  h2 { font-size: 14px; margin: 0 0 6px; }
  h2 span { display: inline-block; width: 20px; height: 20px; line-height: 20px; text-align: center; border-radius: 50%; background: var(--vscode-badge-background); color: var(--vscode-badge-foreground); font-size: 11px; margin-right: 6px; }
  p, li { line-height: 1.5; margin: 4px 0; }
  .muted { color: var(--vscode-descriptionForeground); }
  code { font-family: var(--vscode-editor-font-family); background: var(--vscode-textCodeBlock-background); padding: 1px 4px; border-radius: 3px; }
  input[type=number], input[type=password] { background: var(--vscode-input-background); color: var(--vscode-input-foreground); border: 1px solid var(--vscode-input-border, transparent); padding: 5px 8px; border-radius: 2px; font: inherit; }
  input[type=number] { width: 90px; } input[type=password] { width: 340px; max-width: 100%; }
  button { background: var(--vscode-button-background); color: var(--vscode-button-foreground); border: 0; padding: 6px 14px; border-radius: 2px; cursor: pointer; font: inherit; margin: 4px 6px 4px 0; }
  button.secondary { background: var(--vscode-button-secondaryBackground); color: var(--vscode-button-secondaryForeground); }
  label.check { display: flex; gap: 8px; align-items: flex-start; margin: 6px 0; }
  .row { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; margin: 6px 0; }
  #note { min-height: 20px; margin: 8px 0; } #note.error { color: var(--vscode-errorForeground); }
  .done { color: var(--vscode-testing-iconPassed, #3fb950); }
</style>
</head>
<body>
  <h1>Set up Sledgehammer</h1>
  <p class="lead">Five short steps. Nothing here leaves your computer, and you can change any of it later with <code>Sledgehammer: Set up</code>.</p>

  <section>
    <h2><span>1</span>Add the Sledgehammer plugin to Figma (once)</h2>
    <ol>
      <li>Open the Figma desktop app and any design or FigJam file.</li>
      <li>Go to <b>Plugins &gt; Development &gt; Import plugin from manifest…</b></li>
      <li>Pick the <code>manifest.json</code> in the folder below.</li>
    </ol>
    <div class="row"><button id="reveal" class="secondary">Show the plugin folder</button><button id="copyPath" class="secondary">Copy its path</button></div>
    <p class="muted" id="pluginPath"></p>
  </section>

  <section>
    <h2><span>2</span>The port</h2>
    <p>Sledgehammer always runs on port <b>51229</b>, and the Figma plugin always connects there by itself. There's nothing to choose.</p>
    <p class="muted">If another program already holds 51229, Sledgehammer tells you which one and offers to stop it. It never moves to another port.</p>
  </section>

  <section>
    <h2><span>3</span>Figma access token <span class="muted">(optional)</span></h2>
    <p>Only the read tools that use Figma's web API need it (list pages, components and styles). Designing on the canvas works without it.</p>
    <p class="muted">Make one in Figma under <b>Settings &gt; Security &gt; Personal access tokens</b>, with read access to files. It's kept in VS Code's secret storage, never in a file.</p>
    <div class="row"><input id="token" type="password" placeholder="Paste a token (starts with figd_)" autocomplete="off" /><span id="tokenState" class="muted"></span></div>
    <label class="check" id="clearRow" hidden><input id="clearToken" type="checkbox" /> <span>Remove the saved token</span></label>
  </section>

  <section>
    <h2><span>4</span>Design tokens</h2>
    <p><code>tokens.json</code> starts blank. Until you add your own, the extended tools use neutral defaults (greys, one blue, Inter, a 4 to 48 spacing scale).</p>
    <div class="row"><button id="openTokens" class="secondary">Open tokens.json</button><button id="exampleTokens" class="secondary">Fill it with the starter example</button></div>
    <p class="muted" id="tokensState"></p>
  </section>

  <section>
    <h2><span>5</span>Tools for the VS Code agent</h2>
    <p>These show up in Copilot Chat's tool list (agent mode) automatically.</p>
    <label class="check"><input id="tsCore" type="checkbox" checked /> <span><b>Sledgehammer</b>: your macros and primitives (layouts, responsive frames, component sets, slides, FigJam diagrams and journey maps, text replace, image fills, and running any Figma Plugin API code).</span></label>
    <label class="check"><input id="tsExt" type="checkbox" checked /> <span><b>Sledgehammer+ (extended)</b>: everything above, plus tools that build a whole screen or component set in one call, wired to your design tokens as Figma variables, and a PNG export so the agent can check its work. Use it to compare against Figma's own MCP server.</span></label>
  </section>

  <div class="row"><button id="saveStart">Save and start the server</button><button id="save" class="secondary">Save</button></div>
  <div id="note"></div>

<script nonce="${nonce}">
  const vscode = acquireVsCodeApi();
  const $ = (id) => document.getElementById(id);
  let hasToken = false;
  function note(text, error) { const n = $('note'); n.textContent = text || ''; n.className = error ? 'error' : ''; }
  window.addEventListener('message', (e) => {
    const m = e.data;
    if (m.cmd === 'init') {
      $('tsCore').checked = m.toolsets.includes('core'); $('tsExt').checked = m.toolsets.includes('extended');
      hasToken = m.hasToken;
      $('tokenState').textContent = hasToken ? 'A token is saved.' : 'No token saved.';
      $('clearRow').hidden = !hasToken;
      $('pluginPath').textContent = m.pluginPath;
      $('tokensState').textContent = m.tokensBlank ? 'tokens.json is blank.' : 'tokens.json has your values.';
    }
    if (m.cmd === 'note') note(m.text, m.error);
  });
  $('reveal').onclick = () => vscode.postMessage({ cmd: 'revealPlugin' });
  $('copyPath').onclick = () => vscode.postMessage({ cmd: 'copyPluginPath' });
  $('openTokens').onclick = () => vscode.postMessage({ cmd: 'openTokens' });
  $('exampleTokens').onclick = () => vscode.postMessage({ cmd: 'exampleTokens' });
  function save(start) {
    const toolsets = []; if ($('tsCore').checked) toolsets.push('core'); if ($('tsExt').checked) toolsets.push('extended');
    if (!toolsets.length) { note('Pick at least one set of tools.', true); return; }
    const token = $('token').value.trim();
    const tokenAction = token ? 'set' : ($('clearToken').checked ? 'clear' : 'keep');
    vscode.postMessage({ cmd: 'save', start, toolsets, token, tokenAction });
    $('token').value = '';
  }
  $('saveStart').onclick = () => save(true);
  $('save').onclick = () => save(false);
  vscode.postMessage({ cmd: 'ready' });
</script>
</body>
</html>`;
}
module.exports = { wizardHtml };
