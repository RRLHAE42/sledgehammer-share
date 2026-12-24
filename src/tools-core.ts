// Core toolset: Sledgehammer's own macros and primitives, as built in Hammer Time.
// Every tool that touches the canvas generates Figma Plugin API code and runs it in the
// Sledgehammer plugin through the bridge (the play button in VS Code).
import { executePluginCode } from "./tools/pluginBridgeTools.js";
import { replaceTextMacro } from "./macros/replaceText.js";
import { generateLayoutMacro } from "./macros/generateLayout.js";
import { generateResponsiveLayoutMacro } from "./macros/generateResponsiveLayout.js";
import { generateComponentSetMacro } from "./macros/generateComponentSet.js";
import { generateDiagramMacro } from "./macros/generateDiagram.js";
import { generateJourneyMapMacro } from "./macros/generateJourneyMap.js";
import { generateSlidesMacro } from "./macros/generateSlides.js";
import { setImageFillMacro } from "./macros/setImageFill.js";

type Ctx = { toolset: string; status: () => Promise<any>; figmaToken: () => string };
export type Tool = { name: string; description: string; inputSchema: any; run: (a: any, ctx: Ctx) => Promise<any> };

const str = (description?: string) => ({ type: "string", ...(description ? { description } : {}) });
const num = (description?: string) => ({ type: "number", ...(description ? { description } : {}) });
const obj = (properties: Record<string, any>, required: string[] = []) => ({ type: "object", properties, ...(required.length ? { required } : {}) });
const FILE_ID = str("Figma file key from the URL (figma.com/design/<fileKey>/...). Optional for canvas tools: they act on the file open in Figma.");

// Unwrap the { success, result, error } shape the macros return.
async function canvas(p: Promise<any>) {
  const r = await p;
  if (r && r.success === false) throw new Error(r.error || "Figma reported an error.");
  return r && "result" in r && Object.keys(r).length <= 2 ? r.result : r;
}
const run = (code: string, args: Record<string, unknown> = {}, timeoutMs?: number) => canvas(executePluginCode(code, args, timeoutMs));

async function figmaRest(path: string, ctx: Ctx) {
  const token = ctx.figmaToken();
  if (!token) throw new Error("No Figma access token is set. In VS Code run \"Sledgehammer: Set up\" and add one (it's only needed for the figma_list* and figma_getNodes tools).");
  const res = await fetch(`https://api.figma.com/v1${path}`, { headers: { "X-Figma-Token": token } });
  if (!res.ok) throw new Error(`Figma API answered ${res.status}${res.status === 403 ? " (check the token and that it can read this file)" : ""}.`);
  return res.json();
}

const NODE = `async function __node(id) { var n = await figma.getNodeByIdAsync(id); if (!n) throw new Error('Node not found: ' + id); return n; }
async function __parent(id) { if (!id) return figma.currentPage; var p = await __node(id); if (!('appendChild' in p)) throw new Error('Node ' + id + ' cannot hold children'); return p; }`;

export const tools: Tool[] = [
  {
    name: "figma_status",
    description: "Check that the Sledgehammer server is running and the Figma plugin is connected, and which file is open. Call this first if unsure.",
    inputSchema: obj({}),
    run: async (_a, ctx) => {
      const s = await ctx.status();
      return { serverPort: s.port, figmaConnected: s.figmaConnected, file: s.figma && s.figma.fileName, editor: s.figma && s.figma.editorType, toolset: ctx.toolset, restTokenSet: !!ctx.figmaToken() };
    },
  },
  {
    name: "executePluginCode",
    description: "Execute JavaScript in the Figma plugin context (full Figma Plugin API, async allowed; return a JSON-serialisable value). Any value in args is also available as a variable of the same name. Use the macros below when one fits.",
    inputSchema: obj({ code: str("Body of an async function, e.g. \"const f = figma.createFrame(); return f.id;\""), args: { type: "object", description: "Values passed into the code" }, timeoutMs: num("Default 30000") }, ["code"]),
    run: (a) => run(a.code, a.args || {}, a.timeoutMs),
  },
  // ── primitives ────────────────────────────────────────────────────────────
  {
    name: "figma_createFrame",
    description: "Create a new frame in the open Figma file. Returns the new node id.",
    inputSchema: obj({ name: str("Frame name"), x: num(), y: num(), width: num("Default 100"), height: num("Default 100"), parentId: str("Parent node id to append into") }),
    run: (a) => run(`${NODE}
      var parent = await __parent(parentId); var f = figma.createFrame();
      if (name) f.name = name; f.resize(width || 100, height || 100);
      parent.appendChild(f); if (x != null) f.x = x; if (y != null) f.y = y;
      return { id: f.id, name: f.name, nodesCreated: 1 };`, { name: a.name ?? null, x: a.x ?? null, y: a.y ?? null, width: a.width ?? null, height: a.height ?? null, parentId: a.parentId ?? null }),
  },
  {
    name: "figma_createText",
    description: "Create a new text node in the open Figma file.",
    inputSchema: obj({ text: str("Text content"), x: num(), y: num(), fontSize: num(), fontFamily: str("Default Inter"), fontStyle: str("Default Regular"), parentId: str() }, ["text"]),
    run: (a) => run(`${NODE}
      var parent = await __parent(parentId); var font = { family: fontFamily || 'Inter', style: fontStyle || 'Regular' };
      try { await figma.loadFontAsync(font); } catch (e) { font = { family: 'Inter', style: 'Regular' }; await figma.loadFontAsync(font); }
      var t = figma.createText(); t.fontName = font; t.characters = text; if (fontSize) t.fontSize = fontSize;
      parent.appendChild(t); if (x != null) t.x = x; if (y != null) t.y = y;
      return { id: t.id, font: font, nodesCreated: 1 };`, { text: a.text, x: a.x ?? null, y: a.y ?? null, fontSize: a.fontSize ?? null, fontFamily: a.fontFamily ?? null, fontStyle: a.fontStyle ?? null, parentId: a.parentId ?? null }),
  },
  {
    name: "figma_createRectangle",
    description: "Create a new rectangle in the open Figma file.",
    inputSchema: obj({ name: str(), x: num(), y: num(), width: num(), height: num(), fillColor: obj({ r: num("0 to 1"), g: num("0 to 1"), b: num("0 to 1"), a: num("0 to 1") }), parentId: str() }),
    run: (a) => run(`${NODE}
      var parent = await __parent(parentId); var r = figma.createRectangle();
      if (name) r.name = name; r.resize(width || 100, height || 100);
      if (fillColor) r.fills = [{ type: 'SOLID', color: { r: fillColor.r, g: fillColor.g, b: fillColor.b }, opacity: fillColor.a == null ? 1 : fillColor.a }];
      parent.appendChild(r); if (x != null) r.x = x; if (y != null) r.y = y;
      return { id: r.id, nodesCreated: 1 };`, { name: a.name ?? null, x: a.x ?? null, y: a.y ?? null, width: a.width ?? null, height: a.height ?? null, fillColor: a.fillColor ?? null, parentId: a.parentId ?? null }),
  },
  {
    name: "figma_moveNode",
    description: "Move a node to a new x/y position.",
    inputSchema: obj({ nodeId: str(), x: num(), y: num() }, ["nodeId", "x", "y"]),
    run: (a) => run(`${NODE} var n = await __node(nodeId); n.x = x; n.y = y; return { id: n.id, x: n.x, y: n.y };`, a),
  },
  {
    name: "figma_resizeNode",
    description: "Resize a node to the given width and height.",
    inputSchema: obj({ nodeId: str(), width: num(), height: num() }, ["nodeId", "width", "height"]),
    run: (a) => run(`${NODE} var n = await __node(nodeId); n.resize(width, height); return { id: n.id, width: n.width, height: n.height };`, a),
  },
  {
    name: "figma_deleteNode",
    description: "Delete a node from the Figma canvas (Figma's undo still works).",
    inputSchema: obj({ nodeId: str() }, ["nodeId"]),
    run: (a) => run(`${NODE} var n = await __node(nodeId); var name = n.name; n.remove(); return { deleted: nodeId, name: name };`, a),
  },
  {
    name: "figma_setFill",
    description: "Set the solid fill colour (RGBA, 0 to 1) of a node.",
    inputSchema: obj({ nodeId: str(), r: num(), g: num(), b: num(), a: num("Opacity, default 1") }, ["nodeId", "r", "g", "b"]),
    run: (a) => run(`${NODE} var n = await __node(nodeId); n.fills = [{ type: 'SOLID', color: { r: r, g: g, b: b }, opacity: alpha }]; return { id: n.id };`,
      { nodeId: a.nodeId, r: a.r, g: a.g, b: a.b, alpha: a.a ?? 1 }),
  },
  // ── macros ────────────────────────────────────────────────────────────────
  {
    name: "figma_extractText",
    description: "Extract all text from the current page, or from one node and its children.",
    inputSchema: obj({ fileId: FILE_ID, nodeId: str("Optional node to search inside") }),
    run: (a) => run(`${NODE}
      var root = nodeId ? await __node(nodeId) : figma.currentPage;
      var texts = 'findAll' in root ? root.findAll(function (n) { return n.type === 'TEXT'; }) : (root.type === 'TEXT' ? [root] : []);
      return { count: texts.length, texts: texts.slice(0, 2000).map(function (t) { return { id: t.id, name: t.name, text: t.characters }; }) };`, { nodeId: a.nodeId ?? null }),
  },
  {
    name: "figma_replaceText",
    description: "Find and replace text across the current page or inside a specific node.",
    inputSchema: obj({ fileId: FILE_ID, nodeId: str("Node to search in (default: current page)"), oldText: str(), newText: str(), recursive: { type: "boolean", description: "Default true" } }, ["oldText", "newText"]),
    run: (a) => canvas(replaceTextMacro({ fileId: "", ...a })),
  },
  {
    name: "figma_generateLayout",
    description: "Create a frame with auto layout on the current Figma canvas.",
    inputSchema: obj({ fileId: FILE_ID, name: str(), width: num(), height: num(), direction: { type: "string", enum: ["HORIZONTAL", "VERTICAL"] }, gap: num(), padding: num(), fillColor: str("Hex, e.g. #FFFFFF") }, ["name", "width", "height", "direction"]),
    run: (a) => canvas(generateLayoutMacro({ fileId: "", ...a })),
  },
  {
    name: "figma_generateResponsiveLayout",
    description: "Create layout frames for several breakpoints (for example mobile, tablet, desktop).",
    inputSchema: obj({
      fileId: FILE_ID, name: str(),
      breakpoints: { type: "array", items: obj({ name: str(), width: num(), height: num() }, ["name", "width", "height"]) },
      direction: { type: "string", enum: ["HORIZONTAL", "VERTICAL"] }, gap: num(), padding: num(),
    }, ["name", "breakpoints"]),
    run: (a) => canvas(generateResponsiveLayoutMacro({ fileId: "", ...a })),
  },
  {
    name: "figma_generateComponentSet",
    description: "Turn existing frames into a Figma component set with variants.",
    inputSchema: obj({ fileId: FILE_ID, frameIds: { type: "array", items: str() }, setName: str(), description: str() }, ["frameIds", "setName"]),
    run: (a) => canvas(generateComponentSetMacro({ fileId: "", ...a })),
  },
  {
    name: "figma_generateSlides",
    description: "Generate a slide deck in the open Figma Slides or design file, using a named theme (base or mono) or your own colours.",
    inputSchema: obj({
      fileId: FILE_ID,
      slides: { type: "array", items: obj({ title: str(), body: str(), imageAlt: str() }, ["title", "body"]) },
      themeName: str("base, mono or SLEDGE:THEME=monochrome"),
      theme: obj({ bgColor: str(), titleColor: str(), bodyColor: str(), accentColor: str(), slideWidth: num(), slideHeight: num() }),
    }, ["slides"]),
    run: (a) => canvas(generateSlidesMacro({ fileId: "", ...a })),
  },
  {
    name: "figma_setImageFill",
    description: "Apply an image file from this computer as an image fill on a node. The server reads and encodes the file, so the agent never has to transcribe base64.",
    inputSchema: obj({ nodeId: str(), filePath: str("Absolute path to a PNG or JPG on this computer"), scaleMode: { type: "string", enum: ["FILL", "FIT", "CROP", "TILE"] } }, ["nodeId", "filePath"]),
    run: (a) => canvas(setImageFillMacro(a)),
  },
  {
    name: "figjam_generateDiagram",
    description: "Convert Mermaid flowchart syntax into FigJam shapes and connectors (open a FigJam board first).",
    inputSchema: obj({ fileId: FILE_ID, boardId: str("Optional"), mermaidSyntax: str(), title: str() }, ["mermaidSyntax"]),
    run: (a) => canvas(generateDiagramMacro({ fileId: "", boardId: "", ...a })),
  },
  {
    name: "figjam_generateJourneyMap",
    description: "Create a user journey map with stages and swimlanes in FigJam.",
    inputSchema: obj({ fileId: FILE_ID, boardId: str("Optional"), stages: { type: "array", items: str() }, swimmers: { type: "array", items: str() }, width: num(), height: num() }, ["stages", "swimmers"]),
    run: (a) => canvas(generateJourneyMapMacro({ fileId: "", boardId: "", ...a })),
  },
  // ── Figma REST reads (need the Figma access token from setup; no plugin needed) ──
  {
    name: "figma_listPages",
    description: "List the pages in a Figma file through Figma's REST API. Needs the access token from setup.",
    inputSchema: obj({ fileId: str("Figma file key from the URL") }, ["fileId"]),
    run: async (a, ctx) => {
      const f: any = await figmaRest(`/files/${encodeURIComponent(a.fileId)}?depth=1`, ctx);
      return { fileId: a.fileId, name: f.name, pages: (f.document?.children || []).map((p: any) => ({ id: p.id, name: p.name, type: p.type })) };
    },
  },
  {
    name: "figma_getNodes",
    description: "Fetch specific nodes by id from a Figma file through the REST API. Needs the access token from setup.",
    inputSchema: obj({ fileId: str(), nodeIds: { type: "array", items: str(), description: "For example [\"29:4\", \"12:7\"]" } }, ["fileId", "nodeIds"]),
    run: (a, ctx) => figmaRest(`/files/${encodeURIComponent(a.fileId)}/nodes?ids=${a.nodeIds.map(encodeURIComponent).join(",")}`, ctx),
  },
  {
    name: "figma_listComponents",
    description: "List the published components in a Figma file through the REST API. Needs the access token from setup.",
    inputSchema: obj({ fileId: str() }, ["fileId"]),
    run: async (a, ctx) => {
      const r: any = await figmaRest(`/files/${encodeURIComponent(a.fileId)}/components`, ctx);
      const list = r.meta?.components || [];
      return { fileId: a.fileId, count: list.length, components: list.map((c: any) => ({ key: c.key, name: c.name, description: c.description, nodeId: c.node_id, thumbnailUrl: c.thumbnail_url })) };
    },
  },
  {
    name: "figma_listStyles",
    description: "List the styles (colour, text, effect, grid) in a Figma file through the REST API. Needs the access token from setup.",
    inputSchema: obj({ fileId: str() }, ["fileId"]),
    run: async (a, ctx) => {
      const r: any = await figmaRest(`/files/${encodeURIComponent(a.fileId)}/styles`, ctx);
      const list = r.meta?.styles || [];
      return { fileId: a.fileId, count: list.length, styles: list.map((s: any) => ({ key: s.key, name: s.name, styleType: s.style_type, description: s.description, nodeId: s.node_id })) };
    },
  },
];
