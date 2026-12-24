/**
 * Sledgehammer design token types and base defaults.
 *
 * All themes extend `baseDesign`. Individual fields can be overridden
 * at any depth — spread `...baseDesign.typography` to inherit font
 * families and caption styles while only changing h1/h2.
 */

export interface SledgeTypographyScale {
  /** Font size in px (at 1920×1080 slide width). */
  fontSize: number;
  /** CSS-style font weight: 400 = Regular, 600 = Semi Bold, 700 = Bold. */
  fontWeight: number;
  /** Line height as a percentage (e.g. 150 = 1.5×). Optional. */
  lineHeight?: number;
}

export interface SledgeTypography {
  /** Primary font family name — must be available in the Figma file. */
  fontFamily: string;
  h1: SledgeTypographyScale;
  h2: SledgeTypographyScale;
  h3: SledgeTypographyScale;
  body: SledgeTypographyScale;
  caption: SledgeTypographyScale;
}

export interface SledgeColors {
  /** Main brand / accent color. Used for headings, borders, highlights. */
  primary: string;
  /** Page / slide background. */
  background: string;
  /** Card and surface fill. */
  surface: string;
  /** Alternate surface (zebra rows, hover states). */
  surfaceAlt: string;
  /** Primary text. */
  text: string;
  /** Secondary / muted text. */
  textSecondary: string;
  /** Divider and border color. */
  border: string;
}

export interface SledgeLayout {
  /** Default corner radius for cards and surfaces (px). */
  cornerRadius: number;
  /** Base spacing unit used for gaps and padding (px). */
  spacing: number;
  /** Inner slide padding — distance from edge to content (px). */
  slidePadding: number;
  /** Default slide width (px). */
  slideWidth: number;
  /** Default slide height (px). */
  slideHeight: number;
}

export interface SledgeTheme {
  /** Unique identifier used as the `themeName` lookup key. */
  name: string;
  colors: SledgeColors;
  typography: SledgeTypography;
  layout: SledgeLayout;
}

/**
 * Base design tokens. Extended by all named themes.
 * Represents a neutral light-mode starting point.
 */
export const baseDesign: SledgeTheme = {
  name: "base",
  colors: {
    primary:        "#0077C8",
    background:     "#FFFFFF",
    surface:        "#F5F5F5",
    surfaceAlt:     "#EBEBEB",
    text:           "#111111",
    textSecondary:  "#666666",
    border:         "#DDDDDD",
  },
  typography: {
    fontFamily: "Inter",
    h1:      { fontSize: 64, fontWeight: 700 },
    h2:      { fontSize: 44, fontWeight: 700 },
    h3:      { fontSize: 28, fontWeight: 600 },
    body:    { fontSize: 22, fontWeight: 400, lineHeight: 160 },
    caption: { fontSize: 16, fontWeight: 400 },
  },
  layout: {
    cornerRadius: 8,
    spacing:      16,
    slidePadding: 100,
    slideWidth:   1920,
    slideHeight:  1080,
  },
};
