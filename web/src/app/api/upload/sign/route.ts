import { NextResponse } from 'next/server';
import { createHash } from 'node:crypto';
import { requireApiUser } from '@/lib/auth';

export async function POST() {
  const auth = await requireApiUser();
  if (auth.error) return auth.error;

  const cloudName = process.env.CLOUDINARY_CLOUD_NAME?.trim();
  const apiKey = process.env.CLOUDINARY_API_KEY?.trim();
  const apiSecret = process.env.CLOUDINARY_API_SECRET?.trim();

  if (!cloudName || !apiKey || !apiSecret) {
    return NextResponse.json(
      { error: 'Chưa cấu hình Cloudinary trên máy chủ.' },
      { status: 503 }
    );
  }

  const timestamp = Math.floor(Date.now() / 1000);
  const folder = `multi-wallet/${auth.user.id}`;
  const paramsToSign = `folder=${folder}&timestamp=${timestamp}${apiSecret}`;
  const signature = createHash('sha1').update(paramsToSign).digest('hex');

  return NextResponse.json({
    cloudName,
    apiKey,
    timestamp,
    folder,
    signature,
  });
}
