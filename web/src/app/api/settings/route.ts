import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiUser } from '@/lib/auth';
import { getDb } from '@/lib/mongodb';

const settingsSchema = z.object({
  sensitive_mask_enabled: z.boolean().optional(),
  sensitive_mask_label: z.string().min(1).max(60).optional(),
  copilot_personality: z
    .enum(['cheerful', 'strict', 'affluent', 'confidant', 'minimalist', 'genz'])
    .optional(),
});

export async function GET() {
  const auth = await requireApiUser();
  if (auth.error) return auth.error;

  const db = await getDb();
  const doc = await db.collection('app_settings').findOne(
    { userId: auth.user.id, key: 'privacy' },
    { projection: { _id: 0 } }
  );

  return NextResponse.json({
    sensitive_mask_enabled: Boolean(doc?.sensitive_mask_enabled),
    sensitive_mask_label:
      typeof doc?.sensitive_mask_label === 'string'
        ? doc.sensitive_mask_label
        : 'Sản phẩm cá nhân',
    copilot_personality:
      typeof doc?.copilot_personality === 'string' ? doc.copilot_personality : 'cheerful',
  });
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

  const parsed = settingsSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Cài đặt không hợp lệ.' },
      { status: 400 }
    );
  }

  const db = await getDb();
  await db.collection('app_settings').updateOne(
    { userId: auth.user.id, key: 'privacy' },
    {
      $set: {
        userId: auth.user.id,
        key: 'privacy',
        ...parsed.data,
        updated_at: new Date().toISOString(),
      },
    },
    { upsert: true }
  );

  return NextResponse.json({ ok: true, ...parsed.data });
}
