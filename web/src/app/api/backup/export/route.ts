import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/auth';
import { getDb } from '@/lib/mongodb';

export async function GET() {
  const auth = await requireApiUser();
  if (auth.error) return auth.error;

  const db = await getDb();
  const filter = { userId: auth.user.id };
  const opts = { projection: { _id: 0, userId: 0 } };

  const [wallets, categories, transactions, debts, debt_payments, planned_expenses, contacts] =
    await Promise.all([
      db.collection('wallets').find(filter, opts).toArray(),
      db.collection('categories').find(filter, opts).toArray(),
      db.collection('transactions').find(filter, opts).toArray(),
      db.collection('debts').find(filter, opts).toArray(),
      db.collection('debt_payments').find(filter, opts).toArray(),
      db.collection('planned_expenses').find(filter, opts).toArray(),
      db.collection('contacts').find(filter, opts).toArray(),
    ]);

  const payload = {
    version: 1,
    exported_at: new Date().toISOString(),
    data: {
      wallets,
      categories,
      transactions,
      debts,
      debt_payments,
      planned_expenses,
      contacts,
    },
  };

  return new NextResponse(JSON.stringify(payload, null, 2), {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': `attachment; filename="multiwallet-backup-${new Date().toISOString().slice(0, 10)}.json"`,
    },
  });
}
