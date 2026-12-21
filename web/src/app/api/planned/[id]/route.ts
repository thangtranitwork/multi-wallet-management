import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/auth';
import { getDb } from '@/lib/mongodb';
import type { PlannedExpenseDoc } from '@/lib/types';

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiUser();
  if (auth.error) return auth.error;

  const { id } = await context.params;
  const db = await getDb();
  const deleted = await db
    .collection<PlannedExpenseDoc>('planned_expenses')
    .deleteOne({ userId: auth.user.id, id });

  if (deleted.deletedCount === 0) {
    return NextResponse.json({ error: 'Không tìm thấy khoản dự chi.' }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}
