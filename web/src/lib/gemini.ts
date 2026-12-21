const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash';
const FALLBACK_GEMINI_MODELS = [
  'gemini-2.0-flash',
  'gemini-2.0-flash-lite',
  'gemini-1.5-flash',
];
const REQUEST_TIMEOUT_MS = 30000;

export interface GeminiPart {
  text?: string;
  thought?: boolean;
  inline_data?: {
    mime_type: string;
    data: string;
  };
}

interface GeminiResponsePayload {
  error?: { message?: string };
  candidates?: Array<{
    content?: {
      parts?: Array<{ text?: string; thought?: boolean }>;
    };
  }>;
}

function parseJsonResponse<T>(rawText: string): T {
  let cleaned = rawText.trim();
  if (cleaned.startsWith('```json')) {
    cleaned = cleaned.replace(/^```json\s*/i, '').replace(/\s*```$/, '');
  } else if (cleaned.startsWith('```')) {
    cleaned = cleaned.replace(/^```\s*/, '').replace(/\s*```$/, '');
  }

  try {
    return JSON.parse(cleaned) as T;
  } catch {
    const firstBrace = cleaned.indexOf('{');
    const lastBrace = cleaned.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      return JSON.parse(cleaned.slice(firstBrace, lastBrace + 1)) as T;
    }
    throw new GeminiUpstreamError('AI trả về định dạng JSON không hợp lệ.', 502);
  }
}

export async function callGeminiJson<T>(params: {
  systemInstruction: string;
  parts: GeminiPart[];
  apiKeyOverride?: string | null;
}): Promise<T> {
  const apiKey = params.apiKeyOverride?.trim() || process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new GeminiConfigError(
      'Chưa có Gemini API Key. Hãy nhập Gemini Key cá nhân trong Cài đặt hoặc cấu hình trên máy chủ.'
    );
  }

  const primaryModel = process.env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL;
  const models = Array.from(new Set([primaryModel, ...FALLBACK_GEMINI_MODELS]));

  let lastError: GeminiUpstreamError | null = null;

  for (const model of models) {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model
    )}:generateContent?key=${encodeURIComponent(apiKey)}`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    const generationConfig: Record<string, unknown> = {
      responseMimeType: 'application/json',
      temperature: 0.2,
    };
    if (model.startsWith('gemini-2.5')) {
      generationConfig.thinkingConfig = { thinkingBudget: 0 };
    }

    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          system_instruction: { parts: [{ text: params.systemInstruction }] },
          contents: [{ role: 'user', parts: params.parts }],
          generationConfig,
        }),
      });

      const rawBody = await res.text();
      let data: GeminiResponsePayload = {};
      if (rawBody) {
        try {
          data = JSON.parse(rawBody) as GeminiResponsePayload;
        } catch {
          data = {};
        }
      }

      if (!res.ok) {
        const message = data.error?.message || `Gemini API trả về mã ${res.status}.`;
        const err = new GeminiUpstreamError(message, res.status);
        // Fail fast on client/auth errors (400, 401, 403), except 404 (model unavailable) & 429 (rate limit)
        if (res.status >= 400 && res.status < 500 && res.status !== 404 && res.status !== 429) {
          throw err;
        }
        console.warn(`[gemini] ${model} failed (${res.status}): ${message}`);
        lastError = err;
        continue;
      }

      const parts = data.candidates?.[0]?.content?.parts || [];
      const rawText =
        parts.find((p) => !p.thought && typeof p.text === 'string' && p.text.trim())?.text ??
        parts.find((p) => typeof p.text === 'string' && p.text.trim())?.text;

      if (!rawText) {
        console.warn(`[gemini] ${model} returned empty candidate`);
        lastError = new GeminiUpstreamError('Không nhận được phản hồi hợp lệ từ AI.', 502);
        continue;
      }

      return parseJsonResponse<T>(rawText);
    } catch (err) {
      if (err instanceof GeminiUpstreamError && err.status >= 400 && err.status < 500 && err.status !== 404 && err.status !== 429) {
        throw err;
      }
      const isAbort = err instanceof Error && err.name === 'AbortError';
      const message = isAbort
        ? 'Trợ lý AI phản hồi quá chậm (timeout).'
        : err instanceof Error
        ? err.message
        : 'Không thể kết nối Gemini API.';
      console.warn(`[gemini] ${model} error:`, message);
      lastError = err instanceof GeminiUpstreamError ? err : new GeminiUpstreamError(message, 502);
    } finally {
      clearTimeout(timer);
    }
  }

  throw lastError ?? new GeminiUpstreamError('Không thể kết nối Trợ lý AI lúc này.', 502);
}

export class GeminiConfigError extends Error {}

export class GeminiUpstreamError extends Error {
  status: number;
  constructor(message: string, status = 502) {
    super(message);
    this.status = status;
  }
}
