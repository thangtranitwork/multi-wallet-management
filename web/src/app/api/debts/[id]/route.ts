import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiUser } from '@/lib/auth';
import { getDb } from '@/lib/mongodb';
import type { DebtDoc, DebtPaymentDoc } from '@/lib/types';

const updateDebtSchema = z.object({
  person_name: z.string().min(1).max(100).optional(),
  person_phone: z.string().max(30).nullable().optional(),
  due_date: z.string().nullable().optional(),
  note: z.string().max(500).nullable().optional(),
  status: z.enum(['active', 'partially_paid', 'settled']).optional(),
});

export async function PATCH(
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

  const parsed = updateDebtSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Dữ liệu cập nhật không hợp lệ.' },
      { status: 400 }
    );
  }

  if (Object.keys(parsed.data).length === 0) {
    return NextResponse.json({ error: 'Không có trường nào để cập nhật.' }, { status: 400 });
  }

  const db = await getDb();
  const updated = await db.collection<DebtDoc>('debts').findOneAndUpdate(
    { userId: auth.user.id, id },
    { $set: parsed.data },
    { returnDocument: 'after', projection: { _id: 0 } }
  );

  if (!updated) {
    return NextResponse.json({ error: 'Không tìm thấy khoản nợ.' }, { status: 404 });
  }

  return NextResponse.json({ debt: updated });
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiUser();
  if (auth.error) return auth.error;

  const { id } = await context.params;
  const db = await getDb();

  const deleted = await db.collection<DebtDoc>('debts').deleteOne({ userId: auth.user.id, id });
  if (deleted.deletedCount === 0) {
    return NextResponse.json({ error: 'Không tìm thấy khoản nợ.' }, { status: 404 });
  }

  await db.collection<DebtPaymentDoc>('debt_payments').deleteMany({ userId: auth.user.id, debt_id: id });
  return NextResponse.json({ ok: true });
}
