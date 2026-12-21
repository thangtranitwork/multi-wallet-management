import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/auth';
import { getDb } from '@/lib/mongodb';

const COLLECTIONS = [
  'wallets',
  'categories',
  'transactions',
  'debts',
  'debt_payments',
  'planned_expenses',
  'contacts',
] as const;

export async function POST(request: Request) {
  const auth = await requireApiUser();
  if (auth.error) return auth.error;

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'File JSON không hợp lệ.' }, { status: 400 });
  }

  const root =
    body.data && typeof body.data === 'object' && !Array.isArray(body.data)
      ? (body.data as Record<string, unknown>)
      : body;

  const db = await getDb();
  const imported: Record<string, number> = {};

  for (const name of COLLECTIONS) {
    const rawList = root[name];
    if (!Array.isArray(rawList) || rawList.length === 0) {
      imported[name] = 0;
      continue;
    }

    let count = 0;
    const col = db.collection(name);
    for (const item of rawList) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
      const doc = item as Record<string, unknown>;
      if (typeof doc.id !== 'string' || !doc.id.trim()) continue;

      const { _id: _ignoredId, userId: _ignoredUser, ...rest } = doc;
      await col.updateOne(
        { userId: auth.user.id, id: doc.id },
        { $set: { ...rest, id: doc.id, userId: auth.user.id } },
        { upsert: true }
      );
      count++;
    }
    imported[name] = count;
  }

  return NextResponse.json({ ok: true, imported });
}
