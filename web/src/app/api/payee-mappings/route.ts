import { NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { requireApiUser } from '@/lib/auth';
import { getDb } from '@/lib/mongodb';

const mappingSchema = z.object({
  payee_name: z.string().min(1).max(120),
  suggested_note: z.string().min(1).max(200),
  suggested_category_id: z.string().nullable().optional(),
  suggested_wallet_id: z.string().nullable().optional(),
});

export async function GET() {
  const auth = await requireApiUser();
  if (auth.error) return auth.error;

  const db = await getDb();
  const mappings = await db
    .collection('payee_mappings')
    .find({ userId: auth.user.id }, { projection: { _id: 0 } })
    .sort({ use_count: -1, last_used_at: -1 })
    .limit(100)
    .toArray();

  return NextResponse.json({ mappings });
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

  const parsed = mappingSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Dữ liệu ánh xạ không hợp lệ.' }, { status: 400 });
  }

  const key = parsed.data.payee_name.trim().toUpperCase();
  const now = new Date().toISOString();
  const db = await getDb();

  await db.collection('payee_mappings').updateOne(
    { userId: auth.user.id, payee_name: key },
    {
      $set: {
        userId: auth.user.id,
        payee_name: key,
        suggested_note: parsed.data.suggested_note.trim(),
        suggested_category_id: parsed.data.suggested_category_id ?? null,
        suggested_wallet_id: parsed.data.suggested_wallet_id ?? null,
        last_used_at: now,
      },
      $setOnInsert: {
        id: randomUUID(),
        created_at: now,
      },
      $inc: { use_count: 1 },
    },
    { upsert: true }
  );

  return NextResponse.json({ ok: true });
}
