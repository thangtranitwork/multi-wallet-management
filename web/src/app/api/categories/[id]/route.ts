import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiUser } from '@/lib/auth';
import { getDb } from '@/lib/mongodb';
import type { CategoryDoc } from '@/lib/types';

const updateSchema = z.object({
  name: z.string().min(1, 'Vui lòng nhập tên danh mục').max(80).optional(),
  type: z.enum(['expense', 'income']).optional(),
  color: z.string().min(1).optional(),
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

  const parsed = updateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Dữ liệu danh mục không hợp lệ.' },
      { status: 400 }
    );
  }

  if (Object.keys(parsed.data).length === 0) {
    return NextResponse.json({ error: 'Không có trường nào để cập nhật.' }, { status: 400 });
  }

  const db = await getDb();
  const updated = await db.collection<CategoryDoc>('categories').findOneAndUpdate(
    { userId: auth.user.id, id },
    { $set: parsed.data },
    { returnDocument: 'after', projection: { _id: 0 } }
  );

  if (!updated) {
    return NextResponse.json({ error: 'Không tìm thấy danh mục.' }, { status: 404 });
  }
  return NextResponse.json({ category: updated });
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiUser();
  if (auth.error) return auth.error;

  const { id } = await context.params;
  const db = await getDb();
  const deleted = await db
    .collection<CategoryDoc>('categories')
    .deleteOne({ userId: auth.user.id, id });

  if (deleted.deletedCount === 0) {
    return NextResponse.json({ error: 'Không tìm thấy danh mục.' }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}
