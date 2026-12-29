// A report as a picture or a PDF page (task 5.4): its title, the chart that is on screen and the
// legend in words, drawn on a canvas. Always dark on white, whatever the app's theme.
import { formatEUR } from '../../lib/money';

export interface Report {
  title: string;
  svg: SVGSVGElement; // the donut; its colours are its own, not the theme's
  lines: { name: string; cents: number; percent: number; color: string }[];
}

const WIDTH = 600;
const MARGIN = 24;
const CHART = 300;
const LINE = 32;
const PAGE_MARGIN = 10; // mm

function loadImage(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('the chart could not be drawn'));
    image.src = src;
  });
}

async function draw({ title, svg, lines }: Report) {
  const chart = await loadImage(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(svg))}`);
  const top = 64 + CHART + MARGIN;
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  canvas.height = top + (lines.length + 1) * LINE + MARGIN;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('this device cannot draw pictures');

  const write = (value: string, x: number, y: number, { size = 18, align = 'left' as CanvasTextAlign, color = '#0f172a' } = {}) => {
    context.font = `${size}px sans-serif`;
    context.textAlign = align;
    context.fillStyle = color;
    // The last value squeezes a name that would run into the amount.
    context.fillText(value, x, y, align === 'left' ? WIDTH * 0.6 : undefined);
  };

  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  write(title, WIDTH / 2, 40, { size: 24, align: 'center' });
  context.drawImage(chart, (WIDTH - CHART) / 2, 64, CHART, CHART);
  lines.forEach((line, i) => {
    const y = top + i * LINE + LINE / 2;
    context.fillStyle = line.color;
    context.fillRect(MARGIN, y - 12, 14, 14);
    write(line.name, MARGIN + 24, y);
    write(`${formatEUR(line.cents)} · ${line.percent} %`, WIDTH - MARGIN, y, { align: 'right' });
  });
  const total = lines.reduce((sum, line) => sum + line.cents, 0);
  write(`Total ${formatEUR(total)}`, WIDTH - MARGIN, top + lines.length * LINE + LINE / 2, { align: 'right' });
  return canvas;
}

export async function exportReport(report: Report, format: 'png' | 'pdf'): Promise<Blob> {
  const canvas = await draw(report);
  if (format === 'png') {
    return new Promise((resolve, reject) =>
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('the picture could not be made'))), 'image/png'),
    );
  }
  // Large, so it is loaded only when a PDF is asked for.
  const { jsPDF } = await import('jspdf');
  const pdf = new jsPDF({ compress: true });
  const { pageSize } = pdf.internal;
  const scale = Math.min((pageSize.getWidth() - 2 * PAGE_MARGIN) / canvas.width, (pageSize.getHeight() - 2 * PAGE_MARGIN) / canvas.height);
  const width = canvas.width * scale;
  pdf.addImage(canvas, 'PNG', (pageSize.getWidth() - width) / 2, PAGE_MARGIN, width, canvas.height * scale);
  return pdf.output('blob');
}
