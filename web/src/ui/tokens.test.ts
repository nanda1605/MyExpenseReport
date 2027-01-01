// Contrast of the colour tokens in both themes, as WCAG measures it.
import { readFileSync } from 'node:fs';

const css = readFileSync('src/index.css', 'utf8');
const theme = (selector: string) =>
  Object.fromEntries(
    [...new RegExp(`^${selector} \\{([\\s\\S]*?)\\}`, 'm').exec(css)![1].matchAll(/--([a-z]+): (\d+) (\d+) (\d+);/g)].map(
      ([, name, ...rgb]) => [name, rgb.map(Number)],
    ),
  );

const luminance = (rgb: number[]) => {
  const [r, g, b] = rgb.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: number[], b: number[]) => {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
};

// Text colour on background, as the components pair them.
const PAIRS = [
  ...['fg', 'muted', 'accent', 'expense', 'income', 'gain'].flatMap((text) => [
    [text, 'bg'],
    [text, 'surface'],
  ]),
  ['surface', 'accent'], // filled buttons
  ['surface', 'expense'], // "Yes, delete"
  ['bg', 'fg'], // the toast
];

describe.each([':root', '\\.dark'])('%s', (selector) => {
  const colours = theme(selector);
  it.each(PAIRS)('%s on %s reads at 4.5 to 1 or better', (text, background) => {
    expect(contrast(colours[text], colours[background])).toBeGreaterThanOrEqual(4.5);
  });

  // Behind a pop-up the page is dimmed, in the dark theme too.
  it('dims with a scrim darker than the page', () => {
    expect(luminance(colours.scrim)).toBeLessThanOrEqual(luminance(colours.bg));
  });
});
