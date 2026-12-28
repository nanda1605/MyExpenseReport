// Builds small real PDF files, so that the tests read them with the real pdf.js.

export type Piece = [x: number, y: number, text: string]; // y counts up from the foot of the page
// A page of text; one that is only a picture, as a scanner makes it; or a picture of a given size
// with text on it. The page is 600 by 800.
export type Page = Piece[] | 'scan' | { picture: [width: number, height: number]; text: Piece[] };

// A grey picture of 2 by 2 dots, stretched to the size.
const picture = ([width, height]: [number, number]) => `q ${width} 0 0 ${height} 50 50 cm BI /W 2 /H 2 /CS /G /BPC 8 ID abcd EI Q`;

const escaped = (text: string) => text.replace(/[\\()]/g, '\\$&');

export function makePdf(pages: Page[], { rotate = 0 } = {}): ArrayBuffer {
  // 1 catalog, 2 page list, 3 font, then a page and its content for each page.
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${pages.map((_, i) => `${4 + i * 2} 0 R`).join(' ')}] /Count ${pages.length} >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>',
  ];
  pages.forEach((page, i) => {
    const whole = page === 'scan' ? { picture: [500, 700] as [number, number], text: [] } : page;
    const [image, pieces] = Array.isArray(whole) ? [null, whole] : [whole.picture, whole.text];
    const content = [
      ...(image ? [picture(image)] : []),
      ...pieces.map(([x, y, text]) => `BT /F1 10 Tf ${x} ${y} Td (${escaped(text)}) Tj ET`),
    ].join('\n');
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Rotate ${rotate} /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`,
      `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    );
  });

  let file = '%PDF-1.4\n';
  const offsets = objects.map((object, i) => {
    const at = file.length;
    file += `${i + 1} 0 obj\n${object}\nendobj\n`;
    return at;
  });
  const table = file.length;
  file += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  file += offsets.map((at) => `${String(at).padStart(10, '0')} 00000 n \n`).join('');
  file += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${table}\n%%EOF`;
  // ASCII only, so a character is a byte.
  return new TextEncoder().encode(file).buffer;
}
