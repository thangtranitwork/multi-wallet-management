import { NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { requireApiUser } from '@/lib/auth';
import { getDb } from '@/lib/mongodb';
import type { TransactionDoc, WalletDoc } from '@/lib/types';

const adjustSchema = z.object({
  new_balance: z.number().finite('Số dư mới không hợp lệ'),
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

  const parsed = adjustSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Số dư điều chỉnh không hợp lệ.' },
      { status: 400 }
    );
  }

  const db = await getDb();
  const walletsCol = db.collection<WalletDoc>('wallets');
  const wallet = await walletsCol.findOne({ userId: auth.user.id, id });
  if (!wallet) {
    return NextResponse.json({ error: 'Không tìm thấy ví.' }, { status: 404 });
  }

  const delta = parsed.data.new_balance - wallet.balance;
  if (delta === 0) {
    return NextResponse.json({ error: 'Số dư mới trùng với số dư hiện tại.' }, { status: 400 });
  }

  const now = new Date().toISOString();
  const updatedWallet = await walletsCol.findOneAndUpdate(
    { userId: auth.user.id, id },
    { $set: { balance: parsed.data.new_balance } },
    { returnDocument: 'after', projection: { _id: 0 } }
  );

  const tx: TransactionDoc = {
    id: randomUUID(),
    userId: auth.user.id,
    type: 'adjustment',
    amount: Math.abs(delta),
    balance_delta: delta,
    wallet_id: id,
    note: parsed.data.note?.trim() || 'Điều chỉnh số dư',
    transacted_at: now,
    created_at: now,
  };
  await db.collection<TransactionDoc>('transactions').insertOne(tx);

  return NextResponse.json({ wallet: updatedWallet, transaction: tx });
}
