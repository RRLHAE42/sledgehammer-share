// Sledgehammer always uses one port. The VS Code server listens on it, the agent tools
// connect to it, and the Figma plugin connects to it. Nothing picks or offers another one.
const fs = require('fs');
const { execFile } = require('child_process');

const PORT = 51229;

function run(cmd, args) {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout: 4000, windowsHide: true }, (err, stdout) => resolve(err && !stdout ? null : String(stdout || '')));
  });
}

async function runFirst(candidates, args) {
  for (const c of candidates) {
    if (c.includes('/') && !fs.existsSync(c)) continue;
    const out = await run(c, args);
    if (out !== null) return out;
  }
  return null;
}

// Which program is listening on the port? Returns { pid, name, command, isVSCode, isThisWindow }
// or null when nothing is listening or the system can't say. Read-only: it never stops anything.
async function findPortHolder(port = PORT) {
  let pid = null; let name = '';
  if (process.platform === 'win32') {
    const out = await run('netstat', ['-ano', '-p', 'TCP']);
    if (!out) return null;
    for (const line of out.split(/\r?\n/)) {
      const parts = line.trim().split(/\s+/);
      if (parts.length >= 5 && /LISTEN/i.test(parts[3]) && parts[1].endsWith(`:${port}`)) { pid = Number(parts[4]); break; }
    }
    if (!pid) return null;
    const t = await run('tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH']);
    const m = t && t.match(/^"([^"]+)"/m);
    name = m ? m[1] : '';
  } else {
    const out = await runFirst(['/usr/sbin/lsof', '/usr/bin/lsof', 'lsof'], ['-nP', `-iTCP:${port}`, '-sTCP:LISTEN', '-Fpc']);
    if (!out) return null;
    const p = out.match(/^p(\d+)/m); const c = out.match(/^c(.+)$/m);
    if (!p) return null;
    pid = Number(p[1]); name = c ? c[1].trim() : '';
  }
  let command = '';
  if (process.platform !== 'win32') command = ((await runFirst(['/bin/ps', '/usr/bin/ps', 'ps'], ['-o', 'command=', '-p', String(pid)])) || '').trim();
  const text = `${name} ${command}`;
  return {
    pid,
    name: name || 'unknown program',
    command,
    isThisWindow: pid === process.pid,
    isVSCode: /Code Helper|Visual Studio Code|extensionHost|Code\.exe|code-insiders|Cursor Helper/i.test(text),
  };
}

// One plain line for messages and the log.
function describeHolder(h) {
  if (!h) return 'another program (your computer didn\'t say which)';
  const cmd = h.command && h.command !== h.name ? `: ${h.command.length > 160 ? h.command.slice(0, 157) + '…' : h.command}` : '';
  return `${h.name} (PID ${h.pid})${cmd}`;
}

module.exports = { PORT, findPortHolder, describeHolder };
