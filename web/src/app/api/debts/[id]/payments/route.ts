import { NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { requireApiUser } from '@/lib/auth';
import { getDb } from '@/lib/mongodb';
import type { DebtDoc, DebtPaymentDoc, TransactionDoc, WalletDoc } from '@/lib/types';

const paymentSchema = z.object({
  amount: z.number().finite().positive('Số tiền thanh toán phải lớn hơn 0'),
  wallet_id: z.string().nullable().optional(),
  paid_at: z.string().optional(),
  note: z.string().max(500).nullable().optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiUser();
  if (auth.error) return auth.error;

  const { id } = await context.params;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Dữ liệu gửi lên không hợp lệ.' }, { status: 400 });
  }

  const parsed = paymentSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Dữ liệu thanh toán không hợp lệ.' },
      { status: 400 }
    );
  }

  const db = await getDb();
  const debt = await db.collection<DebtDoc>('debts').findOne({ userId: auth.user.id, id });
  if (!debt) {
    return NextResponse.json({ error: 'Không tìm thấy khoản nợ.' }, { status: 404 });
  }
  if (debt.status === 'settled' || debt.remaining_amount <= 0) {
    return NextResponse.json({ error: 'Khoản nợ này đã tất toán.' }, { status: 400 });
  }
  if (parsed.data.amount > debt.remaining_amount) {
    return NextResponse.json(
      { error: 'Số tiền thanh toán vượt quá dư nợ còn lại.' },
      { status: 400 }
    );
  }

  const walletId = parsed.data.wallet_id || null;
  if (walletId) {
    const wallet = await db.collection<WalletDoc>('wallets').findOne({ userId: auth.user.id, id: walletId });
    if (!wallet) {
      return NextResponse.json({ error: 'Không tìm thấy ví thanh toán.' }, { status: 404 });
    }
  }

  const now = new Date().toISOString();
  const paidAt = parsed.data.paid_at || now;
  const payment: DebtPaymentDoc = {
    id: randomUUID(),
    userId: auth.user.id,
    debt_id: debt.id,
    amount: parsed.data.amount,
    wallet_id: walletId,
    paid_at: paidAt,
    note: parsed.data.note?.trim() || null,
  };

  const nextRemaining = Math.max(0, debt.remaining_amount - parsed.data.amount);
  const nextStatus = nextRemaining === 0 ? 'settled' : 'partially_paid';

  await db.collection<DebtPaymentDoc>('debt_payments').insertOne(payment);
  const updatedDebt = await db.collection<DebtDoc>('debts').findOneAndUpdate(
    { userId: auth.user.id, id: debt.id },
    { $set: { remaining_amount: nextRemaining, status: nextStatus } },
    { returnDocument: 'after', projection: { _id: 0 } }
  );

  if (walletId) {
    const delta = debt.type === 'lend' ? parsed.data.amount : -parsed.data.amount;
    await db
      .collection<WalletDoc>('wallets')
      .updateOne({ userId: auth.user.id, id: walletId }, { $inc: { balance: delta } });

    const tx: TransactionDoc = {
      id: randomUUID(),
      userId: auth.user.id,
      type: debt.type === 'lend' ? 'debt_collect' : 'debt_repay',
      amount: parsed.data.amount,
      wallet_id: walletId,
      debt_id: debt.id,
      note: `${debt.type === 'lend' ? 'Thu nợ' : 'Trả nợ'}: ${debt.person_name}${payment.note ? ` - ${payment.note}` : ''}`,
      transacted_at: paidAt,
      created_at: now,
    };
    await db.collection<TransactionDoc>('transactions').insertOne(tx);
  }

  return NextResponse.json({ payment, debt: updatedDebt }, { status: 201 });
}
