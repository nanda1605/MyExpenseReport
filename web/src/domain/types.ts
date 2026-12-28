export interface Category {
  id: string; // stable; transactions, rules and budgets store this, never the name
  name: string;
  type: 'expense' | 'income';
  icon: string;
  color: string;
  order: number;
  archived: boolean;
}

export interface Settings {
  currency: 'EUR';
  locale: 'de-DE';
  weekStart: 1;
  openingBalanceCents: number;
  importProfiles?: string; // JSON
}

export interface Rule {
  id: string;
  pattern: string;
  category: string; // Category.id
  order: number;
  isRegex: boolean;
}

export interface Budget {
  category: string; // Category.id
  month: string; // YYYY-MM or 'default'
  amountCents: number;
}

export interface AppUser {
  email: string;
  displayName: string;
  role: 'owner' | 'member';
  color: string;
  active: boolean;
}

export interface ImportBatch {
  batchId: string;
  filename: string;
  importedAt: string;
  importedBy: string;
  rowCount: number;
  skippedDuplicates: number;
  status: 'active' | 'undone';
  undoneAt?: string;
}
