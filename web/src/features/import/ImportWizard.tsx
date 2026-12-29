// Upload → columns → preview → confirm. A PDF has no columns, so it goes straight to the preview.
import { type ChangeEvent, useState } from 'react';
import { Link } from 'react-router-dom';
import { useKeep, useKept } from '../../app/drafts';
import { useAuth } from '../../auth/useAuth';
import { useData } from '../../data/useData';
import { usePendingImport } from '../../data/useImportActions';
import { useCategories, useRules, useSaveImportProfile, useSettings } from '../../data/useReferenceData';
import { useOnline } from '../../lib/useOnline';
import { MemberChip } from '../../ui/MemberChip';
import type { ImportRow } from './confirm';
import { ConfirmStep } from './ConfirmStep';
import { type ColumnMapping, detectMapping, hasExplicitDirection, isComplete, parseCsv, toRawRows } from './csv';
import { MappingStep } from './MappingStep';
import { BANKS } from './pdf/banks';
import { extractPdfText } from './pdf/extract';
import { ImportError, parseWithProfiles } from './pdf/profile';
import { type Item, PreviewStep } from './PreviewStep';
import { bankKey, type Profile, readProfile } from './profiles';
import type { RawRow } from './types';

// A CSV still has to be told which column is which. A bank profile has read a PDF's entries already.
type Statement = { filename: string } & (
  | { kind: 'csv'; headers: string[]; rows: string[][] }
  | { kind: 'pdf'; rows: RawRow[] }
);

type CsvStatement = Extract<Statement, { kind: 'csv' }>;

const isPdf = (file: File) => file.type === 'application/pdf' || /\.pdf$/i.test(file.name);

// German banks often export Windows-1252, where an umlaut is not valid UTF-8.
function decode(bytes: ArrayBuffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

// The file read, and what has been chosen for it.
interface Draft {
  statement: Statement | null;
  mapping: Partial<ColumnMapping>;
  negativeIsExpense: boolean;
  remember: boolean;
  step: 'mapping' | 'preview';
  items: Item[];
  itemsFor: string;
}

const link = 'min-h-11 self-start text-accent';

export default function ImportWizard() {
  const { user } = useAuth();
  const { ready } = useData();
  const settings = useSettings();
  const saveProfile = useSaveImportProfile();
  const categories = useCategories();
  const rules = useRules();

  const kept = useKept<Draft>('import');
  const [statement, setStatement] = useState<Statement | null>(kept?.statement ?? null);
  const [mapping, setMapping] = useState<Partial<ColumnMapping>>(kept?.mapping ?? {});
  const [negativeIsExpense, setNegativeIsExpense] = useState(kept?.negativeIsExpense ?? true);
  const [remember, setRemember] = useState(kept?.remember ?? true);
  const [step, setStep] = useState<'mapping' | 'preview'>(kept?.step ?? 'mapping');
  const { pending, sending, send, retry, clear } = usePendingImport();
  const online = useOnline();
  const [items, setItems] = useState<Item[]>(kept?.items ?? []);
  // The columns `items` was read with: other columns mean other rows, and the edits are dropped.
  const [itemsFor, setItemsFor] = useState(kept?.itemsFor ?? '');
  useKeep<Draft>('import', { statement, mapping, negativeIsExpense, remember, step, items, itemsFor });
  const [fileError, setFileError] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const csv = statement?.kind === 'csv' ? statement : null;
  // A CSV that has been read, until the columns saved for its bank can be looked up.
  const [waiting, setWaiting] = useState<CsvStatement | null>(null);
  const settingsPending = ready && settings.isPending;

  // The sign setting is only for amounts whose own sign gives the direction.
  const flip = !!csv && !hasExplicitDirection(mapping) && !negativeIsExpense;
  const read = csv && isComplete(mapping) ? toRawRows(csv.rows, mapping, csv.headers) : null;

  const openCsv = async (file: File) => {
    const { headers, rows } = parseCsv(decode(await file.arrayBuffer()));
    if (rows.length === 0) throw new Error('The file has no rows under its headings');
    setWaiting({ kind: 'csv', filename: file.name, headers, rows });
  };

  // Without the settings, a saved bank would not be recognised. Done while rendering, as React advises
  // for state that follows from other state.
  if (waiting && !settingsPending) {
    const { headers, rows } = waiting;
    const profile = readProfile(settings.data?.importProfiles, headers);
    setStatement(waiting);
    setMapping(profile?.mapping ?? { dateFormat: 'dd.MM.yyyy', decimal: ',', ...detectMapping(headers, rows) });
    setNegativeIsExpense(profile?.negativeIsExpense ?? true);
    setStep('mapping');
    setItemsFor('');
    setWaiting(null);
  }

  const openPdf = async (file: File) => {
    try {
      const { rows } = parseWithProfiles(await extractPdfText(await file.arrayBuffer()), BANKS);
      setStatement({ kind: 'pdf', filename: file.name, rows });
      setItems(rows.map((raw) => ({ raw })));
      setStep('preview');
    } catch (error) {
      if (error instanceof ImportError) throw error;
      // Such as the PDF reader not arriving. A browser does not fetch it again until a reload.
      throw new Error('This PDF could not be opened. Reload the app and try again, or use the CSV export from your bank.', {
        cause: error,
      });
    }
  };

  const upload = async (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.target;
    const file = input.files?.[0];
    if (!file) return;
    setFileError(null);
    setWaiting(null);
    setReading(true);
    saveProfile.reset();
    try {
      await (isPdf(file) ? openPdf(file) : openCsv(file));
    } catch (error) {
      setFileError((error as Error).message);
    }
    setReading(false);
    input.value = ''; // the same file can be chosen again
  };

  const toPreview = () => {
    if (!csv || !read || !isComplete(mapping)) return;
    const columns = JSON.stringify(mapping);
    if (columns !== itemsFor) {
      setItems(read.rows.map((raw) => ({ raw })));
      setItemsFor(columns);
    }
    setStep('preview');
    if (remember && ready) {
      const profile: Profile = { mapping, negativeIsExpense };
      saveProfile.mutate({ bank: bankKey(csv.headers), profile });
    }
  };

  // The batchId is made once: trying again sends the same one, so nothing is added twice.
  const confirm = (rows: ImportRow[], leftOut: number) => {
    if (statement) send({ payload: { batchId: crypto.randomUUID(), filename: statement.filename, rows }, leftOut });
  };

  const startOver = () => {
    clear();
    setStatement(null);
  };

  const loadError = categories.error ?? rules.error;

  return (
    <div className="flex flex-col gap-3">
      <h1 className="text-2xl font-semibold">Import</h1>
      <Link to="history" className={`${link} flex items-center`}>
        Import history
      </Link>
      {user && (
        <p className="flex items-center gap-2 text-muted">
          Importing as <MemberChip email={user.email} name={user.displayName} />
        </p>
      )}

      {pending ? (
        // Nothing else can be imported until this one is settled.
        <>
          <p className="break-all font-medium">{pending.payload.filename}</p>
          <ConfirmStep
            pending={pending}
            sending={sending}
            ready={ready && online}
            backLabel={statement ? 'Back to rows' : 'Start over'}
            onRetry={() => retry(pending)}
            onBack={clear}
            onDone={startOver}
          />
        </>
      ) : !statement ? (
        <label className="flex flex-col gap-1">
          <span>Bank statement (CSV or PDF)</span>
          <input
            type="file"
            accept=".csv,text/csv,.pdf,application/pdf"
            disabled={reading}
            onChange={upload}
            className="min-h-11"
          />
        </label>
      ) : (
        <>
          <p className="break-all font-medium">{statement.filename}</p>
          <button type="button" onClick={() => setStatement(null)} className={link}>
            Choose another file
          </button>
        </>
      )}
      {reading && (
        <p role="status" className="text-muted">
          Reading the file…
        </p>
      )}
      {waiting && (
        <p role="status" className="text-muted">
          Looking up your saved columns…
        </p>
      )}
      {fileError && (
        <p role="alert" className="text-expense">
          {fileError}
        </p>
      )}

      {!pending && csv && step === 'mapping' && (
        <MappingStep
          headers={csv.headers}
          mapping={mapping}
          negativeIsExpense={negativeIsExpense}
          remember={remember}
          canRemember={ready}
          rowCount={read?.rows.length ?? 0}
          errors={read?.errors ?? []}
          onMapping={setMapping}
          onNegativeIsExpense={setNegativeIsExpense}
          onRemember={setRemember}
          onContinue={toPreview}
        />
      )}

      {!pending && statement && step === 'preview' && (
        <>
          {csv && (
            <button type="button" onClick={() => setStep('mapping')} className={link}>
              Back to columns
            </button>
          )}
          {/* Of the latest save only. */}
          {saveProfile.error && (
            <p role="alert" className="text-expense">
              The columns were not remembered: {saveProfile.error.message}
            </p>
          )}
          {categories.data && rules.data ? (
            <PreviewStep
              items={items}
              onItems={setItems}
              negativeIsExpense={!flip}
              categories={categories.data}
              rules={rules.data}
              onConfirm={confirm}
            />
          ) : (
            <p role={loadError ? 'alert' : 'status'} className="text-muted">
              {loadError?.message ?? (ready ? 'Loading…' : 'Connect to load the categories and rules.')}
            </p>
          )}
        </>
      )}
    </div>
  );
}
