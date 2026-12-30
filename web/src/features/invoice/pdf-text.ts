import type { jsPDF } from "jspdf";

export type TextStyle = {
  size: number;
  bold?: boolean;
  color?: string;
  align?: "left" | "right";
};

/** The characters in the PDF's built-in Helvetica (Windows-1252). */
const builtIn = /^[\x20-\x7e\xa0-\xff€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ]*$/;

/** The built-in font has no minus sign, only a hyphen. */
const clean = (text: string) =>
  text.normalize("NFC").replace(/−/g, "-").replace(/\s+/g, " ").trim();

const imageScale = 4;
const canvasFont = ({ size, bold }: TextStyle, scale = 1) =>
  `${bold ? 700 : 400} ${size * scale}px Helvetica, Arial, sans-serif`;

function canvasContext(width = 1, height = 1) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("This browser cannot draw text.");
  return context;
}

function measure(doc: jsPDF, text: string, style: TextStyle): number {
  if (builtIn.test(text)) {
    doc.setFont("helvetica", style.bold ? "bold" : "normal").setFontSize(style.size);
    return doc.getTextWidth(text);
  }
  const context = canvasContext();
  context.font = canvasFont(style);
  return context.measureText(text).width;
}

export function wrapText(doc: jsPDF, text: string, width: number, style: TextStyle): string[] {
  const fits = (part: string) => measure(doc, part, style) <= width;
  const lines: string[] = [];
  let line = "";
  for (const word of clean(text).split(" ")) {
    const longer = line ? `${line} ${word}` : word;
    if (fits(longer)) {
      line = longer;
      continue;
    }
    if (line) lines.push(line);
    line = "";
    for (const { segment } of new Intl.Segmenter().segment(word)) {
      if (line && !fits(line + segment)) {
        lines.push(line);
        line = "";
      }
      line += segment;
    }
  }
  return [...lines, line];
}

/** The built-in font is Latin only, so other text is drawn as an image with the device's own fonts. */
export function drawText(doc: jsPDF, raw: string, x: number, y: number, style: TextStyle) {
  const text = clean(raw);
  const { size, bold, color = "#111111", align = "left" } = style;
  if (builtIn.test(text)) {
    doc
      .setFont("helvetica", bold ? "bold" : "normal")
      .setFontSize(size)
      .setTextColor(color);
    doc.text(text, x, y, { align });
    return;
  }
  const width = Math.ceil(measure(doc, text, style)) + 2;
  const height = size * 1.6;
  const ascent = size * 1.15;
  const context = canvasContext(width * imageScale, Math.ceil(height * imageScale));
  context.font = canvasFont(style, imageScale);
  context.fillStyle = color;
  context.fillText(text, 0, ascent * imageScale);
  const left = align === "right" ? x - width : x;
  doc.addImage(context.canvas.toDataURL("image/png"), "PNG", left, y - ascent, width, height);
}
