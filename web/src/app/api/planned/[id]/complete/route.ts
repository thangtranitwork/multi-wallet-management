import { NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { requireApiUser } from '@/lib/auth';
import { getDb } from '@/lib/mongodb';
import type { PlannedExpenseDoc, TransactionDoc, WalletDoc } from '@/lib/types';

const completeSchema = z.object({
  wallet_id: z.string().min(1, 'Vui lòng chọn ví thanh toán').optional(),
  actual_amount: z.number().finite().positive().optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiUser();
  if (auth.error) return auth.error;

  const { id } = await context.params;
  let body: unknown = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }

  const parsed = completeSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Dữ liệu không hợp lệ.' },
      { status: 400 }
    );
  }

  const db = await getDb();
  const plannedCol = db.collection<PlannedExpenseDoc>('planned_expenses');
  const item = await plannedCol.findOne({ userId: auth.user.id, id });
  if (!item) {
    return NextResponse.json({ error: 'Không tìm thấy khoản dự chi.' }, { status: 404 });
  }
  if (item.status !== 'pending') {
    return NextResponse.json({ error: 'Khoản dự chi này đã được xử lý.' }, { status: 400 });
  }

  const walletId = parsed.data.wallet_id || item.wallet_id;
  if (!walletId) {
    return NextResponse.json(
      { error: 'Cần chọn ví thanh toán trước khi tất toán.' },
      { status: 400 }
    );
  }

  const walletsCol = db.collection<WalletDoc>('wallets');
  const wallet = await walletsCol.findOne({ userId: auth.user.id, id: walletId });
  if (!wallet) {
    return NextResponse.json({ error: 'Không tìm thấy ví thanh toán.' }, { status: 404 });
  }

  const finalAmount = parsed.data.actual_amount ?? item.amount;
  const now = new Date().toISOString();

  let txType: TransactionDoc['type'] = 'expense';
  if (item.planned_type === 'income') {
    txType = 'income';
  } else if (item.planned_type === 'transfer' || (item.planned_type === 'credit_payment' && item.to_wallet_id)) {
    txType = 'transfer';
  }

  const tx: TransactionDoc = {
    id: randomUUID(),
    userId: auth.user.id,
    type: txType,
    amount: finalAmount,
    wallet_id: walletId,
    to_wallet_id: txType === 'transfer' ? item.to_wallet_id || null : null,
    category_id: txType === 'transfer' ? null : item.category_id || null,
    note: item.title,
    transacted_at: now,
    created_at: now,
  };

  await db.collection<TransactionDoc>('transactions').insertOne(tx);
  if (txType === 'expense') {
    await walletsCol.updateOne({ userId: auth.user.id, id: walletId }, { $inc: { balance: -finalAmount } });
  } else if (txType === 'income') {
    await walletsCol.updateOne({ userId: auth.user.id, id: walletId }, { $inc: { balance: finalAmount } });
  } else if (txType === 'transfer' && item.to_wallet_id) {
    await Promise.all([
      walletsCol.updateOne({ userId: auth.user.id, id: walletId }, { $inc: { balance: -finalAmount } }),
      walletsCol.updateOne({ userId: auth.user.id, id: item.to_wallet_id }, { $inc: { balance: finalAmount } }),
    ]);
  }

  const updated = await plannedCol.findOneAndUpdate(
    { userId: auth.user.id, id },
    { $set: { status: 'completed', actual_amount: finalAmount } },
    { returnDocument: 'after', projection: { _id: 0 } }
  );

  return NextResponse.json({ planned: updated, transaction: tx });
}
