# Sledgehammer for Figma

Design in Figma from the VS Code agent. Sledgehammer adds a play button to VS Code's status bar that runs a small server on your computer. The Sledgehammer plugin in Figma connects to it, and the agent's tools send their work through it to the canvas.

## Install

1. In VS Code: **Extensions > … > Install from VSIX…** and pick `sledgehammer-0.1.2.vsix`. VS Code 1.101 or later.
2. The setup wizard opens on first run. It walks you through:
   - adding the Sledgehammer plugin to Figma (**Plugins > Development > Import plugin from manifest…**, then pick the `manifest.json` the wizard shows you),
   - an optional Figma access token, kept in VS Code's secret storage and only used by the read tools that call Figma's web API,
   - your design tokens (`tokens.json` starts blank),
   - which agent tools to turn on.
3. Press **▶ Sledgehammer** in the bottom bar. In Figma, run **Plugins > Development > Sledgehammer**. It connects to port 51229 by itself, and the play button turns into a stop button with a green dot.
4. In Copilot Chat, switch to agent mode. The Sledgehammer tools are in the tools list. Ask for a design.

Run **Sledgehammer: Set up** from the Command Palette to change anything later.

## The two tool sets

**Sledgehammer** (core): the macros and primitives.
`figma_generateLayout`, `figma_generateResponsiveLayout`, `figma_generateComponentSet`, `figma_generateSlides`, `figma_replaceText`, `figma_extractText`, `figma_setImageFill`, `figjam_generateDiagram`, `figjam_generateJourneyMap`, the `figma_create*` / move / resize / setFill / delete primitives, `executePluginCode` (any Figma Plugin API code), `figma_status`, and four read tools on Figma's web API (`figma_listPages`, `figma_getNodes`, `figma_listComponents`, `figma_listStyles`, which need the access token).

**Sledgehammer+** (extended): everything in core, plus tools that build a whole structure in one call, wired to design tokens.
`build_tree` (a nested JSON spec becomes a full node tree), `generate_layout` (landing, dashboard, form and mobile presets), `generate_component_set` (variants from specs), `generate_journey_map`, `batch`, `sync_tokens` (tokens become Figma variables and text styles, and later builds bind to them), `get_tokens`, `get_document_info`, `get_selection`, `get_node`, and `export_png` so the agent can look at what it made.

Turn both on to compare them, or compare either against Figma's own MCP server. **Sledgehammer: Show session stats** counts calls, errors, nodes made and bytes moved per tool since the server started.

## Design tokens

`tokens.json` is blank on install. Until you add values, the extended tools use neutral defaults. Any value you add wins. The wizard can fill the file with the starter example so you can see the shape:

```json
{
  "color": { "primary": "#1F6FEB", "onPrimary": "#FFFFFF", "surface": "#F6F7F9", "text": "#16181D" },
  "space": { "sm": 8, "md": 12, "lg": 16 },
  "radius": { "md": 8 },
  "font": { "family": "Inter" },
  "type": { "h1": { "size": 40, "weight": "Bold", "lineHeight": 1.2 }, "body": { "size": 16, "weight": "Regular", "lineHeight": 1.5 } }
}
```

Any value a tool asks for can be a token name, such as `color.primary` or `space.md`.

## Port

Sledgehammer always uses port **51229**: the VS Code server listens there, the agent tools and the Figma plugin connect there, and there's no setting to change it. The server listens only on `127.0.0.1`. The status bar shows the live port while it runs.

If something else holds 51229, Sledgehammer names the program and its process ID and offers to stop it (it asks again before it does). It never moves to another port. **Sledgehammer: Who is using port 51229?** shows the holder at any time without changing anything.

## Other agents

**Sledgehammer: Add tools to an MCP config file** writes the same tools into `.mcp.json` (Claude Code) or `.vscode/mcp.json` in the open folder. The access token isn't written there. Run it again after updating the extension, since the path changes.

## Build from source

```sh
npm install
npm test          # bridge + MCP tests against a mock Figma, and a VS Code smoke test
npm run package   # makes the .vsix
```

## What's in this download

- `sledgehammer-0.1.2.vsix`: the ready-to-install extension.
- `src/`, `figma-plugin/`, `test/`, `build.mjs`, `package.json`: the source, if you want to build it yourself.

Nothing in here holds a token, key or account. The setup wizard asks for your own Figma access token, which is optional, and keeps it in VS Code's secret storage. `tokens.json` (your design tokens) starts blank.

## Licence

MIT. See `LICENSE`. Sledgehammer is provided as is, with no warranty.
