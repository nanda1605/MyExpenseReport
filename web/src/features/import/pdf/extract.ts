// The text of a PDF statement, line by line (task 4.7). The file stays on the device.
import { ImportError } from './profile';

// pdf.js is large, so it is loaded when the first PDF is opened. The "legacy" build is the one for
// browsers that are not the very newest, such as an older iPhone.
async function loadPdfJs() {
  const [pdfjs, worker] = await Promise.all([
    import('pdfjs-dist/legacy/build/pdf.mjs'),
    import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'),
  ]);
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  return pdfjs;
}

type PdfJs = Awaited<ReturnType<typeof loadPdfJs>>;
type PdfPage = Awaited<ReturnType<Awaited<ReturnType<PdfJs['getDocument']>['promise']>['getPage']>>;

interface Piece {
  x: number; // from the left
  y: number; // from the top
  width: number;
  height: number;
  text: string;
}

// A statement is a table, and a PDF may store it column by column. So lines are put together by
// where the text stands, not by the order it is stored in.
function toLines(pieces: Piece[]): string[] {
  const lines: Piece[][] = [];
  for (const piece of [...pieces].sort((a, b) => a.y - b.y)) {
    const line = lines.at(-1);
    if (line && piece.y - line[0].y <= line[0].height / 2) line.push(piece);
    else lines.push([piece]);
  }
  return lines.map((line) => {
    let text = '';
    let end = 0;
    for (const piece of line.sort((a, b) => a.x - b.x)) {
      // Pieces that touch are one word, cut in two by the program that made the file.
      text += (text && piece.x - end > piece.height * 0.15 ? ' ' : '') + piece.text;
      end = piece.x + piece.width;
    }
    return text.replace(/\s+/g, ' ').trim();
  });
}

// The size of each picture on a page, in the page's own units. A picture is drawn one unit square and
// stretched by the transforms around it, so only by how much they scale an area matters here.
function pictureAreas({ fnArray, argsArray }: { fnArray: number[]; argsArray: unknown[] }, { OPS }: PdfJs): number[] {
  const areaOf = ([a, b, c, d]: ArrayLike<number> & Iterable<number>) => Math.abs(a * d - b * c);
  const pictures = new Set(
    Object.entries(OPS).flatMap(([name, op]) => (/^paint(Inline|SolidColor)?Image/.test(name) ? [op] : [])),
  );
  const areas: number[] = [];
  const saved: number[] = [];
  let scale = 1;
  fnArray.forEach((op, i) => {
    const args = argsArray[i] as never;
    if (op === OPS.save) saved.push(scale);
    else if (op === OPS.restore || op === OPS.paintFormXObjectEnd) scale = saved.pop() ?? 1;
    else if (op === OPS.transform) scale *= areaOf(args);
    else if (op === OPS.paintFormXObjectBegin) {
      // A group of drawings with a transform of its own.
      const [matrix] = args as [(ArrayLike<number> & Iterable<number>) | null];
      saved.push(scale);
      if (matrix) scale *= areaOf(matrix);
    } else if (pictures.has(op)) areas.push(scale);
  });
  return areas;
}

// Whether entries may sit in a picture on this page, where they cannot be read. Text on the same page
// proves nothing: a page number, a balance or even one entry may be real text on top of a scan.
async function hidesEntries(page: PdfPage, hasText: boolean, pdfjs: PdfJs) {
  const areas = pictureAreas(await page.getOperatorList(), pdfjs);
  // Without any text, any picture is suspect. Otherwise only one that could be a scan: a logo is small.
  if (!hasText) return areas.length > 0;
  const [left, bottom, right, top] = page.view;
  return areas.reduce((sum, area) => sum + area, 0) >= (right - left) * (top - bottom) * 0.5;
}

export async function extractPdfText(file: ArrayBuffer): Promise<string> {
  const pdfjs = await loadPdfJs();
  // A copy, because pdf.js takes the memory over.
  const task = pdfjs.getDocument({ data: new Uint8Array(file.slice(0)) });
  const lines: string[] = [];
  const scannedPages: number[] = []; // entries there may be in a picture
  try {
    const document = await task.promise;
    for (let number = 1; number <= document.numPages; number++) {
      const page = await document.getPage(number);
      const viewport = page.getViewport({ scale: 1 }); // turns the page the way it is viewed
      const { items } = await page.getTextContent();
      const pieces = items.flatMap((item) => {
        if (!('str' in item) || item.str.trim() === '') return [];
        const [, , c, d, x, y] = pdfjs.Util.transform(viewport.transform, item.transform);
        return [{ x, y, width: item.width, height: Math.hypot(c, d), text: item.str }];
      });
      const read = toLines(pieces);
      lines.push(...read);
      if (await hidesEntries(page, read.length > 0, pdfjs)) scannedPages.push(number);
    }
  } catch (error) {
    // Only what is wrong with the file. A failure to load pdf.js itself is not.
    const name = (error as Error).name;
    if (name === 'InvalidPDFException' || name === 'PasswordException') {
      throw new ImportError('UNSUPPORTED_PDF', { cause: error });
    }
    throw error;
  } finally {
    await task.destroy();
  }
  if (lines.length === 0) throw new ImportError('NO_TEXT_LAYER');
  if (scannedPages.length > 0) throw new ImportError('NO_TEXT_LAYER', { scannedPages });
  return lines.join('\n');
}
