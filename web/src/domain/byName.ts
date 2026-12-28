// The order categories are offered in: by name, as German sorts it, so that Ä stands with A.
export const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, 'de');
