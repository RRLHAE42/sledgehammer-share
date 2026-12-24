import { readFile } from "fs/promises";
import { executePluginCode } from "../tools/pluginBridgeTools.js";
import { createLogger } from "../logging.js";

const logger = createLogger("setImageFillMacro");

/**
 * Macro: figma.setImageFill
 * Reads an image file from disk on the MCP host, base64-encodes it server-side
 * (no Claude b64 transcription corruption), then sends it to the Figma plugin
 * which calls figma.createImage() and applies it as an IMAGE FILL on the target node.
 */
export async function setImageFillMacro({
  nodeId,
  filePath,
  scaleMode = "FILL"
}: {
  nodeId: string;
  filePath: string;
  scaleMode?: "FILL" | "FIT" | "CROP" | "TILE";
}) {
  logger.info(`Reading image from ${filePath}`);
  const buffer = await readFile(filePath);
  const imageB64 = buffer.toString("base64");
  logger.info(`Encoded ${buffer.byteLength} bytes → ${imageB64.length} base64 chars`);

  const code = `
    const bytes = figma.base64Decode(imageB64);
    const image = figma.createImage(bytes);
    const node = await figma.getNodeByIdAsync(nodeId);
    if (!node) throw new Error("Node not found: " + nodeId);
    node.fills = [{ type: "IMAGE", scaleMode: scaleMode, imageHash: image.hash }];
    return { ok: true, nodeId, hash: image.hash, bytes: bytes.length };
  `;

  return executePluginCode(code, { imageB64, nodeId, scaleMode });
}
