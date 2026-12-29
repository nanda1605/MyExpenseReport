import { saveFile } from './saveFile';

const blob = new Blob(['a'], { type: 'text/csv' });
const share = vi.fn(async () => {});
let clicked: string[];

beforeEach(() => {
  clicked = [];
  share.mockClear();
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    clicked.push(this.download);
  });
  URL.createObjectURL = vi.fn(() => 'blob:x');
  URL.revokeObjectURL = vi.fn();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const device = (touch: boolean) => {
  vi.stubGlobal('matchMedia', () => ({ matches: touch }));
  vi.stubGlobal('navigator', { canShare: () => true, share });
};

it('downloads on a computer', async () => {
  device(false);
  await saveFile(blob, 'a.csv');
  expect(clicked).toEqual(['a.csv']);
  expect(share).not.toHaveBeenCalled();
});

it('shares on a phone', async () => {
  device(true);
  await saveFile(blob, 'a.csv');
  expect(share).toHaveBeenCalled();
  expect(clicked).toEqual([]);
});

it('does nothing more when the share sheet is closed', async () => {
  device(true);
  share.mockRejectedValueOnce(new DOMException('closed', 'AbortError'));
  await saveFile(blob, 'a.csv');
  expect(clicked).toEqual([]);
});

it('downloads when sharing is refused', async () => {
  device(true);
  share.mockRejectedValueOnce(new DOMException('too late', 'NotAllowedError'));
  await saveFile(blob, 'a.csv');
  expect(clicked).toEqual(['a.csv']);
});
