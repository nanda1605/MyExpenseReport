// The picture over each tab's name. Drawn in the text's colour, so it follows the tab in use.
const PATHS = {
  input: 'M12 5v14M5 12h14M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Z',
  calendar: 'M4 6h16v15H4ZM4 10h16M8 3v5M16 3v5',
  report: 'M5 20v-8M12 20V4M19 20v-11M3 20h18',
  budget: 'M3 7h16a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h12M17 13.5h.01',
  other: 'M4 6h16M4 12h16M4 18h16',
};

export type TabIconName = keyof typeof PATHS;

export function TabIcon({ name }: { name: TabIconName }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="size-7"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
