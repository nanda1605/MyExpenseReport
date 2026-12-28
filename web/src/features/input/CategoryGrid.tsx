import { Link } from 'react-router-dom';
import { useCategories } from '../../data/useReferenceData';
import { useData } from '../../data/useData';
import { byName } from '../../domain/byName';
import type { Category } from '../../domain/types';

interface Props {
  type: Category['type'];
  selected: string | null;
  onSelect(id: string): void;
  // Adds a last tile that leads to the category screen.
  editTile?: boolean;
}

export function CategoryGrid({ type, selected, onSelect, editTile }: Props) {
  const { data, error } = useCategories();
  const { ready } = useData();

  if (!data) {
    if (error) return <p role="alert" className="text-expense">{error.message}</p>;
    return (
      <p role="status" className="text-muted">
        {ready ? 'Loading…' : 'Connect to load the categories.'}
      </p>
    );
  }

  return (
    <div role="group" aria-label="Category" className="grid max-h-[40dvh] grid-cols-3 gap-2 overflow-y-auto">
      {data
        .filter((category) => category.type === type && !category.archived)
        .sort(byName)
        .map(({ id, name, icon, color }) => (
          <button
            key={id}
            type="button"
            aria-pressed={selected === id}
            onClick={() => onSelect(id)}
            style={{ borderBottomColor: color }}
            // The ring marks the choice by shape, not by the category's colour.
            className="flex min-h-16 flex-col items-center justify-center rounded border-b-4 bg-surface p-1 text-sm aria-pressed:font-semibold aria-pressed:ring-2 aria-pressed:ring-inset aria-pressed:ring-accent"
          >
            <span aria-hidden="true" className="text-2xl">
              {icon}
            </span>
            {name}
          </button>
        ))}
      {editTile && (
        <Link to="/other/categories" className="flex min-h-16 flex-col items-center justify-center rounded bg-surface p-1 text-sm text-accent">
          <span aria-hidden="true" className="text-2xl">
            ✎
          </span>
          Edit
        </Link>
      )}
    </div>
  );
}
