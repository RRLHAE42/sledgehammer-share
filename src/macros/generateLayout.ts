import { executePluginCode } from "../tools/pluginBridgeTools.js";
import { createLogger } from "../logging.js";

const logger = createLogger("generateLayoutMacro");

/**
 * Macro: figma.generateLayout
 * Create a frame with auto-layout (flexbox-like).
 *
 * Input:
 * - fileId: string — Figma file ID
 * - name: string — Frame name
 * - width: number — Frame width in px
 * - height: number — Frame height in px
 * - direction: 'HORIZONTAL' | 'VERTICAL' — Layout direction
 * - gap: number — Gap between children in px (default: 8)
 * - padding: number | { top, right, bottom, left } — Padding (default: 16)
 * - fillColor?: string — Background color hex (optional)
 *
 * Output:
 * - { success: boolean, frameId?: string, error?: string }
 */
export async function generateLayoutMacro(args: {
  fileId: string;
  name: string;
  width: number;
  height: number;
  direction: "HORIZONTAL" | "VERTICAL";
  gap?: number;
  padding?: number | { top: number; right: number; bottom: number; left: number };
  fillColor?: string;
}) {
  const {
    fileId,
    name,
    width,
    height,
    direction,
    gap = 8,
    padding = 16,
    fillColor = "#FFFFFF"
  } = args;

  const code = `
    // Create frame
    const frame = figma.createFrame();
    frame.name = '${name.replace(/'/g, "\\'")}';
    frame.resize(${width}, ${height});
    
    // Set auto layout
    frame.layoutMode = '${direction}';
    frame.itemSpacing = ${gap};
    
    // Set padding
    const padValue = ${JSON.stringify(padding)};
    if (typeof padValue === 'number') {
      frame.paddingTop = padValue;
      frame.paddingRight = padValue;
      frame.paddingBottom = padValue;
      frame.paddingLeft = padValue;
    } else {
      frame.paddingTop = padValue.top;
      frame.paddingRight = padValue.right;
      frame.paddingBottom = padValue.bottom;
      frame.paddingLeft = padValue.left;
    }
    
    // Set fill color
    frame.fills = [{
      type: 'SOLID',
      color: {
        r: parseInt('${fillColor.slice(1, 3)}', 16) / 255,
        g: parseInt('${fillColor.slice(3, 5)}', 16) / 255,
        b: parseInt('${fillColor.slice(5, 7)}', 16) / 255
      }
    }];
    
    figma.currentPage.appendChild(frame);
    return { frameId: frame.id };
  `;

  try {
    const result = await executePluginCode(code, { fileId, name, width, height, direction, gap, padding, fillColor });

    if (result.success) {
      logger.info(`Generated layout frame: ${name} (${width}x${height}, ${direction})`);
      return {
        success: true,
        frameId: result.result?.frameId
      };
    } else {
      return {
        success: false,
        error: result.error || "Unknown plugin error"
      };
    }
  } catch (err) {
    logger.error("generateLayout execution failed", err);
    return {
      success: false,
      error: String(err)
    };
  }
}
