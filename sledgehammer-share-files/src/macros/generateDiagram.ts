import { executePluginCode } from "../tools/pluginBridgeTools.js";
import { createLogger } from "../logging.js";

const logger = createLogger("generateDiagramMacro");

/**
 * Macro: figjam.generateDiagram
 * Convert Mermaid syntax to FigJam shapes and connectors.
 *
 * Input:
 * - fileId: string — Figma file ID
 * - boardId: string — FigJam board ID
 * - mermaidSyntax: string — Mermaid diagram code (flowchart, stateDiagram, etc.)
 * - title?: string — Diagram title
 *
 * Output:
 * - { success: boolean, boardNodeId?: string, shapeCount?: number, error?: string }
 */
export async function generateDiagramMacro(args: {
  fileId: string;
  boardId: string;
  mermaidSyntax: string;
  title?: string;
}) {
  const { fileId, boardId, mermaidSyntax, title } = args;

  if (!mermaidSyntax) {
    return {
      success: false,
      error: "mermaidSyntax is required"
    };
  }

  const code = `
    // Parse basic Mermaid syntax to shapes
    const board = ${JSON.stringify(boardId || '')} ? await figma.getNodeByIdAsync(${JSON.stringify(boardId || '')}) : figma.currentPage;
    if (!board || (board.type !== 'BOARD' && board.type !== 'FRAME' && board.type !== 'PAGE' && board.type !== 'SECTION')) {
      return { error: 'Board not found' };
    }
    
    var mermaidText = ${JSON.stringify(mermaidSyntax)};
    var lines = mermaidText.split('\\n').filter(function(l) { return l.trim(); });
    
    var shapeCount = 0;
    var yPos = 20;
    
    for (var li = 0; li < lines.length; li++) {
      var matches = lines[li].match(/([A-Z0-9]+)\\[\\s*"?([^"\\]]+)"?/);
      if (!matches) continue;
      
      var nodeText = matches[2];
      
      var shape = figma.createEllipse();
      shape.resize(120, 60);
      shape.x = shapeCount * 150;
      shape.y = yPos;
      shape.fills = [{ type: 'SOLID', color: { r: 0.2, g: 0.5, b: 1 } }];
      
      var text = figma.createText();
      text.characters = nodeText;
      text.fontSize = 12;
      text.fills = [{ type: 'SOLID', color: { r: 1, g: 1, b: 1 } }];
      
      board.appendChild(shape);
      board.appendChild(text);
      shapeCount++;
    }
    
    return { boardNodeId: board.id, shapeCount: shapeCount };
  `;

  try {
    const result = await executePluginCode(code, {
      fileId,
      boardId,
      mermaidSyntax,
      title
    });

    if (result.success) {
      logger.info(`Generated diagram in FigJam (${result.result?.shapeCount || 0} shapes)`);
      return {
        success: true,
        boardNodeId: result.result?.boardNodeId,
        shapeCount: result.result?.shapeCount
      };
    } else {
      return {
        success: false,
        error: result.error || "Unknown plugin error"
      };
    }
  } catch (err) {
    logger.error("generateDiagram execution failed", err);
    return {
      success: false,
      error: String(err)
    };
  }
}
