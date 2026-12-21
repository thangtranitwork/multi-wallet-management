import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiUser } from '@/lib/auth';
import { getDb } from '@/lib/mongodb';
import { callGeminiJson, GeminiConfigError, GeminiUpstreamError } from '@/lib/gemini';
import type { CategoryDoc, WalletDoc } from '@/lib/types';

const scanSchema = z.object({
  image_base64: z.string().min(10, 'Thiếu dữ liệu ảnh hóa đơn'),
  mime_type: z.enum(['image/jpeg', 'image/png', 'image/webp']).default('image/jpeg'),
});

interface ReceiptScanResponse {
  type: 'expense' | 'income';
  amount: number;
  note: string;
  category_id: string | null;
  wallet_id: string | null;
  transacted_date: string | null;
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

  const parsed = scanSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Ảnh không hợp lệ.' },
      { status: 400 }
    );
  }

  const db = await getDb();
  const [wallets, categories] = await Promise.all([
    db
      .collection<WalletDoc>('wallets')
      .find({ userId: auth.user.id }, { projection: { _id: 0, id: 1, name: 1, type: 1 } })
      .toArray(),
    db
      .collection<CategoryDoc>('categories')
      .find({ userId: auth.user.id }, { projection: { _id: 0, id: 1, name: 1, type: 1 } })
      .toArray(),
  ]);

  const systemInstruction = `Bạn là trợ lý OCR bóc tách hóa đơn tiếng Việt.
Hãy đọc ảnh hóa đơn hoặc biên lai chuyển khoản và trả về JSON đúng cấu trúc:
{
  "type": "expense" | "income",
  "amount": number,
  "note": string,
  "category_id": string | null,
  "wallet_id": string | null,
  "transacted_date": "YYYY-MM-DD" | null
}
Danh sách ví của người dùng: ${JSON.stringify(wallets)}
Danh sách danh mục: ${JSON.stringify(categories)}
Quy tắc:
- amount là số nguyên VND dương (bỏ dấu chấm/phẩy).
- note ngắn gọn, nêu tên cửa hàng hoặc nội dung chính.
- Chọn category_id và wallet_id phù hợp nhất nếu nhận diện được, nếu không để null.`;

  try {
    const result = await callGeminiJson<ReceiptScanResponse>({
      systemInstruction,
      apiKeyOverride: request.headers.get('x-gemini-api-key'),
      parts: [
        { text: 'Hãy trích xuất thông tin giao dịch từ ảnh hóa đơn này.' },
        {
          inline_data: {
            mime_type: parsed.data.mime_type,
            data: parsed.data.image_base64,
          },
        },
      ],
    });
    return NextResponse.json({ result });
  } catch (err) {
    if (err instanceof GeminiConfigError) {
      return NextResponse.json({ error: err.message }, { status: 503 });
    }
    if (err instanceof GeminiUpstreamError) {
      const status = err.status >= 400 && err.status < 500 ? err.status : 502;
      return NextResponse.json({ error: err.message }, { status });
    }
    console.error('[api/ai/receipt-scan]', err);
    return NextResponse.json(
      { error: 'Không thể phân tích hóa đơn lúc này.' },
      { status: 502 }
    );
  }
}
