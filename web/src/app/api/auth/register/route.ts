import { NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { getDb } from '@/lib/mongodb';
import { attachSessionCookie, isEmailAllowed, signSessionToken } from '@/lib/auth';
import { seedDefaultCategoriesForUser } from '@/lib/seed';
import type { UserDoc } from '@/lib/types';

const registerSchema = z.object({
  email: z.string().email('Email không hợp lệ'),
  name: z.string().min(1, 'Vui lòng nhập tên hiển thị').max(80),
  password: z.string().min(6, 'Mật khẩu tối thiểu 6 ký tự').max(128),
});

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = registerSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Dữ liệu không hợp lệ' },
        { status: 400 }
      );
    }

    const email = parsed.data.email.trim().toLowerCase();
    const name = parsed.data.name.trim();

    if (!isEmailAllowed(email)) {
      return NextResponse.json(
        { error: 'Email này không nằm trong danh sách được phép sử dụng.' },
        { status: 403 }
      );
    }

    const db = await getDb();
    const users = db.collection<UserDoc>('users');
    const existing = await users.findOne({ email });
    if (existing) {
      return NextResponse.json({ error: 'Email đã được đăng ký.' }, { status: 409 });
    }

    const passwordHash = await bcrypt.hash(parsed.data.password, 10);
    const user: UserDoc = {
      id: randomUUID(),
      email,
      name,
      passwordHash,
      created_at: new Date().toISOString(),
    };

    await users.insertOne(user);
    await seedDefaultCategoriesForUser(db, user.id);

    const sessionUser = { id: user.id, email: user.email, name: user.name };
    const token = await signSessionToken(sessionUser);
    const response = NextResponse.json({ user: sessionUser }, { status: 201 });
    attachSessionCookie(response, token);
    return response;
  } catch (err) {
    console.error('[api/auth/register]', err);
    return NextResponse.json({ error: 'Không thể đăng ký lúc này.' }, { status: 500 });
  }
}
