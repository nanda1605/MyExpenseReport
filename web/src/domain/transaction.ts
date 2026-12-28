export interface Transaction {
  id: string;
  date: string; // local YYYY-MM-DD
  type: 'expense' | 'income';
  amountCents: number; // positive; the sign follows from type
  category: string; // Category.id
  note: string;
  account?: string; // in the schema for spec compatibility, unused
  source: 'manual' | 'import';
  createdBy: string;
  createdByName: string;
  updatedBy: string;
  importBatchId?: string;
  hash: string; // txHash(date, amountCents, note)
  createdAt: string;
  updatedAt: string;
  deleted: boolean;
}
