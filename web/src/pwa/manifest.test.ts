// @vitest-environment node
import { readFileSync } from 'node:fs';
import { manifest } from './manifest';

const icons = manifest('/ExpenseReport/').icons;
// A PNG states its width and height at bytes 16 and 20.
const sizeOf = (name: string) => {
  const png = readFileSync(new URL(`../../public/${name}`, import.meta.url));
  return `${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`;
};

it('opens as an app of its own', () => {
  expect(manifest('/').display).toBe('standalone');
});

it('stays within the address the app is served at', () => {
  expect(manifest('/ExpenseReport/')).toMatchObject({ id: '/ExpenseReport/', scope: '/ExpenseReport/', start_url: '/ExpenseReport/' });
});

it('has a 192 and a 512 icon, and one that may be cropped to any shape', () => {
  expect(icons.filter((i) => !i.purpose).map((i) => i.sizes)).toEqual(['192x192', '512x512']);
  expect(icons.filter((i) => i.purpose === 'maskable').map((i) => i.sizes)).toEqual(['512x512']);
});

it('names icon files that exist, in the stated sizes', () => {
  for (const icon of icons) expect(sizeOf(icon.src)).toBe(icon.sizes);
  expect(sizeOf('icons/apple-touch-icon.png')).toBe('180x180');
});
