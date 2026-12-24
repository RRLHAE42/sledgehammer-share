import { executePluginCode } from "../tools/pluginBridgeTools.js";
import { createLogger } from "../logging.js";

const logger = createLogger("generateResponsiveLayoutMacro");

/**
 * Macro: figma.generateResponsiveLayout
 * Creates one auto-layout frame per breakpoint (for example Mobile, Tablet, Desktop).
 */
export async function generateResponsiveLayoutMacro(args: {
  fileId: string;
  nodeId?: string;
  name?: string;
  breakpoints?: { name: string; width: number; height: number }[];
  direction?: "HORIZONTAL" | "VERTICAL";
  gap?: number;
  padding?: number;
}) {
  const { fileId, nodeId } = args;

  {
    const { name = "Layout", breakpoints = [], direction = "VERTICAL", gap = 8, padding = 16 } = args;
    if (!breakpoints.length) return { success: false, error: "Provide breakpoints, for example [{ name: \"Mobile\", width: 390, height: 844 }]" };

    const code = `
      var frames = [];
      for (var i = 0; i < breakpoints.length; i++) {
        var bp = breakpoints[i];
        var frame = figma.createFrame();
        frame.name = '${name.replace(/'/g, "\\'")} / ' + bp.name;
        frame.resize(bp.width, bp.height);
        frame.layoutMode = '${direction}';
        frame.itemSpacing = ${gap};
        frame.paddingTop = ${padding};
        frame.paddingRight = ${padding};
        frame.paddingBottom = ${padding};
        frame.paddingLeft = ${padding};
        frame.fills = [{ type: 'SOLID', color: { r: 1, g: 1, b: 1 } }];
        figma.currentPage.appendChild(frame);
        frames.push({ id: frame.id, name: bp.name });
      }
      return { variantCount: frames.length, frames };
    `;
    const result = await executePluginCode(code, { fileId, name, breakpoints, direction, gap, padding });
    return result.success
      ? { success: true, variantCount: result.result?.variantCount }
      : { success: false, error: result.error };
  }

}
