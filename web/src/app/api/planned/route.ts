import { NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import dayjs from 'dayjs';
import { z } from 'zod';
import { requireApiUser } from '@/lib/auth';
import { getDb } from '@/lib/mongodb';
import type { PlannedExpenseDoc } from '@/lib/types';

const createPlannedSchema = z.object({
  title: z.string().min(1, 'Vui lòng nhập tiêu đề').max(120),
  amount: z.number().finite().positive('Số tiền phải lớn hơn 0'),
  target_date: z.string().min(1, 'Vui lòng chọn ngày dự chi'),
  wallet_id: z.string().nullable().optional(),
  to_wallet_id: z.string().nullable().optional(),
  category_id: z.string().nullable().optional(),
  planned_type: z.enum(['expense', 'income', 'transfer', 'credit_payment']).default('expense'),
  installment_count: z.number().int().min(1).max(60).optional(),
  fee: z.number().finite().min(0).optional(),
  note: z.string().max(500).nullable().optional(),
});

export async function GET() {
  const auth = await requireApiUser();
  if (auth.error) return auth.error;

  const db = await getDb();
  const items = await db
    .collection<PlannedExpenseDoc>('planned_expenses')
    .find({ userId: auth.user.id }, { projection: { _id: 0 } })
    .sort({ target_date: 1, created_at: -1 })
    .toArray();

  return NextResponse.json({ planned: items });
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

  const parsed = createPlannedSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Dữ liệu dự chi không hợp lệ.' },
      { status: 400 }
    );
  }

  const data = parsed.data;
  const count = data.installment_count ?? 1;
  const fee = data.fee ?? 0;
  const now = new Date().toISOString();
  const parentId = count > 1 ? randomUUID() : null;

  const docs: PlannedExpenseDoc[] = [];
  for (let i = 0; i < count; i++) {
    const targetDate = dayjs(data.target_date).add(i, 'month').format('YYYY-MM-DD');
    docs.push({
      id: randomUUID(),
      userId: auth.user.id,
      title: count > 1 ? `${data.title.trim()} (${i + 1}/${count})` : data.title.trim(),
      amount: data.amount + fee,
      target_date: targetDate,
      wallet_id: data.wallet_id || null,
      to_wallet_id: data.to_wallet_id || null,
      category_id: data.category_id || null,
      planned_type: data.planned_type,
      installment_current: count > 1 ? i + 1 : null,
      installment_total: count > 1 ? count : null,
      fee,
      parent_tx_id: parentId,
      status: 'pending',
      actual_amount: null,
      note: data.note?.trim() || null,
      created_at: now,
    });
  }

  const db = await getDb();
  await db.collection<PlannedExpenseDoc>('planned_expenses').insertMany(docs);
  return NextResponse.json({ planned: docs }, { status: 201 });
}
