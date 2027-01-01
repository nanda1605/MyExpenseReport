import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes, useSearchParams } from 'react-router-dom';
import { BudgetScreen } from '../features/budget/BudgetScreen';
import { CalendarScreen } from '../features/calendar/CalendarScreen';
import { SearchScreen } from '../features/calendar/SearchScreen';
import { ImportHistory } from '../features/import/ImportHistory';
import { InputForm } from '../features/input/InputForm';
import { ChartBoundary as LoadBoundary } from '../features/reports/ChartBoundary';
import { CategoryManager } from '../features/settings/CategoryManager';
import { ReportScreen } from '../features/reports/ReportScreen';
import { OtherMenu } from '../features/settings/OtherMenu';
import { ExportScreen } from '../features/settings/ExportScreen';
import { RulesScreen } from '../features/settings/RulesScreen';
import { SettingsScreen } from '../features/settings/SettingsScreen';
import { UsersScreen } from '../features/settings/UsersScreen';
import { PortfolioScreen } from '../features/shares/PortfolioScreen';
import { ShareFormScreen } from '../features/shares/ShareForm';
import { TradeScreen } from '../features/shares/TradeScreen';
import { AppShell } from './AppShell';

// ?date=YYYY-MM-DD comes from the calendar's "+". A change of it starts the form afresh.
function InputRoute() {
  const date = useSearchParams()[0].get('date') ?? undefined;
  return <InputForm key={date} defaultDate={date} />;
}

// Loaded when first opened: it brings the CSV reader and the regular expression engine with it.
const ImportWizard = lazy(() => import('../features/import/ImportWizard'));

function ImportRoute() {
  return (
    <LoadBoundary what="import screen">
      <Suspense
        fallback={
          <p role="status" className="text-muted">
            Loading…
          </p>
        }
      >
        <ImportWizard />
      </Suspense>
    </LoadBoundary>
  );
}

export function AppRoutes() {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<InputRoute />} />
        <Route path="calendar" element={<CalendarScreen />} />
        <Route path="calendar/search" element={<SearchScreen />} />
        <Route path="report" element={<ReportScreen />} />
        <Route path="shares" element={<PortfolioScreen />} />
        <Route path="shares/input" element={<TradeScreen />} />
        <Route path="shares/share" element={<ShareFormScreen />} />
        <Route path="other" element={<OtherMenu />} />
        <Route path="other/budget" element={<BudgetScreen />} />
        {/* Where Budget was while it had a tab of its own. */}
        <Route path="budget" element={<Navigate to="/other/budget" replace />} />
        <Route path="other/import" element={<ImportRoute />} />
        <Route path="other/import/history" element={<ImportHistory />} />
        <Route path="other/categories" element={<CategoryManager />} />
        <Route path="other/rules" element={<RulesScreen />} />
        <Route path="other/settings" element={<SettingsScreen />} />
        <Route path="other/users" element={<UsersScreen />} />
        <Route path="other/export" element={<ExportScreen />} />
      </Route>
    </Routes>
  );
}
