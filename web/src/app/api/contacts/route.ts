import { NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { requireApiUser } from '@/lib/auth';
import { getDb } from '@/lib/mongodb';
import type { ContactDoc } from '@/lib/types';

const createContactSchema = z.object({
  name: z.string().min(1, 'Vui lòng nhập tên liên hệ').max(100),
  phone: z.string().max(30).nullable().optional(),
  note: z.string().max(500).nullable().optional(),
});

export async function GET() {
  const auth = await requireApiUser();
  if (auth.error) return auth.error;

  const db = await getDb();
  const contacts = await db
    .collection<ContactDoc>('contacts')
    .find({ userId: auth.user.id }, { projection: { _id: 0 } })
    .sort({ name: 1 })
    .toArray();

  return NextResponse.json({ contacts });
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

  const parsed = createContactSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Dữ liệu liên hệ không hợp lệ.' },
      { status: 400 }
    );
  }

  const contact: ContactDoc = {
    id: randomUUID(),
    userId: auth.user.id,
    name: parsed.data.name.trim(),
    phone: parsed.data.phone?.trim() || null,
    note: parsed.data.note?.trim() || null,
    created_at: new Date().toISOString(),
  };

  const db = await getDb();
  await db.collection<ContactDoc>('contacts').insertOne(contact);
  return NextResponse.json({ contact }, { status: 201 });
}
