import { NextResponse } from 'next/server';
import { getDb } from '@/lib/mongodb';

export async function GET() {
  try {
    const db = await getDb();
    await db.command({ ping: 1 });
    return NextResponse.json({ ok: true, db: 'connected' });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Database connection error';
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
