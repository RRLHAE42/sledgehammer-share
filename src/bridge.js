// Sledgehammer bridge: a small WebSocket relay on this computer (127.0.0.1 only).
// The Figma plugin connects and sends {type:"register", role:"plugin"}.
// Each MCP server (the agent's tools) connects and sends {type:"hello", role:"agent"}.
// Agents send {type:"execute", id, code, args, label, timeoutMs}; the bridge forwards
// {type:"execute", requestId, code, args} to Figma and routes Figma's
// {requestId, success, result | error} back to the agent that asked.
const net = require('net');
const { WebSocketServer } = require('ws');
const { PORT, findPortHolder } = require('./port');

function isPortFree(port, host = '127.0.0.1') {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.once('error', () => resolve(false));
    srv.once('listening', () => srv.close(() => resolve(true)));
    srv.listen(port, host);
  });
}

const LOCAL = /^(127\.0\.0\.1|::1|::ffff:127\.0\.0\.1)$/;

class Bridge {
  constructor({ log = () => {}, onChange = () => {} } = {}) {
    this.log = log;
    this.onChange = onChange;
    this.wss = null;
    this.port = null;
    this.figma = null;
    this.figmaInfo = null;
    this.agents = new Set();
    this.pending = new Map(); // requestId -> { agent, agentId, label, started }
    this.seq = 0;
    this.resetStats();
  }

  get running() { return !!this.wss; }
  get figmaConnected() { return !!this.figma; }

  resetStats() { this.stats = { calls: 0, errors: 0, nodesCreated: 0, bytesToFigma: 0, bytesFromFigma: 0, byTool: {} }; }

  // Sledgehammer only ever uses PORT (51229). The argument exists so tests can run side by side.
  async start(port = PORT) {
    if (this.wss) await this.stop();
    if (!(await isPortFree(port))) {
      const err = new Error(`Port ${port} is already in use by another program.`);
      err.code = 'EADDRINUSE';
      err.holder = await findPortHolder(port).catch(() => null);
      throw err;
    }
    await new Promise((resolve, reject) => {
      const wss = new WebSocketServer({ host: '127.0.0.1', port, maxPayload: 64 * 1024 * 1024 });
      wss.once('listening', () => { this.wss = wss; this.port = port; resolve(); });
      wss.once('error', reject);
      wss.on('connection', (ws, req) => this._onConnection(ws, req));
    });
    this.log(`Server listening on ws://localhost:${port}`);
    this.onChange();
  }

  async stop() {
    if (!this.wss) return;
    for (const p of this.pending.values()) this._send(p.agent, { type: 'result', id: p.agentId, error: 'The Sledgehammer server was stopped.' });
    this.pending.clear();
    for (const client of this.wss.clients) client.terminate();
    await new Promise((r) => this.wss.close(() => r()));
    this.wss = null; this.figma = null; this.figmaInfo = null; this.agents.clear();
    this.log('Server stopped');
    this.onChange();
  }

  _send(ws, msg) {
    if (!ws || ws.readyState !== 1) return 0;
    const text = JSON.stringify(msg);
    ws.send(text);
    return text.length;
  }

  _onConnection(ws, req) {
    if (!LOCAL.test(req.socket.remoteAddress || '')) { ws.close(1008, 'local only'); return; }
    let role = null;
    ws.on('message', (data) => {
      let msg;
      try { msg = JSON.parse(data.toString()); } catch { return; }
      if (msg.type === 'ping') return this._send(ws, { type: 'pong' });
      if (msg.type === 'register' && msg.role === 'plugin') {
        role = 'figma';
        if (this.figma && this.figma !== ws) this.figma.close(4000, 'replaced by a newer plugin window');
        this.figma = ws;
        this.figmaInfo = { fileName: msg.fileName || null, editorType: msg.editorType || null };
        this._send(ws, { ok: true, registered: true });
        this.log(`Figma plugin connected${msg.fileName ? ` (${msg.fileName})` : ''}`);
        this.onChange();
        return;
      }
      if (msg.type === 'hello' && msg.role === 'agent') {
        role = 'agent';
        this.agents.add(ws);
        this._send(ws, { type: 'welcome', figmaConnected: !!this.figma });
        this.log(`Agent connected (${msg.toolset || 'core'} tools)`);
        this.onChange();
        return;
      }
      if (role === 'figma' && msg.requestId) return this._onResult(msg, data.length);
      if (role === 'agent' && msg.type === 'execute') return this._onExecute(ws, msg);
      if (role === 'agent' && msg.type === 'status') {
        return this._send(ws, { type: 'status', id: msg.id, figmaConnected: !!this.figma, figma: this.figmaInfo, port: this.port });
      }
    });
    ws.on('close', () => {
      if (ws === this.figma) {
        this.figma = null; this.figmaInfo = null;
        for (const [rid, p] of this.pending) { this._send(p.agent, { type: 'result', id: p.agentId, error: 'The Figma plugin disconnected before it answered.' }); this.pending.delete(rid); }
        this.log('Figma plugin disconnected');
      }
      this.agents.delete(ws);
      this.onChange();
    });
    ws.on('error', () => {});
  }

  _onExecute(agent, msg) {
    const label = msg.label || 'executePluginCode';
    this.stats.calls++;
    this.stats.byTool[label] = (this.stats.byTool[label] || 0) + 1;
    if (!this.figma) {
      this.stats.errors++;
      return this._send(agent, { type: 'result', id: msg.id, error: `The Figma plugin isn't connected. In Figma, run Plugins > Development > Sledgehammer and connect on port ${this.port}.` });
    }
    const requestId = `r${++this.seq}`;
    const timeoutMs = Math.min(Math.max(Number(msg.timeoutMs) || 30000, 1000), 600000);
    const timer = setTimeout(() => {
      if (!this.pending.has(requestId)) return;
      this.pending.delete(requestId);
      this.stats.errors++;
      this._send(agent, { type: 'result', id: msg.id, error: `Figma didn't answer ${label} within ${Math.round(timeoutMs / 1000)} s.` });
    }, timeoutMs);
    this.pending.set(requestId, { agent, agentId: msg.id, label, started: Date.now(), timer });
    this.stats.bytesToFigma += this._send(this.figma, { type: 'execute', requestId, code: String(msg.code || ''), args: msg.args || {}, label });
  }

  _onResult(msg, size) {
    const p = this.pending.get(msg.requestId);
    if (!p) return;
    this.pending.delete(msg.requestId);
    clearTimeout(p.timer);
    this.stats.bytesFromFigma += size;
    if (!msg.success) this.stats.errors++;
    if (msg.result && typeof msg.result.nodesCreated === 'number') this.stats.nodesCreated += msg.result.nodesCreated;
    this.log(`${p.label} ${msg.success ? 'ok' : 'failed'} in ${Date.now() - p.started} ms${msg.success ? '' : `: ${msg.error}`}`);
    this._send(p.agent, msg.success ? { type: 'result', id: p.agentId, result: msg.result } : { type: 'result', id: p.agentId, error: msg.error || 'Figma reported an error.' });
  }
}

module.exports = { Bridge, isPortFree, PORT };
