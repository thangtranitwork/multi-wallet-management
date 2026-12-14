import * as FileSystem from 'expo-file-system/legacy';
import * as SQLite from 'expo-sqlite';
import dayjs from 'dayjs';
import { PlannedExpense } from '../types';
import {
  buildSensitiveMaskPromptInstruction,
  formatGeminiErrorMessage,
  getGeminiApiKey,
  getModelFallbackList,
  getPreferredGeminiModel,
  getSensitiveMaskConfig,
} from './geminiService';

export interface StatementImportedItem {
  id: string;
  title: string;
  amount: number;
  installment_current: number | null;
  installment_total: number | null;
}

export interface StatementScanResult {
  statement_month: string | null; // YYYY-MM
  total_amount: number;
  items: StatementImportedItem[];
  used_model?: string;
}

export interface MatchedStatementItem extends StatementImportedItem {
  isDuplicate: boolean;
  matchedPlannedId?: string;
  matchedTitle?: string;
  matchedStatus?: PlannedExpense['status'];
  matchReason?: string;
  selected: boolean;
}

/**
 * Chuẩn hóa tiêu đề khoản chi để đối chiếu trùng lặp:
 * - Bỏ tiền tố [k/N] nếu có
 * - Bỏ dấu tiếng Việt, chuyển thường, bỏ ký tự đặc biệt và dấu "..."
 */
export function normalizeStatementTitle(raw: string): string {
  if (!raw) return '';
  return raw
    .replace(/^\s*\[\s*\d+\s*\/\s*\d+\s*\]\s*/g, '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Tính độ trùng lặp token (0..1) giữa 2 chuỗi đã chuẩn hóa.
 * Hỗ trợ trường hợp tên trên sao kê bị cắt ngắn ("...").
 */
export function computeTitleSimilarity(a: string, b: string): number {
  const normA = normalizeStatementTitle(a);
  const normB = normalizeStatementTitle(b);
  if (!normA || !normB) return 0;
  if (normA === normB) return 1;
  if (normA.includes(normB) || normB.includes(normA)) return 0.9;

  const tokensA = new Set(normA.split(' ').filter(Boolean));
  const tokensB = new Set(normB.split(' ').filter(Boolean));
  if (tokensA.size === 0 || tokensB.size === 0) return 0;

  let overlap = 0;
  for (const t of tokensA) {
    if (tokensB.has(t)) overlap++;
  }
  const minSize = Math.min(tokensA.size, tokensB.size);
  return minSize > 0 ? overlap / minSize : 0;
}

/**
 * Loại bỏ các dòng trùng nhau khi người dùng chụp nhiều ảnh sao kê bị gối đầu (overlap).
 */
export function deduplicateExtractedItems(
  items: StatementImportedItem[]
): StatementImportedItem[] {
  const result: StatementImportedItem[] = [];
  for (const item of items) {
    const cleanAmt = Math.round(item.amount);
    if (!item.title.trim() || isNaN(cleanAmt) || cleanAmt <= 0) continue;

    const dup = result.find((existing) => {
      if (Math.round(existing.amount) !== cleanAmt) return false;
      if (
        existing.installment_current !== item.installment_current ||
        existing.installment_total !== item.installment_total
      ) {
        return false;
      }
      return computeTitleSimilarity(existing.title, item.title) >= 0.8;
    });

    if (!dup) {
      result.push({
        ...item,
        amount: cleanAmt,
        title: item.title.trim(),
      });
    }
  }
  return result;
}

/**
 * Tính ngày dự chi mặc định (YYYY-MM-DD) cho hóa đơn tháng M:
 * Hóa đơn của tháng M sẽ lấy ngày sao kê (hoặc ngày đến hạn nếu chưa cài ngày sao kê) của tháng kế tiếp (M + 1).
 */
export function computeDefaultStatementDueDate(
  statementMonth: string,
  dueDay?: number | null,
  statementDay?: number | null
): string {
  const base = dayjs(`${statementMonth}-01`);
  if (!base.isValid()) {
    return dayjs().add(1, 'month').format('YYYY-MM-DD');
  }
  const paymentMonth = base.add(1, 'month');
  const daysInMonth = paymentMonth.daysInMonth();
  const preferredDay =
    typeof statementDay === 'number' && statementDay >= 1 && statementDay <= 31
      ? statementDay
      : typeof dueDay === 'number' && dueDay >= 1 && dueDay <= 31
      ? dueDay
      : null;
  const targetDay =
    preferredDay !== null ? Math.min(preferredDay, daysInMonth) : daysInMonth;
  return paymentMonth.date(targetDay).format('YYYY-MM-DD');
}

/**
 * Đối chiếu danh sách trích xuất từ ảnh với các khoản dự chi đã có trong hệ thống (1-1 greedy matching).
 * Tiêu chí: cùng Ví tín dụng + cùng Tháng (YYYY-MM) + cùng Số tiền + khớp Kỳ [k/N] (nếu có),
 * ưu tiên tên gần đúng nhất nếu có nhiều món trùng tiền trong cùng tháng.
 */
export function matchImportedItemsWithExisting(
  items: StatementImportedItem[],
  creditWalletId: string,
  targetMonth: string,
  existingPlannedExpenses: PlannedExpense[]
): MatchedStatementItem[] {
  const candidates = existingPlannedExpenses.filter((p) => {
    if (p.status === 'cancelled') return false;
    if (p.planned_type !== 'credit_payment') return false;
    if (p.to_wallet_id !== creditWalletId) return false;
    if (!p.target_date || !p.target_date.startsWith(targetMonth)) return false;
    return true;
  });

  const consumedIds = new Set<string>();

  return items.map((item) => {
    const cleanAmt = Math.round(item.amount);
    const hasInstallment =
      item.installment_current != null && item.installment_total != null;

    const matchingCandidates = candidates.filter((p) => {
      if (consumedIds.has(p.id)) return false;
      if (Math.round(p.amount) !== cleanAmt) return false;

      const existingHasInst =
        p.installment_current != null && p.installment_total != null;
      if (hasInstallment && existingHasInst) {
        return (
          p.installment_current === item.installment_current &&
          p.installment_total === item.installment_total
        );
      }
      return true;
    });

    if (matchingCandidates.length === 0) {
      return {
        ...item,
        isDuplicate: false,
        selected: true,
      };
    }

    // Chọn ứng viên có độ tương đồng tên cao nhất (để xử lý trường hợp nhiều món cùng giá tiền)
    let bestMatch = matchingCandidates[0];
    let bestScore = computeTitleSimilarity(item.title, bestMatch.title);

    for (let i = 1; i < matchingCandidates.length; i++) {
      const candidate = matchingCandidates[i];
      const score = computeTitleSimilarity(item.title, candidate.title);
      if (score > bestScore) {
        bestScore = score;
        bestMatch = candidate;
      }
    }

    consumedIds.add(bestMatch.id);

    const statusLabel =
      bestMatch.status === 'executed' ? 'Đã thanh toán' : 'Đang chờ';
    const matchReason = hasInstallment && bestMatch.installment_current != null
      ? `Trùng kỳ ${bestMatch.installment_current}/${bestMatch.installment_total} • ${statusLabel}`
      : `Trùng số tiền trong tháng (${statusLabel})`;

    return {
      ...item,
      isDuplicate: true,
      matchedPlannedId: bestMatch.id,
      matchedTitle: bestMatch.title,
      matchedStatus: bestMatch.status,
      matchReason,
      selected: false,
    };
  });
}

/**
 * Đọc danh sách ảnh sao kê và gửi lên Gemini Vision API để bóc tách từng khoản chi / trả góp.
 */
export async function analyzeCreditStatementImages(
  db: SQLite.SQLiteDatabase,
  imageUris: string[]
): Promise<StatementScanResult> {
  const apiKey = await getGeminiApiKey(db);
  if (!apiKey) {
    throw new Error('Chưa cấu hình Gemini API Key. Vui lòng vào Cài đặt để thêm API Key.');
  }

  if (!imageUris || imageUris.length === 0) {
    throw new Error('Chưa chọn hình ảnh sao kê để quét.');
  }

  const imageParts: Array<{ inline_data: { mime_type: string; data: string } }> = [];

  for (const uri of imageUris) {
    try {
      const ext = uri.split('?')[0].split('.').pop()?.toLowerCase();
      let mimeType = 'image/jpeg';
      if (ext === 'png') mimeType = 'image/png';
      else if (ext === 'webp') mimeType = 'image/webp';

      const fileInfo = await FileSystem.getInfoAsync(uri);
      if (!fileInfo.exists) continue;

      const base64Data = await FileSystem.readAsStringAsync(uri, {
        encoding: FileSystem.EncodingType.Base64,
      });

      if (base64Data && base64Data.length > 0) {
        imageParts.push({
          inline_data: {
            mime_type: mimeType,
            data: base64Data,
          },
        });
      }
    } catch (err) {
      console.warn('[StatementImport] Lỗi đọc ảnh:', uri, err);
    }
  }

  if (imageParts.length === 0) {
    throw new Error('Không thể đọc dữ liệu ảnh. Vui lòng thử chọn lại ảnh.');
  }

  const maskConfig = await getSensitiveMaskConfig(db);
  const maskInstruction = buildSensitiveMaskPromptInstruction(maskConfig);

  const promptText = `Bạn là trợ lý tài chính AI chuyên đọc ảnh chụp màn hình sao kê / chi tiết hóa đơn ví trả sau hoặc thẻ tín dụng (như SPayLater, Kredivo, MoMo Trả Sau, sao kê thẻ ngân hàng...).
Người dùng tải lên ${imageParts.length} ảnh thuộc cùng 1 kỳ hóa đơn tháng (có thể là nhiều ảnh chụp nối tiếp khi cuộn màn hình).

NHIỆM VỤ:
1. Nhận diện tháng của hóa đơn nếu có tiêu đề (VD: "Chi tiết hóa đơn tháng 11 2026" -> "statement_month": "2026-11"). Nếu không thấy rõ, trả về null.
2. Trích xuất TẤT CẢ các khoản giao dịch / kỳ trả góp hiển thị trong danh sách:
   - "title": Tên sản phẩm / nội dung giao dịch. Nếu có tiền tố kỳ trả góp như "[1/3]", "[2/6]", hãy giữ nguyên tên sản phẩm sạch (có thể giữ hoặc bỏ tiền tố đều được, nhưng phải trích xuất đúng số kỳ vào 2 trường dưới).
   - "amount": Số tiền phải trả trong kỳ này bằng số nguyên VND (ví dụ ₫78.093 -> 78093, ₫240.449 -> 240449).
   - "installment_current": Nếu là khoản trả góp dạng [k/N] (ví dụ [1/3] -> 1, [2/6] -> 2), điền số nguyên k; nếu không phải trả góp thì để null.
   - "installment_total": Nếu là khoản trả góp dạng [k/N] (ví dụ [1/3] -> 3, [2/6] -> 6), điền số nguyên N; nếu không phải trả góp thì để null.
3. KHÔNG gộp các món khác nhau thành 1 dòng, KHÔNG tự ý bỏ sót món nào, và nếu 2 ảnh chụp bị trùng lặp dòng ở phần nối tiếp thì chỉ lấy 1 lần.

TRẢ VỀ ĐÚNG JSON SAU (KHÔNG KÈM TEXT NGOÀI JSON):
{
  "statement_month": "YYYY-MM" hoặc null,
  "items": [
    {
      "title": string,
      "amount": number,
      "installment_current": number | null,
      "installment_total": number | null
    }
  ]
}${maskInstruction}`;

  const requestBody = {
    contents: [
      {
        parts: [{ text: promptText }, ...imageParts],
      },
    ],
    generationConfig: {
      response_mime_type: 'application/json',
      temperature: 0.1,
    },
  };

  let lastError: any = null;
  const originalPreferredModel = await getPreferredGeminiModel(db);
  const models = await getModelFallbackList(db, apiKey, originalPreferredModel);

  for (const model of models) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(requestBody),
      });

      const data = await response.json();
      if (!response.ok) {
        const errCode = Number(data?.error?.code || response.status);
        const errMsg = String(data?.error?.message || response.statusText || '');
        lastError = new Error(`[${model}] (${errCode}): ${errMsg}`);

        const isAuthError =
          errMsg.includes('API_KEY_INVALID') ||
          errMsg.includes('API key not valid') ||
          errMsg.includes('IP_REFERRER_BLOCKED');
        if (isAuthError) {
          throw new Error(formatGeminiErrorMessage(lastError));
        }
        continue;
      }

      const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!rawText) {
        throw new Error('AI không trả về dữ liệu hợp lệ.');
      }

      const parsed = JSON.parse(rawText);
      const rawItems = Array.isArray(parsed.items) ? parsed.items : [];

      const mapped: StatementImportedItem[] = rawItems.map((it: any, idx: number) => {
        let title = String(it?.title || '').trim();
        let instCurrent =
          typeof it?.installment_current === 'number' && it.installment_current > 0
            ? Math.round(it.installment_current)
            : null;
        let instTotal =
          typeof it?.installment_total === 'number' && it.installment_total > 0
            ? Math.round(it.installment_total)
            : null;

        // Dự phòng đọc [k/N] từ title nếu AI chưa tách ra field riêng
        if (instCurrent == null || instTotal == null) {
          const match = title.match(/^\s*\[\s*(\d+)\s*\/\s*(\d+)\s*\]\s*(.+)$/);
          if (match) {
            instCurrent = parseInt(match[1], 10);
            instTotal = parseInt(match[2], 10);
            title = match[3].trim();
          }
        } else {
          title = title.replace(/^\s*\[\s*\d+\s*\/\s*\d+\s*\]\s*/, '').trim();
        }

        const rawAmt =
          typeof it?.amount === 'number'
            ? it.amount
            : parseInt(String(it?.amount || '0').replace(/[^0-9]/g, ''), 10);

        return {
          id: `stmt_${idx}_${Date.now()}`,
          title,
          amount: Math.round(rawAmt || 0),
          installment_current: instCurrent,
          installment_total: instTotal,
        };
      });

      const deduped = deduplicateExtractedItems(mapped);
      const statementMonth =
        typeof parsed.statement_month === 'string' &&
        /^\d{4}-\d{2}$/.test(parsed.statement_month.trim())
          ? parsed.statement_month.trim()
          : null;

      return {
        statement_month: statementMonth,
        total_amount: deduped.reduce((sum, item) => sum + item.amount, 0),
        items: deduped,
        used_model: model,
      };
    } catch (err: any) {
      if (err instanceof Error && err.message.includes('API Key')) {
        throw err;
      }
      lastError = err;
    }
  }

  throw new Error(formatGeminiErrorMessage(lastError || new Error('Không thể phân tích ảnh sao kê.')));
}
