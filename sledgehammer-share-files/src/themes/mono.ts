import { baseDesign } from "./base.js";
import type { SledgeTheme } from "./base.js";

/**
 * Mono theme — Near-black ground with electric-green accent.
 *
 * `SLEDGE:THEME=monochrome` resolves to this theme.
 *
 * Designed for agentic / technical presentations where stark contrast
 * and a terminal-like aesthetic reinforce the "AI-native" narrative.
 * Larger type scale than base — suits full-bleed statement slides.
 */
export const mono: SledgeTheme = {
  ...baseDesign,
  name: "mono",
  colors: {
    primary:       "#00FF87",   // electric green — sole accent
    background:    "#0A0A0A",   // near-black ground
    surface:       "#161616",   // card fill
    surfaceAlt:    "#202020",   // alternate row / hover
    text:          "#FFFFFF",
    textSecondary: "#8C8C8C",   // muted gray
    border:        "#383838",   // subtle divider
  },
  typography: {
    ...baseDesign.typography,
    h1:      { fontSize: 72, fontWeight: 700 },
    h2:      { fontSize: 48, fontWeight: 700 },
    h3:      { fontSize: 30, fontWeight: 600 },
    body:    { fontSize: 24, fontWeight: 400, lineHeight: 160 },
    caption: { fontSize: 16, fontWeight: 400 },
  },
  layout: {
    ...baseDesign.layout,
    cornerRadius: 10,
    spacing:      24,
    slidePadding: 100,
  },
};
