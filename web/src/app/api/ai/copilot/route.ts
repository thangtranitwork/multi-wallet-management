import { NextResponse } from 'next/server';
import dayjs from 'dayjs';
import { z } from 'zod';
import { requireApiUser } from '@/lib/auth';
import { getDb } from '@/lib/mongodb';
import { callGeminiJson, GeminiConfigError, GeminiUpstreamError, type GeminiPart } from '@/lib/gemini';
import { COPILOT_PERSONALITIES, type CopilotPersonalityId } from '@/lib/aiPersonalities';
import type { CategoryDoc, DebtDoc, PlannedExpenseDoc, TransactionDoc, WalletDoc } from '@/lib/types';

const copilotSchema = z.object({
  message: z.string().max(2000).default(''),
  personality: z
    .enum(['cheerful', 'strict', 'affluent', 'confidant', 'minimalist', 'genz'])
    .default('cheerful'),
  images: z
    .array(
      z.object({
        base64: z.string().min(10),
        mime_type: z.enum(['image/jpeg', 'image/png', 'image/webp']).default('image/jpeg'),
      })
    )
    .max(4)
    .optional(),
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        text: z.string(),
      })
    )
    .max(10)
    .optional(),
});

export type CopilotIntent =
  | 'create_transactions'
  | 'transfer_money'
  | 'create_debt'
  | 'settle_debt'
  | 'create_planned'
  | 'adjust_balance'
  | 'delete_transaction'
  | 'query';

export interface CopilotApiResponse {
  intent: CopilotIntent;
  message: string;
  transactions?: Array<{
    type: 'expense' | 'income';
    amount: number;
    wallet_id: string;
    category_id: string | null;
    note: string;
    transacted_at: string;
  }>;
  transfer?: {
    from_wallet_id: string;
    to_wallet_id: string;
    amount: number;
    note: string;
    transacted_at: string;
  };
  debt?: {
    type: 'lend' | 'borrow';
    person_name: string;
    amount: number;
    wallet_id: string | null;
    due_date: string | null;
    note: string;
  };
  debt_settlement?: {
    debt_id: string;
    person_name: string;
    amount: number;
    wallet_id: string | null;
    note: string;
  };
  planned_expense?: {
    title: string;
    amount: number;
    target_date: string;
    wallet_id: string | null;
    category_id: string | null;
    note: string;
  };
  adjust_balance?: {
    wallet_id: string;
    wallet_name: string;
    new_balance: number;
    note: string;
  };
  delete_transaction?: {
    transaction_id: string;
    amount: number;
    note: string;
  };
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

  const parsed = copilotSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Dữ liệu yêu cầu không hợp lệ.' }, { status: 400 });
  }

  const { message, personality, images, history } = parsed.data;
  if (!message.trim() && (!images || images.length === 0)) {
    return NextResponse.json({ error: 'Vui lòng nhập nội dung hoặc đính kèm ảnh.' }, { status: 400 });
  }

  const db = await getDb();
  const todayStr = dayjs().format('YYYY-MM-DD');
  const monthPrefix = dayjs().format('YYYY-MM');

  const [wallets, categories, recentTxs, debts, planned, privacy] = await Promise.all([
    db
      .collection<WalletDoc>('wallets')
      .find({ userId: auth.user.id }, { projection: { _id: 0, id: 1, name: 1, type: 1, balance: 1 } })
      .toArray(),
    db
      .collection<CategoryDoc>('categories')
      .find({ userId: auth.user.id }, { projection: { _id: 0, id: 1, name: 1, type: 1 } })
      .toArray(),
    db
      .collection<TransactionDoc>('transactions')
      .find(
        { userId: auth.user.id },
        { projection: { _id: 0, id: 1, type: 1, amount: 1, wallet_id: 1, category_id: 1, note: 1, transacted_at: 1 } }
      )
      .sort({ transacted_at: -1 })
      .limit(40)
      .toArray(),
    db
      .collection<DebtDoc>('debts')
      .find(
        { userId: auth.user.id, status: { $ne: 'settled' } },
        { projection: { _id: 0, id: 1, type: 1, person_name: 1, remaining_amount: 1, due_date: 1 } }
      )
      .toArray(),
    db
      .collection<PlannedExpenseDoc>('planned_expenses')
      .find(
        { userId: auth.user.id, status: 'pending' },
        { projection: { _id: 0, id: 1, title: 1, amount: 1, target_date: 1 } }
      )
      .sort({ target_date: 1 })
      .limit(15)
      .toArray(),
    db.collection('app_settings').findOne({ userId: auth.user.id, key: 'privacy' }),
  ]);

  const personalityObj = COPILOT_PERSONALITIES[personality as CopilotPersonalityId] || COPILOT_PERSONALITIES.cheerful;
  const maskRule = privacy?.sensitive_mask_enabled
    ? `- QUY TẮC CHE TÊN NHẠY CẢM: Nếu món hàng có tính chất nhạy cảm/riêng tư, đổi note/title thành "${privacy.sensitive_mask_label || 'Sản phẩm cá nhân'}".`
    : '';

  const historyText =
    history && history.length > 0
      ? `\nLịch sử trò chuyện gần đây:\n${history
          .map((h) => `${h.role === 'user' ? 'Người dùng' : 'Trợ lý'}: ${h.text}`)
          .join('\n')}`
      : '';

  const systemInstruction = `Bạn là Trợ lý Tài chính AI thông minh của ứng dụng Ví Của Tôi.
Hôm nay là ngày ${todayStr} (tháng ${monthPrefix}).
${personalityObj.promptInstruction}

LUÔN trả về JSON hợp lệ theo 1 trong các intent sau:
1. "create_transactions": khi ghi nhận 1 hoặc nhiều giao dịch chi tiêu/thu nhập (từ text hoặc từ ảnh hóa đơn/biên lai):
{
  "intent": "create_transactions",
  "message": string,
  "transactions": [{ "type": "expense"|"income", "amount": number, "wallet_id": string, "category_id": string|null, "note": string, "transacted_at": "YYYY-MM-DD" }]
}
2. "transfer_money": khi chuyển tiền giữa 2 ví:
{
  "intent": "transfer_money",
  "message": string,
  "transfer": { "from_wallet_id": string, "to_wallet_id": string, "amount": number, "note": string, "transacted_at": "YYYY-MM-DD" }
}
3. "create_debt": khi cho vay hoặc đi vay mới:
{
  "intent": "create_debt",
  "message": string,
  "debt": { "type": "lend"|"borrow", "person_name": string, "amount": number, "wallet_id": string|null, "due_date": "YYYY-MM-DD"|null, "note": string }
}
4. "settle_debt": khi thu nợ hoặc trả nợ cho khoản nợ đang tồn tại (khớp debt_id trong danh sách công nợ):
{
  "intent": "settle_debt",
  "message": string,
  "debt_settlement": { "debt_id": string, "person_name": string, "amount": number, "wallet_id": string|null, "note": string }
}
5. "create_planned": khi lên kế hoạch dự chi tương lai:
{
  "intent": "create_planned",
  "message": string,
  "planned_expense": { "title": string, "amount": number, "target_date": "YYYY-MM-DD", "wallet_id": string|null, "category_id": string|null, "note": string }
}
6. "adjust_balance": khi người dùng yêu cầu đặt/cập nhật số dư thực tế cho ví:
{
  "intent": "adjust_balance",
  "message": string,
  "adjust_balance": { "wallet_id": string, "wallet_name": string, "new_balance": number, "note": string }
}
7. "delete_transaction": khi người dùng yêu cầu xoá một giao dịch gần đây (khớp transaction_id trong danh sách giao dịch):
{
  "intent": "delete_transaction",
  "message": string,
  "delete_transaction": { "transaction_id": string, "amount": number, "note": string }
}
8. "query": khi hỏi đáp, phân tích tài chính, kiểm tra số dư, tổng thu chi:
{
  "intent": "query",
  "message": string
}

Quy tắc bắt buộc:
- Chỉ dùng ID có thật trong dữ liệu dưới đây. Nếu người dùng không nói rõ ví, chọn ví phù hợp nhất (mặc định ví đầu tiên).
- Số tiền luôn là số nguyên VND dương (VD: 45k -> 45000, 1.5tr -> 1500000).
${maskRule}

Dữ liệu hiện tại của người dùng:
- Ví: ${JSON.stringify(wallets)}
- Danh mục: ${JSON.stringify(categories)}
- 40 giao dịch gần nhất: ${JSON.stringify(recentTxs)}
- Công nợ chưa tất toán: ${JSON.stringify(debts)}
- Dự chi sắp tới: ${JSON.stringify(planned)}
${historyText}`;

  const parts: GeminiPart[] = [
    {
      text:
        message.trim() ||
        'Hãy đọc các ảnh đính kèm và phân tích thành hành động tài chính tương ứng.',
    },
  ];
  if (images && images.length > 0) {
    for (const img of images) {
      parts.push({
        inline_data: {
          mime_type: img.mime_type,
          data: img.base64,
        },
      });
    }
  }

  try {
    const result = await callGeminiJson<CopilotApiResponse>({
      systemInstruction,
      parts,
      apiKeyOverride: request.headers.get('x-gemini-api-key'),
    });
    return NextResponse.json(result);
  } catch (err) {
    if (err instanceof GeminiConfigError) {
      return NextResponse.json({ error: err.message }, { status: 503 });
    }
    if (err instanceof GeminiUpstreamError) {
      const status = err.status >= 400 && err.status < 500 ? err.status : 502;
      return NextResponse.json({ error: err.message }, { status });
    }
    console.error('[api/ai/copilot]', err);
    return NextResponse.json(
      { error: 'Không thể kết nối Trợ lý AI lúc này.' },
      { status: 502 }
    );
  }
}
