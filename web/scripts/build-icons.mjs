// Draws the app icons: a white euro sign on the accent colour. Run with `npm run build:icons`.
import { mkdirSync, writeFileSync } from 'node:fs';
import { crc32, deflateSync } from 'node:zlib';

const ACCENT = [0x0f, 0x76, 0x6e];
const SAMPLES = 4; // per pixel and direction, for smooth edges

// The sign in units of the icon's width, with (0, 0) in the middle.
function inSign(x, y) {
  const fromCentre = Math.hypot(x - 0.04, y);
  const angle = Math.abs((Math.atan2(y, x - 0.04) * 180) / Math.PI);
  const ring = fromCentre > 0.21 && fromCentre < 0.3 && angle > 42;
  const bar = (top) => y > top && y < top + 0.065 && x > -0.3 && x < 0.1 - (y > 0 ? 0.03 : 0);
  return ring || bar(-0.09) || bar(0.025);
}

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
}

// `scale` shrinks the sign, for icons that the phone crops.
function png(size, scale) {
  const rows = Buffer.alloc(size * (1 + size * 3));
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let covered = 0;
      for (let i = 0; i < SAMPLES * SAMPLES; i++) {
        const x = (px + ((i % SAMPLES) + 0.5) / SAMPLES) / size - 0.5;
        const y = (py + (Math.floor(i / SAMPLES) + 0.5) / SAMPLES) / size - 0.5;
        if (inSign(x / scale, y / scale)) covered++;
      }
      const white = covered / (SAMPLES * SAMPLES);
      ACCENT.forEach((c, channel) => (rows[py * (1 + size * 3) + 1 + px * 3 + channel] = Math.round(c + (255 - c) * white)));
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, 2, 0, 0, 0], 8); // 8 bits, RGB
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const dir = new URL('../public/icons/', import.meta.url);
mkdirSync(dir, { recursive: true });
for (const [name, size, scale] of [
  ['icon-192', 192, 1.1],
  ['icon-512', 512, 1.1],
  ['maskable-512', 512, 0.9],
  ['apple-touch-icon', 180, 1],
]) {
  writeFileSync(new URL(`${name}.png`, dir), png(size, scale));
}
