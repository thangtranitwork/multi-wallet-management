import { NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { requireApiUser } from '@/lib/auth';
import { getDb } from '@/lib/mongodb';
import type { WalletDoc } from '@/lib/types';

const createWalletSchema = z.object({
  name: z.string().min(1, 'Vui lòng nhập tên ví').max(80),
  type: z.enum(['cash', 'bank', 'e_wallet', 'credit', 'savings']),
  balance: z.number().finite().default(0),
  credit_limit: z.number().finite().min(0).default(0),
  currency: z.string().default('VND'),
  color: z.string().default('#22C55E'),
  icon: z.string().default('wallet-outline'),
  is_excluded: z.number().int().min(0).max(1).default(0),
  statement_day: z.number().int().min(1).max(31).nullable().optional(),
  due_day: z.number().int().min(1).max(31).nullable().optional(),
  bank_bin: z.string().nullable().optional(),
  bank_account: z.string().nullable().optional(),
  note: z.string().max(500).nullable().optional(),
});

export async function GET() {
  const auth = await requireApiUser();
  if (auth.error) return auth.error;

  const db = await getDb();
  const wallets = await db
    .collection<WalletDoc>('wallets')
    .find({ userId: auth.user.id }, { projection: { _id: 0 } })
    .sort({ created_at: 1 })
    .toArray();

  return NextResponse.json({ wallets });
}

export async function POST(request: Request) {
  const auth = await requireApiUser();
  if (auth.error) return auth.error;

  const body = await request.json();
  const parsed = createWalletSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Dữ liệu ví không hợp lệ' },
      { status: 400 }
    );
  }

  const wallet: WalletDoc = {
    id: randomUUID(),
    userId: auth.user.id,
    ...parsed.data,
    created_at: new Date().toISOString(),
  };

  const db = await getDb();
  await db.collection<WalletDoc>('wallets').insertOne(wallet);
  return NextResponse.json({ wallet }, { status: 201 });
}
