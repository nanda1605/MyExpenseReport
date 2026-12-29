import { exportReport, type Report } from './exportReport';

const pdf = vi.hoisted(() => ({ addImage: vi.fn(), made: vi.fn() }));
vi.mock('jspdf', () => ({
  jsPDF: class {
    internal = { pageSize: { getWidth: () => 210, getHeight: () => 297 } };
    constructor() {
      pdf.made();
    }
    addImage = pdf.addImage;
    output = () => new Blob(['%PDF'], { type: 'application/pdf' });
  },
}));

const context = { fillRect: vi.fn(), fillText: vi.fn(), drawImage: vi.fn() };
let drawn: string;

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as never);
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (done, type) {
    done(new Blob(['png'], { type }));
  });
  // jsdom loads no pictures.
  vi.stubGlobal(
    'Image',
    class {
      onload?: () => void;
      set src(value: string) {
        drawn = decodeURIComponent(value);
        queueMicrotask(() => this.onload?.());
      }
    },
  );
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
svg.setAttribute('width', '200');
svg.setAttribute('height', '200');
const report: Report = {
  title: 'March 2026 · Expense',
  svg,
  lines: [{ name: 'Food', cents: 30000, percent: 100, color: '#111111' }],
};

it('draws the title, the chart and its legend into a PNG', async () => {
  const blob = await exportReport(report, 'png');
  expect(blob.type).toBe('image/png');
  expect(drawn).toContain('<svg');
  expect(context.drawImage).toHaveBeenCalled();
  const words = context.fillText.mock.calls.map(([text]) => String(text).replace(/\s/g, ' '));
  expect(words).toEqual(expect.arrayContaining(['March 2026 · Expense', 'Food', '300,00 € · 100 %', 'Total 300,00 €']));
  expect(pdf.made).not.toHaveBeenCalled();
});

it('puts the same picture on a PDF page', async () => {
  const blob = await exportReport(report, 'pdf');
  expect(blob.type).toBe('application/pdf');
  const [canvas, format, x, y, width, height] = pdf.addImage.mock.calls[0];
  expect(canvas).toBeInstanceOf(HTMLCanvasElement);
  expect(format).toBe('PNG');
  // Whole on the page, however long the legend.
  expect(x + width).toBeLessThanOrEqual(210);
  expect(y + height).toBeLessThanOrEqual(297);
});

it('keeps a very long report on the page', async () => {
  await exportReport({ ...report, lines: Array.from({ length: 80 }, () => report.lines[0]) }, 'pdf');
  const [, , , y, , height] = pdf.addImage.mock.calls[0];
  expect(y + height).toBeLessThanOrEqual(297);
});
