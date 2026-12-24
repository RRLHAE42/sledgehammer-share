import { build } from 'esbuild';
const common = { bundle: true, platform: 'node', target: 'node20', format: 'cjs', sourcemap: false, logLevel: 'warning', loader: { '.txt': 'text' } };
await build({ ...common, entryPoints: ['src/extension.js'], outfile: 'dist/extension.js', external: ['vscode'] });
await build({ ...common, entryPoints: ['src/mcp-server.js'], outfile: 'dist/mcp-server.js' });
console.log('built dist/extension.js and dist/mcp-server.js');
