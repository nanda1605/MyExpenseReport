// @vitest-environment node
import { makePdf } from '../../../test/pdf';
import { extractPdfText } from './extract';
import { ImportError } from './profile';

// In the app Vite gives the address of the bundled worker. Here pdf.js loads it from disk.
vi.mock('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url', async () => {
  const { createRequire } = await import('node:module');
  const { pathToFileURL } = await import('node:url');
  const path = createRequire(import.meta.url).resolve('pdfjs-dist/legacy/build/pdf.worker.min.mjs');
  return { default: pathToFileURL(path).href };
});

const failure = async (file: ArrayBuffer) => {
  const error = await extractPdfText(file).then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(ImportError);
  return error as ImportError;
};

it('gives the lines of the page from top to bottom, each from left to right', async () => {
  // Written column by column, the way some banks lay out a table.
  const file = makePdf([
    [
      [300, 680, '-12,50'],
      [50, 700, '01.03.2026'],
      [50, 680, '02.03.2026'],
      [150, 700, 'REWE Markt'],
      [150, 680, 'LIDL (Berlin)'],
      [300, 700, '-40,00'],
    ],
  ]);
  expect(await extractPdfText(file)).toBe('01.03.2026 REWE Markt -40,00\n02.03.2026 LIDL (Berlin) -12,50');
});

it('joins pieces that touch into one word', async () => {
  // Courier at 10 points is 6 points to the letter.
  expect(await extractPdfText(makePdf([[[50, 700, 'Konto'], [80, 700, 'auszug']]]))).toBe('Kontoauszug');
});

it('keeps pieces on a slightly different height on one line', async () => {
  expect(await extractPdfText(makePdf([[[50, 700, 'Saldo'], [150, 701.5, '1.234,56']]]))).toBe('Saldo 1.234,56');
});

it('reads every page', async () => {
  expect(await extractPdfText(makePdf([[[50, 700, 'first']], [[50, 700, 'second']]]))).toBe('first\nsecond');
});

it('reads a page that is turned for viewing as it is seen', async () => {
  // Turned by 180 degrees, the piece written lowest is the one on top.
  expect(await extractPdfText(makePdf([[[50, 100, 'top'], [50, 700, 'bottom']]], { rotate: 180 }))).toBe('top\nbottom');
});

it('says that a scan has no text', async () => {
  const error = await failure(makePdf([[]]));
  expect(error.code).toBe('NO_TEXT_LAYER');
  expect(error.message).toMatch(/CSV/);
});

// Its entries would be missing from the import without anyone noticing.
it('refuses a statement in which one page is a scan, and names the page', async () => {
  const error = await failure(makePdf([[[50, 700, 'first']], 'scan', [[50, 700, 'last']], 'scan']));
  expect(error.code).toBe('NO_TEXT_LAYER');
  expect(error.message).toMatch(/pages 2, 4, .*CSV/i);
});

it('says that a scan of one page has no text', async () => {
  expect((await failure(makePdf(['scan']))).code).toBe('NO_TEXT_LAYER');
});

// A scanner program may add the number as real text on top of the picture.
it('refuses a scanned page even if its page number can be selected', async () => {
  const scanned = { picture: [500, 700] as [number, number], text: [[250, 20, 'Seite 2 von 3']] as [number, number, string][] };
  const error = await failure(makePdf([[[50, 700, '01.03. REWE -40,00']], scanned, [[50, 700, 'Saldo 10,00']]]));
  expect(error.code).toBe('NO_TEXT_LAYER');
  expect(error.message).toMatch(/page 2, .*CSV/i);
});

// The table is in the picture. No text below it shows that the whole page was read, not even a line that looks like an entry.
it.each(['Saldo 1.234,56', 'Neuer Saldo am 31.03.2026: 1.234,56', '31.03.2026 Neuer Saldo 1.234,56', '01.03. REWE -40,00'])('refuses a scanned table above the footer %s', async (footer) => {
  const scanned = { picture: [500, 700] as [number, number], text: [[50, 20, footer]] as [number, number, string][] };
  const error = await failure(makePdf([[[50, 700, '01.03. REWE -40,00']], scanned]));
  expect(error.code).toBe('NO_TEXT_LAYER');
  expect(error.message).toMatch(/page 2, /);
});

it('accepts a small picture, such as a logo, on a page with text', async () => {
  const file = makePdf([[[50, 700, '1,00']], { picture: [120, 60], text: [[50, 700, 'Hinweise']] }]);
  expect(await extractPdfText(file)).toBe('1,00\nHinweise');
});

it('passes over an empty page', async () => {
  expect(await extractPdfText(makePdf([[[50, 700, 'first']], [], [[50, 700, 'last']]]))).toBe('first\nlast');
});

it('refuses a file that is not a PDF, and points to CSV', async () => {
  const error = await failure(new TextEncoder().encode('Datum;Betrag').buffer);
  expect(error.code).toBe('UNSUPPORTED_PDF');
  expect(error.message).toMatch(/CSV/);
});

it('leaves the file it was given intact', async () => {
  const file = makePdf([[[50, 700, 'once']]]);
  const size = file.byteLength;
  await extractPdfText(file);
  expect(file.byteLength).toBe(size);
  expect(await extractPdfText(file)).toBe('once');
});
