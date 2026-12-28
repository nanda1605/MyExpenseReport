import { useIsMutating } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { useCategories, useReorderCategories, useSaveCategory } from '../../data/useReferenceData';
import { useData } from '../../data/useData';
import type { Category } from '../../domain/types';

const TYPES = [
  { value: 'expense', label: 'Expense' },
  { value: 'income', label: 'Income' },
] as const;

// The longest values the server accepts.
const MAX_NAME = 50;
const MAX_ICON = 16;

const field = 'min-h-11 rounded border border-muted bg-surface px-3';
const action = 'min-h-11 min-w-11 rounded px-2 text-accent disabled:opacity-40';
const primary = 'min-h-11 rounded bg-accent px-4 font-medium text-surface disabled:opacity-50';

type Save = ReturnType<typeof useSaveCategory>['mutateAsync'];
type Patch = Parameters<Save>[0];

function NameAndIcon(props: {
  nameLabel: string;
  name: string;
  icon: string;
  readOnly: boolean;
  onName(name: string): void;
  onIcon(icon: string): void;
}) {
  return (
    <div className="flex gap-2">
      <label className="flex min-w-0 flex-1 flex-col">
        <span className="text-sm text-muted">{props.nameLabel}</span>
        <input
          value={props.name}
          maxLength={MAX_NAME}
          readOnly={props.readOnly}
          onChange={(event) => props.onName(event.target.value)}
          className={field}
        />
      </label>
      <label className="flex w-20 flex-col">
        <span className="text-sm text-muted">Icon</span>
        <input
          value={props.icon}
          maxLength={MAX_ICON}
          readOnly={props.readOnly}
          onChange={(event) => props.onIcon(event.target.value)}
          className={`${field} w-full text-center`}
        />
      </label>
    </div>
  );
}

function AddForm({ type, busy, ready, save }: { type: Category['type']; busy: boolean; ready: boolean; save: Save }) {
  // Kept until the add succeeds, so that trying again after a lost reply cannot add it twice.
  const [id, setId] = useState(() => crypto.randomUUID());
  const [name, setName] = useState('');
  const [icon, setIcon] = useState('');

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim() || busy || !ready) return;
    try {
      await save({ id, name: name.trim(), type, icon: icon.trim() });
    } catch {
      return; // the screen shows why
    }
    setId(crypto.randomUUID());
    setName('');
    setIcon('');
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-2">
      <NameAndIcon nameLabel="New category" name={name} icon={icon} readOnly={busy} onName={setName} onIcon={setIcon} />
      <button type="submit" disabled={!name.trim() || busy || !ready} className={primary}>
        Add
      </button>
    </form>
  );
}

function EditForm({ category, busy, ready, save, onDone }: { category: Category; busy: boolean; ready: boolean; save: Save; onDone(): void }) {
  // As the form opened. The list may reload under it, and a field left alone must not be sent.
  const [initial] = useState(category);
  const [name, setName] = useState(initial.name);
  const [icon, setIcon] = useState(initial.icon);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim() || busy || !ready) return;
    const patch: Patch = { id: category.id };
    if (name !== initial.name) patch.name = name.trim();
    if (icon !== initial.icon) patch.icon = icon.trim();
    if (Object.keys(patch).length === 1) return onDone();
    try {
      await save(patch);
    } catch {
      return; // the screen shows why
    }
    onDone();
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-2 p-2">
      <NameAndIcon nameLabel="Name" name={name} icon={icon} readOnly={busy} onName={setName} onIcon={setIcon} />
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onDone} className={action}>
          Cancel
        </button>
        <button type="submit" disabled={!name.trim() || busy || !ready} className={primary}>
          Save
        </button>
      </div>
    </form>
  );
}

export function CategoryManager() {
  const { data, error } = useCategories();
  const { ready } = useData();
  const { mutateAsync, error: saveError, reset } = useSaveCategory();
  const reorder = useReorderCategories();
  // Includes a change started before the screen was left and opened again.
  const saves = useIsMutating({ mutationKey: ['saveCategory'] });
  const moves = useIsMutating({ mutationKey: ['reorderCategories'] });
  const busy = saves + moves > 0;
  const failure = saveError ?? reorder.error;
  const [type, setType] = useState<Category['type']>('expense');
  const [editing, setEditing] = useState<string | null>(null);
  const locked = busy || !ready;

  const ofType = (data ?? []).filter((c) => c.type === type).sort((a, b) => a.order - b.order);
  const active = ofType.filter((c) => !c.archived);
  const archived = ofType.filter((c) => c.archived);

  // Only the latest failure is shown.
  const save: Save = (patch) => {
    reorder.reset();
    return mutateAsync(patch);
  };
  const change = (patch: Patch) => void save(patch).catch(() => {});

  // The server numbers the whole list afresh, which also sorts out equal or missing numbers typed
  // into the Sheet.
  const move = (from: number, to: number) => {
    const ids = active.map((category) => category.id);
    ids.splice(to, 0, ...ids.splice(from, 1));
    reset();
    reorder.mutate({ ids });
  };

  const row = (category: Category, controls: React.ReactNode) => (
    <li key={category.id} className="border-b border-bg last:border-0">
      {editing === category.id ? (
        <EditForm category={category} busy={busy} ready={ready} save={save} onDone={() => setEditing(null)} />
      ) : (
        <div className="flex items-center gap-1 px-2">
          <span aria-hidden="true" className="text-xl">
            {category.icon}
          </span>
          <span data-name className="min-w-0 flex-1 truncate">
            {category.name}
          </span>
          {controls}
        </div>
      )}
    </li>
  );

  return (
    <div className="flex flex-col gap-3">
      <h1 className="text-2xl font-semibold">Categories</h1>
      <div role="group" aria-label="Type" className="grid grid-cols-2 gap-1 rounded-lg bg-surface p-1">
        {TYPES.map(({ value, label }) => (
          <button
            key={value}
            type="button"
            aria-pressed={type === value}
            onClick={() => {
              setType(value);
              setEditing(null);
              reset();
              reorder.reset();
            }}
            className="min-h-11 rounded aria-pressed:bg-accent aria-pressed:font-semibold aria-pressed:text-surface"
          >
            {label}
          </button>
        ))}
      </div>
      {!data ? (
        error ? (
          <p role="alert" className="text-expense">
            {error.message}
          </p>
        ) : (
          <p role="status" className="text-muted">
            {ready ? 'Loading…' : 'Connect to load the categories.'}
          </p>
        )
      ) : (
        <>
          {!ready && <p className="text-muted">Connect to change the categories.</p>}
          {failure && (
            <p role="alert" className="text-expense">
              {failure.message}
            </p>
          )}
          <ul aria-label="Categories" className="rounded-lg bg-surface">
            {active.map((category, i) =>
              row(
                category,
                <>
                  <button type="button" aria-label={`Move ${category.name} up`} disabled={locked || i === 0} onClick={() => move(i, i - 1)} className={action}>
                    ↑
                  </button>
                  <button type="button" aria-label={`Move ${category.name} down`} disabled={locked || i === active.length - 1} onClick={() => move(i, i + 1)} className={action}>
                    ↓
                  </button>
                  <button type="button" aria-label={`Rename ${category.name}`} disabled={locked} onClick={() => setEditing(category.id)} className={action}>
                    ✎
                  </button>
                  <button type="button" aria-label={`Archive ${category.name}`} disabled={locked} onClick={() => change({ id: category.id, archived: true })} className={`${action} text-sm`}>
                    Archive
                  </button>
                </>,
              ),
            )}
          </ul>
          {/* A new form for each type, so an add that failed is not retried as the other type. */}
          <AddForm key={type} type={type} busy={busy} ready={ready} save={save} />
          {archived.length > 0 && (
            <section>
              <h2 className="font-semibold">Archived</h2>
              <ul aria-label="Archived" className="rounded-lg bg-surface text-muted">
                {archived.map((category) =>
                  row(
                    category,
                    <button type="button" aria-label={`Restore ${category.name}`} disabled={locked} onClick={() => change({ id: category.id, archived: false })} className={`${action} text-sm`}>
                      Restore
                    </button>,
                  ),
                )}
              </ul>
            </section>
          )}
        </>
      )}
    </div>
  );
}
