import { NextResponse } from 'next/server';
import { z } from 'zod';
import { attachByokCookie } from '@/lib/auth';
import { encryptByokUri, validateMongoUri } from '@/lib/byokCrypto';
import { connectAndPingMongoUri } from '@/lib/mongodb';
import { seedDefaultCategoriesForUser } from '@/lib/seed';

const byokSchema = z.object({
  mongodb_uri: z.string().min(10, 'Chuỗi kết nối MongoDB không hợp lệ'),
});

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Dữ liệu gửi lên không hợp lệ.' }, { status: 400 });
  }

  const parsed = byokSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Chuỗi kết nối không hợp lệ.' },
      { status: 400 }
    );
  }

  const check = validateMongoUri(parsed.data.mongodb_uri);
  if (!check.valid) {
    return NextResponse.json({ error: check.error }, { status: 400 });
  }

  try {
    const db = await connectAndPingMongoUri(check.uri);
    await seedDefaultCategoriesForUser(db, 'byok');
  } catch (err) {
    console.error('[api/auth/byok]', err);
    return NextResponse.json(
      {
        error:
          'Không thể kết nối tới MongoDB này. Kiểm tra lại chuỗi kết nối, tài khoản/mật khẩu và Network Access (0.0.0.0/0).',
      },
      { status: 400 }
    );
  }

  const encrypted = encryptByokUri(check.uri);
  const response = NextResponse.json({
    ok: true,
    user: { id: 'byok', email: 'Cấu hình riêng', name: 'Cá nhân' },
  });
  attachByokCookie(response, encrypted);
  return response;
}
