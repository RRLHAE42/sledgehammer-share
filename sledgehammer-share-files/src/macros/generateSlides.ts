import { executePluginCode } from "../tools/pluginBridgeTools.js";
import { createLogger } from "../logging.js";
import { getTheme } from "../themes/index.js";

const logger = createLogger("generateSlidesMacro");

/**
 * Macro: figma.generateSlides
 * Generate a slide deck in a Figma Slides file.
 *
 * LAYOUT RULES (enforced in generated code):
 * - Always call parent.appendChild(node) BEFORE node.resize() and node.x/y.
 *   In the Figma Slides plugin sandbox, setting x/y before append treats
 *   coordinates as global canvas coords, not parent-relative — causing
 *   elements to render far outside the slide boundary.
 * - Grid: PAD=80, CONTENT_TOP=140, CONTENT_BOT=960, UW=W-PAD*2
 * - Image placeholder occupies right column (x >= W*0.55) only;
 *   never overlaps the left text column.
 * - Column math: widths must sum to UW exactly to avoid overflow.
 *
 * Input:
 * - fileId: string — Figma Slides file ID (URL path must be /slides/)
 * - slides: { title: string, body: string, imageAlt?: string }[] — slide content
 * - themeName?: string — "mono" | "base" | "SLEDGE:THEME=monochrome"
 * - theme?: { bgColor? titleColor? bodyColor? accentColor? slideWidth? slideHeight? }
 *
 * Output:
 * - { success: boolean, slideIds?: string[], slideCount?: number, error?: string }
 */
export async function generateSlidesMacro(args: {
  fileId: string;
  slides: { title: string; body: string; imageAlt?: string }[];
  /** Named theme: "mono" | "base" | SLEDGE directive alias. */
  themeName?: string;
  theme?: {
    bgColor?: string;
    titleColor?: string;
    bodyColor?: string;
    accentColor?: string;
    slideWidth?: number;
    slideHeight?: number;
  };
}) {
  const { fileId, slides, themeName, theme = {} } = args;

  const resolved = themeName ? getTheme(themeName) : null;
  if (resolved) {
    theme.bgColor      ??= resolved.colors.background;
    theme.titleColor   ??= resolved.colors.text;
    theme.bodyColor    ??= resolved.colors.textSecondary;
    theme.accentColor  ??= resolved.colors.surface;
    theme.slideWidth   ??= resolved.layout.slideWidth;
    theme.slideHeight  ??= resolved.layout.slideHeight;
  }

  if (!slides || slides.length === 0) {
    return { success: false, slideCount: 0, error: "slides array is required and must not be empty" };
  }

  const {
    bgColor      = "#FFFFFF",
    titleColor   = "#111111",
    bodyColor    = "#444444",
    accentColor  = "#F0F0F5",
    slideWidth   = 1920,
    slideHeight  = 1080
  } = theme;

  function hexToRgb(hex: string): { r: number; g: number; b: number } {
    const clean = hex.replace("#", "");
    return {
      r: parseInt(clean.slice(0, 2), 16) / 255,
      g: parseInt(clean.slice(2, 4), 16) / 255,
      b: parseInt(clean.slice(4, 6), 16) / 255
    };
  }

  const bgRgb     = hexToRgb(bgColor);
  const titleRgb  = hexToRgb(titleColor);
  const bodyRgb   = hexToRgb(bodyColor);
  const accentRgb = hexToRgb(accentColor);

  // --------------------------------------------------------------------------
  // NOTE ON GENERATED CODE PATTERN:
  //
  // Critical rule: in Figma Slides (and design frames), you MUST call
  //   parent.appendChild(node)
  // BEFORE setting node.x, node.y, or calling node.resize().
  //
  // If you set position/size before appending, Figma interprets x/y as global
  // canvas coordinates (relative to the root page), not relative to the parent
  // frame. After append, Figma converts those global coords to parent-relative,
  // which produces wildly incorrect positions — typically rendering text far
  // outside the visible slide area.
  //
  // The correct sequence is always:
  //   1. Create node
  //   2. Set non-positional properties (fontName, fontSize, fills, characters)
  //   3. parent.appendChild(node)        ← FIRST
  //   4. node.resize(width, node.height) ← THEN resize
  //   5. node.textAutoResize = "HEIGHT"
  //   6. node.x = x; node.y = y         ← LAST
  // --------------------------------------------------------------------------

  // NOTE: main.ts wraps this code in its own (async () => { ... })() and awaits
  // the result. Do NOT wrap in another async IIFE here — that would run unawaited
  // inside the outer wrapper, causing fonts to never load and positions to race.
  // Write plain statements; the final expression is the return value.
  //
  // Use figma.createSlide() for Figma Slides files — createFrame() produces
  // canvas frames, not presentation slides.
  const code = `
      await figma.loadFontAsync({ family: "Inter", style: "Bold" });
      await figma.loadFontAsync({ family: "Inter", style: "Regular" });

      const slideData = ${JSON.stringify(slides)};
      const slideIds = [];
      const allSlides = [];

      const W   = ${slideWidth};
      const H   = ${slideHeight};
      const PAD = Math.round(W * 0.0417);
      const UW  = W - PAD * 2;

      const CT  = Math.round(H * 0.130);
      const CB  = Math.round(H * 0.889);

      const textColW = Math.round(UW * 0.55);
      const gap      = Math.round(UW * 0.05);
      const imgColX  = PAD + textColW + gap;
      const imgColW  = UW - textColW - gap;
      const imgColH  = CB - CT;

      const FS_H1   = Math.round(W * 0.0417);
      const FS_BODY = Math.round(W * 0.0125);
      const FS_CAP  = Math.round(W * 0.0083);

      const BG  = { r: ${bgRgb.r},    g: ${bgRgb.g},    b: ${bgRgb.b}    };
      const TTL = { r: ${titleRgb.r}, g: ${titleRgb.g}, b: ${titleRgb.b} };
      const BDY = { r: ${bodyRgb.r},  g: ${bodyRgb.g},  b: ${bodyRgb.b}  };
      const ACC = { r: ${accentRgb.r},g: ${accentRgb.g},b: ${accentRgb.b}};

      function makeText(parent, txt, fontName, sz, color, width, x, y, lhPct) {
        const t = figma.createText();
        t.fontName = fontName;
        t.fontSize = sz;
        t.fills    = [{ type: "SOLID", color }];
        parent.appendChild(t);
        t.characters = txt || "";
        t.resize(width, t.height);
        t.textAutoResize = "HEIGHT";
        if (lhPct) t.lineHeight = { unit: "PERCENT", value: lhPct };
        t.x = x;
        t.y = y;
        return t;
      }

      // Use createSlide() for Figma Slides files so each item becomes a real
      // presentation slide rather than a plain canvas frame.
      const useSlideAPI = typeof figma.createSlide === "function";

      for (let i = 0; i < slideData.length; i++) {
        const data = slideData[i];

        let container;
        if (useSlideAPI) {
          container = figma.createSlide();
          container.name = String(i + 1) + (data.title ? " — " + data.title : "");
        } else {
          // Fallback for non-Slides files
          container = figma.createFrame();
          container.name = String(i + 1) + (data.title ? " -- " + data.title : "");
          figma.currentPage.appendChild(container);
          container.resize(W, H);
          container.x = i * (W + Math.round(W * 0.052));
          container.y = 0;
        }

        container.fills = [{ type: "SOLID", color: BG }];

        // Slide number badge
        makeText(container, String(i + 1).padStart(2, "0"),
          { family: "Inter", style: "Regular" }, FS_CAP, BDY,
          50, W - PAD - 40, H - PAD + 10, 100);

        // Title
        const titleNode = makeText(
          container, data.title || "",
          { family: "Inter", style: "Bold" }, FS_H1, TTL,
          textColW, PAD, CT, 110
        );

        // Body
        const bodyY = CT + titleNode.height + Math.round(H * 0.037);
        makeText(
          container, data.body || "",
          { family: "Inter", style: "Regular" }, FS_BODY, BDY,
          textColW, PAD, bodyY, 150
        );

        // Image placeholder (right column)
        const imgPlaceholder = figma.createRectangle();
        imgPlaceholder.name = "Image placeholder";
        imgPlaceholder.fills = [{ type: "SOLID", color: ACC }];
        imgPlaceholder.cornerRadius = Math.round(W * 0.0104);
        container.appendChild(imgPlaceholder);
        imgPlaceholder.resize(imgColW, imgColH);
        imgPlaceholder.x = imgColX;
        imgPlaceholder.y = CT;

        // Alt label centred in placeholder
        const altLabel = figma.createText();
        altLabel.fontName = { family: "Inter", style: "Regular" };
        altLabel.fontSize = FS_CAP;
        altLabel.fills    = [{ type: "SOLID", color: BDY, opacity: 0.5 }];
        altLabel.textAlignHorizontal = "CENTER";
        container.appendChild(altLabel);
        altLabel.characters = data.imageAlt || "Image";
        altLabel.resize(imgColW, altLabel.height);
        altLabel.x = imgColX;
        altLabel.y = CT + Math.round(imgColH / 2) - Math.round(altLabel.height / 2);

        slideIds.push(container.id);
        allSlides.push(container);
      }

      if (!useSlideAPI) {
        figma.viewport.scrollAndZoomIntoView(allSlides);
      }

      return { slideIds, slideCount: allSlides.length, usedSlideAPI: useSlideAPI };
  `;

  try {
    const result = await executePluginCode(code, { fileId, slides, theme });
    if (result.success) {
      logger.info(`Generated slide deck: ${slides.length} slide(s) in file ${fileId}`);
      return { success: true, slideIds: result.result?.slideIds ?? [], slideCount: result.result?.slideCount ?? slides.length };
    } else {
      return { success: false, slideCount: 0, error: result.error ?? "Unknown plugin error" };
    }
  } catch (err) {
    logger.error("generateSlides execution failed", err);
    return { success: false, slideCount: 0, error: String(err) };
  }
}
