/**
 * Reading the text out of a PDF, for the research repository. pdf.js (Mozilla's PDF reader) is
 * bundled with the app and only loaded when a PDF is chosen, so it costs nothing until then and
 * works with no connection.
 */

/** One piece of text on a page, as pdf.js gives it. */
interface PdfTextItem {
  str: string;
  hasEOL?: boolean;
  /** [a, b, c, d, x, y]: y is the baseline, measured up from the bottom of the page. */
  transform?: number[];
  height?: number;
}

/** The part of a pdf.js document this reads, so a test can pass the Node build's document. */
export interface PdfDocumentLike {
  numPages: number;
  getPage(n: number): Promise<{ getTextContent(): Promise<{ items: unknown[] }> }>;
}

/**
 * A page's text as paragraphs. Pieces on one line are joined; a line ends where pdf.js marks
 * one; a gap between lines clearly taller than the usual line spacing starts a new paragraph.
 * On a page with enough lines the usual spacing is the most common gap; on a page of only a
 * few lines (where most gaps may be paragraph gaps) it is judged from the size of the type.
 * A word broken with a hyphen at a line end is joined back together.
 */
function pageParagraphs(items: PdfTextItem[]): string[] {
  const lines: { text: string; y: number | null; size: number }[] = [];
  let current = "";
  let y: number | null = null;
  let size = 0;
  const end = () => {
    if (current.trim()) lines.push({ text: current.replace(/\s+/g, " ").trim(), y, size });
    current = "";
    y = null;
    size = 0;
  };
  for (const item of items) {
    if (typeof item.str !== "string") continue;
    if (y === null && item.str.trim() && item.transform) y = item.transform[5];
    if (item.str.trim()) size = Math.max(size, item.height || Math.abs(item.transform?.[3] ?? 0));
    current += item.str;
    if (item.hasEOL) end();
  }
  end();

  const gaps = lines
    .slice(1)
    .map((line, i) => (line.y !== null && lines[i].y !== null ? lines[i].y! - line.y : null))
    .filter((g): g is number => g !== null && g > 0)
    .sort((a, b) => a - b);
  const usual = gaps.length >= 5 ? gaps[Math.floor(gaps.length / 2)] : 0;

  const paragraphs: string[] = [];
  let paragraph = "";
  lines.forEach((line, i) => {
    const previous = lines[i - 1];
    const gap = previous && previous.y !== null && line.y !== null ? previous.y - line.y : 0;
    // Type is usually set 1.2 to 1.5 times its size apart; a gap over 1.6 times is a paragraph break.
    // A change in the size of the type (a heading, then the text under it) is a break as well.
    const sizes = [previous?.size ?? 0, line.size].filter((s) => s > 0);
    const limit = usual > 0 ? usual * 1.4 : Math.min(...sizes, Infinity) * 1.6;
    const resized = sizes.length === 2 && Math.abs(sizes[0] - sizes[1]) > Math.min(...sizes) * 0.15;
    if (paragraph && (resized || (Number.isFinite(limit) && gap > limit))) {
      paragraphs.push(paragraph);
      paragraph = "";
    }
    if (!paragraph) paragraph = line.text;
    else if (/[A-Za-z]-$/.test(paragraph)) paragraph = paragraph.slice(0, -1) + line.text;
    else paragraph += " " + line.text;
  });
  if (paragraph) paragraphs.push(paragraph);
  return paragraphs;
}

/** All the text of an opened PDF, page by page, as paragraphs separated by blank lines. */
export async function textOfPdf(doc: PdfDocumentLike): Promise<string> {
  const out: string[] = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    const content = await page.getTextContent();
    out.push(...pageParagraphs(content.items as PdfTextItem[]));
  }
  return out.join("\n\n").trim();
}

/** Reads a PDF's text. Throws a plain message for a PDF that cannot be opened or has no text. */
export async function pdfToText(data: ArrayBuffer): Promise<string> {
  const pdfjs = await import("pdfjs-dist");
  if (!pdfjs.GlobalWorkerOptions.workerSrc) {
    pdfjs.GlobalWorkerOptions.workerSrc = (await import("pdfjs-dist/build/pdf.worker.min.mjs?url")).default;
  }
  const task = pdfjs.getDocument({ data: new Uint8Array(data) });
  let doc;
  try {
    doc = await task.promise;
  } catch (e) {
    const locked = e instanceof Error && /password/i.test(e.message);
    throw new Error(locked ? "That PDF is locked with a password." : "That PDF could not be opened. It may be damaged.");
  }
  try {
    const text = await textOfPdf(doc);
    if (!text) throw new Error("That PDF has no text in it. It may be scanned pages, which can't be read as text.");
    return text;
  } finally {
    void task.destroy();
  }
}
