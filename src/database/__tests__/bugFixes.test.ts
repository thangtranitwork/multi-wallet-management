import { describe, it, expect } from '@jest/globals';
import {
  adjustWalletBalance,
  createTransaction,
  deleteTransaction,
  updateTransactionWallet,
  updateTransactionDetails,
  deleteDebt,
  deleteWallet,
  executePlannedExpensesBatch,
  offsetDebtsForPerson,
} from '../queries';
import { importAllData } from '../backup';
import { Wallet, Transaction, Debt, DebtPayment, PlannedExpense } from '../../types';

function createStatefulMockDb(seed?: {
  wallets?: Wallet[];
  transactions?: Transaction[];
  debts?: Debt[];
  debt_payments?: DebtPayment[];
  planned_expenses?: PlannedExpense[];
}) {
  const wallets = new Map<string, Wallet>((seed?.wallets || []).map(w => [w.id, { ...w }]));
  const transactions = new Map<string, Transaction>((seed?.transactions || []).map(t => [t.id, { ...t }]));
  const debts = new Map<string, Debt>((seed?.debts || []).map(d => [d.id, { ...d }]));
  const debtPayments = new Map<string, DebtPayment>((seed?.debt_payments || []).map(p => [p.id, { ...p }]));
  const plannedExpenses = new Map<string, PlannedExpense>((seed?.planned_expenses || []).map(p => [p.id, { ...p }]));
  const executedSql: Array<{ sql: string; params?: any[] }> = [];
  let inTransaction = false;

  const mockDb: any = {
    wallets,
    transactions,
    debts,
    debtPayments,
    plannedExpenses,
    executedSql,
    execAsync: async (sql: string) => {
      executedSql.push({ sql });
    },
    withTransactionAsync: async (cb: () => Promise<any>) => {
      if (inTransaction) {
        throw new Error('cannot start a transaction within a transaction');
      }
      inTransaction = true;
      try {
        return await cb();
      } finally {
        inTransaction = false;
      }
    },
    getFirstAsync: async (sql: string, params: any[] = []) => {
      executedSql.push({ sql, params });
      if (sql.includes('FROM wallets WHERE id = ?')) {
        const w = wallets.get(params[0]);
        return w ? { ...w } : null;
      }
      if (sql.includes('FROM transactions WHERE id = ?')) {
        const tx = transactions.get(params[0]);
        return tx ? { ...tx } : null;
      }
      if (sql.includes('FROM debts') && (sql.includes('WHERE d.id = ?') || sql.includes('WHERE id = ?'))) {
        const d = debts.get(params[0]);
        return d ? { ...d } : null;
      }
      if (sql.includes('FROM planned_expenses WHERE id = ?')) {
        const pe = plannedExpenses.get(params[0]);
        return pe ? { ...pe } : null;
      }
      if (sql.includes('FROM debt_payments') && sql.includes('paid_at = ?')) {
        const [debtId, walletId, amount, paidAt] = params;
        for (const p of debtPayments.values()) {
          if (p.debt_id === debtId && p.wallet_id === walletId && p.amount === amount && p.paid_at === paidAt) {
            return { id: p.id };
          }
        }
        return null;
      }
      if (sql.includes('FROM debt_payments') && sql.includes('debt_id = ? AND amount = ?')) {
        const [debtId, amount] = params;
        for (const p of debtPayments.values()) {
          if (p.debt_id === debtId && p.amount === amount) {
            return { id: p.id };
          }
        }
        return null;
      }
      return null;
    },
    runAsync: async (sql: string, params: any[] = []) => {
      executedSql.push({ sql, params });
      if (sql.includes('UPDATE wallets SET balance = ? WHERE id = ?')) {
        const [bal, id] = params;
        const w = wallets.get(id);
        if (w) w.balance = bal;
      } else if (sql.includes('UPDATE wallets SET balance = balance - ? WHERE id = ?')) {
        const [amt, id] = params;
        const w = wallets.get(id);
        if (w) w.balance -= amt;
      } else if (sql.includes('UPDATE wallets SET balance = balance + ? WHERE id = ?')) {
        const [amt, id] = params;
        const w = wallets.get(id);
        if (w) w.balance += amt;
      } else if (sql.includes('INSERT INTO transactions (id, type, amount, balance_delta, wallet_id, note, transacted_at, created_at)')) {
        const [id, type, amount, balance_delta, wallet_id, note, transacted_at, created_at] = params;
        transactions.set(id, { id, type, amount, balance_delta, wallet_id, note, transacted_at, created_at });
      } else if (sql.includes('INSERT INTO transactions')) {
        const id = params[0];
        const type = sql.includes("'transfer'") ? 'transfer' : sql.includes("'expense'") ? 'expense' : params[1];
        const amount = sql.includes("'transfer'") || sql.includes("'expense'") ? params[1] : params[2];
        const wallet_id = sql.includes("'transfer'") || sql.includes("'expense'") ? params[2] : params[3];
        transactions.set(id, {
          id,
          type,
          amount,
          wallet_id,
          transacted_at: new Date().toISOString(),
          created_at: new Date().toISOString(),
        });
      } else if (sql.includes('UPDATE transactions SET wallet_id = ? WHERE id = ?')) {
        const [walletId, id] = params;
        const tx = transactions.get(id);
        if (tx) tx.wallet_id = walletId;
      } else if (sql.includes('SET amount = ?, balance_delta = ?')) {
        const [amount, balance_delta, note, wallet_id, to_wallet_id, category_id, transacted_at, id] = params;
        const tx = transactions.get(id);
        if (tx) {
          tx.amount = amount;
          tx.balance_delta = balance_delta;
          tx.note = note;
          tx.wallet_id = wallet_id;
          tx.to_wallet_id = to_wallet_id;
          tx.category_id = category_id;
          tx.transacted_at = transacted_at;
        }
      } else if (sql.includes('DELETE FROM transactions WHERE id = ?')) {
        transactions.delete(params[0]);
      } else if (sql.includes('DELETE FROM transactions WHERE debt_id = ?')) {
        for (const [k, v] of transactions.entries()) {
          if (v.debt_id === params[0]) transactions.delete(k);
        }
      } else if (sql.includes('UPDATE debts SET remaining_amount = ?, status = ? WHERE id = ?')) {
        const [rem, status, id] = params;
        const d = debts.get(id);
        if (d) {
          d.remaining_amount = rem;
          d.status = status;
        }
      } else if (sql.includes('UPDATE debts SET wallet_id = NULL WHERE wallet_id = ?')) {
        for (const d of debts.values()) {
          if (d.wallet_id === params[0]) d.wallet_id = null;
        }
      } else if (sql.includes('DELETE FROM debts WHERE id = ?')) {
        debts.delete(params[0]);
      } else if (sql.includes('INSERT INTO debt_payments')) {
        const [id, debt_id, amount, wallet_id, paid_at, note] = params;
        if (wallet_id !== null && !wallets.has(wallet_id)) {
          throw new Error('FOREIGN KEY constraint failed');
        }
        debtPayments.set(id, { id, debt_id, amount, wallet_id, paid_at, note });
      } else if (sql.includes('DELETE FROM debt_payments WHERE id = ?')) {
        debtPayments.delete(params[0]);
      } else if (sql.includes('DELETE FROM debt_payments WHERE wallet_id = ?')) {
        for (const [k, v] of debtPayments.entries()) {
          if (v.wallet_id === params[0]) debtPayments.delete(k);
        }
      } else if (sql.includes('DELETE FROM wallets WHERE id = ?')) {
        const wId = params[0];
        // Enforce FK check matching SQLite behavior
        for (const p of debtPayments.values()) {
          if (p.wallet_id === wId) {
            throw new Error('FOREIGN KEY constraint failed');
          }
        }
        wallets.delete(wId);
      } else if (sql.includes("DELETE FROM planned_expenses WHERE parent_tx_id = ? AND status = 'pending'")) {
        for (const [k, v] of plannedExpenses.entries()) {
          if (v.parent_tx_id === params[0] && v.status === 'pending') plannedExpenses.delete(k);
        }
      } else if (sql.includes('UPDATE planned_expenses SET parent_tx_id = NULL WHERE parent_tx_id = ?')) {
        for (const v of plannedExpenses.values()) {
          if (v.parent_tx_id === params[0]) v.parent_tx_id = null;
        }
      } else if (sql.includes('UPDATE planned_expenses') && sql.includes('SET to_wallet_id = ?')) {
        const [toWalletId, parentTxId] = params;
        for (const v of plannedExpenses.values()) {
          if (v.parent_tx_id === parentTxId && v.status === 'pending') {
            v.to_wallet_id = toWalletId;
          }
        }
      } else if (sql.includes('UPDATE planned_expenses') && sql.includes('SET amount = ?')) {
        const [newAmt, parentTxId] = params;
        for (const v of plannedExpenses.values()) {
          if (
            v.parent_tx_id === parentTxId &&
            v.status === 'pending' &&
            (!v.installment_total || v.installment_total <= 1)
          ) {
            v.amount = newAmt;
          }
        }
      } else if (sql.includes("SET status = 'executed'") && sql.includes("WHERE to_wallet_id = ?")) {
        const [srcWalletId, toWalletId] = params;
        for (const v of plannedExpenses.values()) {
          if (
            v.to_wallet_id === toWalletId &&
            v.planned_type === 'credit_payment' &&
            v.status === 'pending'
          ) {
            v.status = 'executed';
            v.actual_amount = v.amount;
            v.wallet_id = v.wallet_id || srcWalletId;
          }
        }
      } else if (sql.includes("SET status = 'executed'")) {
        const [actualAmount, walletId, id] = params;
        const pe = plannedExpenses.get(id);
        if (pe) {
          pe.status = 'executed';
          pe.actual_amount = actualAmount;
          pe.wallet_id = walletId;
        }
      }
      return { changes: 1, lastInsertRowId: 1 };
    },
    getAllAsync: async (sql: string, params: any[] = []) => {
      executedSql.push({ sql, params });
      if (sql.includes('FROM debts') && sql.includes('LOWER(TRIM(person_name)) = ?')) {
        const cleanName = params[0];
        return Array.from(debts.values())
          .filter(
            d =>
              d.status !== 'settled' &&
              d.remaining_amount > 0 &&
              d.person_name.trim().toLowerCase() === cleanName
          )
          .sort((a, b) => a.created_at.localeCompare(b.created_at))
          .map(d => ({ ...d }));
      }
      return [];
    },
  };

  return mockDb;
}

const baseWalletA: Wallet = {
  id: 'w_cash',
  name: 'Tiền mặt',
  type: 'cash',
  balance: 1000000,
  credit_limit: 0,
  currency: 'VND',
  color: '#10B981',
  icon: 'cash-outline',
  is_excluded: 0,
  created_at: '2026-11-01T00:00:00.000Z',
};

const baseWalletB: Wallet = {
  id: 'w_bank',
  name: 'Ngân hàng',
  type: 'bank',
  balance: 500000,
  credit_limit: 0,
  currency: 'VND',
  color: '#3B82F6',
  icon: 'business-outline',
  is_excluded: 0,
  created_at: '2026-11-01T00:00:00.000Z',
};

describe('Balance Adjustment (balance_delta) fixes', () => {
  it('stores positive balance_delta and reverts wallet balance on delete', async () => {
    const db = createStatefulMockDb({ wallets: [baseWalletA] });

    await adjustWalletBalance(db, 'w_cash', 1250000, 'Kiểm kê tiền mặt', false);
    expect(db.wallets.get('w_cash')?.balance).toBe(1250000);

    const adjTx = Array.from(db.transactions.values())[0] as Transaction;
    expect(adjTx.type).toBe('adjustment');
    expect(adjTx.amount).toBe(250000);
    expect(adjTx.balance_delta).toBe(250000);

    await deleteTransaction(db, adjTx.id);
    expect(db.wallets.get('w_cash')?.balance).toBe(1000000);
    expect(db.transactions.size).toBe(0);
  });

  it('stores negative balance_delta and restores wallet balance on delete', async () => {
    const db = createStatefulMockDb({ wallets: [baseWalletA] });

    await adjustWalletBalance(db, 'w_cash', 700000, 'Hao hụt', false);
    expect(db.wallets.get('w_cash')?.balance).toBe(700000);

    const adjTx = Array.from(db.transactions.values())[0] as Transaction;
    expect(adjTx.type).toBe('adjustment');
    expect(adjTx.amount).toBe(300000);
    expect(adjTx.balance_delta).toBe(-300000);

    await deleteTransaction(db, adjTx.id);
    expect(db.wallets.get('w_cash')?.balance).toBe(1000000);
  });

  it('does not guess direction when deleting legacy adjustment with null balance_delta', async () => {
    const legacyTx: Transaction = {
      id: 'adj_legacy',
      type: 'adjustment',
      amount: 150000,
      balance_delta: null,
      wallet_id: 'w_cash',
      transacted_at: '2026-11-01T00:00:00.000Z',
      created_at: '2026-11-01T00:00:00.000Z',
    };
    const db = createStatefulMockDb({ wallets: [baseWalletA], transactions: [legacyTx] });

    await deleteTransaction(db, 'adj_legacy');
    expect(db.wallets.get('w_cash')?.balance).toBe(1000000);
    expect(db.transactions.size).toBe(0);
  });

  it('moves signed adjustment delta when changing wallet and updating amount', async () => {
    const db = createStatefulMockDb({ wallets: [baseWalletA, baseWalletB] });
    await adjustWalletBalance(db, 'w_cash', 800000, 'Giảm 200k', false);
    const adjTx = Array.from(db.transactions.values())[0] as Transaction;

    await updateTransactionWallet(db, adjTx.id, 'w_bank');
    expect(db.wallets.get('w_cash')?.balance).toBe(1000000);
    expect(db.wallets.get('w_bank')?.balance).toBe(300000);

    await updateTransactionDetails(db, adjTx.id, { amount: 100000 });
    expect(db.wallets.get('w_bank')?.balance).toBe(400000);
    expect(db.transactions.get(adjTx.id)?.balance_delta).toBe(-100000);
  });
});

describe('Debt & Credit Transaction deletion integrity', () => {
  it('restores debt remaining_amount, status, and removes debt_payment on deleting debt_collect', async () => {
    const paidAt = '2026-11-10T10:00:00.000Z';
    const debt: Debt = {
      id: 'debt_1',
      type: 'lend',
      person_name: 'Nam',
      initial_amount: 500000,
      remaining_amount: 0,
      wallet_id: 'w_cash',
      status: 'settled',
      created_at: '2026-11-01T00:00:00.000Z',
    };
    const dp: DebtPayment = {
      id: 'dp_1',
      debt_id: 'debt_1',
      amount: 500000,
      wallet_id: 'w_cash',
      paid_at: paidAt,
    };
    const tx: Transaction = {
      id: 'tx_collect',
      type: 'debt_collect',
      amount: 500000,
      wallet_id: 'w_cash',
      debt_id: 'debt_1',
      transacted_at: paidAt,
      created_at: paidAt,
    };

    const db = createStatefulMockDb({
      wallets: [baseWalletA],
      debts: [debt],
      debt_payments: [dp],
      transactions: [tx],
    });

    await deleteTransaction(db, 'tx_collect');
    expect(db.wallets.get('w_cash')?.balance).toBe(500000);
    expect(db.debts.get('debt_1')?.remaining_amount).toBe(500000);
    expect(db.debts.get('debt_1')?.status).toBe('active');
    expect(db.debtPayments.size).toBe(0);
  });

  it('deletes unpaid debt when deleting debt_lend transaction, and blocks if payments exist', async () => {
    const unpaidDebt: Debt = {
      id: 'debt_unpaid',
      type: 'lend',
      person_name: 'Lan',
      initial_amount: 300000,
      remaining_amount: 300000,
      wallet_id: 'w_cash',
      status: 'active',
      created_at: '2026-11-01T00:00:00.000Z',
    };
    const txUnpaid: Transaction = {
      id: 'tx_lend_1',
      type: 'debt_lend',
      amount: 300000,
      wallet_id: 'w_cash',
      debt_id: 'debt_unpaid',
      transacted_at: '2026-11-01T00:00:00.000Z',
      created_at: '2026-11-01T00:00:00.000Z',
    };

    const db1 = createStatefulMockDb({
      wallets: [baseWalletA],
      debts: [unpaidDebt],
      transactions: [txUnpaid],
    });

    await deleteTransaction(db1, 'tx_lend_1');
    expect(db1.wallets.get('w_cash')?.balance).toBe(1300000);
    expect(db1.debts.size).toBe(0);

    const partialDebt: Debt = {
      ...unpaidDebt,
      id: 'debt_partial',
      remaining_amount: 100000,
      status: 'partially_paid',
    };
    const txPartial: Transaction = { ...txUnpaid, id: 'tx_lend_2', debt_id: 'debt_partial' };
    const db2 = createStatefulMockDb({
      wallets: [baseWalletA],
      debts: [partialDebt],
      transactions: [txPartial],
    });

    await expect(deleteTransaction(db2, 'tx_lend_2')).rejects.toThrow(
      'Khoản nợ này đã có lịch sử thu/trả nợ'
    );
  });

  it('deletes pending credit planned_expenses when parent expense transaction is deleted', async () => {
    const tx: Transaction = {
      id: 'tx_credit_1',
      type: 'expense',
      amount: 900000,
      wallet_id: 'w_cash',
      transacted_at: '2026-11-01T00:00:00.000Z',
      created_at: '2026-11-01T00:00:00.000Z',
    };
    const planPending: PlannedExpense = {
      id: 'pe_1',
      title: 'Trả góp kỳ 2',
      amount: 300000,
      target_date: '2026-12-15',
      parent_tx_id: 'tx_credit_1',
      status: 'pending',
      created_at: '2026-11-01T00:00:00.000Z',
    };
    const planExecuted: PlannedExpense = {
      id: 'pe_2',
      title: 'Trả góp kỳ 1',
      amount: 300000,
      target_date: '2026-11-15',
      parent_tx_id: 'tx_credit_1',
      status: 'executed',
      created_at: '2026-11-01T00:00:00.000Z',
    };

    const db = createStatefulMockDb({
      wallets: [baseWalletA],
      transactions: [tx],
      planned_expenses: [planPending, planExecuted],
    });

    await deleteTransaction(db, 'tx_credit_1');
    expect(db.plannedExpenses.has('pe_1')).toBe(false);
    expect(db.plannedExpenses.get('pe_2')?.parent_tx_id).toBeNull();
  });

  it('deleteDebt with refundToWallet refunds wallet, removes linked debt txs, and inserts no income/expense', async () => {
    const debt: Debt = {
      id: 'debt_ref',
      type: 'lend',
      person_name: 'Minh',
      initial_amount: 400000,
      remaining_amount: 400000,
      wallet_id: 'w_cash',
      status: 'active',
      created_at: '2026-11-01T00:00:00.000Z',
    };
    const txLend: Transaction = {
      id: 'tx_lend_ref',
      type: 'debt_lend',
      amount: 400000,
      wallet_id: 'w_cash',
      debt_id: 'debt_ref',
      transacted_at: '2026-11-01T00:00:00.000Z',
      created_at: '2026-11-01T00:00:00.000Z',
    };

    const db = createStatefulMockDb({
      wallets: [baseWalletA],
      debts: [debt],
      transactions: [txLend],
    });

    await deleteDebt(db, 'debt_ref', true);
    expect(db.wallets.get('w_cash')?.balance).toBe(1400000);
    expect(db.debts.size).toBe(0);
    expect(db.transactions.size).toBe(0);
  });
});

describe('deleteWallet & executePlannedExpensesBatch & backup restore fixes', () => {
  it('deleteWallet cleans up debt_payments and nullifies debts.wallet_id without FK crash', async () => {
    const debt: Debt = {
      id: 'debt_fk',
      type: 'lend',
      person_name: 'An',
      initial_amount: 200000,
      remaining_amount: 100000,
      wallet_id: 'w_cash',
      status: 'partially_paid',
      created_at: '2026-11-01T00:00:00.000Z',
    };
    const dp: DebtPayment = {
      id: 'dp_fk',
      debt_id: 'debt_fk',
      amount: 100000,
      wallet_id: 'w_cash',
      paid_at: '2026-11-05T00:00:00.000Z',
    };

    const db = createStatefulMockDb({
      wallets: [baseWalletA],
      debts: [debt],
      debt_payments: [dp],
    });

    await deleteWallet(db, 'w_cash');
    expect(db.wallets.size).toBe(0);
    expect(db.debtPayments.size).toBe(0);
    expect(db.debts.get('debt_fk')?.wallet_id).toBeNull();
  });

  it('executePlannedExpensesBatch runs inside a single SQLite transaction without nesting crash', async () => {
    const p1: PlannedExpense = {
      id: 'pe_batch_1',
      title: 'Tiền điện',
      amount: 200000,
      target_date: '2026-11-25',
      wallet_id: 'w_cash',
      status: 'pending',
      created_at: '2026-11-01T00:00:00.000Z',
    };
    const p2: PlannedExpense = {
      id: 'pe_batch_2',
      title: 'Tiền nước',
      amount: 100000,
      target_date: '2026-11-26',
      wallet_id: 'w_cash',
      status: 'pending',
      created_at: '2026-11-01T00:00:00.000Z',
    };

    const db = createStatefulMockDb({
      wallets: [baseWalletA],
      planned_expenses: [p1, p2],
    });

    await executePlannedExpensesBatch(db, [
      { id: 'pe_batch_1', walletId: 'w_cash', actualAmount: 200000 },
      { id: 'pe_batch_2', walletId: 'w_cash', actualAmount: 100000 },
    ]);

    expect(db.wallets.get('w_cash')?.balance).toBe(700000);
    expect(db.plannedExpenses.get('pe_batch_1')?.status).toBe('executed');
    expect(db.plannedExpenses.get('pe_batch_2')?.status).toBe('executed');
  });

  it('importAllData restores debts.items and transactions.balance_delta', async () => {
    const db = createStatefulMockDb();
    await importAllData(db, {
      data: {
        wallets: [baseWalletA],
        debts: [
          {
            id: 'd_restore',
            type: 'lend',
            person_name: 'Bình',
            initial_amount: 150000,
            remaining_amount: 150000,
            status: 'active',
            items: JSON.stringify([{ name: 'Bún bò', quantity: 2, price: 75000 }]),
            created_at: '2026-11-01T00:00:00.000Z',
          },
        ],
        transactions: [
          {
            id: 'adj_restore',
            type: 'adjustment',
            amount: 50000,
            balance_delta: -50000,
            wallet_id: 'w_cash',
            transacted_at: '2026-11-01T00:00:00.000Z',
            created_at: '2026-11-01T00:00:00.000Z',
          },
        ],
      },
    });

    const debtInsert = db.executedSql.find((q: any) => q.sql.includes('INSERT OR REPLACE INTO debts'));
    expect(debtInsert?.sql).toContain('items');
    expect(debtInsert?.params).toContain(JSON.stringify([{ name: 'Bún bò', quantity: 2, price: 75000 }]));

    const txInsert = db.executedSql.find((q: any) => q.sql.includes('INSERT OR REPLACE INTO transactions'));
    expect(txInsert?.sql).toContain('balance_delta');
    expect(txInsert?.params).toContain(-50000);
  });

  it('auto-settles pending credit_payment plans when transferring full payoff to credit wallet', async () => {
    const creditWallet: Wallet = {
      ...baseWalletB,
      id: 'w_credit',
      name: 'Visa',
      type: 'credit',
      balance: -1000000,
      credit_limit: 10000000,
    };
    const pendingPlan: PlannedExpense = {
      id: 'pe_credit_1',
      title: 'Mua đồ',
      amount: 1000000,
      target_date: '2026-12-20',
      wallet_id: null,
      to_wallet_id: 'w_credit',
      planned_type: 'credit_payment',
      status: 'pending',
      created_at: '2026-12-01T00:00:00.000Z',
    };
    const db = createStatefulMockDb({
      wallets: [baseWalletA, creditWallet],
      planned_expenses: [pendingPlan],
    });

    await createTransaction(db, {
      id: 'tx_payoff',
      type: 'transfer',
      amount: 1000000,
      wallet_id: 'w_cash',
      to_wallet_id: 'w_credit',
      transacted_at: '2026-12-14T10:00:00.000Z',
      note: 'Thanh toán thẻ Visa',
    });

    expect(db.wallets.get('w_credit')?.balance).toBe(0);
    expect(db.wallets.get('w_cash')?.balance).toBe(0);
    expect(db.plannedExpenses.get('pe_credit_1')?.status).toBe('executed');
    expect(db.plannedExpenses.get('pe_credit_1')?.actual_amount).toBe(1000000);
    expect(db.plannedExpenses.get('pe_credit_1')?.wallet_id).toBe('w_cash');
  });

  it('syncs pending single-term planned_expense amount and to_wallet_id when updating parent expense', async () => {
    const creditWallet1: Wallet = {
      ...baseWalletB,
      id: 'w_credit_1',
      name: 'Visa 1',
      type: 'credit',
      balance: -500000,
      credit_limit: 10000000,
    };
    const creditWallet2: Wallet = {
      ...baseWalletB,
      id: 'w_credit_2',
      name: 'Visa 2',
      type: 'credit',
      balance: 0,
      credit_limit: 10000000,
    };
    const tx: Transaction = {
      id: 'tx_credit_parent',
      type: 'expense',
      amount: 500000,
      wallet_id: 'w_credit_1',
      transacted_at: '2026-12-10T00:00:00.000Z',
      created_at: '2026-12-10T00:00:00.000Z',
    };
    const pendingPlan: PlannedExpense = {
      id: 'pe_single',
      title: 'Mua hàng',
      amount: 500000,
      target_date: '2026-12-25',
      to_wallet_id: 'w_credit_1',
      planned_type: 'credit_payment',
      parent_tx_id: 'tx_credit_parent',
      status: 'pending',
      created_at: '2026-12-10T00:00:00.000Z',
    };
    const db = createStatefulMockDb({
      wallets: [creditWallet1, creditWallet2],
      transactions: [tx],
      planned_expenses: [pendingPlan],
    });

    await updateTransactionDetails(db, 'tx_credit_parent', {
      amount: 750000,
      wallet_id: 'w_credit_2',
    });

    expect(db.wallets.get('w_credit_1')?.balance).toBe(0);
    expect(db.wallets.get('w_credit_2')?.balance).toBe(-750000);
    expect(db.plannedExpenses.get('pe_single')?.amount).toBe(750000);
    expect(db.plannedExpenses.get('pe_single')?.to_wallet_id).toBe('w_credit_2');
  });

  it('offsetDebtsForPerson offsets lend & borrow debts without FK crash (wallet_id = null)', async () => {
    const lendDebt: Debt = {
      id: 'd_lend_1',
      type: 'lend',
      person_name: 'Trinh',
      initial_amount: 50000,
      remaining_amount: 50000,
      wallet_id: 'w_cash',
      status: 'active',
      created_at: '2026-12-01T00:00:00.000Z',
    };
    const borrowDebt: Debt = {
      id: 'd_borrow_1',
      type: 'borrow',
      person_name: 'Trinh',
      initial_amount: 7000,
      remaining_amount: 7000,
      wallet_id: 'w_cash',
      status: 'active',
      created_at: '2026-12-16T00:00:00.000Z',
    };
    const db = createStatefulMockDb({
      wallets: [baseWalletA],
      debts: [lendDebt, borrowDebt],
    });

    const result = await offsetDebtsForPerson(db, 'Trinh');

    expect(result.offsetAmount).toBe(7000);
    expect(result.settledCount).toBe(1);
    expect(db.debts.get('d_lend_1')?.remaining_amount).toBe(43000);
    expect(db.debts.get('d_lend_1')?.status).toBe('partially_paid');
    expect(db.debts.get('d_borrow_1')?.remaining_amount).toBe(0);
    expect(db.debts.get('d_borrow_1')?.status).toBe('settled');
    expect(db.debtPayments.size).toBe(2);
    for (const dp of db.debtPayments.values()) {
      expect(dp.wallet_id).toBeNull();
    }
  });
});
