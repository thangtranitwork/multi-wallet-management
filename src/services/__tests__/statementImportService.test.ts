import { describe, it, expect, jest } from '@jest/globals';

jest.mock('expo-file-system/legacy', () => ({}));
jest.mock('expo-sqlite', () => ({}));

import {
  normalizeStatementTitle,
  computeTitleSimilarity,
  deduplicateExtractedItems,
  computeDefaultStatementDueDate,
  matchImportedItemsWithExisting,
  StatementImportedItem,
} from '../statementImportService';
import { PlannedExpense } from '../../types';

describe('statementImportService', () => {
  it('normalizes titles by stripping [k/N] prefix, diacritics, and punctuation', () => {
    expect(normalizeStatementTitle('[1/3] MIIUKA áo chống tia UV bé gái...')).toBe(
      'miiuka ao chong tia uv be gai'
    );
    expect(normalizeStatementTitle('  [5/6]   Dầu gội Head & Shoulders  ')).toBe(
      'dau goi head shoulders'
    );
  });

  it('computes high similarity for truncated vs full titles', () => {
    const score = computeTitleSimilarity(
      '[2/3] Bộ sạc nhanh Baseus EnerFill FE22 70W / 100w 2C +...',
      'Bộ sạc nhanh Baseus EnerFill'
    );
    expect(score).toBeGreaterThanOrEqual(0.8);
  });

  it('deduplicates overlapping items across multiple statement screenshots', () => {
    const raw: StatementImportedItem[] = [
      {
        id: '1',
        title: 'Tai nghe Lenovo EA420 Tai nghe không dây Bluetooth',
        amount: 240449,
        installment_current: null,
        installment_total: null,
      },
      {
        id: '2',
        title: 'Tai nghe Lenovo EA420 Tai nghe không dây Bluetooth',
        amount: 240449,
        installment_current: null,
        installment_total: null,
      },
      {
        id: '3',
        title: 'MIIUKA áo chống tia UV bé gái',
        amount: 56365,
        installment_current: 1,
        installment_total: 3,
      },
    ];

    const deduped = deduplicateExtractedItems(raw);
    expect(deduped).toHaveLength(2);
    expect(deduped.map((i) => i.amount)).toEqual([240449, 56365]);
  });

  it('computes default planned date using statement_day of next month (fallback due_day)', () => {
    expect(computeDefaultStatementDueDate('2026-11', 30, 14)).toBe('2026-12-14');
    expect(computeDefaultStatementDueDate('2026-12', 30, 14)).toBe('2027-01-14');
    expect(computeDefaultStatementDueDate('2026-11', 10, null)).toBe('2026-12-10');
    expect(computeDefaultStatementDueDate('2026-01', null, 31)).toBe('2026-02-28');
    expect(computeDefaultStatementDueDate('2026-11', null, null)).toBe('2026-12-31');
  });

  it('performs idempotent 1-to-1 matching by credit wallet, month, amount, and installment', () => {
    const existing: PlannedExpense[] = [
      {
        id: 'pe_1',
        title: 'MIIUKA áo chống tia UV',
        amount: 56365,
        target_date: '2026-11-10',
        to_wallet_id: 'w_spay',
        planned_type: 'credit_payment',
        installment_current: 1,
        installment_total: 3,
        status: 'pending',
        created_at: '2026-11-01T00:00:00.000Z',
      },
      {
        id: 'pe_other_wallet',
        title: 'Tai nghe Lenovo EA420',
        amount: 240449,
        target_date: '2026-11-10',
        to_wallet_id: 'w_visa',
        planned_type: 'credit_payment',
        status: 'pending',
        created_at: '2026-11-01T00:00:00.000Z',
      },
      {
        id: 'pe_other_month',
        title: 'Bánh tráng',
        amount: 78093,
        target_date: '2026-12-10',
        to_wallet_id: 'w_spay',
        planned_type: 'credit_payment',
        status: 'pending',
        created_at: '2026-11-01T00:00:00.000Z',
      },
      {
        id: 'pe_same_price_1',
        title: 'Áo thun trắng',
        amount: 100000,
        target_date: '2026-11-10',
        to_wallet_id: 'w_spay',
        planned_type: 'credit_payment',
        status: 'executed',
        created_at: '2026-11-01T00:00:00.000Z',
      },
    ];

    const scanned: StatementImportedItem[] = [
      {
        id: 's1',
        title: 'MIIUKA áo chống tia UV bé gái UPF50+',
        amount: 56365,
        installment_current: 1,
        installment_total: 3,
      },
      {
        id: 's2',
        title: 'Tai nghe Lenovo EA420',
        amount: 240449,
        installment_current: null,
        installment_total: null,
      },
      {
        id: 's3',
        title: 'Bánh tráng Tây Ninh',
        amount: 78093,
        installment_current: null,
        installment_total: null,
      },
      {
        id: 's4',
        title: 'Áo thun trắng',
        amount: 100000,
        installment_current: null,
        installment_total: null,
      },
      {
        id: 's5',
        title: 'Quần short đen',
        amount: 100000,
        installment_current: null,
        installment_total: null,
      },
    ];

    const matched = matchImportedItemsWithExisting(
      scanned,
      'w_spay',
      '2026-11',
      existing
    );

    // s1: trùng ví + tháng + số tiền + kỳ 1/3 -> duplicate
    expect(matched[0].isDuplicate).toBe(true);
    expect(matched[0].selected).toBe(false);
    expect(matched[0].matchedPlannedId).toBe('pe_1');

    // s2: khác ví (w_visa) -> không trùng
    expect(matched[1].isDuplicate).toBe(false);
    expect(matched[1].selected).toBe(true);

    // s3: khác tháng (2026-12) -> không trùng
    expect(matched[2].isDuplicate).toBe(false);
    expect(matched[2].selected).toBe(true);

    // s4: khớp 1-1 với pe_same_price_1 (đã executed) -> duplicate
    expect(matched[3].isDuplicate).toBe(true);
    expect(matched[3].selected).toBe(false);
    expect(matched[3].matchedPlannedId).toBe('pe_same_price_1');

    // s5: cùng 100.000đ nhưng pe_same_price_1 đã bị s4 tiêu thụ (1-to-1) -> mới
    expect(matched[4].isDuplicate).toBe(false);
    expect(matched[4].selected).toBe(true);
  });
});
