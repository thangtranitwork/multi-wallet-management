import { NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import dayjs from 'dayjs';
import { z } from 'zod';
import { requireApiUser } from '@/lib/auth';
import { getDb } from '@/lib/mongodb';
import { callGeminiJson, GeminiConfigError, GeminiUpstreamError } from '@/lib/gemini';
import type { PlannedExpenseDoc, WalletDoc } from '@/lib/types';

const statementSchema = z.object({
  image_base64: z.string().min(10, 'Thiếu ảnh sao kê'),
  mime_type: z.enum(['image/jpeg', 'image/png', 'image/webp']).default('image/jpeg'),
  credit_wallet_id: z.string().min(1, 'Vui lòng chọn thẻ / ví trả sau'),
  repay_wallet_id: z.string().nullable().optional(),
});

interface StatementItemAi {
  title: string;
  amount: number;
  target_date: string;
  installment_current?: number | null;
  installment_total?: number | null;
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

  const parsed = statementSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Dữ liệu sao kê không hợp lệ.' },
      { status: 400 }
    );
  }

  const db = await getDb();
  const creditWallet = await db
    .collection<WalletDoc>('wallets')
    .findOne({ userId: auth.user.id, id: parsed.data.credit_wallet_id });
  if (!creditWallet) {
    return NextResponse.json({ error: 'Không tìm thấy ví tín dụng.' }, { status: 404 });
  }

  const privacy = await db
    .collection('app_settings')
    .findOne({ userId: auth.user.id, key: 'privacy' });

  const maskRule = privacy?.sensitive_mask_enabled
    ? `Nếu tên sản phẩm/món có nội dung nhạy cảm hoặc riêng tư, hãy thay bằng "${
        privacy.sensitive_mask_label || 'Sản phẩm cá nhân'
      }".`
    : '';

  const systemInstruction = `Bạn là trợ lý OCR đọc ảnh sao kê thẻ tín dụng hoặc SPayLater.
Trả về JSON đúng cấu trúc:
{
  "items": [
    {
      "title": string,
      "amount": number,
      "target_date": "YYYY-MM-DD",
      "installment_current": number | null,
      "installment_total": number | null
    }
  ]
}
Quy tắc:
- amount là số nguyên VND dương.
- Nếu không thấy ngày cụ thể, dùng ngày ${dayjs().add(1, 'month').date(creditWallet.due_day || 15).format('YYYY-MM-DD')}.
- ${maskRule}`;

  try {
    const aiData = await callGeminiJson<{ items?: StatementItemAi[] }>({
      systemInstruction,
      apiKeyOverride: request.headers.get('x-gemini-api-key'),
      parts: [
        { text: 'Hãy trích xuất toàn bộ các khoản cần thanh toán từ ảnh sao kê này.' },
        {
          inline_data: {
            mime_type: parsed.data.mime_type,
            data: parsed.data.image_base64,
          },
        },
      ],
    });

    const extracted = Array.isArray(aiData.items) ? aiData.items : [];
    const plannedCol = db.collection<PlannedExpenseDoc>('planned_expenses');
    let inserted = 0;
    let skipped = 0;
    const now = new Date().toISOString();

    for (const item of extracted) {
      if (!item.title || !Number.isFinite(item.amount) || item.amount <= 0) continue;
      const cleanTitle = item.title.trim();
      const targetDate = /^\d{4}-\d{2}-\d{2}$/.test(item.target_date)
        ? item.target_date
        : dayjs().format('YYYY-MM-DD');

      // Chống trùng idempotent theo ví, ngày, số tiền và tiêu đề
      const dup = await plannedCol.findOne({
        userId: auth.user.id,
        to_wallet_id: creditWallet.id,
        target_date: targetDate,
        amount: Math.round(item.amount),
        title: cleanTitle,
      });
      if (dup) {
        skipped++;
        continue;
      }

      const doc: PlannedExpenseDoc = {
        id: randomUUID(),
        userId: auth.user.id,
        title: cleanTitle,
        amount: Math.round(item.amount),
        target_date: targetDate,
        wallet_id: parsed.data.repay_wallet_id || null,
        to_wallet_id: creditWallet.id,
        category_id: null,
        planned_type: 'credit_payment',
        installment_current: item.installment_current ?? null,
        installment_total: item.installment_total ?? null,
        fee: 0,
        parent_tx_id: null,
        status: 'pending',
        actual_amount: null,
        note: `Import sao kê ${creditWallet.name}`,
        created_at: now,
      };
      await plannedCol.insertOne(doc);
      inserted++;
    }

    return NextResponse.json({ ok: true, inserted, skipped, total: extracted.length });
  } catch (err) {
    if (err instanceof GeminiConfigError) {
      return NextResponse.json({ error: err.message }, { status: 503 });
    }
    if (err instanceof GeminiUpstreamError) {
      const status = err.status >= 400 && err.status < 500 ? err.status : 502;
      return NextResponse.json({ error: err.message }, { status });
    }
    console.error('[api/ai/statement-import]', err);
    return NextResponse.json(
      { error: 'Không thể phân tích ảnh sao kê lúc này.' },
      { status: 502 }
    );
  }
}
