import { executePluginCode } from "../tools/pluginBridgeTools.js";
import { createLogger } from "../logging.js";

const logger = createLogger("generateComponentSetMacro");

/**
 * Macro: figma.generateComponentSet
 * Convert one or more frames into a component set with variants.
 *
 * Input:
 * - fileId: string — Figma file ID
 * - frameIds: string[] — Frame IDs to convert to component set
 * - setName: string — Component set name
 * - description?: string — Component description
 *
 * Output:
 * - { success: boolean, componentSetId?: string, componentIds?: string[], error?: string }
 */
export async function generateComponentSetMacro(args: {
  fileId: string;
  frameIds: string[];
  setName: string;
  description?: string;
}) {
  const { fileId, frameIds, setName, description } = args;

  if (!frameIds || frameIds.length === 0) {
    return {
      success: false,
      error: "frameIds array is required and must not be empty"
    };
  }

  const code = `
    var components = [];
    for (var i = 0; i < frameIds.length; i++) {
      var node = await figma.getNodeByIdAsync(frameIds[i]);
      if (!node) continue;
      if (node.type === 'COMPONENT') { components.push(node); continue; }
      if (node.type !== 'FRAME' && node.type !== 'GROUP') continue;
      components.push(figma.createComponentFromNode(node));
    }
    if (!components.length) throw new Error('None of the frameIds are frames or components');
    var parent = components[0].parent || figma.currentPage;
    var set = figma.combineAsVariants(components, parent);
    set.name = setName;
    if (description) set.description = description;
    set.layoutMode = 'HORIZONTAL'; set.itemSpacing = 24;
    set.paddingTop = set.paddingRight = set.paddingBottom = set.paddingLeft = 24;
    set.primaryAxisSizingMode = 'AUTO'; set.counterAxisSizingMode = 'AUTO';
    return { componentSetId: set.id, componentIds: components.map(function (c) { return c.id; }) };
  `;

  try {
    const result = await executePluginCode(code, {
      fileId,
      frameIds,
      setName,
      description
    });

    if (result.success) {
      logger.info(`Generated component set: ${setName} (${frameIds.length} components)`);
      return {
        success: true,
        componentSetId: result.result?.componentSetId,
        componentIds: result.result?.componentIds || []
      };
    } else {
      return {
        success: false,
        error: result.error || "Unknown plugin error"
      };
    }
  } catch (err) {
    logger.error("generateComponentSet execution failed", err);
    return {
      success: false,
      error: String(err)
    };
  }
}
