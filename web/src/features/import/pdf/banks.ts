// The banks whose PDF statements can be read.
import type { BankProfile } from './profile';
import { TARGOBANK } from './targobank';

export const BANKS: BankProfile[] = [...TARGOBANK];
