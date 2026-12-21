import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiUser } from '@/lib/auth';
import { getDb } from '@/lib/mongodb';
import type { TransactionDoc, WalletDoc } from '@/lib/types';

const updateWalletSchema = z.object({
  name: z.string().min(1, 'Vui lòng nhập tên ví').max(80).optional(),
  type: z.enum(['cash', 'bank', 'e_wallet', 'credit', 'savings']).optional(),
  balance: z.number().finite().optional(),
  credit_limit: z.number().finite().min(0).optional(),
  color: z.string().min(1).optional(),
  icon: z.string().min(1).optional(),
  is_excluded: z.number().int().min(0).max(1).optional(),
  statement_day: z.number().int().min(1).max(31).nullable().optional(),
  due_day: z.number().int().min(1).max(31).nullable().optional(),
  bank_bin: z.string().max(20).nullable().optional(),
  bank_account: z.string().max(50).nullable().optional(),
  note: z.string().max(500).nullable().optional(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiUser();
  if (auth.error) return auth.error;

  const { id } = await context.params;
  if (!id) {
    return NextResponse.json({ error: 'Thiếu mã ví.' }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Dữ liệu gửi lên không hợp lệ.' }, { status: 400 });
  }

  const parsed = updateWalletSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Dữ liệu ví không hợp lệ.' },
      { status: 400 }
    );
  }

  const updates = parsed.data;
  if (Object.keys(updates).length === 0) {
    return NextResponse.json({ error: 'Không có trường nào để cập nhật.' }, { status: 400 });
  }

  const db = await getDb();
  const result = await db.collection<WalletDoc>('wallets').findOneAndUpdate(
    { userId: auth.user.id, id },
    { $set: updates },
    { returnDocument: 'after', projection: { _id: 0 } }
  );

  if (!result) {
    return NextResponse.json({ error: 'Không tìm thấy ví.' }, { status: 404 });
  }

  return NextResponse.json({ wallet: result });
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiUser();
  if (auth.error) return auth.error;

  const { id } = await context.params;
  if (!id) {
    return NextResponse.json({ error: 'Thiếu mã ví.' }, { status: 400 });
  }

  const db = await getDb();
  const txCount = await db.collection<TransactionDoc>('transactions').countDocuments({
    userId: auth.user.id,
    $or: [{ wallet_id: id }, { to_wallet_id: id }],
  });

  if (txCount > 0) {
    return NextResponse.json(
      { error: 'Không thể xoá ví đang có giao dịch liên quan.' },
      { status: 409 }
    );
  }

  const deleted = await db
    .collection<WalletDoc>('wallets')
    .deleteOne({ userId: auth.user.id, id });

  if (deleted.deletedCount === 0) {
    return NextResponse.json({ error: 'Không tìm thấy ví.' }, { status: 404 });
  }

  return NextResponse.json({ ok: true });
}
