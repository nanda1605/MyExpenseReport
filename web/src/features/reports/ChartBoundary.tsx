import { Component, type ReactNode } from 'react';
import { useOnline } from '../../lib/useOnline';

// A failed lazy load is remembered for as long as the page lives, so only a reload tries again.
// Offline, a reload would lose the whole app.
function Failed({ what, reload }: { what: string; reload: () => void }) {
  const online = useOnline();
  return (
    <div className="flex flex-col items-center text-muted">
      <p>The {what} could not be loaded.</p>
      <button type="button" disabled={!online} onClick={reload} className="min-h-11 px-3 font-medium text-accent disabled:text-muted">
        {online ? 'Reload' : 'Reload when online'}
      </button>
    </div>
  );
}

interface Props {
  children: ReactNode;
  reload?: () => void;
  what?: string;
}

// For a part loaded when first needed, which fails offline. What is around it must stay.
export class ChartBoundary extends Component<Props, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return <Failed what={this.props.what ?? 'chart'} reload={this.props.reload ?? (() => window.location.reload())} />;
  }
}
