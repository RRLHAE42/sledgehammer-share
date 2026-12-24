// Extended toolset: the Sledgehammer idea. One call builds a whole structure, wired to design
// tokens (as Figma variables where they exist), so the agent spends few calls and few tokens.
const nodeSpec = {
  type: 'object',
  description:
    'A node. type: frame | text | rectangle | ellipse | component | instance. ' +
    'Common: name, width, height, x, y, fill, stroke, cornerRadius, opacity. ' +
    'Frames and components: layout (vertical | horizontal), gap, padding (number or [top,right,bottom,left]), align (start | center | end | space-between), crossAlign (start | center | end | stretch), children. ' +
    'Sizing: sizing {w: fixed | hug | fill, h: fixed | hug | fill}. Text: text, style (a type token like h1 or body), fontSize, fontWeight, width. ' +
    'Instance: component (name of a component made earlier in this call, or a local component in the file). ' +
    'Any value may be a token name such as color.primary, space.md or radius.lg.',
};

function txt(text, style, extra = {}) { return { type: 'text', text, style, ...extra }; }
function card(title, body) {
  return {
    type: 'frame', name: `Card / ${title}`, layout: 'vertical', gap: 'space.sm', padding: 'space.lg', fill: 'color.surface',
    cornerRadius: 'radius.lg', stroke: 'color.border', sizing: { w: 'fill', h: 'hug' },
    children: [txt(title, 'h3'), txt(body || 'Supporting copy goes here.', 'body', { sizing: { w: 'fill', h: 'hug' } })],
  };
}
function button(label, kind = 'primary') {
  return {
    type: 'frame', name: `Button / ${label}`, layout: 'horizontal', padding: ['space.sm', 'space.lg', 'space.sm', 'space.lg'],
    cornerRadius: 'radius.md', fill: kind === 'primary' ? 'color.primary' : 'color.surface', stroke: kind === 'primary' ? undefined : 'color.border',
    align: 'center', crossAlign: 'center', sizing: { w: 'hug', h: 'hug' },
    children: [txt(label, 'label', { fill: kind === 'primary' ? 'color.onPrimary' : 'color.text' })],
  };
}

function expandLayout(a) {
  const preset = a.preset || 'landing';
  const items = a.items && a.items.length ? a.items : null;
  const title = a.title || 'Untitled';
  const subtitle = a.subtitle || '';
  if (preset === 'mobile') {
    return {
      type: 'frame', name: `${title} · Mobile`, width: 390, height: 844, layout: 'vertical', gap: 'space.lg', padding: 'space.lg', fill: 'color.background',
      children: [
        { type: 'frame', name: 'Top bar', layout: 'horizontal', align: 'space-between', crossAlign: 'center', sizing: { w: 'fill', h: 'hug' }, children: [txt(title, 'h3'), txt('Menu', 'label')] },
        ...(subtitle ? [txt(subtitle, 'body', { sizing: { w: 'fill', h: 'hug' } })] : []),
        ...(items || ['First thing', 'Second thing', 'Third thing']).map((t) => card(t)),
        button(a.ctaLabel || 'Continue'),
      ],
    };
  }
  if (preset === 'form') {
    const fields = items || ['Name', 'Email', 'Message'];
    return {
      type: 'frame', name: `${title} · Form`, width: 560, layout: 'vertical', gap: 'space.lg', padding: 'space.xl', fill: 'color.surface', cornerRadius: 'radius.lg', sizing: { w: 'fixed', h: 'hug' },
      children: [
        txt(title, 'h2'),
        ...(subtitle ? [txt(subtitle, 'body', { sizing: { w: 'fill', h: 'hug' } })] : []),
        ...fields.map((f) => ({
          type: 'frame', name: `Field / ${f}`, layout: 'vertical', gap: 'space.xs', sizing: { w: 'fill', h: 'hug' },
          children: [
            txt(f, 'label'),
            { type: 'frame', name: 'Input', height: 44, padding: ['space.sm', 'space.md', 'space.sm', 'space.md'], layout: 'horizontal', crossAlign: 'center', fill: 'color.background', stroke: 'color.border', cornerRadius: 'radius.md', sizing: { w: 'fill', h: 'fixed' }, children: [txt(`Enter ${f.toLowerCase()}`, 'body', { fill: 'color.textMuted' })] },
          ],
        })),
        { type: 'frame', name: 'Actions', layout: 'horizontal', gap: 'space.sm', align: 'end', sizing: { w: 'fill', h: 'hug' }, children: [button('Cancel', 'secondary'), button(a.ctaLabel || 'Submit')] },
      ],
    };
  }
  if (preset === 'dashboard') {
    const nav = items || ['Overview', 'Reports', 'Settings'];
    return {
      type: 'frame', name: `${title} · Dashboard`, width: 1440, height: 900, layout: 'horizontal', fill: 'color.background',
      children: [
        { type: 'frame', name: 'Sidebar', width: 240, layout: 'vertical', gap: 'space.sm', padding: 'space.lg', fill: 'color.surface', sizing: { w: 'fixed', h: 'fill' }, children: [txt(title, 'h3'), ...nav.map((n) => txt(n, 'body'))] },
        {
          type: 'frame', name: 'Main', layout: 'vertical', gap: 'space.lg', padding: 'space.xl', sizing: { w: 'fill', h: 'fill' },
          children: [
            txt(nav[0], 'h1'),
            ...(subtitle ? [txt(subtitle, 'body')] : []),
            { type: 'frame', name: 'KPIs', layout: 'horizontal', gap: 'space.lg', sizing: { w: 'fill', h: 'hug' }, children: ['Metric one', 'Metric two', 'Metric three'].map((m) => card(m, '00')) },
            { type: 'rectangle', name: 'Chart area', fill: 'color.surface', stroke: 'color.border', cornerRadius: 'radius.lg', height: 360, sizing: { w: 'fill', h: 'fixed' } },
          ],
        },
      ],
    };
  }
  // landing
  const features = items || ['Fast', 'Clear', 'Yours'];
  return {
    type: 'frame', name: `${title} · Landing`, width: 1440, layout: 'vertical', fill: 'color.background', sizing: { w: 'fixed', h: 'hug' },
    children: [
      { type: 'frame', name: 'Nav', layout: 'horizontal', align: 'space-between', crossAlign: 'center', padding: ['space.md', 'space.xl', 'space.md', 'space.xl'], sizing: { w: 'fill', h: 'hug' }, children: [txt(title, 'h3'), button(a.ctaLabel || 'Get started')] },
      { type: 'frame', name: 'Hero', layout: 'vertical', gap: 'space.md', padding: 'space.xxl', crossAlign: 'center', sizing: { w: 'fill', h: 'hug' }, children: [txt(title, 'h1'), ...(subtitle ? [txt(subtitle, 'body')] : []), button(a.ctaLabel || 'Get started')] },
      { type: 'frame', name: 'Features', layout: 'horizontal', gap: 'space.lg', padding: ['space.xl', 'space.xxl', 'space.xxl', 'space.xxl'], sizing: { w: 'fill', h: 'hug' }, children: features.map((f) => card(f)) },
    ],
  };
}

function expandJourney(a) {
  const stages = a.stages || [];
  const lanes = a.lanes || ['Doing', 'Thinking', 'Feeling', 'Opportunities'];
  const cells = a.cells || {};
  const colW = a.columnWidth || 280;
  return {
    type: 'frame', name: a.title || 'Journey map', layout: 'vertical', gap: 'space.sm', padding: 'space.xl', fill: 'color.background', sizing: { w: 'hug', h: 'hug' },
    children: [
      txt(a.title || 'Journey map', 'h2'),
      {
        type: 'frame', name: 'Stages', layout: 'horizontal', gap: 'space.sm', sizing: { w: 'hug', h: 'hug' },
        children: [{ type: 'frame', name: 'Corner', width: 160, height: 1, sizing: { w: 'fixed', h: 'hug' } },
          ...stages.map((s) => ({ type: 'frame', name: `Stage / ${s}`, width: colW, padding: 'space.sm', fill: 'color.primary', cornerRadius: 'radius.md', layout: 'horizontal', sizing: { w: 'fixed', h: 'hug' }, children: [txt(s, 'label', { fill: 'color.onPrimary' })] }))],
      },
      ...lanes.map((lane) => ({
        type: 'frame', name: `Lane / ${lane}`, layout: 'horizontal', gap: 'space.sm', sizing: { w: 'hug', h: 'hug' },
        children: [
          { type: 'frame', name: 'Lane label', width: 160, padding: 'space.sm', layout: 'vertical', sizing: { w: 'fixed', h: 'fill' }, children: [txt(lane, 'label')] },
          ...stages.map((s) => ({
            type: 'frame', name: `${lane} / ${s}`, width: colW, padding: 'space.sm', gap: 'space.xs', layout: 'vertical', fill: 'color.surface', stroke: 'color.border', cornerRadius: 'radius.md', sizing: { w: 'fixed', h: 'fill' },
            children: ((cells[lane] && cells[lane][s]) || []).map((t) => txt(t, 'body', { sizing: { w: 'fill', h: 'hug' } })),
          })),
        ],
      })),
    ],
  };
}

const tools = [
  {
    name: 'get_document_info',
    description: 'List the pages in the open Figma file and the top-level frames on the current page.',
    inputSchema: { type: 'object', properties: {} },
    run: (_a, ctx) => ctx.figma('get_document_info', {}),
  },
  {
    name: 'get_selection',
    description: 'Describe what is selected in Figma right now.',
    inputSchema: { type: 'object', properties: {} },
    run: (_a, ctx) => ctx.figma('get_selection', {}),
  },
  {
    name: 'get_node',
    description: 'Describe one node and its children, to a given depth (default 2).',
    inputSchema: { type: 'object', properties: { nodeId: { type: 'string' }, depth: { type: 'number' } }, required: ['nodeId'] },
    run: (a, ctx) => ctx.figma('get_node', a),
  },
  {
    name: 'export_png',
    description: 'Export a node as a PNG so you can look at what you built and check it.',
    inputSchema: { type: 'object', properties: { nodeId: { type: 'string' }, scale: { type: 'number', description: '0.5 to 2, default 1' } }, required: ['nodeId'] },
    run: async (a, ctx) => {
      const r = await ctx.figma('export_png', a, 120000);
      return { __image: true, data: r.base64, mimeType: 'image/png', note: `${r.name} at ${r.width}x${r.height}` };
    },
  },
  {
    name: 'get_tokens',
    description: 'Show the design tokens in use: your tokens.json laid over Sledgehammer\'s neutral defaults (colours, type scale, spacing, radius).',
    inputSchema: { type: 'object', properties: {} },
    run: async (_a, ctx) => ctx.tokens(),
  },
  {
    name: 'sync_tokens',
    description: 'Create or update Figma variables (collection "Sledgehammer tokens") and text styles from tokens.json, so everything built afterwards binds to them.',
    inputSchema: { type: 'object', properties: {} },
    run: (_a, ctx) => ctx.figma('sync_tokens', { tokens: ctx.tokens() }, 120000),
  },
  {
    name: 'build_tree',
    description: 'Build a whole nested node tree in one call from a JSON spec. The main Sledgehammer tool: use it instead of many create_* calls.',
    inputSchema: { type: 'object', properties: { root: nodeSpec, parentId: { type: 'string' }, x: { type: 'number' }, y: { type: 'number' } }, required: ['root'] },
    run: (a, ctx) => ctx.figma('build_tree', { root: a.root, parentId: a.parentId, x: a.x, y: a.y, tokens: ctx.tokens() }, 120000),
  },
  {
    name: 'generate_layout',
    description: 'Generate a token-wired screen from a preset in one call: landing, dashboard, form or mobile.',
    inputSchema: {
      type: 'object',
      properties: {
        preset: { type: 'string', enum: ['landing', 'dashboard', 'form', 'mobile'] },
        title: { type: 'string' }, subtitle: { type: 'string' }, ctaLabel: { type: 'string' },
        items: { type: 'array', items: { type: 'string' }, description: 'Feature cards, nav items, form fields or list items, depending on the preset.' },
        x: { type: 'number' }, y: { type: 'number' },
      },
      required: ['preset', 'title'],
    },
    run: (a, ctx) => ctx.figma('build_tree', { root: expandLayout(a), x: a.x, y: a.y, tokens: ctx.tokens() }, 120000),
  },
  {
    name: 'generate_component_set',
    description: 'Make a component set with variants in one call, e.g. a Button with State=Default/Hover/Disabled.',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string' },
        variants: {
          type: 'array',
          items: { type: 'object', properties: { props: { type: 'object', description: 'Variant properties, e.g. {"State":"Hover"}' }, node: nodeSpec }, required: ['props', 'node'] },
        },
        x: { type: 'number' }, y: { type: 'number' },
      },
      required: ['name', 'variants'],
    },
    run: (a, ctx) => ctx.figma('component_set', { name: a.name, variants: a.variants, x: a.x, y: a.y, tokens: ctx.tokens() }, 120000),
  },
  {
    name: 'generate_journey_map',
    description: 'Lay out a token-styled journey map in a Figma design file (stages across, swimlanes down, notes in each cell) in one call. For a FigJam board use figjam_generateJourneyMap.',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        stages: { type: 'array', items: { type: 'string' } },
        lanes: { type: 'array', items: { type: 'string' } },
        cells: { type: 'object', description: 'cells[lane][stage] = ["note", "note"]' },
        x: { type: 'number' }, y: { type: 'number' },
      },
      required: ['stages'],
    },
    run: (a, ctx) => ctx.figma('build_tree', { root: expandJourney(a), x: a.x, y: a.y, tokens: ctx.tokens() }, 120000),
  },
  {
    name: 'batch',
    description: 'Run several core edits in one round trip. Each step is {command, params}: create_node takes {node: <node spec as in build_tree>, parentId}, update_node takes {nodeId, props}, delete_node takes {nodeId}. Use "$0", "$1"… as a parentId or nodeId to mean the node made by an earlier step.',
    inputSchema: { type: 'object', properties: { steps: { type: 'array', items: { type: 'object', properties: { command: { type: 'string' }, params: { type: 'object' } }, required: ['command'] } } }, required: ['steps'] },
    run: (a, ctx) => ctx.figma('batch', { steps: a.steps, tokens: ctx.tokens() }, 120000),
  },
];

module.exports = { tools, expandLayout, expandJourney };
