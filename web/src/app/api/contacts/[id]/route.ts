import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/auth';
import { getDb } from '@/lib/mongodb';
import type { ContactDoc } from '@/lib/types';

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiUser();
  if (auth.error) return auth.error;

  const { id } = await context.params;
  const db = await getDb();
  const deleted = await db
    .collection<ContactDoc>('contacts')
    .deleteOne({ userId: auth.user.id, id });

  if (deleted.deletedCount === 0) {
    return NextResponse.json({ error: 'Không tìm thấy liên hệ.' }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}
