import type { DocBlock } from "./documents";

/**
 * A small PDF writer for research reports: headings, paragraphs, lists and quotes in the
 * standard Helvetica fonts, on US Letter pages, wrapped and paginated. The standard fonts need
 * nothing embedded, so the file stays small and the writer needs no library. They cover the
 * Western European letters (accents, curly quotes, dashes); any other character becomes "?".
 */

const PAGE_W = 612;
const PAGE_H = 792;
const MARGIN = 72;
const TEXT_W = PAGE_W - MARGIN * 2;

// Helvetica's character widths (thousandths of the font size) for " " to "~", from its metrics.
const WIDTHS = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556,
  556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778,
  667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556,
  556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
];

// The characters WinAnsiEncoding puts at 0x80-0x9F; 0xA0-0xFF are the same as Unicode.
const WIN_ANSI: Record<string, number> = {
  "€": 0x80, "‚": 0x82, "ƒ": 0x83, "„": 0x84, "…": 0x85, "†": 0x86, "‡": 0x87, "ˆ": 0x88, "‰": 0x89, "Š": 0x8a, "‹": 0x8b,
  "Œ": 0x8c, "Ž": 0x8e, "‘": 0x91, "’": 0x92, "“": 0x93, "”": 0x94, "•": 0x95, "–": 0x96, "—": 0x97, "˜": 0x98, "™": 0x99,
  "š": 0x9a, "›": 0x9b, "œ": 0x9c, "ž": 0x9e, "Ÿ": 0x9f,
};

/** The byte the font draws for a character, or "?" for one it doesn't have. */
function byteOf(ch: string): number {
  const code = ch.codePointAt(0) ?? 63;
  if ((code >= 32 && code <= 126) || (code >= 0xa0 && code <= 0xff)) return code;
  return WIN_ANSI[ch] ?? 63;
}

function widthOf(text: string, size: number, bold: boolean): number {
  let units = 0;
  for (const ch of text) {
    const b = byteOf(ch);
    units += b >= 32 && b <= 126 ? WIDTHS[b - 32] : 556;
  }
  // Helvetica-Bold runs about 5% wider; erring wide only wraps a little early.
  return (units * size * (bold ? 1.06 : 1)) / 1000;
}

/** A PDF string literal, kept to plain ASCII: brackets and backslashes escaped, other bytes as octal. */
function pdfString(text: string): string {
  let out = "(";
  for (const ch of text) {
    const b = byteOf(ch);
    if (b === 0x28 || b === 0x29 || b === 0x5c) out += "\\" + String.fromCharCode(b);
    else if (b < 32 || b > 126) out += "\\" + b.toString(8).padStart(3, "0");
    else out += String.fromCharCode(b);
  }
  return out + ")";
}

/** Breaks text into lines no wider than `width`; a word longer than a line is cut. */
export function wrapText(text: string, width: number, size: number, bold = false): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const tried = line ? `${line} ${word}` : word;
    if (widthOf(tried, size, bold) <= width) {
      line = tried;
      continue;
    }
    if (line) lines.push(line);
    line = word;
    while (widthOf(line, size, bold) > width && line.length > 1) {
      let cut = line.length - 1;
      while (cut > 1 && widthOf(line.slice(0, cut), size, bold) > width) cut--;
      lines.push(line.slice(0, cut));
      line = line.slice(cut);
    }
  }
  if (line) lines.push(line);
  return lines;
}

interface Run {
  text: string;
  size: number;
  bold: boolean;
  indent: number;
  /** Space above the block, in points. */
  before: number;
}

function runsOf(title: string, blocks: DocBlock[]): Run[] {
  const runs: Run[] = [{ text: title, size: 20, bold: true, indent: 0, before: 0 }];
  for (const block of blocks) {
    if (block.type === "heading") {
      runs.push({ text: block.text, size: block.level === 1 ? 16 : block.level === 2 ? 13.5 : 12, bold: true, indent: 0, before: 14 });
    } else if (block.type === "break") {
      runs.push({ text: "*   *   *", size: 11, bold: false, indent: TEXT_W / 2 - 20, before: 8 });
    } else if (block.type === "paragraph" && block.list !== undefined) {
      runs.push({ text: `• ${block.text}`, size: 11, bold: false, indent: 14 + block.list * 14, before: 3 });
    } else if (block.type === "quote") {
      runs.push({ text: block.text, size: 11, bold: false, indent: 24, before: 8 });
    } else if ("text" in block) {
      runs.push({ text: block.text, size: 11, bold: false, indent: 0, before: 8 });
    }
  }
  return runs;
}

/** A report as a PDF file: the title, then the blocks of its text (from readPlainText). */
export function blocksToPdf(title: string, blocks: DocBlock[]): Blob {
  // Lay the text out into pages of drawing commands.
  const pages: string[][] = [[]];
  let y = PAGE_H - MARGIN;
  for (const run of runsOf(title, blocks)) {
    const leading = run.size * 1.35;
    const lines = wrapText(run.text, TEXT_W - run.indent, run.size, run.bold);
    y -= run.before;
    lines.forEach((line, i) => {
      if (y - leading < MARGIN) {
        pages.push([]);
        y = PAGE_H - MARGIN;
      }
      y -= leading;
      // A list item's later lines line up with its text, after the bullet.
      const x = MARGIN + run.indent + (i > 0 && run.text.startsWith("• ") ? widthOf("• ", run.size, false) : 0);
      pages[pages.length - 1].push(`BT /${run.bold ? "F2" : "F1"} ${run.size} Tf ${x.toFixed(2)} ${y.toFixed(2)} Td ${pdfString(line)} Tj ET`);
    });
  }

  // Objects: 1 catalog, 2 page tree, 3 and 4 fonts, 5 info, then a page and its content per page.
  const objects: string[] = [];
  const pageIds = pages.map((_, i) => 6 + i * 2);
  objects[1] = "<< /Type /Catalog /Pages 2 0 R >>";
  objects[2] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pages.length} >>`;
  objects[3] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>";
  objects[4] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>";
  objects[5] = `<< /Title ${pdfString(title)} /Producer (Boxcar Studio) >>`;
  pages.forEach((commands, i) => {
    const content = commands.join("\n");
    objects[pageIds[i]] =
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] ` +
      `/Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${pageIds[i] + 1} 0 R >>`;
    objects[pageIds[i] + 1] = `<< /Length ${content.length} >>\nstream\n${content}\nendstream`;
  });

  // Everything written is ASCII, so a character offset is a byte offset.
  let file = "%PDF-1.4\n";
  const offsets: number[] = [];
  for (let id = 1; id < objects.length; id++) {
    offsets[id] = file.length;
    file += `${id} 0 obj\n${objects[id]}\nendobj\n`;
  }
  const xref = file.length;
  file += `xref\n0 ${objects.length}\n0000000000 65535 f \n`;
  for (let id = 1; id < objects.length; id++) file += `${String(offsets[id]).padStart(10, "0")} 00000 n \n`;
  file += `trailer\n<< /Size ${objects.length} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new Blob([file], { type: "application/pdf" });
}
