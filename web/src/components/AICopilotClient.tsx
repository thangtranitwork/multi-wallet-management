'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  ImagePlus,
  Loader2,
  RotateCcw,
  Send,
  Sparkles,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { COPILOT_PERSONALITIES, type CopilotPersonalityId } from '@/lib/aiPersonalities';
import { formatVND } from '@/lib/constants';
import type { CategoryDoc, WalletDoc } from '@/lib/types';
import type { CopilotApiResponse } from '@/app/api/ai/copilot/route';

interface SelectedImage {
  previewUrl: string;
  base64: string;
  mime_type: 'image/jpeg' | 'image/png' | 'image/webp';
}

interface ChatItem {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  images?: string[];
  payload?: CopilotApiResponse;
  saved?: boolean;
}

const QUICK_PROMPTS = [
  'Sáng ăn phở 45k, trưa cà phê 35k ví MoMo',
  'Tháng này tôi đã thu và chi bao nhiêu?',
  'Chuyển 1 triệu từ Techcombank sang MoMo',
  'Cho Tuấn mượn 500k từ MB, hẹn 7 ngày',
  'Đặt số dư Ví MoMo thành 1.200.000',
];

export function AICopilotClient() {
  const [personality, setPersonality] = useState<CopilotPersonalityId>('cheerful');
  const [showPersonalityPicker, setShowPersonalityPicker] = useState(false);
  const [ttsEnabled, setTtsEnabled] = useState(false);

  const [messages, setMessages] = useState<ChatItem[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: COPILOT_PERSONALITIES.cheerful.welcome,
    },
  ]);
  const [input, setInput] = useState('');
  const [selectedImages, setSelectedImages] = useState<SelectedImage[]>([]);
  const [sending, setSending] = useState(false);
  const [executingId, setExecutingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [wallets, setWallets] = useState<WalletDoc[]>([]);
  const [categories, setCategories] = useState<CategoryDoc[]>([]);
  const bottomRef = useRef<HTMLDivElement>(null);

  const loadInitial = useCallback(async () => {
    const [wRes, cRes, sRes] = await Promise.all([
      fetch('/api/wallets'),
      fetch('/api/categories'),
      fetch('/api/settings'),
    ]);
    if (wRes.ok) {
      const wData = await wRes.json();
      setWallets(wData.wallets || []);
    }
    if (cRes.ok) {
      const cData = await cRes.json();
      setCategories(cData.categories || []);
    }
    if (sRes.ok) {
      const sData = await sRes.json();
      const pid = sData.copilot_personality as CopilotPersonalityId;
      if (pid && pid in COPILOT_PERSONALITIES) {
        setPersonality(pid);
        setMessages([
          {
            id: 'welcome',
            role: 'assistant',
            text: COPILOT_PERSONALITIES[pid].welcome,
          },
        ]);
      }
    }
  }, []);

  useEffect(() => {
    loadInitial();
  }, [loadInitial]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending]);

  function speakText(text: string) {
    if (!ttsEnabled || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = 'vi-VN';
    window.speechSynthesis.speak(utter);
  }

  async function handleChangePersonality(pid: CopilotPersonalityId) {
    setPersonality(pid);
    setShowPersonalityPicker(false);
    setMessages([
      {
        id: `welcome_${pid}`,
        role: 'assistant',
        text: COPILOT_PERSONALITIES[pid].welcome,
      },
    ]);
    await fetch('/api/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ copilot_personality: pid }),
    });
  }

  async function handlePickImages(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    const remaining = Math.max(0, 4 - selectedImages.length);
    const slice = files.slice(0, remaining);

    const loaded = await Promise.all(
      slice.map(
        (file) =>
          new Promise<SelectedImage>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => {
              const dataUrl = typeof reader.result === 'string' ? reader.result : '';
              resolve({
                previewUrl: dataUrl,
                base64: dataUrl.split(',')[1] || '',
                mime_type:
                  file.type === 'image/png' || file.type === 'image/webp'
                    ? file.type
                    : 'image/jpeg',
              });
            };
            reader.onerror = () => reject(new Error('Không thể đọc ảnh'));
            reader.readAsDataURL(file);
          })
      )
    );
    setSelectedImages((prev) => [...prev, ...loaded]);
    e.target.value = '';
  }

  async function submitPrompt(promptText?: string) {
    const text = (promptText ?? input).trim();
    if ((!text && selectedImages.length === 0) || sending) return;

    setError(null);
    const userMsg: ChatItem = {
      id: `u_${Date.now()}`,
      role: 'user',
      text: text || 'Phân tích ảnh đính kèm',
      images: selectedImages.map((i) => i.previewUrl),
    };

    const imagesPayload = selectedImages.map((i) => ({
      base64: i.base64,
      mime_type: i.mime_type,
    }));
    const historyPayload = messages
      .filter((m) => m.id !== 'welcome')
      .slice(-6)
      .map((m) => ({ role: m.role, text: m.text }));

    setMessages((prev) => [...prev, userMsg]);
    if (promptText === undefined) setInput('');
    setSelectedImages([]);
    setSending(true);

    try {
      const res = await fetch('/api/ai/copilot', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: text,
          personality,
          images: imagesPayload.length > 0 ? imagesPayload : undefined,
          history: historyPayload,
        }),
      });
      const data = (await res.json()) as CopilotApiResponse & { error?: string };
      if (!res.ok) {
        setError(data.error || 'Không thể kết nối Trợ lý AI.');
        return;
      }

      const replyText = data.message || '';
      setMessages((prev) => [
        ...prev,
        {
          id: `a_${Date.now()}`,
          role: 'assistant',
          text: replyText,
          payload: data,
        },
      ]);
      speakText(replyText);
    } catch {
      setError('Không thể kết nối máy chủ.');
    } finally {
      setSending(false);
    }
  }

  async function handleExecuteAction(msgId: string, payload: CopilotApiResponse) {
    setError(null);
    setExecutingId(msgId);
    try {
      if (payload.intent === 'create_transactions' && payload.transactions?.length) {
        for (const tx of payload.transactions) {
          const res = await fetch('/api/transactions', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              type: tx.type,
              amount: tx.amount,
              wallet_id: tx.wallet_id,
              category_id: tx.category_id,
              note: tx.note,
              transacted_at: tx.transacted_at
                ? new Date(`${tx.transacted_at}T12:00:00.000Z`).toISOString()
                : undefined,
            }),
          });
          if (!res.ok) {
            const d = await res.json();
            throw new Error(d.error || 'Không thể lưu giao dịch.');
          }
        }
      } else if (payload.intent === 'transfer_money' && payload.transfer) {
        const res = await fetch('/api/transactions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            type: 'transfer',
            amount: payload.transfer.amount,
            wallet_id: payload.transfer.from_wallet_id,
            to_wallet_id: payload.transfer.to_wallet_id,
            note: payload.transfer.note,
            transacted_at: payload.transfer.transacted_at
              ? new Date(`${payload.transfer.transacted_at}T12:00:00.000Z`).toISOString()
              : undefined,
          }),
        });
        if (!res.ok) {
          const d = await res.json();
          throw new Error(d.error || 'Không thể chuyển tiền.');
        }
      } else if (payload.intent === 'create_debt' && payload.debt) {
        const res = await fetch('/api/debts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            type: payload.debt.type,
            person_name: payload.debt.person_name,
            initial_amount: payload.debt.amount,
            wallet_id: payload.debt.wallet_id,
            due_date: payload.debt.due_date,
            note: payload.debt.note,
          }),
        });
        if (!res.ok) {
          const d = await res.json();
          throw new Error(d.error || 'Không thể tạo khoản nợ.');
        }
      } else if (payload.intent === 'settle_debt' && payload.debt_settlement) {
        const res = await fetch(`/api/debts/${payload.debt_settlement.debt_id}/payments`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            amount: payload.debt_settlement.amount,
            wallet_id: payload.debt_settlement.wallet_id,
            note: payload.debt_settlement.note,
          }),
        });
        if (!res.ok) {
          const d = await res.json();
          throw new Error(d.error || 'Không thể thanh toán nợ.');
        }
      } else if (payload.intent === 'create_planned' && payload.planned_expense) {
        const res = await fetch('/api/planned', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: payload.planned_expense.title,
            amount: payload.planned_expense.amount,
            target_date: payload.planned_expense.target_date,
            wallet_id: payload.planned_expense.wallet_id,
            category_id: payload.planned_expense.category_id,
            note: payload.planned_expense.note,
            planned_type: 'expense',
          }),
        });
        if (!res.ok) {
          const d = await res.json();
          throw new Error(d.error || 'Không thể tạo dự chi.');
        }
      } else if (payload.intent === 'adjust_balance' && payload.adjust_balance) {
        const res = await fetch(`/api/wallets/${payload.adjust_balance.wallet_id}/adjust`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            new_balance: payload.adjust_balance.new_balance,
            note: payload.adjust_balance.note,
          }),
        });
        if (!res.ok) {
          const d = await res.json();
          throw new Error(d.error || 'Không thể cân đối số dư.');
        }
      } else if (payload.intent === 'delete_transaction' && payload.delete_transaction) {
        const res = await fetch(`/api/transactions/${payload.delete_transaction.transaction_id}`, {
          method: 'DELETE',
        });
        if (!res.ok) {
          const d = await res.json();
          throw new Error(d.error || 'Không thể xoá giao dịch.');
        }
      }

      setMessages((prev) => prev.map((m) => (m.id === msgId ? { ...m, saved: true } : m)));
      await loadInitial();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Thao tác thất bại.');
    } finally {
      setExecutingId(null);
    }
  }

  const walletMap = new Map(wallets.map((w) => [w.id, w.name]));
  const catMap = new Map(categories.map((c) => [c.id, c.name]));
  const currentPersonality = COPILOT_PERSONALITIES[personality];

  function hasAction(payload?: CopilotApiResponse): boolean {
    if (!payload) return false;
    return payload.intent !== 'query';
  }

  return (
    <div className="space-y-4 max-w-3xl mx-auto">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-[#38BDF8] border border-slate-200/70 shadow-[0_6px_16px_-4px_rgba(31,21,66,0.12)] flex items-center justify-center">
            <Sparkles className="w-6 h-6" strokeWidth={2.5} />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-black tracking-tight">Trợ Lý Tài Chính AI</h1>
            <button
              type="button"
              onClick={() => setShowPersonalityPicker((v) => !v)}
              className="mt-0.5 inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border border-slate-200/70 text-[11px] font-black cursor-pointer"
              style={{ backgroundColor: currentPersonality.color }}
            >
              {currentPersonality.name} · Đổi
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              if (ttsEnabled && typeof window !== 'undefined' && 'speechSynthesis' in window) {
                window.speechSynthesis.cancel();
              }
              setTtsEnabled((v) => !v);
            }}
            className={`w-10 h-10 rounded-xl border border-slate-200/70 shadow-sm flex items-center justify-center cursor-pointer ${
              ttsEnabled ? 'bg-[#22C55E]' : 'bg-white'
            }`}
            aria-label="Bật tắt giọng đọc"
          >
            {ttsEnabled ? <Volume2 className="w-5 h-5" /> : <VolumeX className="w-5 h-5" />}
          </button>
          <button
            type="button"
            onClick={() =>
              setMessages([
                {
                  id: `welcome_${Date.now()}`,
                  role: 'assistant',
                  text: currentPersonality.welcome,
                },
              ])
            }
            className="w-10 h-10 rounded-xl bg-white border border-slate-200/70 shadow-sm flex items-center justify-center cursor-pointer"
            aria-label="Làm mới hội thoại"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Bộ chọn 6 nhân cách */}
      {showPersonalityPicker && (
        <div className="neo-card rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-2 gap-2.5 bg-white">
          {(Object.keys(COPILOT_PERSONALITIES) as CopilotPersonalityId[]).map((pid) => {
            const p = COPILOT_PERSONALITIES[pid];
            const active = pid === personality;
            return (
              <button
                key={pid}
                type="button"
                onClick={() => handleChangePersonality(pid)}
                className={`p-3 rounded-xl border border-slate-200/70 text-left transition cursor-pointer ${
                  active ? 'shadow-[0_6px_16px_-4px_rgba(31,21,66,0.12)]' : 'bg-[#F5F7FB] hover:bg-white'
                }`}
                style={active ? { backgroundColor: p.color } : undefined}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-black text-sm">{p.name}</span>
                  <span className="px-2 py-0.5 rounded-full bg-white border border-slate-200/70 text-[10px] font-black">
                    {p.badge}
                  </span>
                </div>
                <p className="text-xs font-medium text-black/75 mt-1">{p.desc}</p>
              </button>
            );
          })}
        </div>
      )}

      {error && (
        <div className="p-3 rounded-xl bg-[#FFE4E6] border border-slate-200/70 text-sm font-bold text-[#B91C1C]">
          {error}
        </div>
      )}

      {/* Khung chat */}
      <div className="neo-card rounded-2xl p-4 sm:p-5 space-y-4 min-h-[380px] max-h-[55vh] overflow-y-auto">
        {messages.map((m) => (
          <div
            key={m.id}
            className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}
          >
            {m.images && m.images.length > 0 && (
              <div className="flex flex-wrap gap-2 mb-1.5 justify-end">
                {m.images.map((src, i) => (
                  <img
                    key={i}
                    src={src}
                    alt={`Đính kèm ${i + 1}`}
                    className="w-20 h-20 object-cover rounded-xl border border-slate-200/70"
                  />
                ))}
              </div>
            )}

            <div
              className={`max-w-[88%] rounded-2xl px-4 py-3 border border-slate-200/70 text-sm font-medium whitespace-pre-wrap ${
                m.role === 'user'
                  ? 'bg-[#FEF9C3] shadow-[0_6px_16px_-4px_rgba(31,21,66,0.12)]'
                  : 'bg-[#F3F4F6] shadow-[0_6px_16px_-4px_rgba(31,21,66,0.12)]'
              }`}
            >
              {m.text}
            </div>

            {hasAction(m.payload) && m.payload && (
              <div className="mt-2.5 w-full max-w-[92%] sm:max-w-[78%] neo-card-sm rounded-2xl p-3.5 bg-white space-y-2.5">
                {m.payload.intent === 'create_transactions' && m.payload.transactions && (
                  <div className="space-y-1.5">
                    <p className="text-[11px] font-black uppercase text-gray-500">
                      Đề xuất {m.payload.transactions.length} giao dịch
                    </p>
                    {m.payload.transactions.map((tx, idx) => (
                      <div
                        key={idx}
                        className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl bg-[#F5F7FB] border border-slate-200/70 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="font-black truncate">{tx.note}</p>
                          <p className="font-semibold text-gray-500">
                            {walletMap.get(tx.wallet_id) || 'Ví'}
                            {tx.category_id ? ` · ${catMap.get(tx.category_id) || ''}` : ''}
                          </p>
                        </div>
                        <span
                          className={`font-black whitespace-nowrap ${
                            tx.type === 'income' ? 'text-[#15803D]' : 'text-[#B91C1C]'
                          }`}
                        >
                          {tx.type === 'income' ? '+' : '-'}
                          {formatVND(tx.amount)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                {m.payload.intent === 'transfer_money' && m.payload.transfer && (
                  <div className="text-xs space-y-1">
                    <p className="font-black uppercase text-gray-500">Chuyển tiền giữa các ví</p>
                    <p className="font-black text-sm">
                      {walletMap.get(m.payload.transfer.from_wallet_id) || 'Ví nguồn'} →{' '}
                      {walletMap.get(m.payload.transfer.to_wallet_id) || 'Ví đích'}:{' '}
                      {formatVND(m.payload.transfer.amount)}
                    </p>
                  </div>
                )}

                {m.payload.intent === 'create_debt' && m.payload.debt && (
                  <div className="text-xs space-y-1">
                    <p className="font-black uppercase text-gray-500">
                      {m.payload.debt.type === 'lend' ? 'Ghi nhận cho vay' : 'Ghi nhận đi vay'}
                    </p>
                    <p className="font-black text-sm">
                      {m.payload.debt.person_name} — {formatVND(m.payload.debt.amount)}
                    </p>
                  </div>
                )}

                {m.payload.intent === 'settle_debt' && m.payload.debt_settlement && (
                  <div className="text-xs space-y-1">
                    <p className="font-black uppercase text-gray-500">Thanh toán khoản nợ</p>
                    <p className="font-black text-sm">
                      {m.payload.debt_settlement.person_name} —{' '}
                      {formatVND(m.payload.debt_settlement.amount)}
                    </p>
                  </div>
                )}

                {m.payload.intent === 'create_planned' && m.payload.planned_expense && (
                  <div className="text-xs space-y-1">
                    <p className="font-black uppercase text-gray-500">Thêm khoản dự chi</p>
                    <p className="font-black text-sm">
                      {m.payload.planned_expense.title} —{' '}
                      {formatVND(m.payload.planned_expense.amount)}
                    </p>
                  </div>
                )}

                {m.payload.intent === 'adjust_balance' && m.payload.adjust_balance && (
                  <div className="text-xs space-y-1">
                    <p className="font-black uppercase text-gray-500">Cân đối số dư ví</p>
                    <p className="font-black text-sm">
                      {m.payload.adjust_balance.wallet_name} →{' '}
                      {formatVND(m.payload.adjust_balance.new_balance)}
                    </p>
                  </div>
                )}

                {m.payload.intent === 'delete_transaction' && m.payload.delete_transaction && (
                  <div className="text-xs space-y-1">
                    <p className="font-black uppercase text-[#B91C1C]">Xoá giao dịch</p>
                    <p className="font-black text-sm">
                      {m.payload.delete_transaction.note} —{' '}
                      {formatVND(m.payload.delete_transaction.amount)}
                    </p>
                  </div>
                )}

                {m.saved ? (
                  <span className="inline-flex items-center gap-1 text-xs font-black text-[#15803D]">
                    <CheckCircle2 className="w-4 h-4" />
                    Đã thực hiện
                  </span>
                ) : (
                  <button
                    type="button"
                    disabled={executingId === m.id}
                    onClick={() => handleExecuteAction(m.id, m.payload!)}
                    className="neo-btn bg-[#22C55E] px-3.5 py-1.5 rounded-xl text-xs font-black flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                  >
                    {executingId === m.id && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    Xác nhận & Lưu
                  </button>
                )}
              </div>
            )}
          </div>
        ))}
        {sending && (
          <div className="flex items-center gap-2 text-sm font-bold text-gray-500">
            <Loader2 className="w-4 h-4 animate-spin" />
            Đang xử lý...
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {/* Quick Suggestion Chips */}
      <div className="flex gap-2 overflow-x-auto pb-1">
        {QUICK_PROMPTS.map((q) => (
          <button
            key={q}
            type="button"
            onClick={() => submitPrompt(q)}
            className="px-3 py-1.5 rounded-full bg-white border border-slate-200/70 text-xs font-bold whitespace-nowrap hover:bg-[#FEF9C3] cursor-pointer shrink-0"
          >
            {q}
          </button>
        ))}
      </div>

      {/* Preview ảnh đính kèm */}
      {selectedImages.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {selectedImages.map((img, idx) => (
            <div
              key={idx}
              className="relative w-16 h-16 rounded-xl border border-slate-200/70 overflow-hidden"
            >
              <img src={img.previewUrl} alt="Preview" className="w-full h-full object-cover" />
              <button
                type="button"
                onClick={() =>
                  setSelectedImages((prev) => prev.filter((_, i) => i !== idx))
                }
                className="absolute top-0.5 right-0.5 w-5 h-5 rounded-full bg-black text-white flex items-center justify-center cursor-pointer"
                aria-label="Xoá ảnh"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Input Bar */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submitPrompt();
        }}
        className="flex gap-2"
      >
        <label
          className="neo-btn bg-white px-3.5 py-3 rounded-xl flex items-center justify-center cursor-pointer shrink-0"
          aria-label="Đính kèm ảnh hóa đơn"
        >
          <ImagePlus className="w-5 h-5" />
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            multiple
            onChange={handlePickImages}
            disabled={selectedImages.length >= 4}
            className="hidden"
          />
        </label>
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Nhập giao dịch, đính kèm ảnh hóa đơn hoặc hỏi về dòng tiền..."
          className="flex-1 neo-input rounded-xl px-4 py-3 text-sm font-medium"
        />
        <button
          type="submit"
          disabled={sending || (!input.trim() && selectedImages.length === 0)}
          className="neo-btn bg-[#FACC15] px-5 py-3 rounded-xl text-sm font-black flex items-center gap-1.5 cursor-pointer disabled:opacity-50 shrink-0"
        >
          <Send className="w-4 h-4" />
          Gửi
        </button>
      </form>
    </div>
  );
}
