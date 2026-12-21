import { NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { requireApiUser } from '@/lib/auth';
import { getDb } from '@/lib/mongodb';
import { seedDefaultCategoriesForUser } from '@/lib/seed';
import type { CategoryDoc } from '@/lib/types';

const createCategorySchema = z.object({
  name: z.string().min(1, 'Vui lòng nhập tên danh mục').max(80),
  type: z.enum(['expense', 'income']),
  color: z.string().default('#22C55E'),
  icon: z.string().default('pricetag-outline'),
});

export async function GET() {
  const auth = await requireApiUser();
  if (auth.error) return auth.error;

  const db = await getDb();
  await seedDefaultCategoriesForUser(db, auth.user.id);

  const categories = await db
    .collection<CategoryDoc>('categories')
    .find({ userId: auth.user.id }, { projection: { _id: 0 } })
    .toArray();

  return NextResponse.json({ categories });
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

  const parsed = createCategorySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Dữ liệu danh mục không hợp lệ.' },
      { status: 400 }
    );
  }

  const category: CategoryDoc = {
    id: `cat_${randomUUID().slice(0, 8)}`,
    userId: auth.user.id,
    name: parsed.data.name.trim(),
    type: parsed.data.type,
    color: parsed.data.color,
    icon: parsed.data.icon,
  };

  const db = await getDb();
  await db.collection<CategoryDoc>('categories').insertOne(category);
  return NextResponse.json({ category }, { status: 201 });
}
