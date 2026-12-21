import { NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { requireApiUser } from '@/lib/auth';
import { getDb } from '@/lib/mongodb';
import type { DebtDoc, TransactionDoc, WalletDoc } from '@/lib/types';

const createDebtSchema = z.object({
  type: z.enum(['lend', 'borrow']),
  person_name: z.string().min(1, 'Vui lòng nhập tên người liên quan').max(100),
  person_phone: z.string().max(30).nullable().optional(),
  initial_amount: z.number().finite().positive('Số tiền phải lớn hơn 0'),
  wallet_id: z.string().nullable().optional(),
  due_date: z.string().nullable().optional(),
  note: z.string().max(500).nullable().optional(),
  items: z.string().nullable().optional(),
});

export async function GET() {
  const auth = await requireApiUser();
  if (auth.error) return auth.error;

  const db = await getDb();
  const debts = await db
    .collection<DebtDoc>('debts')
    .find({ userId: auth.user.id }, { projection: { _id: 0 } })
    .sort({ created_at: -1 })
    .toArray();

  return NextResponse.json({ debts });
}

export async function POST(request: Request) {
  const auth = await requireApiUser();
  if (auth.error) return auth.error;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Dữ liệu gửi lên không hợp lệ.' }, { status: 400 });
  }

  const parsed = createDebtSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Dữ liệu khoản nợ không hợp lệ.' },
      { status: 400 }
    );
  }

  const data = parsed.data;
  const db = await getDb();
  const walletId = data.wallet_id || null;

  if (walletId) {
    const wallet = await db.collection<WalletDoc>('wallets').findOne({ userId: auth.user.id, id: walletId });
    if (!wallet) {
      return NextResponse.json({ error: 'Không tìm thấy ví liên kết.' }, { status: 404 });
    }
  }

  const now = new Date().toISOString();
  const debt: DebtDoc = {
    id: randomUUID(),
    userId: auth.user.id,
    type: data.type,
    person_name: data.person_name.trim(),
    person_phone: data.person_phone?.trim() || null,
    initial_amount: data.initial_amount,
    remaining_amount: data.initial_amount,
    wallet_id: walletId,
    due_date: data.due_date || null,
    status: 'active',
    note: data.note?.trim() || null,
    items: data.items || null,
    created_at: now,
  };

  await db.collection<DebtDoc>('debts').insertOne(debt);

  if (walletId) {
    const delta = data.type === 'lend' ? -data.initial_amount : data.initial_amount;
    await db
      .collection<WalletDoc>('wallets')
      .updateOne({ userId: auth.user.id, id: walletId }, { $inc: { balance: delta } });

    const tx: TransactionDoc = {
      id: randomUUID(),
      userId: auth.user.id,
      type: data.type === 'lend' ? 'debt_lend' : 'debt_borrow',
      amount: data.initial_amount,
      wallet_id: walletId,
      debt_id: debt.id,
      note: `${data.type === 'lend' ? 'Cho vay' : 'Đi vay'}: ${debt.person_name}${debt.note ? ` - ${debt.note}` : ''}`,
      transacted_at: now,
      created_at: now,
    };
    await db.collection<TransactionDoc>('transactions').insertOne(tx);
  }

  return NextResponse.json({ debt }, { status: 201 });
}
