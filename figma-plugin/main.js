// Sledgehammer plugin, main thread. It runs the Figma code that the agent sends
// (through the Sledgehammer server in VS Code) and returns the result.
// The UI window holds the WebSocket to that server.
figma.showUI(__html__, { width: 320, height: 330, themeColors: true });

figma.ui.onmessage = async function (msg) {
  if (msg.type === 'init') {
    // Sledgehammer always uses port 51229. Forget any port an older version saved.
    try { await figma.clientStorage.deleteAsync('sledgehammer.port'); } catch (e) {}
    figma.ui.postMessage({ type: 'init', fileName: figma.root.name, editorType: figma.editorType });
    return;
  }
  if (msg.type !== 'execute') return;

  var requestId = msg.requestId;
  var args = msg.args || {};
  try {
    // Declare args, plus each arg as its own variable, so code can use args.foo or foo.
    var decls = ['var args = ' + JSON.stringify(args) + ';'];
    Object.keys(args).forEach(function (k) {
      if (/^[A-Za-z_$][\w$]*$/.test(k)) decls.push('var ' + k + ' = args[' + JSON.stringify(k) + '];');
    });
    // eval runs in this scope, so the figma global is available to the code.
    var result = await eval('(async function () {\n' + decls.join('\n') + '\n' + msg.code + '\n})()');
    figma.ui.postMessage({ type: 'result', requestId: requestId, success: true, result: result === undefined ? null : result });
  } catch (err) {
    figma.ui.postMessage({ type: 'result', requestId: requestId, success: false, error: err && err.message ? err.message : String(err) });
  }
};
