import { correction, generate } from "lean-qr";
import { toSvgPath } from "lean-qr/extras/svg";

/** The dark squares as an SVG path, one unit per square, without the light border scanners need. */
export function drawQr(data: string) {
  const code = generate(data, { minCorrectionLevel: correction.M });
  return { size: code.size, path: toSvgPath(code) };
}
