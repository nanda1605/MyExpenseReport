import { act, fireEvent, screen } from '@testing-library/react';
import { ApiError } from '../../api/client';
import { Toast } from '../../ui/Toast';
import { dataFakes, renderData } from '../../test/renderData';
import { useUndo } from './useUndo';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

// What the input form does with the hook.
function Probe() {
  const { toast, error, offer, retract } = useUndo();
  return (
    <>
      <button onClick={() => offer('tx-00000001', 'Added €12,50')}>first</button>
      <button onClick={() => offer('tx-00000002', 'Added €3,00')}>second</button>
      <button onClick={() => retract('tx-00000001')}>refuse first</button>
      <Toast {...toast} />
      {error && <p role="alert">{error}</p>}
    </>
  );
}

const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const press = async (name: string) => {
  fireEvent.click(screen.getByRole('button', { name }));
  await wait(0);
};
const status = () => screen.getByRole('status');
const undoButton = () => screen.queryByRole('button', { name: 'Undo' });
const deletes = (call: ReturnType<typeof dataFakes>['call']) =>
  call.mock.calls.filter(([action]) => action === 'deleteTransaction').map(([, payload]) => payload);

async function shown(handler?: Parameters<typeof dataFakes>[0]) {
  const view = renderData(<Probe />, dataFakes(handler));
  await wait(0);
  return view;
}

describe('the success toast', () => {
  // A live region announces only what is added to it after it is on the page.
  it('is an empty status region until there is something to say', async () => {
    await shown();
    expect(status()).toBeEmptyDOMElement();
  });

  it('shows the message with Undo', async () => {
    await shown();
    await press('first');
    expect(status()).toHaveTextContent('Added €12,50');
    expect(undoButton()).toBeInTheDocument();
  });

  it('deletes the entry when Undo is pressed within 5 s', async () => {
    const { call } = await shown();
    await press('first');
    await wait(4999);
    await press('Undo');
    expect(deletes(call)).toEqual([{ id: 'tx-00000001' }]);
    expect(status()).toHaveTextContent('Entry removed');
    expect(undoButton()).not.toBeInTheDocument();
  });

  it('takes Undo away after 5 s', async () => {
    const { call } = await shown();
    await press('first');
    await wait(5000);
    expect(undoButton()).not.toBeInTheDocument();
    expect(status()).toBeEmptyDOMElement();
    expect(deletes(call)).toEqual([]);
  });

  it('undoes the latest entry, which gets 5 s of its own', async () => {
    const { call } = await shown();
    await press('first');
    await wait(4000);
    await press('second');
    await wait(4000);
    await press('Undo');
    expect(deletes(call)).toEqual([{ id: 'tx-00000002' }]);
  });

  it('is withdrawn for an entry the server refused', async () => {
    await shown();
    await press('first');
    await press('refuse first');
    expect(status()).toBeEmptyDOMElement();
  });

  it('stays for a later entry when an earlier one is refused', async () => {
    await shown();
    await press('second');
    await press('refuse first');
    expect(status()).toHaveTextContent('Added €3,00');
  });

  // Deletes wait until `refuse` is called, then fail.
  async function slowRefusal() {
    let refuse!: () => void;
    const answered = new Promise<void>((resolve) => (refuse = resolve));
    await shown((action) =>
      action === 'deleteTransaction'
        ? answered.then(() => {
            throw new ApiError('NOT_FOUND', 'No such transaction');
          })
        : [],
    );
    await press('first');
    await press('Undo');
    return async () => {
      refuse();
      await wait(0);
    };
  }
  const alert = () => screen.queryByRole('alert');

  it('says which undo the server refused, and no longer claims the entry is removed', async () => {
    const refuse = await slowRefusal();
    await refuse();
    expect(alert()).toHaveTextContent('Could not undo "Added €12,50": No such transaction');
    expect(status()).toBeEmptyDOMElement();
  });

  it('keeps Undo for a newer entry when an older undo is refused', async () => {
    const refuse = await slowRefusal();
    await press('second');
    await refuse();
    expect(status()).toHaveTextContent('Added €3,00');
    expect(undoButton()).toBeInTheDocument();
    expect(alert()).toHaveTextContent('Added €12,50');
  });

  it('drops the refusal once the next entry is added', async () => {
    const refuse = await slowRefusal();
    await refuse();
    await press('second');
    expect(alert()).not.toBeInTheDocument();
  });
});
