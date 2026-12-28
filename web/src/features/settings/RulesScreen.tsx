import { useIsMutating } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { useData } from '../../data/useData';
import { useCategories, useDeleteRule, useReorderRules, useRules, useSaveRule } from '../../data/useReferenceData';
import type { Category, Rule } from '../../domain/types';
import { usePatternCheck } from './usePatternCheck';

const MAX_PATTERN = 200; // the longest the server accepts

const field = 'min-h-11 rounded border border-muted bg-surface px-3';
const action = 'min-h-11 min-w-11 rounded px-2 text-accent disabled:opacity-40';
const primary = 'min-h-11 rounded bg-accent px-4 font-medium text-surface disabled:opacity-50';

const GROUPS = [
  { type: 'expense', label: 'Expense' },
  { type: 'income', label: 'Income' },
] as const;

type Save = ReturnType<typeof useSaveRule>['mutateAsync'];
type Check = ReturnType<typeof usePatternCheck>;

interface Values {
  pattern: string;
  category: string;
  isRegex: boolean;
}

// True for a regular expression the importer would skip.
const unsupported = (check: Check, { pattern, isRegex }: Values) =>
  isRegex && pattern.trim() !== '' && check !== null && !check(pattern, true);

const OUTER_SPACES = 'Includes a space at the start or end.';
const hasOuterSpaces = (pattern: string) => pattern.trim() !== '' && pattern !== pattern.trim();

function RuleFields(props: {
  values: Values;
  categories: Category[];
  invalid: boolean;
  readOnly: boolean;
  onChange(values: Values): void;
}) {
  const { values, categories, onChange } = props;
  // An archived category is offered only to the rule that already has it.
  const offered = categories.filter((c) => !c.archived || c.id === values.category).sort((a, b) => a.order - b.order);

  return (
    <>
      <label className="flex flex-col">
        <span className="text-sm text-muted">{values.isRegex ? 'Regular expression' : 'Note contains'}</span>
        <input
          value={values.pattern}
          maxLength={MAX_PATTERN}
          readOnly={props.readOnly}
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          aria-invalid={props.invalid}
          onChange={(event) => onChange({ ...values, pattern: event.target.value })}
          className={field}
        />
      </label>
      {/* Kept as typed, because it changes what matches. A keyboard may have added it unasked. */}
      {hasOuterSpaces(values.pattern) && <p className="text-sm text-muted">{OUTER_SPACES}</p>}
      {props.invalid && (
        <p className="text-sm text-expense">
          This is not a supported regular expression. Lookarounds and backreferences do not work.
        </p>
      )}
      <label className="flex min-h-11 items-center gap-2">
        <input
          type="checkbox"
          checked={values.isRegex}
          disabled={props.readOnly}
          onChange={(event) => onChange({ ...values, isRegex: event.target.checked })}
          className="size-5"
        />
        Regular expression
      </label>
      <label className="flex flex-col">
        <span className="text-sm text-muted">Category</span>
        <select
          value={offered.some((c) => c.id === values.category) ? values.category : ''}
          disabled={props.readOnly}
          onChange={(event) => onChange({ ...values, category: event.target.value })}
          className={field}
        >
          <option value="" disabled>
            Choose a category
          </option>
          {GROUPS.map(({ type, label }) => (
            <optgroup key={type} label={label}>
              {offered
                .filter((c) => c.type === type)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
            </optgroup>
          ))}
        </select>
      </label>
    </>
  );
}

interface FormProps {
  categories: Category[];
  check: Check;
  busy: boolean;
  ready: boolean;
  save: Save;
}

const EMPTY: Values = { pattern: '', category: '', isRegex: false };

function AddForm({ categories, check, busy, ready, save }: FormProps) {
  // Kept until the add succeeds, so that trying again after a lost reply cannot add it twice.
  const [id, setId] = useState(() => crypto.randomUUID());
  const [values, setValues] = useState(EMPTY);
  const invalid = unsupported(check, values);
  const complete = values.pattern.trim() !== '' && values.category !== '' && !invalid;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!complete || busy || !ready) return;
    try {
      await save({ id, ...values });
    } catch {
      return; // the screen shows why
    }
    setId(crypto.randomUUID());
    setValues(EMPTY);
  };

  return (
    <form aria-label="New rule" onSubmit={submit} className="flex flex-col gap-2">
      <h2 className="font-semibold">New rule</h2>
      <RuleFields values={values} categories={categories} invalid={invalid} readOnly={busy} onChange={setValues} />
      <button type="submit" disabled={!complete || busy || !ready} className={primary}>
        Add
      </button>
    </form>
  );
}

function EditForm({ rule, categories, check, busy, ready, save, onDone }: FormProps & { rule: Rule; onDone(): void }) {
  // As the form opened. The list may reload under it, and a field left alone must not be sent.
  const [initial] = useState(rule);
  const [values, setValues] = useState<Values>(initial);
  // Like the server, only a changed pattern is checked, so a broken rule can still be moved on.
  const touched = values.pattern !== initial.pattern || values.isRegex !== initial.isRegex;
  const invalid = unsupported(check, values);
  const complete = values.pattern.trim() !== '' && !(touched && invalid);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!complete || busy || !ready) return;
    const patch: Partial<Rule> = { id: rule.id };
    if (values.pattern !== initial.pattern) patch.pattern = values.pattern;
    if (values.category !== initial.category) patch.category = values.category;
    if (values.isRegex !== initial.isRegex) patch.isRegex = values.isRegex;
    if (Object.keys(patch).length === 1) return onDone();
    try {
      await save(patch);
    } catch {
      return; // the screen shows why
    }
    onDone();
  };

  return (
    <form aria-label={`Edit ${initial.pattern}`} onSubmit={submit} className="flex flex-col gap-2 p-2">
      <RuleFields values={values} categories={categories} invalid={invalid} readOnly={busy} onChange={setValues} />
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onDone} className={action}>
          Cancel
        </button>
        <button type="submit" disabled={!complete || busy || !ready} className={primary}>
          Save
        </button>
      </div>
    </form>
  );
}

export function RulesScreen() {
  const { data: rules, error } = useRules();
  const { data: categories } = useCategories();
  const { ready } = useData();
  const saving = useSaveRule();
  const reorder = useReorderRules();
  const remove = useDeleteRule();
  const check = usePatternCheck();
  // Includes a change started before the screen was left and opened again.
  const saves = useIsMutating({ mutationKey: ['saveRule'] });
  const moves = useIsMutating({ mutationKey: ['reorderRules'] });
  const deletes = useIsMutating({ mutationKey: ['deleteRule'] });
  const busy = saves + moves + deletes > 0;
  const locked = busy || !ready;
  const [editing, setEditing] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);

  // Only the latest failure is shown.
  const failure = saving.error ?? reorder.error ?? remove.error;
  const forget = () => {
    saving.reset();
    reorder.reset();
    remove.reset();
  };
  const save: Save = (patch) => {
    forget();
    return saving.mutateAsync(patch);
  };

  const ordered = [...(rules ?? [])].sort((a, b) => a.order - b.order);
  const form = { categories: categories ?? [], check, busy, ready, save };

  const move = (from: number, to: number) => {
    const ids = ordered.map((rule) => rule.id);
    ids.splice(to, 0, ...ids.splice(from, 1));
    forget();
    reorder.mutate({ ids });
  };

  const row = (rule: Rule, i: number) => {
    const category = categories?.find((c) => c.id === rule.category);
    return (
      <li key={rule.id} className="border-b border-bg last:border-0">
        {editing === rule.id ? (
          <EditForm {...form} rule={rule} onDone={() => setEditing(null)} />
        ) : (
          <div className="px-3 py-2">
            <p data-pattern className="whitespace-pre-wrap break-all font-medium">
              {rule.pattern}
            </p>
            <p className="text-sm text-muted">
              {categories && (category ? `${category.icon} ${category.name}` : 'Unknown category')}
              {rule.isRegex && ' · Regular expression'}
            </p>
            {hasOuterSpaces(rule.pattern) && <p className="text-sm text-muted">{OUTER_SPACES}</p>}
            {unsupported(check, rule) && (
              <p className="text-sm text-expense">Skipped: not a supported regular expression.</p>
            )}
            {deleting === rule.id ? (
              <div className="flex items-center justify-end gap-2">
                <span className="mr-auto">Delete this rule?</span>
                <button type="button" autoFocus onClick={() => setDeleting(null)} className={action}>
                  Keep
                </button>
                <button
                  type="button"
                  disabled={locked}
                  onClick={() => {
                    setDeleting(null);
                    forget();
                    remove.mutate({ id: rule.id });
                  }}
                  className={`${action} text-expense`}
                >
                  Yes, delete
                </button>
              </div>
            ) : (
              <div className="flex justify-end gap-1">
                <button type="button" aria-label={`Move ${rule.pattern} up`} disabled={locked || i === 0} onClick={() => move(i, i - 1)} className={action}>
                  ↑
                </button>
                <button type="button" aria-label={`Move ${rule.pattern} down`} disabled={locked || i === ordered.length - 1} onClick={() => move(i, i + 1)} className={action}>
                  ↓
                </button>
                <button type="button" aria-label={`Edit ${rule.pattern}`} disabled={locked} onClick={() => setEditing(rule.id)} className={action}>
                  ✎
                </button>
                <button type="button" aria-label={`Delete ${rule.pattern}`} disabled={locked} onClick={() => setDeleting(rule.id)} className={`${action} text-sm`}>
                  Delete
                </button>
              </div>
            )}
          </div>
        )}
      </li>
    );
  };

  return (
    <div className="flex flex-col gap-3">
      <h1 className="text-2xl font-semibold">Rules</h1>
      <p className="text-muted">An imported transaction gets the category of the first rule that matches its note.</p>
      {!rules ? (
        error ? (
          <p role="alert" className="text-expense">
            {error.message}
          </p>
        ) : (
          <p role="status" className="text-muted">
            {ready ? 'Loading…' : 'Connect to load the rules.'}
          </p>
        )
      ) : (
        <>
          {!ready && <p className="text-muted">Connect to change the rules.</p>}
          {failure && (
            <p role="alert" className="text-expense">
              {failure.message}
            </p>
          )}
          {ordered.length === 0 ? (
            <p className="text-muted">No rules yet.</p>
          ) : (
            <ul aria-label="Rules" className="rounded-lg bg-surface">
              {ordered.map(row)}
            </ul>
          )}
          <AddForm {...form} />
        </>
      )}
    </div>
  );
}
