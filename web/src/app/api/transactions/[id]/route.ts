import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiUser } from '@/lib/auth';
import { getDb } from '@/lib/mongodb';
import type { TransactionDoc, WalletDoc } from '@/lib/types';

const updateTxSchema = z.object({
  type: z.enum(['expense', 'income', 'transfer']).optional(),
  amount: z.number().finite().positive('Số tiền phải lớn hơn 0').optional(),
  wallet_id: z.string().min(1).optional(),
  to_wallet_id: z.string().nullable().optional(),
  category_id: z.string().nullable().optional(),
  note: z.string().max(500).nullable().optional(),
  transacted_at: z.string().min(1).optional(),
  is_amortized: z.number().int().min(0).max(1).optional(),
  image_uris: z.array(z.string().url()).max(5).nullable().optional(),
});

async function applyBalanceEffect(
  db: Awaited<ReturnType<typeof getDb>>,
  userId: string,
  tx: Pick<TransactionDoc, 'type' | 'amount' | 'wallet_id' | 'to_wallet_id'>,
  direction: 1 | -1
) {
  const walletsCol = db.collection<WalletDoc>('wallets');
  if (tx.type === 'expense') {
    await walletsCol.updateOne(
      { userId, id: tx.wallet_id },
      { $inc: { balance: -tx.amount * direction } }
    );
  } else if (tx.type === 'income') {
    await walletsCol.updateOne(
      { userId, id: tx.wallet_id },
      { $inc: { balance: tx.amount * direction } }
    );
  } else if (tx.type === 'transfer' && tx.to_wallet_id) {
    await Promise.all([
      walletsCol.updateOne(
        { userId, id: tx.wallet_id },
        { $inc: { balance: -tx.amount * direction } }
      ),
      walletsCol.updateOne(
        { userId, id: tx.to_wallet_id },
        { $inc: { balance: tx.amount * direction } }
      ),
    ]);
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiUser();
  if (auth.error) return auth.error;

  const { id } = await context.params;
  if (!id) {
    return NextResponse.json({ error: 'Thiếu mã giao dịch.' }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Dữ liệu gửi lên không hợp lệ.' }, { status: 400 });
  }

  const parsed = updateTxSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Dữ liệu giao dịch không hợp lệ.' },
      { status: 400 }
    );
  }

  const db = await getDb();
  const txCol = db.collection<TransactionDoc>('transactions');
  const existing = await txCol.findOne({ userId: auth.user.id, id }, { projection: { _id: 0 } });
  if (!existing) {
    return NextResponse.json({ error: 'Không tìm thấy giao dịch.' }, { status: 404 });
  }

  if (existing.type === 'adjustment' || existing.type.startsWith('debt_')) {
    return NextResponse.json(
      { error: 'Loại giao dịch này chưa hỗ trợ chỉnh sửa trực tiếp.' },
      { status: 400 }
    );
  }

  const nextType = parsed.data.type ?? existing.type;
  const nextAmount = parsed.data.amount ?? existing.amount;
  const nextWalletId = parsed.data.wallet_id ?? existing.wallet_id;
  const nextToWalletId =
    nextType === 'transfer' ? (parsed.data.to_wallet_id ?? existing.to_wallet_id ?? null) : null;
  const nextCategoryId =
    nextType === 'transfer' ? null : (parsed.data.category_id !== undefined ? parsed.data.category_id : existing.category_id ?? null);

  if (nextType === 'transfer' && (!nextToWalletId || nextToWalletId === nextWalletId)) {
    return NextResponse.json(
      { error: 'Chuyển khoản cần chọn ví đích khác ví nguồn.' },
      { status: 400 }
    );
  }

  const walletsCol = db.collection<WalletDoc>('wallets');
  const sourceWallet = await walletsCol.findOne({ userId: auth.user.id, id: nextWalletId });
  if (!sourceWallet) {
    return NextResponse.json({ error: 'Không tìm thấy ví nguồn.' }, { status: 404 });
  }
  if (nextType === 'transfer' && nextToWalletId) {
    const destWallet = await walletsCol.findOne({ userId: auth.user.id, id: nextToWalletId });
    if (!destWallet) {
      return NextResponse.json({ error: 'Không tìm thấy ví đích.' }, { status: 404 });
    }
  }

  const updatedFields: Partial<TransactionDoc> = {
    type: nextType,
    amount: nextAmount,
    wallet_id: nextWalletId,
    to_wallet_id: nextToWalletId,
    category_id: nextCategoryId,
    note: parsed.data.note !== undefined ? (parsed.data.note?.trim() || null) : existing.note,
    transacted_at: parsed.data.transacted_at ?? existing.transacted_at,
    is_amortized: parsed.data.is_amortized ?? existing.is_amortized ?? 0,
    image_uris:
      parsed.data.image_uris !== undefined
        ? parsed.data.image_uris && parsed.data.image_uris.length > 0
          ? parsed.data.image_uris
          : null
        : existing.image_uris ?? null,
  };

  await applyBalanceEffect(db, auth.user.id, existing, -1);
  const updated = await txCol.findOneAndUpdate(
    { userId: auth.user.id, id },
    { $set: updatedFields },
    { returnDocument: 'after', projection: { _id: 0 } }
  );
  await applyBalanceEffect(
    db,
    auth.user.id,
    {
      type: nextType,
      amount: nextAmount,
      wallet_id: nextWalletId,
      to_wallet_id: nextToWalletId,
    },
    1
  );

  return NextResponse.json({ transaction: updated });
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiUser();
  if (auth.error) return auth.error;

  const { id } = await context.params;
  if (!id) {
    return NextResponse.json({ error: 'Thiếu mã giao dịch.' }, { status: 400 });
  }

  const db = await getDb();
  const txCol = db.collection<TransactionDoc>('transactions');
  const existing = await txCol.findOne({ userId: auth.user.id, id }, { projection: { _id: 0 } });
  if (!existing) {
    return NextResponse.json({ error: 'Không tìm thấy giao dịch.' }, { status: 404 });
  }

  await applyBalanceEffect(db, auth.user.id, existing, -1);
  await txCol.deleteOne({ userId: auth.user.id, id });

  return NextResponse.json({ ok: true });
}
