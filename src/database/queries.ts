import * as SQLite from 'expo-sqlite';
import dayjs from 'dayjs';
import { normalizeToIsoString } from '../utils/dateUtils';
import { generateId } from '../utils/idGenerator';
import {
  Wallet,
  Transaction,
  Debt,
  DebtPayment,
  Category,
  FinancialSummary,
  CategorySpending,
  PlannedExpense,
  PlannedExpenseStatus,
  CategoryComparisonItem,
  PeriodComparisonResult,
  ContactPerson,
  PayeeMapping,
} from '../types';

// ==================== WALLET QUERIES ====================

export async function getWallets(db: SQLite.SQLiteDatabase): Promise<Wallet[]> {
  return await db.getAllAsync<Wallet>(
    'SELECT * FROM wallets ORDER BY created_at ASC'
  );
}

export async function getWalletById(
  db: SQLite.SQLiteDatabase,
  id: string
): Promise<Wallet | null> {
  return await db.getFirstAsync<Wallet>(
    'SELECT * FROM wallets WHERE id = ?',
    [id]
  );
}

export async function createWallet(
  db: SQLite.SQLiteDatabase,
  wallet: Omit<Wallet, 'created_at'>
): Promise<void> {
  const now = new Date().toISOString();
  await db.runAsync(
    `INSERT INTO wallets (id, name, type, balance, credit_limit, currency, color, icon, is_excluded, statement_day, due_day, bank_bin, bank_account, qr_image_uri, note, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      wallet.id,
      wallet.name,
      wallet.type,
      wallet.balance,
      wallet.credit_limit || 0,
      wallet.currency || 'VND',
      wallet.color,
      wallet.icon,
      wallet.is_excluded ? 1 : 0,
      wallet.statement_day ?? null,
      wallet.due_day ?? null,
      wallet.bank_bin ?? null,
      wallet.bank_account ?? null,
      wallet.qr_image_uri ?? null,
      wallet.note || '',
      now,
    ]
  );
}

export async function updateWallet(
  db: SQLite.SQLiteDatabase,
  wallet: Partial<Wallet> & { id: string }
): Promise<void> {
  await db.runAsync(
    `UPDATE wallets 
     SET name = COALESCE(?, name),
         type = COALESCE(?, type),
         credit_limit = COALESCE(?, credit_limit),
         color = COALESCE(?, color),
         icon = COALESCE(?, icon),
         is_excluded = COALESCE(?, is_excluded),
         statement_day = CASE WHEN ? = 1 THEN ? ELSE statement_day END,
         due_day = CASE WHEN ? = 1 THEN ? ELSE due_day END,
         bank_bin = CASE WHEN ? = 1 THEN ? ELSE bank_bin END,
         bank_account = CASE WHEN ? = 1 THEN ? ELSE bank_account END,
         qr_image_uri = CASE WHEN ? = 1 THEN ? ELSE qr_image_uri END,
         note = COALESCE(?, note)
     WHERE id = ?`,
    [
      wallet.name ?? null,
      wallet.type ?? null,
      wallet.credit_limit ?? null,
      wallet.color ?? null,
      wallet.icon ?? null,
      wallet.is_excluded !== undefined ? (wallet.is_excluded ? 1 : 0) : null,
      wallet.statement_day !== undefined ? 1 : 0,
      wallet.statement_day !== undefined ? wallet.statement_day : null,
      wallet.due_day !== undefined ? 1 : 0,
      wallet.due_day !== undefined ? wallet.due_day : null,
      wallet.bank_bin !== undefined ? 1 : 0,
      wallet.bank_bin !== undefined ? wallet.bank_bin : null,
      wallet.bank_account !== undefined ? 1 : 0,
      wallet.bank_account !== undefined ? wallet.bank_account : null,
      wallet.qr_image_uri !== undefined ? 1 : 0,
      wallet.qr_image_uri !== undefined ? wallet.qr_image_uri : null,
      wallet.note ?? null,
      wallet.id,
    ]
  );
}

export async function adjustWalletBalance(
  db: SQLite.SQLiteDatabase,
  walletId: string,
  newBalance: number,
  note?: string,
  includeInReports: boolean = false
): Promise<void> {
  await db.withTransactionAsync(async () => {
    const wallet = await getWalletById(db, walletId);
    if (!wallet) return;

    const roundedNewBalance = Math.round(newBalance);
    const diff = roundedNewBalance - Math.round(wallet.balance);
    if (diff === 0) return;

    await db.runAsync(
      'UPDATE wallets SET balance = ? WHERE id = ?',
      [roundedNewBalance, walletId]
    );

    const txId = generateId('adj');
    const now = new Date().toISOString();
    const isIncome = diff > 0;
    const txType = includeInReports ? (isIncome ? 'income' : 'expense') : 'adjustment';
    const balanceDelta = txType === 'adjustment' ? diff : null;

    await db.runAsync(
      `INSERT INTO transactions (id, type, amount, balance_delta, wallet_id, note, transacted_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        txId,
        txType,
        Math.abs(diff),
        balanceDelta,
        walletId,
        note ? `Cân đối số dư: ${note}` : 'Cân đối số dư ví',
        now,
        now,
      ]
    );
  });
}

export async function deleteWallet(
  db: SQLite.SQLiteDatabase,
  id: string
): Promise<void> {
  await db.withTransactionAsync(async () => {
    // 1. Xóa các bản ghi debt_payments tham chiếu ví này để tránh lỗi FOREIGN KEY constraint failed
    await db.runAsync('DELETE FROM debt_payments WHERE wallet_id = ?', [id]);
    // 2. Gỡ liên kết wallet_id trên bảng debts và payee_mappings để tránh tham chiếu mồ côi
    await db.runAsync('UPDATE debts SET wallet_id = NULL WHERE wallet_id = ?', [id]);
    await db.runAsync('UPDATE payee_mappings SET suggested_wallet_id = NULL WHERE suggested_wallet_id = ?', [id]);
    // 3. Xóa ví
    await db.runAsync('DELETE FROM wallets WHERE id = ?', [id]);
  });
}

// ==================== TRANSACTION QUERIES ====================

export interface GetTransactionsOptions {
  walletId?: string | null;
  type?: string;
  categoryId?: string | null;
  searchQuery?: string;
  startDate?: string | null;
  endDate?: string | null;
  limit?: number;
  offset?: number;
}

function buildTransactionFilterSql(options?: GetTransactionsOptions): {
  whereClause: string;
  params: any[];
} {
  let whereClause = '';
  const params: any[] = [];

  if (options?.walletId) {
    whereClause += ' AND (t.wallet_id = ? OR t.to_wallet_id = ?)';
    params.push(options.walletId, options.walletId);
  }

  if (options?.categoryId) {
    whereClause += ' AND t.category_id = ?';
    params.push(options.categoryId);
  }

  if (options?.startDate) {
    whereClause += ' AND t.transacted_at >= ?';
    params.push(options.startDate);
  }

  if (options?.endDate) {
    whereClause += ' AND t.transacted_at <= ?';
    params.push(options.endDate);
  }

  if (options?.type && options.type !== 'all') {
    if (options.type === 'expense') {
      whereClause += " AND (t.type = 'expense' OR t.type = 'debt_lend' OR t.type = 'debt_repay')";
    } else if (options.type === 'income') {
      whereClause += " AND (t.type = 'income' OR t.type = 'debt_borrow' OR t.type = 'debt_collect')";
    } else if (options.type === 'transfer') {
      whereClause += " AND t.type = 'transfer'";
    } else if (options.type === 'debt') {
      whereClause += " AND t.type LIKE 'debt_%'";
    } else {
      whereClause += ' AND t.type = ?';
      params.push(options.type);
    }
  }

  if (options?.searchQuery?.trim()) {
    const rawQ = options.searchQuery.trim();
    const qLower = `%${rawQ.toLowerCase()}%`;

    // Chuẩn hóa tìm kiếm theo ngày tháng năm
    const dateParts = rawQ.split(/[\/\-\.]/);
    let datePattern: string | null = null;
    if (dateParts.length === 3 && dateParts[0].length <= 2 && dateParts[1].length <= 2 && dateParts[2].length === 4) {
      // DD/MM/YYYY -> YYYY-MM-DD
      datePattern = `%${dateParts[2]}-${dateParts[1].padStart(2, '0')}-${dateParts[0].padStart(2, '0')}%`;
    } else if (dateParts.length === 2) {
      if (dateParts[0].length <= 2 && dateParts[1].length === 4) {
        // MM/YYYY -> YYYY-MM
        datePattern = `%${dateParts[1]}-${dateParts[0].padStart(2, '0')}%`;
      } else if (dateParts[0].length <= 2 && dateParts[1].length <= 2) {
        // DD/MM -> -MM-DD
        datePattern = `%-${dateParts[1].padStart(2, '0')}-${dateParts[0].padStart(2, '0')}%`;
      }
    }

    if (datePattern) {
      whereClause += ` AND (
        LOWER(COALESCE(t.note, '')) LIKE ? OR 
        LOWER(COALESCE(c.name, '')) LIKE ? OR 
        LOWER(COALESCE(w.name, '')) LIKE ? OR 
        LOWER(COALESCE(tw.name, '')) LIKE ? OR 
        LOWER(COALESCE(d.person_name, '')) LIKE ? OR 
        CAST(t.amount AS TEXT) LIKE ? OR
        t.transacted_at LIKE ? OR
        t.transacted_at LIKE ?
      )`;
      params.push(qLower, qLower, qLower, qLower, qLower, qLower, qLower, datePattern);
    } else {
      whereClause += ` AND (
        LOWER(COALESCE(t.note, '')) LIKE ? OR 
        LOWER(COALESCE(c.name, '')) LIKE ? OR 
        LOWER(COALESCE(w.name, '')) LIKE ? OR 
        LOWER(COALESCE(tw.name, '')) LIKE ? OR 
        LOWER(COALESCE(d.person_name, '')) LIKE ? OR 
        CAST(t.amount AS TEXT) LIKE ? OR
        t.transacted_at LIKE ?
      )`;
      params.push(qLower, qLower, qLower, qLower, qLower, qLower, qLower);
    }
  }

  return { whereClause, params };
}

export async function getTransactions(
  db: SQLite.SQLiteDatabase,
  options?: GetTransactionsOptions
): Promise<Transaction[]> {
  const { whereClause, params } = buildTransactionFilterSql(options);

  let query = `
    SELECT 
      t.*,
      w.name as wallet_name,
      tw.name as to_wallet_name,
      c.name as category_name,
      c.icon as category_icon,
      c.color as category_color,
      d.person_name as person_name
    FROM transactions t
    LEFT JOIN wallets w ON t.wallet_id = w.id
    LEFT JOIN wallets tw ON t.to_wallet_id = tw.id
    LEFT JOIN categories c ON t.category_id = c.id
    LEFT JOIN debts d ON t.debt_id = d.id
    WHERE 1=1 ${whereClause}
    ORDER BY t.transacted_at DESC
  `;

  if (options?.limit) {
    query += ' LIMIT ?';
    params.push(options.limit);
    if (options?.offset) {
      query += ' OFFSET ?';
      params.push(options.offset);
    }
  }

  return await db.getAllAsync<Transaction>(query, params);
}

export async function getTransactionById(
  db: SQLite.SQLiteDatabase,
  id: string
): Promise<Transaction | null> {
  const query = `
    SELECT 
      t.*,
      w.name as wallet_name,
      tw.name as to_wallet_name,
      c.name as category_name,
      c.icon as category_icon,
      c.color as category_color,
      d.person_name as person_name
    FROM transactions t
    LEFT JOIN wallets w ON t.wallet_id = w.id
    LEFT JOIN wallets tw ON t.to_wallet_id = tw.id
    LEFT JOIN categories c ON t.category_id = c.id
    LEFT JOIN debts d ON t.debt_id = d.id
    WHERE t.id = ?
    LIMIT 1
  `;
  return await db.getFirstAsync<Transaction>(query, [id]);
}

export async function countTransactions(
  db: SQLite.SQLiteDatabase,
  options?: GetTransactionsOptions
): Promise<number> {
  const { whereClause, params } = buildTransactionFilterSql(options);

  const query = `
    SELECT COUNT(*) as count
    FROM transactions t
    LEFT JOIN wallets w ON t.wallet_id = w.id
    LEFT JOIN wallets tw ON t.to_wallet_id = tw.id
    LEFT JOIN categories c ON t.category_id = c.id
    LEFT JOIN debts d ON t.debt_id = d.id
    WHERE 1=1 ${whereClause}
  `;

  const res = await db.getFirstAsync<{ count: number }>(query, params);
  return res?.count || 0;
}

export async function createTransaction(
  db: SQLite.SQLiteDatabase,
  tx: {
    id: string;
    type: 'expense' | 'income' | 'transfer';
    amount: number;
    wallet_id: string;
    to_wallet_id?: string | null;
    category_id?: string | null;
    note?: string;
    transacted_at: string;
    image_uris?: string[] | string | null;
    items?: string | null;
  }
): Promise<void> {
  await db.withTransactionAsync(async () => {
    const now = new Date().toISOString();
    const cleanAmount = Math.round(tx.amount);
    if (isNaN(cleanAmount) || cleanAmount <= 0) {
      throw new Error('Số tiền giao dịch phải lớn hơn 0');
    }

    if (tx.type === 'expense') {
      await db.runAsync(
        'UPDATE wallets SET balance = balance - ? WHERE id = ?',
        [cleanAmount, tx.wallet_id]
      );
    } else if (tx.type === 'income') {
      await db.runAsync(
        'UPDATE wallets SET balance = balance + ? WHERE id = ?',
        [cleanAmount, tx.wallet_id]
      );
    } else if (tx.type === 'transfer') {
      if (!tx.to_wallet_id) {
        throw new Error('Giao dịch chuyển tiền yêu cầu chọn ví nhận');
      }
      if (tx.wallet_id === tx.to_wallet_id) {
        throw new Error('Ví gửi và ví nhận không được trùng nhau');
      }
      const toWallet = await getWalletById(db, tx.to_wallet_id);
      if (!toWallet) {
        throw new Error('Ví nhận không tồn tại');
      }

      // Trừ ví nguồn, cộng ví đích
      await db.runAsync(
        'UPDATE wallets SET balance = balance - ? WHERE id = ?',
        [cleanAmount, tx.wallet_id]
      );
      await db.runAsync(
        'UPDATE wallets SET balance = balance + ? WHERE id = ?',
        [cleanAmount, tx.to_wallet_id]
      );

      // Nếu chuyển tiền trả hết dư nợ thẻ tín dụng (balance mới >= 0), tự động tất toán các kỳ dự chi đang chờ của thẻ đó
      if (toWallet.type === 'credit' && Math.round(toWallet.balance) + cleanAmount >= 0) {
        await db.runAsync(
          `UPDATE planned_expenses
           SET status = 'executed',
               actual_amount = amount,
               wallet_id = COALESCE(wallet_id, ?)
           WHERE to_wallet_id = ? AND planned_type = 'credit_payment' AND status = 'pending'`,
          [tx.wallet_id, tx.to_wallet_id]
        );
      }
    }

    let serializedUris: string | null = null;
    if (Array.isArray(tx.image_uris)) {
      serializedUris = tx.image_uris.length > 0 ? JSON.stringify(tx.image_uris) : null;
    } else if (typeof tx.image_uris === 'string' && tx.image_uris.trim()) {
      serializedUris = tx.image_uris.trim();
    }

    await db.runAsync(
      `INSERT INTO transactions (id, type, amount, wallet_id, to_wallet_id, category_id, note, transacted_at, created_at, image_uris, items)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        tx.id,
        tx.type,
        cleanAmount,
        tx.wallet_id,
        tx.to_wallet_id || null,
        tx.category_id || null,
        tx.note || '',
        normalizeToIsoString(tx.transacted_at),
        now,
        serializedUris,
        tx.items || null,
      ]
    );
  });
}

export async function updateTransactionImages(
  db: SQLite.SQLiteDatabase,
  transactionId: string,
  imageUris: string[]
): Promise<void> {
  const serialized = imageUris && imageUris.length > 0 ? JSON.stringify(imageUris) : null;
  await db.runAsync(
    'UPDATE transactions SET image_uris = ? WHERE id = ?',
    [serialized, transactionId]
  );
}

export async function updateTransactionItems(
  db: SQLite.SQLiteDatabase,
  transactionId: string,
  items: string | null
): Promise<void> {
  await db.runAsync(
    'UPDATE transactions SET items = ? WHERE id = ?',
    [items, transactionId]
  );
}

export async function deleteTransaction(
  db: SQLite.SQLiteDatabase,
  id: string
): Promise<void> {
  await db.withTransactionAsync(async () => {
    const tx = await db.getFirstAsync<Transaction>(
      'SELECT * FROM transactions WHERE id = ?',
      [id]
    );
    if (!tx) return;

    const cleanAmount = Math.round(tx.amount);

    // Nếu là giao dịch gốc tạo khoản nợ (debt_lend / debt_borrow) và còn liên kết khoản nợ
    if ((tx.type === 'debt_lend' || tx.type === 'debt_borrow') && tx.debt_id) {
      const linkedDebt = await getDebtById(db, tx.debt_id);
      if (linkedDebt) {
        const paidSoFar = Math.round(linkedDebt.initial_amount) - Math.round(linkedDebt.remaining_amount);
        if (paidSoFar > 0) {
          throw new Error(
            'Khoản nợ này đã có lịch sử thu/trả nợ. Vui lòng xóa giao dịch thu/trả nợ trước hoặc xóa khoản nợ trong mục Sổ Nợ.'
          );
        }
      }
    }

    // Hoàn tác số dư
    if (tx.type === 'expense' || tx.type === 'debt_lend' || tx.type === 'debt_repay') {
      await db.runAsync(
        'UPDATE wallets SET balance = balance + ? WHERE id = ?',
        [cleanAmount, tx.wallet_id]
      );
    } else if (tx.type === 'income' || tx.type === 'debt_borrow' || tx.type === 'debt_collect') {
      await db.runAsync(
        'UPDATE wallets SET balance = balance - ? WHERE id = ?',
        [cleanAmount, tx.wallet_id]
      );
    } else if (tx.type === 'transfer' && tx.to_wallet_id) {
      await db.runAsync(
        'UPDATE wallets SET balance = balance + ? WHERE id = ?',
        [cleanAmount, tx.wallet_id]
      );
      await db.runAsync(
        'UPDATE wallets SET balance = balance - ? WHERE id = ?',
        [cleanAmount, tx.to_wallet_id]
      );
    } else if (tx.type === 'adjustment') {
      if (
        typeof tx.balance_delta === 'number' &&
        !isNaN(tx.balance_delta) &&
        tx.balance_delta !== 0
      ) {
        const cleanDelta = Math.round(tx.balance_delta);
        if (cleanDelta > 0) {
          await db.runAsync(
            'UPDATE wallets SET balance = balance - ? WHERE id = ?',
            [cleanDelta, tx.wallet_id]
          );
        } else {
          await db.runAsync(
            'UPDATE wallets SET balance = balance + ? WHERE id = ?',
            [Math.abs(cleanDelta), tx.wallet_id]
          );
        }
      }
    }

    // Đồng bộ lại Sổ Nợ khi xóa giao dịch liên quan đến nợ
    if (tx.debt_id) {
      if (tx.type === 'debt_collect' || tx.type === 'debt_repay') {
        const linkedDebt = await getDebtById(db, tx.debt_id);
        if (linkedDebt) {
          const initialAmt = Math.round(linkedDebt.initial_amount);
          const restoredRemaining = Math.min(initialAmt, Math.round(linkedDebt.remaining_amount) + cleanAmount);
          const restoredStatus =
            restoredRemaining <= 0
              ? 'settled'
              : restoredRemaining < initialAmt
              ? 'partially_paid'
              : 'active';

          await db.runAsync(
            'UPDATE debts SET remaining_amount = ?, status = ? WHERE id = ?',
            [restoredRemaining, restoredStatus, tx.debt_id]
          );

          // Xóa bản ghi debt_payments tương ứng
          let matchedPayment = await db.getFirstAsync<{ id: string }>(
            `SELECT id FROM debt_payments
             WHERE debt_id = ? AND wallet_id = ? AND amount = ? AND paid_at = ?
             LIMIT 1`,
            [tx.debt_id, tx.wallet_id, cleanAmount, tx.transacted_at]
          );
          if (!matchedPayment) {
            matchedPayment = await db.getFirstAsync<{ id: string }>(
              `SELECT id FROM debt_payments
               WHERE debt_id = ? AND amount = ?
               ORDER BY paid_at DESC
               LIMIT 1`,
              [tx.debt_id, cleanAmount]
            );
          }
          if (matchedPayment) {
            await db.runAsync('DELETE FROM debt_payments WHERE id = ?', [matchedPayment.id]);
          }
        }
      } else if (tx.type === 'debt_lend' || tx.type === 'debt_borrow') {
        // Xóa khoản nợ chưa thu/trả để tránh tồn tại nợ mồ côi và hoàn tiền 2 lần
        await db.runAsync('DELETE FROM debts WHERE id = ?', [tx.debt_id]);
      }
    }

    // Nếu là chi tiêu thẻ tín dụng có kế hoạch dự chi trả góp -> dọn các kỳ chưa thanh toán
    if (tx.type === 'expense') {
      await db.runAsync(
        "DELETE FROM planned_expenses WHERE parent_tx_id = ? AND status = 'pending'",
        [id]
      );
      await db.runAsync(
        'UPDATE planned_expenses SET parent_tx_id = NULL WHERE parent_tx_id = ?',
        [id]
      );
    }

    await db.runAsync('DELETE FROM transactions WHERE id = ?', [id]);
  });
}

export async function updateTransactionCategory(
  db: SQLite.SQLiteDatabase,
  transactionId: string,
  categoryId: string | null
): Promise<void> {
  await db.runAsync(
    'UPDATE transactions SET category_id = ? WHERE id = ?',
    [categoryId, transactionId]
  );
}

export async function updateTransactionWallet(
  db: SQLite.SQLiteDatabase,
  transactionId: string,
  newWalletId: string,
  newToWalletId?: string | null
): Promise<void> {
  await db.withTransactionAsync(async () => {
    const tx = await db.getFirstAsync<Transaction>(
      'SELECT * FROM transactions WHERE id = ?',
      [transactionId]
    );
    if (!tx) throw new Error('Không tìm thấy giao dịch');

    const oldWalletId = tx.wallet_id;
    const oldToWalletId = tx.to_wallet_id;

    const walletChanged = oldWalletId !== newWalletId;
    const toWalletChanged =
      tx.type === 'transfer' &&
      newToWalletId !== undefined &&
      oldToWalletId !== newToWalletId;

    if (!walletChanged && !toWalletChanged) return;

    if (tx.type === 'transfer') {
      const finalToWalletId =
        newToWalletId !== undefined ? newToWalletId : oldToWalletId;
      if (!finalToWalletId) {
        throw new Error('Giao dịch chuyển tiền yêu cầu chọn ví nhận');
      }
      if (newWalletId === finalToWalletId) {
        throw new Error('Ví gửi và ví nhận không được trùng nhau');
      }

      const cleanAmount = Math.round(tx.amount);

      if (walletChanged) {
        // Hoàn lại tiền cho ví gửi cũ
        await db.runAsync(
          'UPDATE wallets SET balance = balance + ? WHERE id = ?',
          [cleanAmount, oldWalletId]
        );
        // Trừ tiền ở ví gửi mới
        await db.runAsync(
          'UPDATE wallets SET balance = balance - ? WHERE id = ?',
          [cleanAmount, newWalletId]
        );
      }

      if (toWalletChanged && newToWalletId) {
        if (oldToWalletId) {
          // Trừ tiền ở ví nhận cũ
          await db.runAsync(
            'UPDATE wallets SET balance = balance - ? WHERE id = ?',
            [cleanAmount, oldToWalletId]
          );
        }
        // Cộng tiền vào ví nhận mới
        await db.runAsync(
          'UPDATE wallets SET balance = balance + ? WHERE id = ?',
          [cleanAmount, newToWalletId]
        );
      }

      await db.runAsync(
        'UPDATE transactions SET wallet_id = ?, to_wallet_id = ? WHERE id = ?',
        [newWalletId, finalToWalletId || null, transactionId]
      );
    } else {
      const cleanAmount = Math.round(tx.amount);
      if (
        tx.type === 'expense' ||
        tx.type === 'debt_lend' ||
        tx.type === 'debt_repay'
      ) {
        // Ví cũ được hoàn lại tiền
        await db.runAsync(
          'UPDATE wallets SET balance = balance + ? WHERE id = ?',
          [cleanAmount, oldWalletId]
        );
        // Ví mới bị trừ tiền
        await db.runAsync(
          'UPDATE wallets SET balance = balance - ? WHERE id = ?',
          [cleanAmount, newWalletId]
        );
      } else if (
        tx.type === 'income' ||
        tx.type === 'debt_borrow' ||
        tx.type === 'debt_collect'
      ) {
        // Ví cũ bị trừ tiền lại
        await db.runAsync(
          'UPDATE wallets SET balance = balance - ? WHERE id = ?',
          [cleanAmount, oldWalletId]
        );
        // Ví mới được cộng tiền
        await db.runAsync(
          'UPDATE wallets SET balance = balance + ? WHERE id = ?',
          [cleanAmount, newWalletId]
        );
      } else if (tx.type === 'adjustment') {
        if (
          typeof tx.balance_delta !== 'number' ||
          isNaN(tx.balance_delta) ||
          tx.balance_delta === 0
        ) {
          throw new Error('Lệnh cân đối cũ không lưu chiều tăng/giảm nên không thể đổi ví');
        }
        const cleanDelta = Math.round(tx.balance_delta);
        if (cleanDelta > 0) {
          await db.runAsync(
            'UPDATE wallets SET balance = balance - ? WHERE id = ?',
            [cleanDelta, oldWalletId]
          );
          await db.runAsync(
            'UPDATE wallets SET balance = balance + ? WHERE id = ?',
            [cleanDelta, newWalletId]
          );
        } else {
          const absDelta = Math.abs(cleanDelta);
          await db.runAsync(
            'UPDATE wallets SET balance = balance + ? WHERE id = ?',
            [absDelta, oldWalletId]
          );
          await db.runAsync(
            'UPDATE wallets SET balance = balance - ? WHERE id = ?',
            [absDelta, newWalletId]
          );
        }
      }

      // Cập nhật debt liên quan nếu có
      if (tx.debt_id && (tx.type === 'debt_lend' || tx.type === 'debt_borrow')) {
        await db.runAsync(
          'UPDATE debts SET wallet_id = ? WHERE id = ?',
          [newWalletId, tx.debt_id]
        );
      }

      await db.runAsync(
        'UPDATE transactions SET wallet_id = ? WHERE id = ?',
        [newWalletId, transactionId]
      );
    }
  });
}

export async function updateTransactionTime(
  db: SQLite.SQLiteDatabase,
  transactionId: string,
  transactedAt: string
): Promise<void> {
  await db.runAsync(
    'UPDATE transactions SET transacted_at = ? WHERE id = ?',
    [normalizeToIsoString(transactedAt), transactionId]
  );
}

export async function updateTransactionDetails(
  db: SQLite.SQLiteDatabase,
  id: string,
  updates: {
    amount?: number;
    note?: string;
    wallet_id?: string;
    to_wallet_id?: string | null;
    category_id?: string | null;
    transacted_at?: string;
  }
): Promise<void> {
  await db.withTransactionAsync(async () => {
    const tx = await db.getFirstAsync<Transaction>(
      'SELECT * FROM transactions WHERE id = ?',
      [id]
    );
    if (!tx) throw new Error('Không tìm thấy giao dịch để cập nhật');

    const targetWalletId = updates.wallet_id !== undefined ? updates.wallet_id : tx.wallet_id;
    const targetToWalletId = updates.to_wallet_id !== undefined ? updates.to_wallet_id : tx.to_wallet_id;
    const rawTargetAmount = Math.round(updates.amount !== undefined ? updates.amount : tx.amount);
    if (isNaN(rawTargetAmount) || rawTargetAmount < 0) {
      throw new Error('Số tiền giao dịch không hợp lệ');
    }
    const targetAmount = rawTargetAmount;
    const oldAmount = Math.round(tx.amount);

    let updatedBalanceDelta: number | null =
      typeof tx.balance_delta === 'number' && !isNaN(tx.balance_delta)
        ? Math.round(tx.balance_delta)
        : null;

    if (tx.type === 'adjustment') {
      const isChangingMoneyOrWallet =
        (updates.amount !== undefined && targetAmount !== oldAmount) ||
        (updates.wallet_id !== undefined && targetWalletId !== tx.wallet_id);

      if (updatedBalanceDelta === null || updatedBalanceDelta === 0) {
        if (isChangingMoneyOrWallet) {
          throw new Error('Lệnh cân đối cũ không lưu chiều tăng/giảm nên không thể sửa số tiền hoặc đổi ví');
        }
      }
    }

    if (tx.type === 'transfer') {
      if (!targetToWalletId) {
        throw new Error('Giao dịch chuyển tiền yêu cầu chọn ví nhận');
      }
      if (targetWalletId === targetToWalletId) {
        throw new Error('Ví gửi và ví nhận không được trùng nhau');
      }
    }

    // 1. Hoàn tác ảnh hưởng số dư cũ của giao dịch trên ví cũ
    if (tx.type === 'expense' || tx.type === 'debt_lend' || tx.type === 'debt_repay') {
      await db.runAsync('UPDATE wallets SET balance = balance + ? WHERE id = ?', [oldAmount, tx.wallet_id]);
    } else if (tx.type === 'income' || tx.type === 'debt_borrow' || tx.type === 'debt_collect') {
      await db.runAsync('UPDATE wallets SET balance = balance - ? WHERE id = ?', [oldAmount, tx.wallet_id]);
    } else if (tx.type === 'transfer' && tx.to_wallet_id) {
      await db.runAsync('UPDATE wallets SET balance = balance + ? WHERE id = ?', [oldAmount, tx.wallet_id]);
      await db.runAsync('UPDATE wallets SET balance = balance - ? WHERE id = ?', [oldAmount, tx.to_wallet_id]);
    } else if (tx.type === 'adjustment' && updatedBalanceDelta !== null && updatedBalanceDelta !== 0) {
      if (updatedBalanceDelta > 0) {
        await db.runAsync('UPDATE wallets SET balance = balance - ? WHERE id = ?', [updatedBalanceDelta, tx.wallet_id]);
      } else {
        await db.runAsync('UPDATE wallets SET balance = balance + ? WHERE id = ?', [Math.abs(updatedBalanceDelta), tx.wallet_id]);
      }
    }

    // 2. Áp dụng ảnh hưởng số dư mới với targetWalletId và targetAmount
    if (tx.type === 'expense' || tx.type === 'debt_lend' || tx.type === 'debt_repay') {
      await db.runAsync('UPDATE wallets SET balance = balance - ? WHERE id = ?', [targetAmount, targetWalletId]);
    } else if (tx.type === 'income' || tx.type === 'debt_borrow' || tx.type === 'debt_collect') {
      await db.runAsync('UPDATE wallets SET balance = balance + ? WHERE id = ?', [targetAmount, targetWalletId]);
    } else if (tx.type === 'transfer' && targetToWalletId) {
      await db.runAsync('UPDATE wallets SET balance = balance - ? WHERE id = ?', [targetAmount, targetWalletId]);
      await db.runAsync('UPDATE wallets SET balance = balance + ? WHERE id = ?', [targetAmount, targetToWalletId]);
    } else if (tx.type === 'adjustment' && updatedBalanceDelta !== null && updatedBalanceDelta !== 0) {
      const sign = updatedBalanceDelta >= 0 ? 1 : -1;
      const newDelta = updates.amount !== undefined ? sign * Math.abs(targetAmount) : updatedBalanceDelta;
      updatedBalanceDelta = newDelta;
      if (newDelta > 0) {
        await db.runAsync('UPDATE wallets SET balance = balance + ? WHERE id = ?', [newDelta, targetWalletId]);
      } else if (newDelta < 0) {
        await db.runAsync('UPDATE wallets SET balance = balance - ? WHERE id = ?', [Math.abs(newDelta), targetWalletId]);
      }
    }

    // Đồng bộ wallet_id trên bảng debts nếu đổi ví của giao dịch nợ gốc
    if (tx.debt_id && targetWalletId !== tx.wallet_id && (tx.type === 'debt_lend' || tx.type === 'debt_borrow')) {
      await db.runAsync('UPDATE debts SET wallet_id = ? WHERE id = ?', [targetWalletId, tx.debt_id]);
    }

    // 3. Cập nhật bản ghi transactions
    const newNote = updates.note !== undefined ? updates.note : (tx.note || null);
    const newCatId = updates.category_id !== undefined ? updates.category_id : (tx.category_id || null);
    const newTime = updates.transacted_at !== undefined ? normalizeToIsoString(updates.transacted_at) : tx.transacted_at;

    await db.runAsync(
      `UPDATE transactions 
       SET amount = ?, balance_delta = ?, note = ?, wallet_id = ?, to_wallet_id = ?, category_id = ?, transacted_at = ?
       WHERE id = ?`,
      [
        targetAmount,
        updatedBalanceDelta,
        newNote || null,
        targetWalletId,
        targetToWalletId || null,
        newCatId || null,
        newTime,
        id,
      ]
    );

    // Đồng bộ lại kế hoạch dự chi gắn với giao dịch chi tiêu thẻ tín dụng (nếu có)
    if (tx.type === 'expense') {
      if (targetWalletId !== tx.wallet_id) {
        await db.runAsync(
          `UPDATE planned_expenses
           SET to_wallet_id = ?
           WHERE parent_tx_id = ? AND status = 'pending'`,
          [targetWalletId, id]
        );
      }
      if (targetAmount !== oldAmount) {
        await db.runAsync(
          `UPDATE planned_expenses
           SET amount = ?
           WHERE parent_tx_id = ? AND status = 'pending' AND (installment_total IS NULL OR installment_total <= 1)`,
          [targetAmount, id]
        );
      }
    }
  });
}

export async function updateTransactionAmortized(
  db: SQLite.SQLiteDatabase,
  transactionId: string,
  isAmortized: boolean
): Promise<void> {
  await db.runAsync(
    'UPDATE transactions SET is_amortized = ? WHERE id = ?',
    [isAmortized ? 1 : 0, transactionId]
  );
}

export interface SplitItem {
  personName: string;
  personPhone?: string | null;
  amount: number;
  note?: string;
  itemsSummary?: string;
  items?: string | null;
}

export async function splitTransactionIntoDebts(
  db: SQLite.SQLiteDatabase,
  transactionId: string,
  splits: SplitItem[],
  updatedOriginalItems?: string | null
): Promise<void> {
  await db.withTransactionAsync(async () => {
    const tx = await db.getFirstAsync<Transaction>(
      'SELECT * FROM transactions WHERE id = ?',
      [transactionId]
    );
    if (!tx) throw new Error('Không tìm thấy giao dịch gốc');

    const totalSplit = splits.reduce((sum, s) => sum + s.amount, 0);
    if (totalSplit <= 0) throw new Error('Số tiền tách phải lớn hơn 0');

    const now = new Date().toISOString();
    const remainingAmount = Math.max(0, tx.amount - totalSplit);

    const cleanTxNote = (tx.note || '')
      .replace(/\s*\[(?:Trả hộ 100% - )?Đã tách cho [^\]]+\]/g, '')
      .trim();
    const baseNote = cleanTxNote || 'Chi tiêu';

    // 1. Tạo các khoản nợ (debts) cho từng người và giao dịch debt_lend tương ứng
    const splitNames: string[] = [];
    for (let i = 0; i < splits.length; i++) {
      const item = splits[i];
      const cleanSplitAmount = Math.round(item.amount);
      if (cleanSplitAmount <= 0 || !item.personName.trim()) continue;

      const debtId = generateId('debt');

      const debtNote = item.note?.trim()
        ? item.note.trim()
        : item.items
        ? `Tách từ: ${baseNote}`
        : item.itemsSummary?.trim()
        ? `${item.itemsSummary.trim()} (Tách từ: ${baseNote})`
        : `Tách từ: ${baseNote}`;

      // Thêm vào bảng debts
      await db.runAsync(
        `INSERT INTO debts (id, type, person_name, person_phone, initial_amount, remaining_amount, wallet_id, status, note, items, created_at)
         VALUES (?, 'lend', ?, ?, ?, ?, ?, 'active', ?, ?, ?)`,
        [
          debtId,
          item.personName.trim(),
          item.personPhone?.trim() || null,
          cleanSplitAmount,
          cleanSplitAmount,
          tx.wallet_id,
          debtNote,
          item.items || null,
          now,
        ]
      );

      // Thêm vào bảng transactions bản ghi loại 'debt_lend' tương ứng
      // Không trừ thêm tiền vào ví vì số tiền này đã nằm trong khoản chi ban đầu của tx gốc
      const splitTxId = generateId('tx');
      const txNote = item.note?.trim()
        ? item.note.trim()
        : item.items
        ? `Cho ${item.personName.trim()} mượn (Tách từ: ${baseNote})`
        : `Cho ${item.personName.trim()} mượn: ${debtNote}`.trim();

      await db.runAsync(
        `INSERT INTO transactions (id, type, amount, wallet_id, debt_id, note, items, transacted_at, created_at)
         VALUES (?, 'debt_lend', ?, ?, ?, ?, ?, ?, ?)`,
        [
          splitTxId,
          cleanSplitAmount,
          tx.wallet_id,
          debtId,
          txNote,
          item.items || null,
          normalizeToIsoString(tx.transacted_at),
          now,
        ]
      );

      splitNames.push(item.personName.trim());
    }

    // 2. Cập nhật giao dịch gốc:
    if (remainingAmount > 0) {
      const splitTag = `[Đã tách cho ${splitNames.join(', ')}]`;
      const updatedNote = cleanTxNote ? `${cleanTxNote} ${splitTag}` : splitTag;

      const finalItems = updatedOriginalItems !== undefined ? updatedOriginalItems : tx.items;
      await db.runAsync(
        'UPDATE transactions SET amount = ?, note = ?, items = ? WHERE id = ?',
        [remainingAmount, updatedNote, finalItems || null, transactionId]
      );
    } else {
      // Tách hết 100% (Đơn trả hộ): Giữ lại giao dịch gốc để bảo toàn thông tin hóa đơn, danh sách món và ảnh chụp bill
      const splitTag = `[Trả hộ 100% - Đã tách cho ${splitNames.join(', ')}]`;
      const updatedNote = cleanTxNote ? `${cleanTxNote} ${splitTag}` : splitTag;

      const finalItems = updatedOriginalItems !== undefined ? updatedOriginalItems : tx.items;
      await db.runAsync(
        'UPDATE transactions SET amount = 0, note = ?, items = ? WHERE id = ?',
        [updatedNote, finalItems || null, transactionId]
      );
    }
  });
}

// ==================== DEBT & LOAN QUERIES ====================

export async function getDebts(
  db: SQLite.SQLiteDatabase,
  type?: 'lend' | 'borrow'
): Promise<Debt[]> {
  let query = `
    SELECT d.*,
           COALESCE(d.items, (SELECT t.items FROM transactions t WHERE t.debt_id = d.id AND t.items IS NOT NULL LIMIT 1)) as items,
           w.name as wallet_name
    FROM debts d
    LEFT JOIN wallets w ON d.wallet_id = w.id
    WHERE 1=1
  `;
  const params: any[] = [];

  if (type) {
    query += ' AND d.type = ?';
    params.push(type);
  }

  query += ' ORDER BY d.status ASC, d.created_at DESC';
  return await db.getAllAsync<Debt>(query, params);
}

export async function getDebtById(
  db: SQLite.SQLiteDatabase,
  id: string
): Promise<Debt | null> {
  return await db.getFirstAsync<Debt>(
    `SELECT d.*,
            COALESCE(d.items, (SELECT t.items FROM transactions t WHERE t.debt_id = d.id AND t.items IS NOT NULL LIMIT 1)) as items,
            w.name as wallet_name
     FROM debts d
     LEFT JOIN wallets w ON d.wallet_id = w.id
     WHERE d.id = ?`,
    [id]
  );
}

export async function getDebtPayments(
  db: SQLite.SQLiteDatabase,
  debtId: string
): Promise<DebtPayment[]> {
  return await db.getAllAsync<DebtPayment>(
    `SELECT dp.*, w.name as wallet_name
     FROM debt_payments dp
     LEFT JOIN wallets w ON dp.wallet_id = w.id
     WHERE dp.debt_id = ?
     ORDER BY dp.paid_at DESC`,
    [debtId]
  );
}

export async function createDebt(
  db: SQLite.SQLiteDatabase,
  debt: {
    id: string;
    type: 'lend' | 'borrow';
    person_name: string;
    person_phone?: string | null;
    initial_amount: number;
    wallet_id?: string | null;
    due_date?: string | null;
    note?: string;
    items?: string | null;
  }
): Promise<void> {
  await db.withTransactionAsync(async () => {
    const now = new Date().toISOString();
    const cleanInitial = Math.round(debt.initial_amount);
    if (isNaN(cleanInitial) || cleanInitial <= 0) {
      throw new Error('Số tiền ghi nợ phải lớn hơn 0');
    }
    const effectiveWalletId = debt.wallet_id?.trim() || null;

    // 1. Lưu vào bảng debts TRƯỚC (để transactions.debt_id không bị lỗi FOREIGN KEY constraint)
    await db.runAsync(
      `INSERT INTO debts (id, type, person_name, person_phone, initial_amount, remaining_amount, wallet_id, due_date, status, note, items, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?)`,
      [
        debt.id,
        debt.type,
        debt.person_name,
        debt.person_phone || null,
        cleanInitial,
        cleanInitial,
        effectiveWalletId,
        debt.due_date || null,
        debt.note || '',
        debt.items || null,
        now,
      ]
    );

    // 2. Cập nhật số dư ví nếu có liên kết ví và ghi nhận giao dịch
    if (effectiveWalletId) {
      const txId = generateId('tx');
      if (debt.type === 'lend') {
        // Cho vay: trừ tiền từ ví
        await db.runAsync(
          'UPDATE wallets SET balance = balance - ? WHERE id = ?',
          [cleanInitial, effectiveWalletId]
        );
        // Lưu giao dịch tương ứng
        await db.runAsync(
          `INSERT INTO transactions (id, type, amount, wallet_id, debt_id, note, transacted_at, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            txId,
            'debt_lend',
            cleanInitial,
            effectiveWalletId,
            debt.id,
            `Cho ${debt.person_name} mượn: ${debt.note || ''}`.trim(),
            now,
            now,
          ]
        );
      } else {
        // Đi vay: cộng tiền vào ví
        await db.runAsync(
          'UPDATE wallets SET balance = balance + ? WHERE id = ?',
          [cleanInitial, effectiveWalletId]
        );
        await db.runAsync(
          `INSERT INTO transactions (id, type, amount, wallet_id, debt_id, note, transacted_at, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            txId,
            'debt_borrow',
            cleanInitial,
            effectiveWalletId,
            debt.id,
            `Vay tiền từ ${debt.person_name}: ${debt.note || ''}`.trim(),
            now,
            now,
          ]
        );
      }
    }
  });
}

export async function processDebtPayment(
  db: SQLite.SQLiteDatabase,
  params: {
    debtId: string;
    amount: number;
    walletId: string;
    note?: string;
  }
): Promise<void> {
  await db.withTransactionAsync(async () => {
    const debt = await getDebtById(db, params.debtId);
    if (!debt) throw new Error('Khoản nợ không tồn tại');

    const cleanPayment = Math.round(params.amount);
    if (isNaN(cleanPayment) || cleanPayment <= 0) {
      throw new Error('Số tiền thanh toán nợ phải lớn hơn 0');
    }
    const paymentAmount = Math.min(cleanPayment, Math.round(debt.remaining_amount));
    const newRemaining = Math.max(0, Math.round(debt.remaining_amount) - paymentAmount);
    const newStatus = newRemaining <= 0 ? 'settled' : 'partially_paid';
    const now = new Date().toISOString();
    const paymentId = generateId('dp');

    // 1. Cập nhật bảng debts
    await db.runAsync(
      'UPDATE debts SET remaining_amount = ?, status = ? WHERE id = ?',
      [newRemaining, newStatus, params.debtId]
    );

    // 2. Thêm vào debt_payments
    await db.runAsync(
      `INSERT INTO debt_payments (id, debt_id, amount, wallet_id, paid_at, note)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [paymentId, params.debtId, paymentAmount, params.walletId, now, params.note || '']
    );

    // 3. Biến động số dư ví & tạo transaction
    if (debt.type === 'lend') {
      // Người khác trả nợ mình -> Tiền vào ví
      await db.runAsync(
        'UPDATE wallets SET balance = balance + ? WHERE id = ?',
        [paymentAmount, params.walletId]
      );
      await db.runAsync(
        `INSERT INTO transactions (id, type, amount, wallet_id, debt_id, note, transacted_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          generateId('tx'),
          'debt_collect',
          paymentAmount,
          params.walletId,
          debt.id,
          `Thu nợ từ ${debt.person_name}: ${params.note || ''}`.trim(),
          now,
          now,
        ]
      );
    } else {
      // Mình trả nợ người ta -> Trừ tiền ví
      await db.runAsync(
        'UPDATE wallets SET balance = balance - ? WHERE id = ?',
        [paymentAmount, params.walletId]
      );
      await db.runAsync(
        `INSERT INTO transactions (id, type, amount, wallet_id, debt_id, note, transacted_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          generateId('tx'),
          'debt_repay',
          paymentAmount,
          params.walletId,
          debt.id,
          `Trả nợ cho ${debt.person_name}: ${params.note || ''}`.trim(),
          now,
          now,
        ]
      );
    }
  });
}

/**
 * Cấn trừ nợ hai chiều cho cùng một người (không làm biến động số dư ví).
 * Ví dụ: mình nợ A 10k và A nợ mình 5k -> cấn trừ 5k, còn mình nợ A 5k.
 */
export async function offsetDebtsForPerson(
  db: SQLite.SQLiteDatabase,
  personName: string
): Promise<{ offsetAmount: number; settledCount: number }> {
  const cleanName = personName.trim().toLowerCase();
  if (!cleanName) throw new Error('Tên người không hợp lệ');

  let offsetAmount = 0;
  let settledCount = 0;

  await db.withTransactionAsync(async () => {
    const activeDebts = await db.getAllAsync<Debt>(
      `SELECT * FROM debts
       WHERE status != 'settled' AND remaining_amount > 0
         AND LOWER(TRIM(person_name)) = ?
       ORDER BY created_at ASC`,
      [cleanName]
    );

    const lendDebts = activeDebts.filter(d => d.type === 'lend');
    const borrowDebts = activeDebts.filter(d => d.type === 'borrow');

    const totalLend = lendDebts.reduce((sum, d) => sum + Math.round(d.remaining_amount), 0);
    const totalBorrow = borrowDebts.reduce((sum, d) => sum + Math.round(d.remaining_amount), 0);

    offsetAmount = Math.min(totalLend, totalBorrow);
    if (offsetAmount <= 0) {
      throw new Error('Không có khoản nợ đối ứng để cấn trừ');
    }

    const now = new Date().toISOString();

    const applyOffset = async (list: Debt[], amountToOffset: number) => {
      let remainingToOffset = amountToOffset;
      for (const debt of list) {
        if (remainingToOffset <= 0) break;
        const debtRemaining = Math.round(debt.remaining_amount);
        const deduct = Math.min(remainingToOffset, debtRemaining);
        const newRemaining = Math.max(0, debtRemaining - deduct);
        const newStatus = newRemaining <= 0 ? 'settled' : 'partially_paid';

        await db.runAsync(
          'UPDATE debts SET remaining_amount = ?, status = ? WHERE id = ?',
          [newRemaining, newStatus, debt.id]
        );

        await db.runAsync(
          `INSERT INTO debt_payments (id, debt_id, amount, wallet_id, paid_at, note)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [generateId('dp'), debt.id, deduct, null, now, 'Cấn trừ nợ']
        );

        if (newStatus === 'settled') {
          settledCount += 1;
        }
        remainingToOffset -= deduct;
      }
    };

    await applyOffset(lendDebts, offsetAmount);
    await applyOffset(borrowDebts, offsetAmount);
  });

  return { offsetAmount, settledCount };
}

export async function deleteDebt(
  db: SQLite.SQLiteDatabase,
  id: string,
  refundToWallet: boolean = false
): Promise<void> {
  await db.withTransactionAsync(async () => {
    if (refundToWallet) {
      // Lấy thông tin debt để tính số tiền cần hoàn
      const debt = await db.getFirstAsync<{
        type: string;
        wallet_id: string | null;
        remaining_amount: number;
        person_name: string;
      }>(
        'SELECT type, wallet_id, remaining_amount, person_name FROM debts WHERE id = ?',
        [id]
      );

      if (debt && debt.wallet_id && debt.remaining_amount > 0) {
        const wallet = await getWalletById(db, debt.wallet_id);
        if (wallet) {
          const cleanRemaining = Math.round(debt.remaining_amount);

          if (debt.type === 'lend') {
            // Cho vay nhưng xóa → hoàn tiền đã cho vay (chưa thu được) vào lại ví
            await db.runAsync(
              'UPDATE wallets SET balance = balance + ? WHERE id = ?',
              [cleanRemaining, debt.wallet_id]
            );
          } else {
            // Đi vay nhưng xóa → trừ lại số tiền vay chưa trả ra khỏi ví
            await db.runAsync(
              'UPDATE wallets SET balance = balance - ? WHERE id = ?',
              [cleanRemaining, debt.wallet_id]
            );
          }
        }
      }

      // Xóa toàn bộ giao dịch liên kết khoản nợ này để không tạo báo cáo thu/chi giả
      // và ngăn người dùng xóa lại giao dịch cũ gây hoàn tiền 2 lần
      await db.runAsync('DELETE FROM transactions WHERE debt_id = ?', [id]);
    }

    // Xóa debt (ON DELETE CASCADE tự xóa debt_payments; transactions còn lại nếu refundToWallet=false sẽ được SET NULL)
    await db.runAsync('DELETE FROM debts WHERE id = ?', [id]);
  });
}

// ==================== CATEGORY QUERIES ====================

export async function getCategories(
  db: SQLite.SQLiteDatabase,
  type?: 'expense' | 'income'
): Promise<Category[]> {
  if (type) {
    return await db.getAllAsync<Category>(
      'SELECT * FROM categories WHERE type = ? ORDER BY name ASC',
      [type]
    );
  }
  return await db.getAllAsync<Category>(
    'SELECT * FROM categories ORDER BY type ASC, name ASC'
  );
}

export async function createCategory(
  db: SQLite.SQLiteDatabase,
  category: Category
): Promise<void> {
  await db.runAsync(
    `INSERT INTO categories (id, name, type, icon, color)
     VALUES (?, ?, ?, ?, ?)`,
    [category.id, category.name, category.type, category.icon, category.color]
  );
}

export async function updateCategory(
  db: SQLite.SQLiteDatabase,
  category: Partial<Category> & { id: string }
): Promise<void> {
  await db.runAsync(
    `UPDATE categories
     SET name = COALESCE(?, name),
         type = COALESCE(?, type),
         icon = COALESCE(?, icon),
         color = COALESCE(?, color)
     WHERE id = ?`,
    [
      category.name ?? null,
      category.type ?? null,
      category.icon ?? null,
      category.color ?? null,
      category.id,
    ]
  );
}

export async function deleteCategory(
  db: SQLite.SQLiteDatabase,
  id: string
): Promise<void> {
  await db.withTransactionAsync(async () => {
    // Gỡ liên kết trong transactions trước
    await db.runAsync('UPDATE transactions SET category_id = NULL WHERE category_id = ?', [id]);
    await db.runAsync('DELETE FROM categories WHERE id = ?', [id]);
  });
}

// ==================== APP SETTINGS QUERIES ====================

export async function getAppSetting(
  db: SQLite.SQLiteDatabase,
  key: string,
  defaultValue = ''
): Promise<string> {
  const row = await db.getFirstAsync<{ value: string }>(
    'SELECT value FROM app_settings WHERE key = ?',
    [key]
  );
  return row ? row.value : defaultValue;
}

export async function setAppSetting(
  db: SQLite.SQLiteDatabase,
  key: string,
  value: string
): Promise<void> {
  await db.runAsync(
    `INSERT INTO app_settings (key, value)
     VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    [key, value]
  );
}

export async function getAllAppSettings(
  db: SQLite.SQLiteDatabase
): Promise<Record<string, string>> {
  const rows = await db.getAllAsync<{ key: string; value: string }>(
    'SELECT key, value FROM app_settings'
  );
  const result: Record<string, string> = {};
  for (const r of rows) {
    result[r.key] = r.value;
  }
  return result;
}


export async function getFinancialSummary(
  db: SQLite.SQLiteDatabase
): Promise<FinancialSummary> {
  const wallets = await getWallets(db);

  // Tính tổng tài sản từ ví (chỉ ví không excluded)
  let totalWalletPositive = 0;
  let totalCreditDebt = 0;

  for (const w of wallets) {
    if (w.is_excluded) continue;
    if (w.type === 'credit') {
      // Với thẻ tín dụng, số dư âm là dư nợ
      if (w.balance < 0) {
        totalCreditDebt += Math.abs(w.balance);
      } else {
        totalWalletPositive += w.balance;
      }
    } else {
      if (w.balance >= 0) {
        totalWalletPositive += w.balance;
      } else {
        totalCreditDebt += Math.abs(w.balance);
      }
    }
  }

  // Tiền người khác nợ mình (Lend)
  const lentRes = await db.getFirstAsync<{ total: number | null }>(
    `SELECT SUM(remaining_amount) as total FROM debts WHERE type = 'lend' AND status != 'settled'`
  );
  const totalLent = lentRes?.total || 0;

  // Tiền mình nợ người khác (Borrow)
  const borrowRes = await db.getFirstAsync<{ total: number | null }>(
    `SELECT SUM(remaining_amount) as total FROM debts WHERE type = 'borrow' AND status != 'settled'`
  );
  const totalBorrowed = borrowRes?.total || 0;

  // Tổng tài sản = Tiền trong các ví + Tiền cho vay (phải thu)
  const totalAssets = totalWalletPositive + totalLent;

  // Tổng nợ = Dư nợ thẻ + Tiền đi vay (phải trả)
  const totalLiabilities = totalCreditDebt + totalBorrowed;

  // Tài sản ròng
  const netWorth = totalAssets - totalLiabilities;

  // Thu chi trong tháng hiện tại
  const startOfMonth = new Date();
  startOfMonth.setDate(1);
  startOfMonth.setHours(0, 0, 0, 0);
  const startIso = startOfMonth.toISOString();

  const incRes = await db.getFirstAsync<{ total: number | null }>(
    `SELECT SUM(amount) as total FROM transactions WHERE type = 'income' AND transacted_at >= ?`,
    [startIso]
  );
  const monthIncome = incRes?.total || 0;

  const expRes = await db.getFirstAsync<{ total: number | null }>(
    `SELECT SUM(amount) as total FROM transactions WHERE type = 'expense' AND transacted_at >= ?`,
    [startIso]
  );
  const monthExpense = expRes?.total || 0;

  // Tổng số lượng giao dịch trong database
  const txCountRes = await db.getFirstAsync<{ count: number }>(
    `SELECT COUNT(*) as count FROM transactions`
  );
  const transactionCount = txCountRes?.count || 0;

  return {
    totalAssets,
    totalLiabilities,
    netWorth,
    monthIncome,
    monthExpense,
    monthNet: monthIncome - monthExpense,
    totalLent,
    totalBorrowed,
    walletCount: wallets.length,
    transactionCount,
  };
}

export async function getTransactionCount(
  db: SQLite.SQLiteDatabase
): Promise<number> {
  const res = await db.getFirstAsync<{ count: number }>(
    'SELECT COUNT(*) as count FROM transactions'
  );
  return res?.count || 0;
}

export async function getCategorySpending(
  db: SQLite.SQLiteDatabase
): Promise<CategorySpending[]> {
  const startOfMonth = new Date();
  startOfMonth.setDate(1);
  startOfMonth.setHours(0, 0, 0, 0);
  const startIso = startOfMonth.toISOString();

  const rows = await db.getAllAsync<{
    category_id: string;
    category_name: string;
    category_icon: string;
    category_color: string;
    total_amount: number;
  }>(
    `SELECT 
       c.id as category_id,
       c.name as category_name,
       c.icon as category_icon,
       c.color as category_color,
       SUM(t.amount) as total_amount
     FROM transactions t
     INNER JOIN categories c ON t.category_id = c.id
     WHERE t.type = 'expense' AND t.transacted_at >= ?
     GROUP BY c.id
     ORDER BY total_amount DESC`,
    [startIso]
  );

  const total = rows.reduce((sum, r) => sum + r.total_amount, 0);

  return rows.map(r => ({
    ...r,
    percentage: total > 0 ? Math.round((r.total_amount / total) * 100) : 0,
  }));
}

export interface RangeAnalytics {
  income: number;
  expense: number;
  net: number;
  savingsRate: number; // %
  categorySpendings: CategorySpending[];
}

export async function getAnalyticsByRange(
  db: SQLite.SQLiteDatabase,
  startDateIso?: string | null,
  endDateIso?: string | null
): Promise<RangeAnalytics> {
  let whereIncome = "WHERE type = 'income'";
  let whereExpense = "WHERE type = 'expense'";
  let whereCatExpense = "WHERE t.type = 'expense'";
  const paramsIncome: any[] = [];
  const paramsExpense: any[] = [];

  if (startDateIso) {
    whereIncome += " AND transacted_at >= ?";
    whereExpense += " AND transacted_at >= ?";
    whereCatExpense += " AND t.transacted_at >= ?";
    paramsIncome.push(startDateIso);
    paramsExpense.push(startDateIso);
  }
  if (endDateIso) {
    whereIncome += " AND transacted_at <= ?";
    whereExpense += " AND transacted_at <= ?";
    whereCatExpense += " AND t.transacted_at <= ?";
    paramsIncome.push(endDateIso);
    paramsExpense.push(endDateIso);
  }

  const incRes = await db.getFirstAsync<{ total: number | null }>(
    `SELECT SUM(amount) as total FROM transactions ${whereIncome}`,
    paramsIncome
  );
  const income = incRes?.total || 0;

  const expRes = await db.getFirstAsync<{ total: number | null }>(
    `SELECT SUM(amount) as total FROM transactions ${whereExpense}`,
    paramsExpense
  );
  const expense = expRes?.total || 0;

  const catRows = await db.getAllAsync<{
    category_id: string;
    category_name: string;
    category_icon: string;
    category_color: string;
    total_amount: number;
  }>(
    `SELECT 
       COALESCE(c.id, 'uncategorized') as category_id,
       COALESCE(c.name, 'Khác / Điều chỉnh') as category_name,
       COALESCE(c.icon, 'ellipsis-horizontal') as category_icon,
       COALESCE(c.color, '#9CA3AF') as category_color,
       SUM(t.amount) as total_amount
     FROM transactions t
     LEFT JOIN categories c ON t.category_id = c.id
     ${whereCatExpense}
     GROUP BY COALESCE(c.id, 'uncategorized')
     ORDER BY total_amount DESC`,
    paramsExpense
  );

  const totalCatExp = catRows.reduce((sum, r) => sum + r.total_amount, 0);
  const categorySpendings: CategorySpending[] = catRows.map(r => ({
    ...r,
    percentage: totalCatExp > 0 ? Math.round((r.total_amount / totalCatExp) * 100) : 0,
  }));

  const net = income - expense;
  const savingsRate = income > 0 ? Math.max(0, Math.round((net / income) * 100)) : 0;

  return {
    income,
    expense,
    net,
    savingsRate,
    categorySpendings,
  };
}

// ==================== DAILY BREAKDOWN & ADVANCED ANALYTICS ====================

export interface DailyStatItem {
  date: string;        // 'YYYY-MM-DD'
  income: number;
  expense: number;
  net: number;
  txCount: number;
}

export interface LargestTransaction {
  id: string;
  amount: number;
  note: string | null;
  transacted_at: string;
  category_name: string | null;
  category_icon: string | null;
  category_color: string | null;
}

export interface AdvancedAnalyticsMetrics {
  dailyStats: DailyStatItem[];
  peakExpenseDay: DailyStatItem | null;
  peakIncomeDay: DailyStatItem | null;
  largestExpense: LargestTransaction | null;
  noSpendDays: number;
  totalDaysWithExpense: number;
  avgExpenseOnSpendDays: number;
  topSpendingDays: DailyStatItem[];   // Top 5 ngày chi nhiều nhất
}

export async function getDailyBreakdown(
  db: SQLite.SQLiteDatabase,
  startDateIso?: string | null,
  endDateIso?: string | null,
  fullMonth?: boolean
): Promise<DailyStatItem[]> {
  let whereClause = "WHERE type IN ('income', 'expense')";
  const params: any[] = [];

  if (startDateIso) {
    whereClause += ' AND transacted_at >= ?';
    params.push(startDateIso);
  }
  if (endDateIso) {
    whereClause += ' AND transacted_at <= ?';
    params.push(endDateIso);
  }

  // 1. Lấy các giao dịch KHÔNG trải đều (is_amortized IS NULL OR is_amortized = 0)
  const rows = await db.getAllAsync<{
    date: string;
    income: number;
    expense: number;
    txCount: number;
  }>(
    `SELECT
       substr(transacted_at, 1, 10) as date,
       SUM(CASE WHEN type = 'income' THEN amount ELSE 0 END) as income,
       SUM(CASE WHEN type = 'expense' THEN amount ELSE 0 END) as expense,
       COUNT(*) as txCount
     FROM transactions
     ${whereClause} AND (is_amortized IS NULL OR is_amortized = 0)
     GROUP BY substr(transacted_at, 1, 10)
     ORDER BY date ASC`,
    params
  );

  const rowMap = new Map<string, { income: number; expense: number; txCount: number }>();
  for (const r of rows) {
    rowMap.set(r.date, { income: r.income, expense: r.expense, txCount: r.txCount });
  }

  // 2. Lấy các giao dịch CÓ trải đều (is_amortized = 1)
  let amortizedWhere = "WHERE type IN ('income', 'expense') AND is_amortized = 1";
  const amortizedParams: any[] = [];
  if (startDateIso && endDateIso) {
    const monthStart = dayjs(startDateIso).startOf('month').toISOString();
    const monthEnd = dayjs(endDateIso).endOf('month').toISOString();
    amortizedWhere += ' AND transacted_at >= ? AND transacted_at <= ?';
    amortizedParams.push(monthStart, monthEnd);
  }

  const amortizedRows = await db.getAllAsync<{
    id: string;
    type: string;
    amount: number;
    transacted_at: string;
  }>(
    `SELECT id, type, amount, transacted_at
     FROM transactions
     ${amortizedWhere}`,
    amortizedParams
  );

  for (const tx of amortizedRows) {
    const txDate = dayjs(tx.transacted_at);
    const daysInMonth = txDate.daysInMonth();
    const dailySlice = tx.amount / daysInMonth;
    const originalDateStr = txDate.format('YYYY-MM-DD');

    for (let d = 1; d <= daysInMonth; d++) {
      const dateStr = txDate.date(d).format('YYYY-MM-DD');
      const existing = rowMap.get(dateStr) || { income: 0, expense: 0, txCount: 0 };
      if (tx.type === 'income') {
        existing.income += dailySlice;
      } else if (tx.type === 'expense') {
        existing.expense += dailySlice;
      }
      if (dateStr === originalDateStr) {
        existing.txCount += 1;
      }
      rowMap.set(dateStr, existing);
    }
  }

  // 3. Điền đầy đủ các ngày trong kỳ nếu có startDate & endDate (áp dụng cho tuần, tháng, 2 tháng)
  if (startDateIso && endDateIso) {
    const start = dayjs(startDateIso).startOf('day');
    const endLimit = dayjs(endDateIso).endOf('day');
    const today = dayjs().endOf('day');

    let actualEnd = endLimit;
    if (!fullMonth && endLimit.isAfter(today)) {
      let maxTxDate = today;
      for (const [dateKey] of rowMap.entries()) {
        const d = dayjs(dateKey);
        if (d.isAfter(maxTxDate)) maxTxDate = d;
      }
      actualEnd = maxTxDate;
    }

    const diffDays = actualEnd.diff(start, 'day');
    if (diffDays >= 0 && diffDays <= 62) {
      const fullList: DailyStatItem[] = [];
      let cur = start;
      while (cur.isBefore(actualEnd) || cur.isSame(actualEnd, 'day')) {
        const dateStr = cur.format('YYYY-MM-DD');
        const item = rowMap.get(dateStr);
        const income = item ? Math.round(item.income) : 0;
        const expense = item ? Math.round(item.expense) : 0;
        const txCount = item ? item.txCount : 0;
        fullList.push({
          date: dateStr,
          income,
          expense,
          net: income - expense,
          txCount,
        });
        cur = cur.add(1, 'day');
      }
      return fullList;
    }
  }

  const sortedDates = Array.from(rowMap.keys()).sort();
  return sortedDates.map(dateStr => {
    const item = rowMap.get(dateStr)!;
    return {
      date: dateStr,
      income: Math.round(item.income),
      expense: Math.round(item.expense),
      net: Math.round(item.income - item.expense),
      txCount: item.txCount,
    };
  });
}

export interface DailyAssetPoint {
  date: string;           // 'YYYY-MM-DD'
  totalAssets: number;    // Tổng tài sản tại cuối ngày
  income: number;         // Thu nhập thực tế trong ngày (raw, không trải đều)
  expense: number;        // Chi tiêu thực tế trong ngày (raw, không trải đều)
  delta: number;          // income - expense trong ngày
  previousAssets: number; // Tổng tài sản ngày hôm trước
}

export async function getDailyAssetTrajectory(
  db: SQLite.SQLiteDatabase,
  currentTotalAssets: number,
  startDateIso?: string | null,
  endDateIso?: string | null
): Promise<DailyAssetPoint[]> {
  // Lấy các giao dịch thực tế theo đúng transacted_at (bỏ qua is_amortized, không trải đều)
  const rows = await db.getAllAsync<{
    date: string;
    income: number;
    expense: number;
  }>(
    `SELECT
       substr(transacted_at, 1, 10) as date,
       SUM(CASE WHEN type = 'income' THEN amount ELSE 0 END) as income,
       SUM(CASE WHEN type = 'expense' THEN amount ELSE 0 END) as expense
     FROM transactions
     WHERE type IN ('income', 'expense')
     GROUP BY substr(transacted_at, 1, 10)
     ORDER BY date ASC`
  );

  const rowMap = new Map<string, { income: number; expense: number }>();
  for (const r of rows) {
    rowMap.set(r.date, { income: r.income || 0, expense: r.expense || 0 });
  }

  const now = dayjs();
  const startDay = startDateIso
    ? dayjs(startDateIso).startOf('day')
    : rows.length > 0
    ? dayjs(rows[0].date).startOf('day')
    : now.subtract(30, 'day').startOf('day');

  const targetEnd = endDateIso ? dayjs(endDateIso).endOf('day') : now.endOf('day');
  const endDay = targetEnd.isAfter(now) ? now.endOf('day') : targetEnd;

  // Tính tổng biến động ròng phát sinh sau endDay đến hiện tại (nếu đang xem kỳ quá khứ)
  let deltaAfterEnd = 0;
  for (const [dateStr, val] of rowMap.entries()) {
    if (dayjs(dateStr).isAfter(endDay, 'day') && !dayjs(dateStr).isAfter(now, 'day')) {
      deltaAfterEnd += (val.income - val.expense);
    }
  }

  // Số dư tổng tài sản tại mốc kết thúc kỳ chọn
  const runningAssetsAtEnd = currentTotalAssets - deltaAfterEnd;

  // Xây dựng danh sách các ngày liên tục
  const daysList: { date: string; income: number; expense: number; delta: number }[] = [];
  let cur = startDay;
  while (cur.isBefore(endDay) || cur.isSame(endDay, 'day')) {
    const dStr = cur.format('YYYY-MM-DD');
    const dayData = rowMap.get(dStr) || { income: 0, expense: 0 };
    daysList.push({
      date: dStr,
      income: dayData.income,
      expense: dayData.expense,
      delta: dayData.income - dayData.expense,
    });
    cur = cur.add(1, 'day');
  }

  if (daysList.length === 0) return [];

  // Đi ngược từ ngày cuối về ngày đầu để truy ngược số dư cuối từng ngày
  const resultReversed: DailyAssetPoint[] = [];
  let currentBalance = runningAssetsAtEnd;

  for (let i = daysList.length - 1; i >= 0; i--) {
    const d = daysList[i];
    const prevBalance = currentBalance - d.delta;
    resultReversed.push({
      date: d.date,
      totalAssets: currentBalance,
      income: d.income,
      expense: d.expense,
      delta: d.delta,
      previousAssets: prevBalance,
    });
    currentBalance = prevBalance;
  }

  return resultReversed.reverse();
}

export async function getAdvancedAnalyticsMetrics(
  db: SQLite.SQLiteDatabase,
  startDateIso?: string | null,
  endDateIso?: string | null,
  fullMonth?: boolean
): Promise<AdvancedAnalyticsMetrics> {
  const dailyStats = await getDailyBreakdown(db, startDateIso, endDateIso, fullMonth);

  // Ngày chi tiêu đỉnh điểm
  let peakExpenseDay: DailyStatItem | null = null;
  let peakIncomeDay: DailyStatItem | null = null;
  let noSpendDays = 0;
  let totalDaysWithExpense = 0;
  let totalExpenseOnSpendDays = 0;

  for (const day of dailyStats) {
    if (day.expense === 0) {
      noSpendDays++;
    } else {
      totalDaysWithExpense++;
      totalExpenseOnSpendDays += day.expense;
    }
    if (day.expense > 0 && (!peakExpenseDay || day.expense > peakExpenseDay.expense)) {
      peakExpenseDay = day;
    }
    if (day.income > 0 && (!peakIncomeDay || day.income > peakIncomeDay.income)) {
      peakIncomeDay = day;
    }
  }

  // Giao dịch chi tiêu lớn nhất
  let whereExpense = "WHERE t.type = 'expense'";
  const paramsExp: any[] = [];
  if (startDateIso) {
    whereExpense += ' AND t.transacted_at >= ?';
    paramsExp.push(startDateIso);
  }
  if (endDateIso) {
    whereExpense += ' AND t.transacted_at <= ?';
    paramsExp.push(endDateIso);
  }

  const largestExpenseRow = await db.getFirstAsync<{
    id: string;
    amount: number;
    note: string | null;
    transacted_at: string;
    category_name: string | null;
    category_icon: string | null;
    category_color: string | null;
  }>(
    `SELECT
       t.id, t.amount, t.note, t.transacted_at,
       c.name as category_name, c.icon as category_icon, c.color as category_color
     FROM transactions t
     LEFT JOIN categories c ON t.category_id = c.id
     ${whereExpense}
     ORDER BY t.amount DESC
     LIMIT 1`,
    paramsExp
  );

  const largestExpense: LargestTransaction | null = largestExpenseRow ?? null;

  // Top 5 ngày chi nhiều nhất
  const topSpendingDays = [...dailyStats]
    .filter(d => d.expense > 0)
    .sort((a, b) => b.expense - a.expense)
    .slice(0, 5);

  const avgExpenseOnSpendDays =
    totalDaysWithExpense > 0
      ? Math.round(totalExpenseOnSpendDays / totalDaysWithExpense)
      : 0;

  return {
    dailyStats,
    peakExpenseDay: peakExpenseDay && peakExpenseDay.expense > 0 ? peakExpenseDay : null,
    peakIncomeDay: peakIncomeDay && peakIncomeDay.income > 0 ? peakIncomeDay : null,
    largestExpense,
    noSpendDays,
    totalDaysWithExpense,
    avgExpenseOnSpendDays,
    topSpendingDays,
  };
}

export async function getPeriodComparison(
  db: SQLite.SQLiteDatabase,
  p1StartIso: string,
  p1EndIso: string,
  p2StartIso: string,
  p2EndIso: string,
  p1Label: string,
  p2Label: string
): Promise<PeriodComparisonResult> {
  // Query Period 1 summary
  const p1IncRes = await db.getFirstAsync<{ total: number | null }>(
    "SELECT SUM(amount) as total FROM transactions WHERE type = 'income' AND transacted_at >= ? AND transacted_at <= ?",
    [p1StartIso, p1EndIso]
  );
  const p1ExpRes = await db.getFirstAsync<{ total: number | null }>(
    "SELECT SUM(amount) as total FROM transactions WHERE type = 'expense' AND transacted_at >= ? AND transacted_at <= ?",
    [p1StartIso, p1EndIso]
  );
  const p1Income = p1IncRes?.total || 0;
  const p1Expense = p1ExpRes?.total || 0;
  const p1Net = p1Income - p1Expense;

  // Query Period 2 summary
  const p2IncRes = await db.getFirstAsync<{ total: number | null }>(
    "SELECT SUM(amount) as total FROM transactions WHERE type = 'income' AND transacted_at >= ? AND transacted_at <= ?",
    [p2StartIso, p2EndIso]
  );
  const p2ExpRes = await db.getFirstAsync<{ total: number | null }>(
    "SELECT SUM(amount) as total FROM transactions WHERE type = 'expense' AND transacted_at >= ? AND transacted_at <= ?",
    [p2StartIso, p2EndIso]
  );
  const p2Income = p2IncRes?.total || 0;
  const p2Expense = p2ExpRes?.total || 0;
  const p2Net = p2Income - p2Expense;

  // Query Category Spendings for Period 1
  const p1CatRows = await db.getAllAsync<{
    category_id: string;
    category_name: string;
    category_icon: string;
    category_color: string;
    total_amount: number;
  }>(
    `SELECT 
       c.id as category_id,
       c.name as category_name,
       c.icon as category_icon,
       c.color as category_color,
       SUM(t.amount) as total_amount
     FROM transactions t
     INNER JOIN categories c ON t.category_id = c.id
     WHERE t.type = 'expense' AND t.transacted_at >= ? AND t.transacted_at <= ?
     GROUP BY c.id`,
    [p1StartIso, p1EndIso]
  );

  // Query Category Spendings for Period 2
  const p2CatRows = await db.getAllAsync<{
    category_id: string;
    category_name: string;
    category_icon: string;
    category_color: string;
    total_amount: number;
  }>(
    `SELECT 
       c.id as category_id,
       c.name as category_name,
       c.icon as category_icon,
       c.color as category_color,
       SUM(t.amount) as total_amount
     FROM transactions t
     INNER JOIN categories c ON t.category_id = c.id
     WHERE t.type = 'expense' AND t.transacted_at >= ? AND t.transacted_at <= ?
     GROUP BY c.id`,
    [p2StartIso, p2EndIso]
  );

  const p1CatMap = new Map<string, typeof p1CatRows[0]>();
  for (const r of p1CatRows) p1CatMap.set(r.category_id, r);

  const p2CatMap = new Map<string, typeof p2CatRows[0]>();
  for (const r of p2CatRows) p2CatMap.set(r.category_id, r);

  const allCatIds = new Set<string>([...p1CatMap.keys(), ...p2CatMap.keys()]);
  const categories: CategoryComparisonItem[] = [];

  for (const catId of allCatIds) {
    const p1Item = p1CatMap.get(catId);
    const p2Item = p2CatMap.get(catId);
    const p1Amt = p1Item?.total_amount || 0;
    const p2Amt = p2Item?.total_amount || 0;
    const name = p1Item?.category_name || p2Item?.category_name || 'Khác';
    const icon = p1Item?.category_icon || p2Item?.category_icon || 'pricetag-outline';
    const color = p1Item?.category_color || p2Item?.category_color || '#F43F5E';

    const diffAmt = p1Amt - p2Amt;
    let diffPct = 0;
    if (p2Amt > 0) {
      diffPct = Math.round(((p1Amt - p2Amt) / p2Amt) * 100);
    } else if (p1Amt > 0) {
      diffPct = 100;
    }

    // Tăng đột biến: Tăng từ 20% trở lên và số tiền tăng tối thiểu 200.000đ
    const isSpike = diffPct >= 20 && diffAmt >= 200000;

    categories.push({
      category_id: catId,
      category_name: name,
      category_icon: icon,
      category_color: color,
      p1_amount: p1Amt,
      p2_amount: p2Amt,
      diff_amount: diffAmt,
      diff_percent: diffPct,
      is_spike: isSpike,
    });
  }

  // Sắp xếp: Danh mục tăng nhiều nhất lên đầu
  categories.sort((a, b) => b.diff_amount - a.diff_amount);

  const spikedCategories = categories.filter(c => c.is_spike);

  const expenseDiff = p1Expense - p2Expense;
  const expenseDiffPct = p2Expense > 0 ? Math.round((expenseDiff / p2Expense) * 100) : (p1Expense > 0 ? 100 : 0);

  const incomeDiff = p1Income - p2Income;
  const incomeDiffPct = p2Income > 0 ? Math.round((incomeDiff / p2Income) * 100) : (p1Income > 0 ? 100 : 0);

  const netDiff = p1Net - p2Net;

  return {
    period1: {
      label: p1Label,
      start: p1StartIso,
      end: p1EndIso,
      income: p1Income,
      expense: p1Expense,
      net: p1Net,
    },
    period2: {
      label: p2Label,
      start: p2StartIso,
      end: p2EndIso,
      income: p2Income,
      expense: p2Expense,
      net: p2Net,
    },
    diff: {
      expense_diff: expenseDiff,
      expense_diff_percent: expenseDiffPct,
      income_diff: incomeDiff,
      income_diff_percent: incomeDiffPct,
      net_diff: netDiff,
    },
    categories,
    spiked_categories: spikedCategories,
  };
}

export async function getMonthlyDailyTotals(
  db: SQLite.SQLiteDatabase,
  yearMonth: string
): Promise<Record<string, { income: number; expense: number }>> {
  const base = dayjs(`${yearMonth}-01`);
  if (!base.isValid()) return {};

  const startIso = base.startOf('month').toISOString();
  const endIso = base.endOf('month').toISOString();

  const rows = await db.getAllAsync<{
    type: 'income' | 'expense';
    amount: number;
    transacted_at: string;
  }>(
    `SELECT type, amount, transacted_at
     FROM transactions
     WHERE type IN ('income', 'expense')
       AND transacted_at >= ?
       AND transacted_at <= ?`,
    [startIso, endIso]
  );

  const result: Record<string, { income: number; expense: number }> = {};
  for (const row of rows) {
    const dateKey = dayjs(row.transacted_at).format('YYYY-MM-DD');
    if (!dateKey.startsWith(yearMonth)) continue;
    if (!result[dateKey]) {
      result[dateKey] = { income: 0, expense: 0 };
    }
    if (row.type === 'income') {
      result[dateKey].income += Math.round(row.amount || 0);
    } else {
      result[dateKey].expense += Math.round(row.amount || 0);
    }
  }
  return result;
}

export interface MultiMonthComparisonItem {
  month: string; // YYYY-MM
  label: string; // Tháng 10, Tháng 11...
  income: number;
  expense: number;
  net: number;
  expense_diff_percent: number | null;
  comparison_note?: string;
}

export interface MultiMonthDailyItem {
  date: string; // YYYY-MM-DD
  label: string; // DD/MM
  month: string; // YYYY-MM
  income: number;
  expense: number;
  net: number;
}

export interface MultiMonthComparisonResult {
  items: MultiMonthComparisonItem[];
  dailyItems: MultiMonthDailyItem[];
  totalIncome: number;
  totalExpense: number;
  avgExpense: number;
  maxAmount: number;
  maxDailyAmount: number;
}

export interface PeriodComparisonSummary {
  currentIncome: number;
  currentExpense: number;
  prevIncome: number;
  prevExpense: number;
  incomeDiffPercent: number | null;
  expenseDiffPercent: number | null;
  comparisonLabel: string;
}

function calcDiffPercent(current: number, previous: number): number | null {
  if (previous > 0) {
    return Math.round(((current - previous) / previous) * 100);
  }
  if (current > 0) return 100;
  return 0;
}

/**
 * So sánh thu/chi kỳ hiện tại với kỳ trước (hỗ trợ cắt cùng ngày MTD / WTD / YTD).
 */
export async function getPeriodComparisonSummary(
  db: SQLite.SQLiteDatabase,
  currentStart: string,
  currentEnd: string,
  prevStart: string,
  prevEnd: string,
  comparisonLabel: string
): Promise<PeriodComparisonSummary> {
  const [curInc, curExp, prevInc, prevExp] = await Promise.all([
    db.getFirstAsync<{ total: number | null }>(
      `SELECT SUM(amount) as total FROM transactions WHERE type = 'income' AND transacted_at >= ? AND transacted_at <= ?`,
      [currentStart, currentEnd]
    ),
    db.getFirstAsync<{ total: number | null }>(
      `SELECT SUM(amount) as total FROM transactions WHERE type = 'expense' AND transacted_at >= ? AND transacted_at <= ?`,
      [currentStart, currentEnd]
    ),
    db.getFirstAsync<{ total: number | null }>(
      `SELECT SUM(amount) as total FROM transactions WHERE type = 'income' AND transacted_at >= ? AND transacted_at <= ?`,
      [prevStart, prevEnd]
    ),
    db.getFirstAsync<{ total: number | null }>(
      `SELECT SUM(amount) as total FROM transactions WHERE type = 'expense' AND transacted_at >= ? AND transacted_at <= ?`,
      [prevStart, prevEnd]
    ),
  ]);

  const currentIncome = Math.round(curInc?.total || 0);
  const currentExpense = Math.round(curExp?.total || 0);
  const prevIncome = Math.round(prevInc?.total || 0);
  const prevExpense = Math.round(prevExp?.total || 0);

  return {
    currentIncome,
    currentExpense,
    prevIncome,
    prevExpense,
    incomeDiffPercent: calcDiffPercent(currentIncome, prevIncome),
    expenseDiffPercent: calcDiffPercent(currentExpense, prevExpense),
    comparisonLabel,
  };
}

export async function getMultiMonthComparison(
  db: SQLite.SQLiteDatabase,
  months: string[]
): Promise<MultiMonthComparisonResult> {
  const uniqueSorted = Array.from(
    new Set(months.filter((m) => /^\d{4}-\d{2}$/.test(m)))
  ).sort();

  const years = new Set(uniqueSorted.map((m) => m.substring(0, 4)));
  const includeYear = years.size > 1;
  const now = dayjs();
  const currentYm = now.format('YYYY-MM');

  const items: MultiMonthComparisonItem[] = [];
  const dailyItems: MultiMonthDailyItem[] = [];
  let maxAmount = 0;
  let maxDailyAmount = 0;
  let totalIncome = 0;
  let totalExpense = 0;

  for (let i = 0; i < uniqueSorted.length; i++) {
    const ym = uniqueSorted[i];
    const base = dayjs(`${ym}-01`);
    const isCurrentMonth = ym === currentYm;
    const startIso = base.startOf('month').toISOString();
    const endIso = base.endOf('month').toISOString();

    const incRes = await db.getFirstAsync<{ total: number | null }>(
      `SELECT SUM(amount) as total FROM transactions WHERE type = 'income' AND transacted_at >= ? AND transacted_at <= ?`,
      [startIso, endIso]
    );
    const expRes = await db.getFirstAsync<{ total: number | null }>(
      `SELECT SUM(amount) as total FROM transactions WHERE type = 'expense' AND transacted_at >= ? AND transacted_at <= ?`,
      [startIso, endIso]
    );

    const income = Math.round(incRes?.total || 0);
    const expense = Math.round(expRes?.total || 0);
    const net = income - expense;

    let expenseDiffPercent: number | null = null;
    let comparisonNote: string | undefined;
    if (i > 0) {
      let prevExpense = items[i - 1].expense;
      // Nếu tháng hiện tại đang diễn ra, so sánh với kỳ trước tính đến cùng ngày trong tháng
      if (isCurrentMonth) {
        const prevYm = uniqueSorted[i - 1];
        const prevBase = dayjs(`${prevYm}-01`);
        const cutoffDay = Math.min(now.date(), prevBase.daysInMonth());
        const prevCutoffEnd = prevBase.date(cutoffDay).endOf('day').toISOString();
        const prevSameDayRes = await db.getFirstAsync<{ total: number | null }>(
          `SELECT SUM(amount) as total FROM transactions WHERE type = 'expense' AND transacted_at >= ? AND transacted_at <= ?`,
          [prevBase.startOf('month').toISOString(), prevCutoffEnd]
        );
        prevExpense = Math.round(prevSameDayRes?.total || 0);
        comparisonNote = `đến ngày ${cutoffDay}`;
      }
      expenseDiffPercent = calcDiffPercent(expense, prevExpense);
    }

    const monthNum = base.month() + 1;
    const label = includeYear ? `Tháng ${monthNum}/${base.year()}` : `Tháng ${monthNum}`;

    items.push({
      month: ym,
      label,
      income,
      expense,
      net,
      expense_diff_percent: expenseDiffPercent,
      comparison_note: comparisonNote,
    });

    // Dữ liệu theo từng ngày cho mode "Theo ngày"
    const dailyRows = await db.getAllAsync<{
      type: string;
      amount: number;
      transacted_at: string;
    }>(
      `SELECT type, amount, transacted_at FROM transactions
       WHERE type IN ('income', 'expense') AND transacted_at >= ? AND transacted_at <= ?`,
      [startIso, endIso]
    );

    const dayMap = new Map<string, { income: number; expense: number }>();
    const totalDaysInMonth = base.daysInMonth();
    const lastDayToShow = isCurrentMonth ? Math.min(now.date(), totalDaysInMonth) : totalDaysInMonth;
    for (let d = 1; d <= lastDayToShow; d++) {
      const dateStr = base.date(d).format('YYYY-MM-DD');
      dayMap.set(dateStr, { income: 0, expense: 0 });
    }
    for (const row of dailyRows) {
      const dateStr = dayjs(row.transacted_at).format('YYYY-MM-DD');
      const existing = dayMap.get(dateStr) || { income: 0, expense: 0 };
      if (row.type === 'income') existing.income += Math.round(row.amount || 0);
      else if (row.type === 'expense') existing.expense += Math.round(row.amount || 0);
      dayMap.set(dateStr, existing);
    }

    const sortedDates = Array.from(dayMap.keys()).sort();
    for (const dateStr of sortedDates) {
      const entry = dayMap.get(dateStr)!;
      if (entry.income > maxDailyAmount) maxDailyAmount = entry.income;
      if (entry.expense > maxDailyAmount) maxDailyAmount = entry.expense;
      dailyItems.push({
        date: dateStr,
        label: dayjs(dateStr).format('DD/MM'),
        month: ym,
        income: entry.income,
        expense: entry.expense,
        net: entry.income - entry.expense,
      });
    }

    totalIncome += income;
    totalExpense += expense;
    if (income > maxAmount) maxAmount = income;
    if (expense > maxAmount) maxAmount = expense;
  }

  return {
    items,
    dailyItems,
    totalIncome,
    totalExpense,
    avgExpense: items.length > 0 ? Math.round(totalExpense / items.length) : 0,
    maxAmount: Math.max(maxAmount, 1),
    maxDailyAmount: Math.max(maxDailyAmount, 1),
  };
}

// ==================== PLANNED EXPENSES QUERIES ====================

export async function getPlannedExpenses(
  db: SQLite.SQLiteDatabase,
  status?: PlannedExpenseStatus
): Promise<PlannedExpense[]> {
  let sql = `
    SELECT pe.*,
           w.name as wallet_name, w.color as wallet_color, w.icon as wallet_icon,
           tw.name as to_wallet_name, tw.color as to_wallet_color, tw.icon as to_wallet_icon,
           c.name as category_name, c.color as category_color, c.icon as category_icon
    FROM planned_expenses pe
    LEFT JOIN wallets w ON pe.wallet_id = w.id
    LEFT JOIN wallets tw ON pe.to_wallet_id = tw.id
    LEFT JOIN categories c ON pe.category_id = c.id
  `;
  const params: any[] = [];
  if (status) {
    sql += ' WHERE pe.status = ?';
    params.push(status);
  }
  sql += ` ORDER BY 
    CASE pe.status
      WHEN 'pending' THEN 1
      WHEN 'executed' THEN 2
      ELSE 3
    END,
    pe.target_date ASC`;

  return await db.getAllAsync<PlannedExpense>(sql, params);
}

export async function createPlannedExpense(
  db: SQLite.SQLiteDatabase,
  expense: {
    id: string;
    title: string;
    amount: number;
    target_date: string;
    wallet_id?: string | null;
    to_wallet_id?: string | null;
    category_id?: string | null;
    planned_type?: 'expense' | 'credit_payment';
    installment_current?: number | null;
    installment_total?: number | null;
    fee?: number;
    parent_tx_id?: string | null;
    note?: string;
  }
): Promise<void> {
  const cleanAmount = Math.round(expense.amount);
  if (isNaN(cleanAmount) || cleanAmount <= 0) {
    throw new Error('Số tiền dự chi phải lớn hơn 0');
  }
  const cleanFee = Math.round(expense.fee || 0);
  const now = new Date().toISOString();
  await db.runAsync(
    `INSERT INTO planned_expenses (
       id, title, amount, target_date, wallet_id, to_wallet_id, category_id,
       planned_type, installment_current, installment_total, fee, parent_tx_id,
       status, note, created_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`,
    [
      expense.id,
      expense.title,
      cleanAmount,
      expense.target_date,
      expense.wallet_id || null,
      expense.to_wallet_id || null,
      expense.category_id || null,
      expense.planned_type || 'expense',
      expense.installment_current ?? null,
      expense.installment_total ?? null,
      cleanFee,
      expense.parent_tx_id || null,
      expense.note || '',
      now,
    ]
  );
}

export async function createPlannedExpensesBatch(
  db: SQLite.SQLiteDatabase,
  expenses: Array<{
    id: string;
    title: string;
    amount: number;
    target_date: string;
    wallet_id?: string | null;
    to_wallet_id?: string | null;
    category_id?: string | null;
    planned_type?: 'expense' | 'credit_payment';
    installment_current?: number | null;
    installment_total?: number | null;
    fee?: number;
    parent_tx_id?: string | null;
    note?: string;
  }>
): Promise<void> {
  if (!expenses || expenses.length === 0) return;
  await db.withTransactionAsync(async () => {
    const now = new Date().toISOString();
    for (const expense of expenses) {
      const cleanAmount = Math.round(expense.amount);
      if (isNaN(cleanAmount) || cleanAmount <= 0) {
        throw new Error(`Số tiền dự chi "${expense.title}" phải lớn hơn 0`);
      }
      const cleanFee = Math.round(expense.fee || 0);
      await db.runAsync(
        `INSERT INTO planned_expenses (
           id, title, amount, target_date, wallet_id, to_wallet_id, category_id,
           planned_type, installment_current, installment_total, fee, parent_tx_id,
           status, note, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`,
        [
          expense.id,
          expense.title,
          cleanAmount,
          expense.target_date,
          expense.wallet_id || null,
          expense.to_wallet_id || null,
          expense.category_id || null,
          expense.planned_type || 'expense',
          expense.installment_current ?? null,
          expense.installment_total ?? null,
          cleanFee,
          expense.parent_tx_id || null,
          expense.note || '',
          now,
        ]
      );
    }
  });
}

export async function updatePlannedExpense(
  db: SQLite.SQLiteDatabase,
  expense: Partial<PlannedExpense> & { id: string }
): Promise<void> {
  await db.runAsync(
    `UPDATE planned_expenses
     SET title = COALESCE(?, title),
         amount = COALESCE(?, amount),
         target_date = COALESCE(?, target_date),
         wallet_id = COALESCE(?, wallet_id),
         to_wallet_id = COALESCE(?, to_wallet_id),
         category_id = COALESCE(?, category_id),
         planned_type = COALESCE(?, planned_type),
         installment_current = COALESCE(?, installment_current),
         installment_total = COALESCE(?, installment_total),
         fee = COALESCE(?, fee),
         parent_tx_id = COALESCE(?, parent_tx_id),
         status = COALESCE(?, status),
         actual_amount = COALESCE(?, actual_amount),
         note = COALESCE(?, note)
     WHERE id = ?`,
    [
      expense.title ?? null,
      expense.amount ?? null,
      expense.target_date ?? null,
      expense.wallet_id ?? null,
      expense.to_wallet_id ?? null,
      expense.category_id ?? null,
      expense.planned_type ?? null,
      expense.installment_current ?? null,
      expense.installment_total ?? null,
      expense.fee ?? null,
      expense.parent_tx_id ?? null,
      expense.status ?? null,
      expense.actual_amount ?? null,
      expense.note ?? null,
      expense.id,
    ]
  );
}

export interface ExecutePlannedExpenseParams {
  id: string;
  actualAmount: number;
  walletId: string;
  transactedAt?: string;
  note?: string;
}

async function executePlannedExpenseInternal(
  db: SQLite.SQLiteDatabase,
  params: ExecutePlannedExpenseParams
): Promise<void> {
  const planned = await db.getFirstAsync<PlannedExpense>(
    'SELECT * FROM planned_expenses WHERE id = ?',
    [params.id]
  );
  if (!planned) throw new Error('Khoản dự chi không tồn tại');
  if (planned.status === 'executed') return;

  const cleanActualAmount = Math.round(params.actualAmount);
  if (isNaN(cleanActualAmount) || cleanActualAmount <= 0) {
    throw new Error('Số tiền thực tế phải lớn hơn 0');
  }

  const now = new Date().toISOString();
  const transactedAt = normalizeToIsoString(params.transactedAt || now);
  const txId = generateId('tx');

  if (planned.planned_type === 'credit_payment' && planned.to_wallet_id) {
    if (params.walletId === planned.to_wallet_id) {
      throw new Error('Ví thanh toán không thể trùng với thẻ tín dụng cần trả');
    }
  }

  // 1. Cập nhật trạng thái khoản dự chi thành 'executed'
  await db.runAsync(
    `UPDATE planned_expenses
     SET status = 'executed',
         actual_amount = ?,
         wallet_id = ?
     WHERE id = ?`,
    [cleanActualAmount, params.walletId, params.id]
  );

  if (planned.planned_type === 'credit_payment' && planned.to_wallet_id) {
    // 2a. Nếu là trả nợ thẻ tín dụng: Chuyển tiền từ ví nguồn (Ngân hàng) sang ví đích (Thẻ tín dụng)
    await db.runAsync(
      'UPDATE wallets SET balance = balance - ? WHERE id = ?',
      [cleanActualAmount, params.walletId]
    );
    await db.runAsync(
      'UPDATE wallets SET balance = balance + ? WHERE id = ?',
      [cleanActualAmount, planned.to_wallet_id]
    );

    // 3a. Thêm giao dịch chuyển tiền (Transfer)
    await db.runAsync(
      `INSERT INTO transactions (id, type, amount, wallet_id, to_wallet_id, category_id, note, transacted_at, created_at)
       VALUES (?, 'transfer', ?, ?, ?, ?, ?, ?, ?)`,
      [
        txId,
        cleanActualAmount,
        params.walletId,
        planned.to_wallet_id,
        planned.category_id || null,
        `[Thanh toán thẻ] ${planned.title}${params.note ? ` - ${params.note}` : ''}`.trim(),
        transactedAt,
        now,
      ]
    );
  } else {
    // 2b. Chi tiêu thực tế thông thường
    await db.runAsync(
      'UPDATE wallets SET balance = balance - ? WHERE id = ?',
      [cleanActualAmount, params.walletId]
    );

    // 3b. Thêm giao dịch chi tiêu thực tế
    await db.runAsync(
      `INSERT INTO transactions (id, type, amount, wallet_id, to_wallet_id, category_id, note, transacted_at, created_at)
       VALUES (?, 'expense', ?, ?, NULL, ?, ?, ?, ?)`,
      [
        txId,
        cleanActualAmount,
        params.walletId,
        planned.category_id || null,
        `[Dự chi] ${planned.title}${params.note ? ` - ${params.note}` : ''}`.trim(),
        transactedAt,
        now,
      ]
    );
  }
}

export async function executePlannedExpense(
  db: SQLite.SQLiteDatabase,
  params: ExecutePlannedExpenseParams
): Promise<void> {
  await db.withTransactionAsync(async () => {
    await executePlannedExpenseInternal(db, params);
  });
}

export async function executePlannedExpensesBatch(
  db: SQLite.SQLiteDatabase,
  items: ExecutePlannedExpenseParams[]
): Promise<void> {
  if (!items || items.length === 0) return;
  await db.withTransactionAsync(async () => {
    for (const item of items) {
      await executePlannedExpenseInternal(db, item);
    }
  });
}

export async function createCreditExpenseWithPlan(
  db: SQLite.SQLiteDatabase,
  params: {
    creditWalletId: string;
    amount: number;
    categoryId?: string | null;
    note?: string;
    transactedAt: string;
    isInstallment?: boolean;
    installmentCount?: number;
    paidInstallmentCount?: number;
    feePerInstallment?: number;
    firstDueDate: string; // YYYY-MM-DD (Hạn trả của kỳ tiếp theo chưa thanh toán)
    image_uris?: string[] | string | null;
    items?: string | null;
  }
): Promise<void> {
  await db.withTransactionAsync(async () => {
    const now = new Date().toISOString();
    const txId = generateId('tx');
    const creditWallet = await getWalletById(db, params.creditWalletId);
    if (!creditWallet) throw new Error('Ví thẻ tín dụng không tồn tại');

    const cleanAmount = Math.round(params.amount);
    if (isNaN(cleanAmount) || cleanAmount <= 0) {
      throw new Error('Số tiền chi tiêu thẻ tín dụng phải lớn hơn 0');
    }
    const isInstallment = !!params.isInstallment && (params.installmentCount || 1) > 1;
    const count = isInstallment ? (params.installmentCount || 1) : 1;
    const paidCount = isInstallment ? Math.min(count - 1, Math.max(0, params.paidInstallmentCount || 0)) : 0;
    const fee = isInstallment ? Math.round(params.feePerInstallment || 0) : 0;
    const totalFee = fee * count;

    const basePrincipalPerTerm = Math.floor(cleanAmount / count);
    const remainder = cleanAmount - (basePrincipalPerTerm * (count - 1));

    // Tính tổng dư nợ các kỳ CHƯA thanh toán còn lại
    let remainingCreditAmount = 0;
    for (let i = paidCount + 1; i <= count; i++) {
      const termPrincipal = i === count ? remainder : basePrincipalPerTerm;
      remainingCreditAmount += (termPrincipal + fee);
    }

    // 1. Giảm hạn mức (Tăng dư nợ) ví thẻ tín dụng bằng số tiền các kỳ CHƯA thanh toán
    await db.runAsync(
      'UPDATE wallets SET balance = balance - ? WHERE id = ?',
      [remainingCreditAmount, params.creditWalletId]
    );

    // 2. Tạo giao dịch chi tiêu thẻ tín dụng
    let txNote = params.note || '';
    if (isInstallment) {
      if (paidCount > 0) {
        txNote = `${params.note ? params.note + ' ' : ''}[Trả góp ${count} kỳ (Đã trả trước ${paidCount} kỳ) - Còn lại ${count - paidCount} kỳ: ${remainingCreditAmount.toLocaleString('vi-VN')}₫]`.trim();
      } else {
        txNote = `${params.note ? params.note + ' ' : ''}[Trả góp ${count} kỳ - Phí ${totalFee.toLocaleString('vi-VN')}₫]`.trim();
      }
    }

    let serializedUris: string | null = null;
    if (Array.isArray(params.image_uris)) {
      serializedUris = params.image_uris.length > 0 ? JSON.stringify(params.image_uris) : null;
    } else if (typeof params.image_uris === 'string' && params.image_uris.trim()) {
      serializedUris = params.image_uris.trim();
    }

    await db.runAsync(
      `INSERT INTO transactions (id, type, amount, wallet_id, to_wallet_id, category_id, note, transacted_at, created_at, image_uris, items)
       VALUES (?, 'expense', ?, ?, NULL, ?, ?, ?, ?, ?, ?)`,
      [
        txId,
        remainingCreditAmount,
        params.creditWalletId,
        params.categoryId || null,
        txNote,
        normalizeToIsoString(params.transactedAt),
        now,
        serializedUris,
        params.items || null,
      ]
    );

    // 3. Tạo các bản ghi planned_expenses cho các kỳ CHƯA thanh toán (từ kỳ paidCount + 1 đến count)
    const parts = params.firstDueDate.split('-');
    const y = parseInt(parts[0], 10);
    const m = parseInt(parts[1], 10);
    const d = parseInt(parts[2], 10);

    for (let i = paidCount + 1; i <= count; i++) {
      const planId = generateId('plan');
      const termPrincipal = i === count ? remainder : basePrincipalPerTerm;
      const termTotal = termPrincipal + fee;

      // Kỳ paidCount + 1 sẽ có hạn là firstDueDate (+ 0 tháng), các kỳ tiếp theo là + 1, + 2, ...
      const monthOffset = i - (paidCount + 1);
      const targetDateObj = new Date(y, (m - 1) + monthOffset, d);
      const targetDate = [
        targetDateObj.getFullYear(),
        String(targetDateObj.getMonth() + 1).padStart(2, '0'),
        String(targetDateObj.getDate()).padStart(2, '0')
      ].join('-');

      const cleanTitle = (params.note || 'Chi tiêu').trim();
      const planTitle = cleanTitle;

      let planNote = '';
      if (isInstallment && fee > 0) {
        planNote = `Phí kỳ: ${fee.toLocaleString('vi-VN')}₫ (Gốc: ${termPrincipal.toLocaleString('vi-VN')}₫)`;
      }

      await db.runAsync(
        `INSERT INTO planned_expenses (
           id, title, amount, target_date, wallet_id, to_wallet_id, category_id,
           planned_type, installment_current, installment_total, fee, parent_tx_id,
           status, note, created_at
         ) VALUES (?, ?, ?, ?, NULL, ?, ?, 'credit_payment', ?, ?, ?, ?, 'pending', ?, ?)`,
        [
          planId,
          planTitle,
          termTotal,
          targetDate,
          params.creditWalletId,
          params.categoryId || null,
          isInstallment ? i : null,
          isInstallment ? count : null,
          fee,
          txId,
          planNote || null,
          now,
        ]
      );
    }
  });
}

export async function deletePlannedExpense(
  db: SQLite.SQLiteDatabase,
  id: string
): Promise<void> {
  await db.runAsync('DELETE FROM planned_expenses WHERE id = ?', [id]);
}

export async function getPlannedExpensesByParentTxId(
  db: SQLite.SQLiteDatabase,
  parentTxId: string
): Promise<PlannedExpense[]> {
  return await db.getAllAsync<PlannedExpense>(
    `SELECT pe.*,
            w.name as wallet_name, w.color as wallet_color, w.icon as wallet_icon,
            tw.name as to_wallet_name, tw.color as to_wallet_color, tw.icon as to_wallet_icon,
            c.name as category_name, c.icon as category_icon, c.color as category_color
     FROM planned_expenses pe
     LEFT JOIN wallets w ON pe.wallet_id = w.id
     LEFT JOIN wallets tw ON pe.to_wallet_id = tw.id
     LEFT JOIN categories c ON pe.category_id = c.id
     WHERE pe.parent_tx_id = ?
     ORDER BY pe.installment_current ASC, pe.target_date ASC`,
    [parentTxId]
  );
}

export async function updateCreditTransactionDueDate(
  db: SQLite.SQLiteDatabase,
  params: {
    txId: string;
    newFirstDueDate: string; // YYYY-MM-DD
  }
): Promise<void> {
  await db.withTransactionAsync(async () => {
    const plans = await db.getAllAsync<PlannedExpense>(
      'SELECT * FROM planned_expenses WHERE parent_tx_id = ? ORDER BY installment_current ASC, target_date ASC',
      [params.txId]
    );
    if (plans.length === 0) return;

    const pendingPlans = plans.filter(p => p.status === 'pending');
    if (pendingPlans.length === 0) return;

    const parts = params.newFirstDueDate.split('-');
    const y = parseInt(parts[0], 10);
    const m = parseInt(parts[1], 10);
    const d = parseInt(parts[2], 10);

    for (let i = 0; i < pendingPlans.length; i++) {
      const plan = pendingPlans[i];
      const targetDateObj = new Date(y, (m - 1) + i, d);
      const targetDate = [
        targetDateObj.getFullYear(),
        String(targetDateObj.getMonth() + 1).padStart(2, '0'),
        String(targetDateObj.getDate()).padStart(2, '0')
      ].join('-');

      await db.runAsync(
        'UPDATE planned_expenses SET target_date = ? WHERE id = ?',
        [targetDate, plan.id]
      );
    }
  });
}

// ==================== CONTACT QUERIES ====================

export async function getContacts(db: SQLite.SQLiteDatabase): Promise<ContactPerson[]> {
  return await db.getAllAsync<ContactPerson>(
    'SELECT * FROM contacts ORDER BY name ASC'
  );
}

export async function createContact(
  db: SQLite.SQLiteDatabase,
  contact: Omit<ContactPerson, 'created_at'>
): Promise<void> {
  const now = new Date().toISOString();
  await db.runAsync(
    `INSERT INTO contacts (id, name, phone, note, created_at)
     VALUES (?, ?, ?, ?, ?)`,
    [
      contact.id,
      contact.name.trim(),
      contact.phone?.trim() || null,
      contact.note?.trim() || null,
      now,
    ]
  );
}

export async function updateContact(
  db: SQLite.SQLiteDatabase,
  contact: Partial<ContactPerson> & { id: string }
): Promise<void> {
  const fields: string[] = [];
  const params: any[] = [];

  if (contact.name !== undefined) {
    fields.push('name = ?');
    params.push(contact.name.trim());
  }
  if (contact.phone !== undefined) {
    fields.push('phone = ?');
    params.push(contact.phone?.trim() || null);
  }
  if (contact.note !== undefined) {
    fields.push('note = ?');
    params.push(contact.note?.trim() || null);
  }

  if (fields.length === 0) return;

  params.push(contact.id);
  await db.runAsync(
    `UPDATE contacts SET ${fields.join(', ')} WHERE id = ?`,
    params
  );
}

export async function deleteContact(
  db: SQLite.SQLiteDatabase,
  id: string
): Promise<void> {
  await db.runAsync('DELETE FROM contacts WHERE id = ?', [id]);
}

export async function getRecentDebtPersons(
  db: SQLite.SQLiteDatabase
): Promise<Array<{ name: string; phone?: string | null }>> {
  const rows = await db.getAllAsync<{ person_name: string; person_phone: string | null }>(
    `SELECT person_name, person_phone, MAX(created_at) as last_seen
     FROM debts
     WHERE person_name IS NOT NULL AND TRIM(person_name) != ''
     GROUP BY TRIM(person_name)
     ORDER BY last_seen DESC
     LIMIT 20`
  );
  return rows.map(r => ({
    name: r.person_name.trim(),
    phone: r.person_phone?.trim() || null,
  }));
}

// ==================== SMART PAYEE MAPPING (QUY TẮC HỌC NGƯỜI NHẬN) ====================

export const SMART_PAYEE_MAPPING_SETTING_KEY = 'smart_payee_mapping_enabled';

export async function getSmartPayeeMappingEnabled(
  db: SQLite.SQLiteDatabase
): Promise<boolean> {
  const val = await getAppSetting(db, SMART_PAYEE_MAPPING_SETTING_KEY, 'true');
  return val === 'true';
}

export async function setSmartPayeeMappingEnabled(
  db: SQLite.SQLiteDatabase,
  enabled: boolean
): Promise<void> {
  await setAppSetting(db, SMART_PAYEE_MAPPING_SETTING_KEY, enabled ? 'true' : 'false');
}

/**
 * Chuẩn hóa tên người nhận chuyển khoản / thụ hưởng:
 * Loại bỏ dấu tiếng Việt, ký tự đặc biệt và các tiền tố ngân hàng phổ biến
 * Ví dụ: "Chuyển khoản đến Nguyễn Văn A" -> "NGUYEN VAN A"
 */
export function cleanPayeeName(name: string): string {
  if (!name) return '';
  let cleaned = name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd');

  // Xóa các tiền tố thường gặp trên bill chuyển khoản ngân hàng
  cleaned = cleaned
    .replace(/\b(chuyen khoan den|chuyen tien cho|chuyen den|nguoi nhan|nguoi thu huong|ben nhan|tai khoan nhan|stk nhan|stk|tk)\b/gi, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  return cleaned.toUpperCase();
}

/**
 * Tìm mapping theo tên người nhận hoặc số tài khoản ngân hàng
 */
export async function findPayeeMapping(
  db: SQLite.SQLiteDatabase,
  payeeName?: string | null,
  accountNumber?: string | null
): Promise<PayeeMapping | null> {
  // 1. Ưu tiên tìm chính xác theo số tài khoản nếu có
  if (accountNumber && accountNumber.trim().length >= 6) {
    const cleanAcc = accountNumber.trim().replace(/[^0-9]/g, '');
    if (cleanAcc.length >= 6) {
      const byAcc = await db.getFirstAsync<PayeeMapping>(
        'SELECT * FROM payee_mappings WHERE account_number = ? ORDER BY use_count DESC LIMIT 1',
        [cleanAcc]
      );
      if (byAcc) return byAcc;
    }
  }

  // 2. Tìm theo tên người nhận đã chuẩn hóa
  if (!payeeName) return null;
  const cleaned = cleanPayeeName(payeeName);
  if (cleaned.length < 2) return null;

  // 2A. Khớp chính xác tên chuẩn hóa
  const exactMatch = await db.getFirstAsync<PayeeMapping>(
    'SELECT * FROM payee_mappings WHERE payee_name = ? ORDER BY use_count DESC LIMIT 1',
    [cleaned]
  );
  if (exactMatch) return exactMatch;

  // 2B. Khớp tương đối nếu tên có ít nhất 2 từ (e.g. "NGUYEN VAN A" vs "NGUYEN VAN A VCB")
  if (cleaned.includes(' ')) {
    const fuzzyMatch = await db.getFirstAsync<PayeeMapping>(
      'SELECT * FROM payee_mappings WHERE payee_name LIKE ? OR ? LIKE ("%" || payee_name || "%") ORDER BY use_count DESC LIMIT 1',
      [`%${cleaned}%`, cleaned]
    );
    if (fuzzyMatch) return fuzzyMatch;
  }

  return null;
}

/**
 * Học hoặc cập nhật quy tắc người nhận khi người dùng lưu/sửa giao dịch
 */
export async function upsertPayeeMapping(
  db: SQLite.SQLiteDatabase,
  params: {
    payee_name: string;
    payee_display_name?: string | null;
    account_number?: string | null;
    bank_name?: string | null;
    note: string;
    category_id?: string | null;
    wallet_id?: string | null;
  }
): Promise<void> {
  const isEnabled = await getSmartPayeeMappingEnabled(db);
  if (!isEnabled) return;

  const cleanedName = cleanPayeeName(params.payee_name);
  if (cleanedName.length < 2) return;

  const note = (params.note || '').trim();
  if (note.length === 0) return;

  const cleanAcc = params.account_number ? params.account_number.trim().replace(/[^0-9]/g, '') : null;
  const now = new Date().toISOString();

  // Kiểm tra xem đã có mapping của người này chưa
  const existing = await findPayeeMapping(db, cleanedName, cleanAcc);

  if (existing) {
    // Đọc lịch sử các ghi chú gần đây
    let recentList: Array<{ note: string; count: number }> = [];
    try {
      if (existing.recent_notes) {
        recentList = JSON.parse(existing.recent_notes);
      }
    } catch {}

    const foundNoteIdx = recentList.findIndex(item => item.note.toLowerCase() === note.toLowerCase());
    if (foundNoteIdx >= 0) {
      recentList[foundNoteIdx].count += 1;
    } else {
      recentList.unshift({ note, count: 1 });
    }
    // Giữ tối đa 5 ghi chú phổ biến nhất
    recentList.sort((a, b) => b.count - a.count);
    recentList = recentList.slice(0, 5);

    await db.runAsync(
      `UPDATE payee_mappings
       SET suggested_note = ?,
           suggested_category_id = COALESCE(?, suggested_category_id),
           suggested_wallet_id = COALESCE(?, suggested_wallet_id),
           payee_display_name = COALESCE(?, payee_display_name),
           account_number = COALESCE(?, account_number),
           bank_name = COALESCE(?, bank_name),
           use_count = use_count + 1,
           recent_notes = ?,
           last_used_at = ?
       WHERE id = ?`,
      [
        note,
        params.category_id || null,
        params.wallet_id || null,
        params.payee_display_name || null,
        cleanAcc || null,
        params.bank_name || null,
        JSON.stringify(recentList),
        now,
        existing.id,
      ]
    );
  } else {
    // Thêm mới
    const id = generateId('payee');
    const recentList = [{ note, count: 1 }];

    await db.runAsync(
      `INSERT INTO payee_mappings (
         id, payee_name, payee_display_name, account_number, bank_name,
         suggested_note, suggested_category_id, suggested_wallet_id,
         use_count, recent_notes, last_used_at, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`,
      [
        id,
        cleanedName,
        params.payee_display_name || params.payee_name.trim(),
        cleanAcc || null,
        params.bank_name || null,
        note,
        params.category_id || null,
        params.wallet_id || null,
        JSON.stringify(recentList),
        now,
        now,
      ]
    );
  }
}

/**
 * Lấy danh sách toàn bộ các quy tắc người nhận đã học
 */
export async function getAllPayeeMappings(
  db: SQLite.SQLiteDatabase
): Promise<PayeeMapping[]> {
  return await db.getAllAsync<PayeeMapping>(
    'SELECT * FROM payee_mappings ORDER BY use_count DESC, last_used_at DESC'
  );
}

/**
 * Xóa một quy tắc người nhận
 */
export async function deletePayeeMapping(
  db: SQLite.SQLiteDatabase,
  id: string
): Promise<void> {
  await db.runAsync('DELETE FROM payee_mappings WHERE id = ?', [id]);
}


