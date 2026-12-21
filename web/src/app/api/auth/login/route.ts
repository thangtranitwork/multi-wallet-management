import { NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { getDb } from '@/lib/mongodb';
import { attachSessionCookie, isEmailAllowed, signSessionToken } from '@/lib/auth';
import type { UserDoc } from '@/lib/types';

const loginSchema = z.object({
  email: z.string().email('Email không hợp lệ'),
  password: z.string().min(1, 'Vui lòng nhập mật khẩu'),
});

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Dữ liệu không hợp lệ' },
        { status: 400 }
      );
    }

    const email = parsed.data.email.trim().toLowerCase();
    if (!isEmailAllowed(email)) {
      return NextResponse.json(
        { error: 'Email này không nằm trong danh sách được phép sử dụng.' },
        { status: 403 }
      );
    }

    const db = await getDb();
    const user = await db.collection<UserDoc>('users').findOne({ email });
    if (!user) {
      return NextResponse.json({ error: 'Email hoặc mật khẩu không đúng.' }, { status: 401 });
    }

    const matched = await bcrypt.compare(parsed.data.password, user.passwordHash);
    if (!matched) {
      return NextResponse.json({ error: 'Email hoặc mật khẩu không đúng.' }, { status: 401 });
    }

    const sessionUser = { id: user.id, email: user.email, name: user.name };
    const token = await signSessionToken(sessionUser);
    const response = NextResponse.json({ user: sessionUser });
    attachSessionCookie(response, token);
    return response;
  } catch (err) {
    console.error('[api/auth/login]', err);
    return NextResponse.json({ error: 'Không thể đăng nhập lúc này.' }, { status: 500 });
  }
}
