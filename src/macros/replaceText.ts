import { executePluginCode } from "../tools/pluginBridgeTools.js";
import { createLogger } from "../logging.js";

const logger = createLogger("replaceTextMacro");

/**
 * Macro: figma.replaceText
 * Find and replace text on a specific node or recursively in all children.
 *
 * Input:
 * - fileId: string — Figma file ID
 * - nodeId: string — Node ID to search in (or leave empty to search all)
 * - oldText: string — Text to find
 * - newText: string — Text to replace with
 * - recursive: boolean — Search in all descendants (default: true)
 *
 * Output:
 * - { success: boolean, nodeId?: string, changedCount: number, error?: string }
 */
export async function replaceTextMacro(args: {
  fileId: string;
  nodeId?: string;
  oldText: string;
  newText: string;
  recursive?: boolean;
}) {
  const { fileId, nodeId, oldText, newText, recursive = true } = args;

  if (!oldText || !newText) {
    return {
      success: false,
      changedCount: 0,
      error: "oldText and newText are required"
    };
  }

  const code = `
    let changedCount = 0;
    
    function replaceInNode(node, oldText, newText, recursive) {
      if (node.type === 'TEXT') {
        if (node.characters.includes(oldText)) {
          node.characters = node.characters.replace(new RegExp(oldText, 'g'), newText);
          changedCount++;
        }
      }
      
      if (recursive && node.children) {
        for (const child of node.children) {
          replaceInNode(child, oldText, newText, recursive);
        }
      }
    }
    
    ${nodeId ? `const startNode = await figma.getNodeByIdAsync('${nodeId}');` : `const startNode = figma.currentPage;`}
    
    if (startNode) {
      replaceInNode(startNode, '${oldText.replace(/'/g, "\\'")}', '${newText.replace(/'/g, "\\'")}', ${recursive});
    }
    
    return { changedCount };
  `;

  try {
    const result = await executePluginCode(code, {
      fileId,
      nodeId,
      oldText,
      newText,
      recursive
    });

    if (result.success) {
      logger.info(`Replaced "${oldText}" → "${newText}" (${result.result?.changedCount || 0} nodes)`);
      return {
        success: true,
        nodeId,
        changedCount: result.result?.changedCount || 0
      };
    } else {
      return {
        success: false,
        changedCount: 0,
        error: result.error || "Unknown plugin error"
      };
    }
  } catch (err) {
    logger.error("replaceText execution failed", err);
    return {
      success: false,
      changedCount: 0,
      error: String(err)
    };
  }
}
