import { executePluginCode } from "../tools/pluginBridgeTools.js";
import { createLogger } from "../logging.js";

const logger = createLogger("generateJourneyMapMacro");

/**
 * Macro: figjam.generateJourneyMap
 * Create a journey map structure with swimlanes and journey stages.
 *
 * Input:
 * - fileId: string — Figma file ID
 * - boardId: string — FigJam board ID
 * - stages: string[] — Journey stages (e.g., ["Awareness", "Consideration", "Decision"])
 * - swimmers: string[] — Actor swimlanes (e.g., ["Customer", "Support Team"])
 * - width?: number — Map width (default: 1200)
 * - height?: number — Map height (default: 800)
 *
 * Output:
 * - { success: boolean, boardNodeId?: string, cellCount?: number, error?: string }
 */
export async function generateJourneyMapMacro(args: {
  fileId: string;
  boardId: string;
  stages: string[];
  swimmers: string[];
  width?: number;
  height?: number;
}) {
  const { fileId, boardId, stages, swimmers, width = 1200, height = 800 } = args;

  if (!stages || stages.length === 0 || !swimmers || swimmers.length === 0) {
    return {
      success: false,
      error: "stages and swimmers arrays are required and must not be empty"
    };
  }

  const code = `
    const board = ${JSON.stringify(boardId || '')} ? await figma.getNodeByIdAsync(${JSON.stringify(boardId || '')}) : figma.currentPage;
    if (!board || (board.type !== 'BOARD' && board.type !== 'FRAME' && board.type !== 'PAGE' && board.type !== 'SECTION')) {
      return { error: 'Board not found' };
    }
    
    var cellWidth = ${Math.floor(width / stages.length)};
    var cellHeight = ${Math.floor(height / swimmers.length)};
    var cellCount = 0;
    
    for (var si = 0; si < stages.length; si++) {
      var stageRect = figma.createRectangle();
      stageRect.resize(cellWidth, 40);
      stageRect.x = si * cellWidth;
      stageRect.y = 0;
      stageRect.fills = [{ type: 'SOLID', color: { r: 0.2, g: 0.5, b: 1 } }];
      stageRect.strokes = [{ type: 'SOLID', color: { r: 0.8, g: 0.8, b: 0.8 } }];
      stageRect.strokeWeight = 1;
      var stageText = figma.createText();
      stageText.characters = stages[si];
      stageText.fontSize = 12;
      stageText.fills = [{ type: 'SOLID', color: { r: 1, g: 1, b: 1 } }];
      stageText.x = si * cellWidth + 8;
      stageText.y = 8;
      board.appendChild(stageRect);
      board.appendChild(stageText);
      cellCount++;
    }
    
    for (var wi = 0; wi < swimmers.length; wi++) {
      var swimRect = figma.createRectangle();
      swimRect.resize(120, cellHeight);
      swimRect.x = 0;
      swimRect.y = 40 + wi * cellHeight;
      swimRect.fills = [{ type: 'SOLID', color: { r: 0.95, g: 0.95, b: 0.95 } }];
      swimRect.strokes = [{ type: 'SOLID', color: { r: 0.8, g: 0.8, b: 0.8 } }];
      swimRect.strokeWeight = 1;
      var swimText = figma.createText();
      swimText.characters = swimmers[wi];
      swimText.fontSize = 11;
      swimText.x = 8;
      swimText.y = 40 + wi * cellHeight + 10;
      board.appendChild(swimRect);
      board.appendChild(swimText);
      for (var sj = 0; sj < stages.length; sj++) {
        var cell = figma.createRectangle();
        cell.resize(cellWidth - 120, cellHeight);
        cell.x = 120 + sj * cellWidth;
        cell.y = 40 + wi * cellHeight;
        cell.fills = [{ type: 'SOLID', color: { r: 1, g: 1, b: 1 } }];
        cell.strokes = [{ type: 'SOLID', color: { r: 0.9, g: 0.9, b: 0.9 } }];
        cell.strokeWeight = 1;
        board.appendChild(cell);
        cellCount++;
      }
    }
    
    return { boardNodeId: board.id, cellCount: cellCount };
  `;

  try {
    const result = await executePluginCode(code, {
      fileId,
      boardId,
      stages,
      swimmers,
      width,
      height
    });

    if (result.success) {
      logger.info(
        `Generated journey map in FigJam (${stages.length} stages × ${swimmers.length} swimmers = ${result.result?.cellCount || 0} cells)`
      );
      return {
        success: true,
        boardNodeId: result.result?.boardNodeId,
        cellCount: result.result?.cellCount
      };
    } else {
      return {
        success: false,
        error: result.error || "Unknown plugin error"
      };
    }
  } catch (err) {
    logger.error("generateJourneyMap execution failed", err);
    return {
      success: false,
      error: String(err)
    };
  }
}
