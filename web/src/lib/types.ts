export type WalletType = 'cash' | 'bank' | 'e_wallet' | 'credit' | 'savings';

export interface WalletDoc {
  id: string;
  userId: string;
  name: string;
  type: WalletType;
  balance: number;
  credit_limit: number;
  currency: string;
  color: string;
  icon: string;
  is_excluded: number;
  statement_day?: number | null;
  due_day?: number | null;
  bank_bin?: string | null;
  bank_account?: string | null;
  qr_image_uri?: string | null;
  note?: string | null;
  created_at: string;
}

export type CategoryType = 'expense' | 'income';

export interface CategoryDoc {
  id: string;
  userId: string;
  name: string;
  type: CategoryType;
  icon: string;
  color: string;
}

export type TransactionType =
  | 'expense'
  | 'income'
  | 'transfer'
  | 'adjustment'
  | 'debt_lend'
  | 'debt_borrow'
  | 'debt_repay'
  | 'debt_collect';

export interface TransactionDoc {
  id: string;
  userId: string;
  type: TransactionType;
  amount: number;
  balance_delta?: number | null;
  wallet_id: string;
  to_wallet_id?: string | null;
  category_id?: string | null;
  debt_id?: string | null;
  note?: string | null;
  transacted_at: string;
  created_at: string;
  is_amortized?: number;
  image_uris?: string[] | null;
  items?: string | null;
}

export type DebtType = 'lend' | 'borrow';
export type DebtStatus = 'active' | 'partially_paid' | 'settled';

export interface DebtDoc {
  id: string;
  userId: string;
  type: DebtType;
  person_name: string;
  person_phone?: string | null;
  initial_amount: number;
  remaining_amount: number;
  wallet_id?: string | null;
  due_date?: string | null;
  status: DebtStatus;
  note?: string | null;
  items?: string | null;
  created_at: string;
}

export interface DebtPaymentDoc {
  id: string;
  userId: string;
  debt_id: string;
  amount: number;
  wallet_id?: string | null;
  paid_at: string;
  note?: string | null;
}

export interface PlannedExpenseDoc {
  id: string;
  userId: string;
  title: string;
  amount: number;
  target_date: string;
  wallet_id?: string | null;
  to_wallet_id?: string | null;
  category_id?: string | null;
  planned_type: 'expense' | 'income' | 'transfer' | 'credit_payment';
  installment_current?: number | null;
  installment_total?: number | null;
  fee?: number;
  parent_tx_id?: string | null;
  status: 'pending' | 'completed' | 'cancelled';
  actual_amount?: number | null;
  note?: string | null;
  created_at: string;
}

export interface ContactDoc {
  id: string;
  userId: string;
  name: string;
  phone?: string | null;
  note?: string | null;
  created_at: string;
}

export interface UserDoc {
  id: string;
  email: string;
  name: string;
  passwordHash: string;
  created_at: string;
}

export interface SessionUser {
  id: string;
  email: string;
  name: string;
}
