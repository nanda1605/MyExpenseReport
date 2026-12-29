import { useIsMutating } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { useAuth } from '../../auth/useAuth';
import { useData } from '../../data/useData';
import { useSaveSettings, useSettings } from '../../data/useReferenceData';
import type { Settings } from '../../domain/types';
import { formatAmount, parseLocaleAmount } from '../../lib/money';
import { setThemePreference, type ThemePreference, themePreference } from '../../ui/theme';

const WEEK_STARTS = { 1: 'Monday' };

function SettingsForm({ settings }: { settings: Settings }) {
  const { user } = useAuth();
  const { ready } = useData();
  const save = useSaveSettings();
  // Counts a save started before the screen was left and opened again, which `save` knows nothing of.
  const saving = useIsMutating({ mutationKey: ['saveSettings'] }) > 0;
  // What is being typed. Null shows the stored value.
  const [draft, setDraft] = useState<string | null>(null);
  const [invalid, setInvalid] = useState(false);
  const isOwner = user?.role === 'owner';
  const value = draft ?? formatAmount(settings.openingBalanceCents);
  const error = invalid ? 'Enter an amount like 1.234,56.' : save.error?.message;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const cents = parseLocaleAmount(value);
    setInvalid(cents === null);
    if (cents === null) return save.reset();
    save.mutate({ openingBalanceCents: cents }, { onSuccess: () => setDraft(null) });
  };

  return (
    <form onSubmit={submit} className="mt-4 flex flex-col gap-4">
      <label className="flex flex-col gap-1">
        <span>Opening balance (€)</span>
        {/* No inputMode="decimal": the iOS number pad has no minus sign. */}
        <input
          type="text"
          value={value}
          disabled={!isOwner}
          // Editing resets `save`, and a second save could reach the server before the first.
          readOnly={saving}
          onChange={(event) => {
            setDraft(event.target.value);
            setInvalid(false);
            save.reset();
          }}
          className="min-h-11 rounded border border-muted bg-surface px-3 disabled:text-muted"
        />
      </label>
      <dl className="grid grid-cols-2 gap-2">
        <dt className="text-muted">Currency</dt>
        <dd>{settings.currency}</dd>
        <dt className="text-muted">Number format</dt>
        <dd>{settings.locale}</dd>
        <dt className="text-muted">Week starts on</dt>
        <dd>{WEEK_STARTS[settings.weekStart]}</dd>
      </dl>
      {error && (
        <p role="alert" className="text-expense">
          {error}
        </p>
      )}
      {save.isSuccess && <p role="status">Saved.</p>}
      {isOwner ? (
        <>
          {!ready && <p className="text-muted">Connect to save changes.</p>}
          <button
            type="submit"
            disabled={!ready || saving}
            className="min-h-11 rounded bg-accent px-4 font-medium text-surface disabled:opacity-50"
          >
            Save
          </button>
        </>
      ) : (
        <p className="text-muted">Only the owner can change these settings.</p>
      )}
    </form>
  );
}

const THEMES: { value: ThemePreference; label: string }[] = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

// Of this device, not of the family: saved at once, and needs no connection.
function Appearance() {
  const [theme, setTheme] = useState(themePreference);
  return (
    <fieldset className="mt-4 flex flex-wrap gap-x-6">
      <legend className="text-muted">Appearance on this device</legend>
      {THEMES.map(({ value, label }) => (
        <label key={value} className="flex min-h-11 items-center gap-2">
          <input
            type="radio"
            name="theme"
            className="size-5"
            checked={theme === value}
            onChange={() => {
              setTheme(value);
              setThemePreference(value);
            }}
          />
          {label}
        </label>
      ))}
    </fieldset>
  );
}

export function SettingsScreen() {
  const { data, error } = useSettings();
  const { ready } = useData();

  return (
    <>
      <h1 className="text-2xl font-semibold">Settings</h1>
      {data ? (
        <SettingsForm settings={data} />
      ) : error ? (
        <p role="alert" className="mt-4 text-expense">
          {error.message}
        </p>
      ) : (
        <p role="status" className="mt-4 text-muted">
          {ready ? 'Loading…' : 'Connect to load the settings.'}
        </p>
      )}
      <Appearance />
    </>
  );
}
