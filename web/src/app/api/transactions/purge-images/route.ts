import { NextResponse } from 'next/server';
import dayjs from 'dayjs';
import { z } from 'zod';
import { requireApiUser } from '@/lib/auth';
import { getDb } from '@/lib/mongodb';
import type { TransactionDoc } from '@/lib/types';

const purgeSchema = z.object({
  older_than_days: z.number().int().min(1).max(3650),
});

export async function POST(request: Request) {
  const auth = await requireApiUser();
  if (auth.error) return auth.error;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Dữ liệu gửi lên không hợp lệ.' }, { status: 400 });
  }

  const parsed = purgeSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Số ngày không hợp lệ.' },
      { status: 400 }
    );
  }

  const cutoffIso = dayjs().subtract(parsed.data.older_than_days, 'day').toISOString();
  const db = await getDb();
  const result = await db.collection<TransactionDoc>('transactions').updateMany(
    {
      userId: auth.user.id,
      transacted_at: { $lt: cutoffIso },
      image_uris: { $exists: true, $ne: null, $not: { $size: 0 } },
    },
    { $set: { image_uris: null } }
  );

  return NextResponse.json({
    ok: true,
    cleaned_transactions: result.modifiedCount,
    cutoff_date: cutoffIso,
  });
}
