'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import dayjs from 'dayjs';
import 'dayjs/locale/vi';
import {
  Eye,
  EyeOff,
  Image as ImageIcon,
  ImagePlus,
  Loader2,
  Plus,
  ReceiptText,
  ScanLine,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { NeoSelect } from '@/components/NeoSelect';
import { uploadImageToCloudinary } from '@/lib/cloudinaryClient';
import { formatVND } from '@/lib/constants';
import type { CategoryDoc, TransactionDoc, WalletDoc } from '@/lib/types';

dayjs.locale('vi');

type EditableTxType = 'expense' | 'income' | 'transfer';

interface TxFormState {
  id: string | null;
  type: EditableTxType;
  amount: string;
  wallet_id: string;
  to_wallet_id: string;
  category_id: string;
  note: string;
  transacted_at: string;
  image_uris: string[];
}

const TX_TYPE_LABELS: Record<string, string> = {
  expense: 'Chi tiêu',
  income: 'Thu nhập',
  transfer: 'Chuyển tiền',
  adjustment: 'Điều chỉnh số dư',
  debt_lend: 'Cho vay',
  debt_borrow: 'Đi vay',
  debt_repay: 'Trả nợ',
  debt_collect: 'Thu nợ',
};

function toDateInputValue(iso?: string): string {
  const d = iso ? new Date(iso) : new Date();
  if (Number.isNaN(d.getTime())) return new Date().toISOString().slice(0, 10);
  return d.toISOString().slice(0, 10);
}

function formatDayGroupLabel(dateStr: string): string {
  const today = dayjs().format('YYYY-MM-DD');
  const yesterday = dayjs().subtract(1, 'day').format('YYYY-MM-DD');
  if (dateStr === today) return 'HÔM NAY';
  if (dateStr === yesterday) return 'HÔM QUA';
  return dayjs(dateStr).format('dddd, DD/MM/YYYY').toUpperCase();
}

export function TransactionsClient() {
  const searchParams = useSearchParams();
  const [transactions, setTransactions] = useState<TransactionDoc[]>([]);
  const [wallets, setWallets] = useState<WalletDoc[]>([]);
  const [categories, setCategories] = useState<CategoryDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hideBalance, setHideBalance] = useState(false);

  const [filterWallet, setFilterWallet] = useState(searchParams.get('wallet_id') || '');
  const [filterType, setFilterType] = useState('');
  const [filterPeriod, setFilterPeriod] = useState('all');
  const [filterCategory, setFilterCategory] = useState('');
  const [searchText, setSearchText] = useState('');

  const [showModal, setShowModal] = useState(false);
  const [scanningReceipt, setScanningReceipt] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [creditPlanEnabled, setCreditPlanEnabled] = useState(true);
  const [installmentCount, setInstallmentCount] = useState('1');
  const [creditFee, setCreditFee] = useState('0');
  const [firstDueDate, setFirstDueDate] = useState(dayjs().add(30, 'day').format('YYYY-MM-DD'));
  const [repayWalletId, setRepayWalletId] = useState('');
  const [form, setForm] = useState<TxFormState>({
    id: null,
    type: 'expense',
    amount: '',
    wallet_id: '',
    to_wallet_id: '',
    category_id: '',
    note: '',
    transacted_at: toDateInputValue(),
    image_uris: [],
  });

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [tRes, wRes, cRes] = await Promise.all([
        fetch('/api/transactions?limit=1000'),
        fetch('/api/wallets'),
        fetch('/api/categories'),
      ]);
      const [tData, wData, cData] = await Promise.all([tRes.json(), wRes.json(), cRes.json()]);
      if (!tRes.ok) {
        setError(tData.error || 'Không thể tải giao dịch.');
        return;
      }
      setTransactions(tData.transactions || []);
      setWallets(wData.wallets || []);
      setCategories(cData.categories || []);
    } catch {
      setError('Không thể kết nối máy chủ.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    if (searchParams.get('new') === '1' && wallets.length > 0 && !showModal) {
      openCreate();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, wallets.length]);

  const walletMap = useMemo(() => new Map(wallets.map((w) => [w.id, w])), [wallets]);
  const catMap = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);

  const filteredTransactions = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    const thisMonth = dayjs().format('YYYY-MM');
    const lastMonth = dayjs().subtract(1, 'month').format('YYYY-MM');
    const sevenDaysAgo = dayjs().subtract(6, 'day').format('YYYY-MM-DD');

    return transactions.filter((tx) => {
      if (filterWallet && tx.wallet_id !== filterWallet && tx.to_wallet_id !== filterWallet) {
        return false;
      }
      if (filterType && tx.type !== filterType) {
        return false;
      }
      if (filterCategory && tx.category_id !== filterCategory) {
        return false;
      }
      if (filterPeriod === 'this_month' && dayjs(tx.transacted_at).format('YYYY-MM') !== thisMonth) {
        return false;
      }
      if (filterPeriod === 'last_month' && dayjs(tx.transacted_at).format('YYYY-MM') !== lastMonth) {
        return false;
      }
      if (filterPeriod === '7d' && dayjs(tx.transacted_at).format('YYYY-MM-DD') < sevenDaysAgo) {
        return false;
      }
      if (q) {
        const noteMatch = (tx.note || '').toLowerCase().includes(q);
        const catMatch = (catMap.get(tx.category_id || '')?.name || '').toLowerCase().includes(q);
        const amountMatch = String(tx.amount).includes(q);
        if (!noteMatch && !catMatch && !amountMatch) return false;
      }
      return true;
    });
  }, [transactions, filterWallet, filterType, filterCategory, filterPeriod, searchText, catMap]);

  const groupedByDay = useMemo(() => {
    const map = new Map<string, { date: string; net: number; items: TransactionDoc[] }>();
    for (const tx of filteredTransactions) {
      const date = dayjs(tx.transacted_at).format('YYYY-MM-DD');
      const group = map.get(date) || { date, net: 0, items: [] };
      group.items.push(tx);
      if (tx.type === 'income' || tx.type === 'debt_collect' || tx.type === 'debt_borrow') {
        group.net += tx.amount;
      } else if (tx.type === 'expense' || tx.type === 'debt_lend' || tx.type === 'debt_repay') {
        group.net -= tx.amount;
      }
      map.set(date, group);
    }
    return Array.from(map.values()).sort((a, b) => b.date.localeCompare(a.date));
  }, [filteredTransactions]);

  function openCreate() {
    const firstWallet = filterWallet || wallets[0]?.id || '';
    const firstExpenseCat = categories.find((c) => c.type === 'expense')?.id || '';
    setForm({
      id: null,
      type: 'expense',
      amount: '',
      wallet_id: firstWallet,
      to_wallet_id: wallets.find((w) => w.id !== firstWallet)?.id || '',
      category_id: firstExpenseCat,
      note: '',
      transacted_at: toDateInputValue(),
      image_uris: [],
    });
    setCreditPlanEnabled(true);
    setInstallmentCount('1');
    setCreditFee('0');
    setFirstDueDate(dayjs().add(30, 'day').format('YYYY-MM-DD'));
    setRepayWalletId(wallets.find((w) => w.type !== 'credit')?.id || '');
    setError(null);
    setShowModal(true);
  }

  function openEdit(tx: TransactionDoc) {
    if (tx.type !== 'expense' && tx.type !== 'income' && tx.type !== 'transfer') {
      return;
    }
    setForm({
      id: tx.id,
      type: tx.type,
      amount: String(tx.amount),
      wallet_id: tx.wallet_id,
      to_wallet_id: tx.to_wallet_id || '',
      category_id: tx.category_id || '',
      note: tx.note || '',
      transacted_at: toDateInputValue(tx.transacted_at),
      image_uris: tx.image_uris || [],
    });
    setError(null);
    setShowModal(true);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    const amount = Number(form.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      setError('Số tiền phải lớn hơn 0.');
      return;
    }
    if (!form.wallet_id) {
      setError('Vui lòng chọn ví.');
      return;
    }
    if (form.type === 'transfer' && (!form.to_wallet_id || form.to_wallet_id === form.wallet_id)) {
      setError('Ví đích phải khác ví nguồn.');
      return;
    }

    const selectedSource = walletMap.get(form.wallet_id);
    const payload: Record<string, unknown> = {
      type: form.type,
      amount,
      wallet_id: form.wallet_id,
      to_wallet_id: form.type === 'transfer' ? form.to_wallet_id : null,
      category_id: form.type === 'transfer' ? null : form.category_id || null,
      note: form.note.trim() || null,
      transacted_at: new Date(`${form.transacted_at}T12:00:00.000Z`).toISOString(),
      image_uris: form.image_uris.length > 0 ? form.image_uris : null,
    };

    if (!form.id && form.type === 'expense' && selectedSource?.type === 'credit') {
      payload.credit_plan = {
        enabled: creditPlanEnabled,
        installment_count: Math.max(1, Number(installmentCount || 1)),
        fee_per_installment: Math.max(0, Number(creditFee || 0)),
        first_due_date: firstDueDate,
        repay_wallet_id: repayWalletId || null,
      };
    }

    setSaving(true);
    try {
      const url = form.id ? `/api/transactions/${form.id}` : '/api/transactions';
      const method = form.id ? 'PATCH' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Không thể lưu giao dịch.');
        return;
      }
      setShowModal(false);
      await loadData();
    } catch {
      setError('Không thể kết nối máy chủ.');
    } finally {
      setSaving(false);
    }
  }

  async function handleReceiptScan(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setScanningReceipt(true);
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const resStr = typeof reader.result === 'string' ? reader.result : '';
          resolve(resStr.split(',')[1] || '');
        };
        reader.onerror = () => reject(new Error('Không thể đọc file ảnh'));
        reader.readAsDataURL(file);
      });

      const mimeType =
        file.type === 'image/png' || file.type === 'image/webp' ? file.type : 'image/jpeg';

      const res = await fetch('/api/ai/receipt-scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image_base64: base64, mime_type: mimeType }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Không thể quét hóa đơn.');
        return;
      }

      const parsed = data.result as {
        type?: 'expense' | 'income';
        amount?: number;
        note?: string;
        category_id?: string | null;
        wallet_id?: string | null;
        transacted_date?: string | null;
      };

      setForm((prev) => ({
        ...prev,
        type: parsed.type === 'income' ? 'income' : 'expense',
        amount: parsed.amount ? String(parsed.amount) : prev.amount,
        note: parsed.note || prev.note,
        category_id: parsed.category_id ?? prev.category_id,
        wallet_id: parsed.wallet_id ?? prev.wallet_id,
        transacted_at: parsed.transacted_date || prev.transacted_at,
      }));
    } catch {
      setError('Không thể phân tích ảnh hóa đơn.');
    } finally {
      setScanningReceipt(false);
      e.target.value = '';
    }
  }

  async function handleUploadImage(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (form.image_uris.length >= 5) {
      setError('Tối đa 5 ảnh cho mỗi giao dịch.');
      return;
    }
    setError(null);
    setUploadingImage(true);
    try {
      const secureUrl = await uploadImageToCloudinary(file);
      setForm((prev) => ({
        ...prev,
        image_uris: [...prev.image_uris, secureUrl],
      }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể tải ảnh hóa đơn.');
    } finally {
      setUploadingImage(false);
      e.target.value = '';
    }
  }

  async function handleDelete(tx: TransactionDoc) {
    if (!window.confirm('Xoá giao dịch này?')) return;
    setError(null);
    try {
      const res = await fetch(`/api/transactions/${tx.id}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Không thể xoá giao dịch.');
        return;
      }
      await loadData();
    } catch {
      setError('Không thể kết nối máy chủ.');
    }
  }

  const availableCategories = categories.filter((c) => c.type === form.type);
  const mask = (val: number) => (hideBalance ? '•••••• ₫' : formatVND(val));

  return (
    <div className="space-y-4 max-w-3xl mx-auto">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-3xl font-black tracking-tight">Sổ Giao Dịch</h1>
          <p className="text-xs font-bold text-gray-500">
            {filteredTransactions.length} giao dịch / {transactions.length}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setHideBalance((v) => !v)}
            className="w-10 h-10 rounded-xl bg-white border border-slate-200/70 shadow-sm flex items-center justify-center cursor-pointer"
            aria-label={hideBalance ? 'Hiện số tiền' : 'Ẩn số tiền'}
          >
            {hideBalance ? <Eye className="w-5 h-5" /> : <EyeOff className="w-5 h-5" />}
          </button>
          <button
            type="button"
            onClick={openCreate}
            disabled={wallets.length === 0}
            className="neo-btn bg-[#FACC15] px-3.5 py-2 rounded-xl text-sm font-black flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Plus className="w-4 h-4" strokeWidth={3} />
            Ghi chép
          </button>
        </div>
      </div>

      {/* Search + 2x2 Filter Grid */}
      <div className="space-y-2.5">
        <div className="relative">
          <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-500" />
          <input
            type="text"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder="Tìm theo mô tả, danh mục, số tiền..."
            className="w-full neo-input rounded-2xl pl-10 pr-4 py-2.5 text-sm font-medium shadow-sm"
          />
        </div>
        <div className="grid grid-cols-2 gap-2.5">
          <NeoSelect
            value={filterType}
            onChange={setFilterType}
            placeholder="Tất cả loại"
            options={[
              { value: '', label: 'Tất cả loại' },
              { value: 'expense', label: 'Chi tiêu', color: '#FB7185' },
              { value: 'income', label: 'Thu nhập', color: '#22C55E' },
              { value: 'transfer', label: 'Chuyển tiền', color: '#38BDF8' },
            ]}
          />
          <NeoSelect
            value={filterWallet}
            onChange={setFilterWallet}
            placeholder="Tất cả ví"
            options={[
              { value: '', label: 'Tất cả ví' },
              ...wallets.map((w) => ({ value: w.id, label: w.name, color: w.color })),
            ]}
          />
          <NeoSelect
            value={filterPeriod}
            onChange={setFilterPeriod}
            options={[
              { value: 'all', label: 'Mọi thời gian' },
              { value: 'this_month', label: 'Tháng này' },
              { value: 'last_month', label: 'Tháng trước' },
              { value: '7d', label: '7 ngày qua' },
            ]}
          />
          <NeoSelect
            value={filterCategory}
            onChange={setFilterCategory}
            placeholder="Tất cả DM"
            options={[
              { value: '', label: 'Tất cả DM' },
              ...categories.map((c) => ({ value: c.id, label: c.name, color: c.color })),
            ]}
          />
        </div>
      </div>

      {error && !showModal && (
        <div className="p-3 rounded-xl bg-[#FFE4E6] border border-slate-200/70 text-sm font-bold text-[#B91C1C]">
          {error}
        </div>
      )}

      {loading ? (
        <div className="neo-card rounded-2xl p-8 flex items-center justify-center gap-2 font-bold">
          <Loader2 className="w-5 h-5 animate-spin" />
          Đang tải...
        </div>
      ) : groupedByDay.length === 0 ? (
        <div className="neo-card rounded-2xl p-8 text-center font-bold text-gray-600">
          Chưa có giao dịch phù hợp.
        </div>
      ) : (
        <div className="space-y-5">
          {groupedByDay.map((group) => (
            <section key={group.date} className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="px-2.5 py-0.5 rounded-lg bg-white border border-slate-200/70 text-[11px] font-black">
                  {formatDayGroupLabel(group.date)}
                </span>
                <span
                  className={`text-xs font-black ${
                    group.net >= 0 ? 'text-[#15803D]' : 'text-[#B91C1C]'
                  }`}
                >
                  {group.net > 0 ? '+' : ''}
                  {mask(group.net)}
                </span>
              </div>

              <div className="space-y-2.5">
                {group.items.map((tx) => {
                  const sourceWallet = walletMap.get(tx.wallet_id);
                  const destWallet = tx.to_wallet_id ? walletMap.get(tx.to_wallet_id) : undefined;
                  const cat = tx.category_id ? catMap.get(tx.category_id) : undefined;
                  const isExpense = tx.type === 'expense';
                  const isIncome = tx.type === 'income';
                  const editable =
                    tx.type === 'expense' || tx.type === 'income' || tx.type === 'transfer';

                  return (
                    <div
                      key={tx.id}
                      onClick={() => editable && openEdit(tx)}
                      className={`neo-card-sm rounded-2xl p-3 flex items-center justify-between gap-3 ${
                        editable ? 'cursor-pointer hover:bg-[#F5F7FB]' : ''
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className="w-10 h-10 rounded-xl border border-slate-200/70 flex items-center justify-center shrink-0"
                          style={{ backgroundColor: cat?.color || sourceWallet?.color || '#FACC15' }}
                        >
                          <ReceiptText className="w-5 h-5 text-black" strokeWidth={2.5} />
                        </div>
                        <div className="min-w-0">
                          <p className="font-black text-sm truncate">
                            {cat?.name || TX_TYPE_LABELS[tx.type] || tx.type}
                          </p>
                          <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                            <span className="px-1.5 py-0.5 rounded-md bg-white border border-slate-200/70 text-[10px] font-black">
                              {sourceWallet?.name || 'Ví'}
                              {destWallet ? ` → ${destWallet.name}` : ''}
                            </span>
                            {tx.image_uris && tx.image_uris.length > 0 && (
                              <span className="px-1.5 py-0.5 rounded-md bg-[#FEF9C3] border border-slate-200/70 text-[10px] font-black inline-flex items-center gap-0.5">
                                <ImageIcon className="w-2.5 h-2.5" />
                                {tx.image_uris.length}
                              </span>
                            )}
                            {tx.note && (
                              <span className="text-xs font-medium text-gray-500 truncate max-w-[160px] sm:max-w-[260px]">
                                {tx.note}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <div className="text-right">
                          <p
                            className={`text-sm font-black whitespace-nowrap ${
                              isExpense
                                ? 'text-[#B91C1C]'
                                : isIncome
                                ? 'text-[#15803D]'
                                : 'text-black'
                            }`}
                          >
                            {isExpense ? '-' : isIncome ? '+' : ''}
                            {mask(tx.amount)}
                          </p>
                          <p className="text-[10px] font-semibold text-gray-400">
                            {dayjs(tx.transacted_at).format('HH:mm')}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDelete(tx);
                          }}
                          className="p-1.5 rounded-lg text-gray-400 hover:text-[#B91C1C] cursor-pointer"
                          aria-label="Xoá giao dịch"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}

      {/* Modal Ghi chép giao dịch */}
      {showModal && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="w-full max-w-lg neo-card rounded-2xl p-6 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-xl font-black">
                {form.id ? 'Chỉnh sửa giao dịch' : 'Ghi chép giao dịch'}
              </h2>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="p-1.5 rounded-lg border border-slate-200/70 bg-[#F3F4F6] cursor-pointer"
                aria-label="Đóng"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="grid grid-cols-3 gap-2 p-1 bg-[#F3F4F6] border border-slate-200/70 rounded-2xl">
                {(['expense', 'income', 'transfer'] as EditableTxType[]).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => {
                      const nextCat =
                        t === 'transfer'
                          ? ''
                          : categories.find((c) => c.type === t)?.id || '';
                      setForm({ ...form, type: t, category_id: nextCat });
                    }}
                    className={`py-2 text-xs font-black rounded-xl cursor-pointer ${
                      form.type === t
                        ? t === 'expense'
                          ? 'bg-[#FFE4E6] border border-slate-200/70'
                          : t === 'income'
                          ? 'bg-[#DCFCE7] border border-slate-200/70'
                          : 'bg-[#E0F2FE] border border-slate-200/70'
                        : 'text-gray-600'
                    }`}
                  >
                    {TX_TYPE_LABELS[t]}
                  </button>
                ))}
              </div>

              <div>
                <label className="block text-sm font-black mb-1">Số tiền</label>
                <input
                  type="number"
                  min="1"
                  step="1"
                  required
                  placeholder="0"
                  value={form.amount}
                  onChange={(e) => setForm({ ...form, amount: e.target.value })}
                  className="w-full neo-input rounded-xl px-3 py-2.5 text-xl font-black"
                />
              </div>

              <div>
                <label className="block text-sm font-black mb-1.5">
                  {form.type === 'transfer' ? 'Ví nguồn' : 'Nguồn tiền'}
                </label>
                <div className="flex flex-wrap gap-2">
                  {wallets.map((w) => {
                    const active = form.wallet_id === w.id;
                    return (
                      <button
                        key={w.id}
                        type="button"
                        onClick={() => {
                          setForm({ ...form, wallet_id: w.id });
                          if (w.type === 'credit' && w.due_day) {
                            const now = dayjs();
                            const candidate = now.date(w.due_day);
                            const nextDue = candidate.isAfter(now, 'day')
                              ? candidate
                              : candidate.add(1, 'month');
                            setFirstDueDate(nextDue.format('YYYY-MM-DD'));
                          }
                        }}
                        className={`px-3 py-1.5 rounded-xl border border-slate-200/70 text-xs font-black cursor-pointer ${
                          active ? 'bg-black text-white' : 'bg-white'
                        }`}
                      >
                        {w.name}
                      </button>
                    );
                  })}
                </div>
              </div>

              {!form.id && form.type === 'expense' && walletMap.get(form.wallet_id)?.type === 'credit' && (
                <div className="neo-card-sm rounded-2xl p-3.5 bg-[#F5F7FB] space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="px-2.5 py-1 rounded-lg bg-[#FEF9C3] border border-slate-200/70 text-xs font-black">
                      {walletMap.get(form.wallet_id)?.name} · TRẢ SAU
                    </span>
                    <label className="flex items-center gap-1.5 text-xs font-black cursor-pointer">
                      <input
                        type="checkbox"
                        checked={creditPlanEnabled}
                        onChange={(e) => setCreditPlanEnabled(e.target.checked)}
                        className="w-4 h-4 accent-[#351C6A]"
                      />
                      Hẹn lịch trả
                    </label>
                  </div>

                  {creditPlanEnabled && (
                    <>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => setInstallmentCount('1')}
                          className={`py-2 rounded-xl border border-slate-200/70 text-xs font-black cursor-pointer ${
                            Number(installmentCount) <= 1 ? 'bg-[#FACC15]' : 'bg-white'
                          }`}
                        >
                          Trả sau 1 kỳ
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (Number(installmentCount) <= 1) setInstallmentCount('3');
                          }}
                          className={`py-2 rounded-xl border border-slate-200/70 text-xs font-black cursor-pointer ${
                            Number(installmentCount) > 1 ? 'bg-[#FACC15]' : 'bg-white'
                          }`}
                        >
                          Trả góp nhiều kỳ
                        </button>
                      </div>

                      {Number(installmentCount) > 1 && (
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="block text-[11px] font-bold mb-1">Số kỳ</label>
                            <input
                              type="number"
                              min="2"
                              max="60"
                              value={installmentCount}
                              onChange={(e) => setInstallmentCount(e.target.value)}
                              className="w-full neo-input rounded-xl px-2.5 py-1.5 text-xs font-bold"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-bold mb-1">Phí mỗi kỳ</label>
                            <input
                              type="number"
                              min="0"
                              value={creditFee}
                              onChange={(e) => setCreditFee(e.target.value)}
                              className="w-full neo-input rounded-xl px-2.5 py-1.5 text-xs font-bold"
                            />
                          </div>
                        </div>
                      )}

                      <div>
                        <label className="block text-[11px] font-black uppercase text-gray-600 mb-1">
                          Hạn thanh toán
                        </label>
                        <div className="flex flex-wrap gap-1.5 mb-2">
                          {[15, 30, 45].map((days) => (
                            <button
                              key={days}
                              type="button"
                              onClick={() =>
                                setFirstDueDate(dayjs().add(days, 'day').format('YYYY-MM-DD'))
                              }
                              className="px-2.5 py-1 rounded-lg border border-slate-200/70 bg-white hover:bg-[#FEF9C3] text-[11px] font-black cursor-pointer"
                            >
                              +{days} ngày
                            </button>
                          ))}
                        </div>
                        <input
                          type="date"
                          value={firstDueDate}
                          onChange={(e) => setFirstDueDate(e.target.value)}
                          className="w-full neo-input rounded-xl px-3 py-1.5 text-xs font-bold"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold mb-1">
                          Nguồn tiền dự kiến trả nợ
                        </label>
                        <NeoSelect
                          value={repayWalletId}
                          onChange={setRepayWalletId}
                          placeholder="Chọn sau khi tất toán"
                          options={[
                            { value: '', label: 'Chọn sau khi tất toán' },
                            ...wallets
                              .filter((w) => w.type !== 'credit')
                              .map((w) => ({ value: w.id, label: w.name, color: w.color })),
                          ]}
                        />
                      </div>
                    </>
                  )}
                </div>
              )}

              {form.type === 'transfer' ? (
                <div>
                  <label className="block text-sm font-black mb-1">Ví đích</label>
                  <NeoSelect
                    value={form.to_wallet_id}
                    onChange={(val) => setForm({ ...form, to_wallet_id: val })}
                    placeholder="Chọn ví đích"
                    options={wallets
                      .filter((w) => w.id !== form.wallet_id)
                      .map((w) => ({ value: w.id, label: w.name, color: w.color }))}
                  />
                </div>
              ) : (
                <div>
                  <label className="block text-sm font-black mb-1.5">Hạng mục</label>
                  <div className="flex flex-wrap gap-1.5 mb-2">
                    {availableCategories.slice(0, 4).map((c) => {
                      const active = form.category_id === c.id;
                      return (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => setForm({ ...form, category_id: c.id })}
                          className={`px-2.5 py-1 rounded-xl border border-slate-200/70 text-xs font-black cursor-pointer ${
                            active ? 'bg-[#FB923C] text-black' : 'bg-white'
                          }`}
                        >
                          {c.name}
                        </button>
                      );
                    })}
                  </div>
                  <NeoSelect
                    value={form.category_id}
                    onChange={(val) => setForm({ ...form, category_id: val })}
                    placeholder="Chọn hạng mục"
                    options={[
                      { value: '', label: 'Không phân loại' },
                      ...availableCategories.map((c) => ({
                        value: c.id,
                        label: c.name,
                        color: c.color,
                      })),
                    ]}
                  />
                </div>
              )}

              <div>
                <label className="block text-sm font-black mb-1.5">Thời gian ghi nhận</label>
                <div className="grid grid-cols-3 gap-2 mb-2">
                  {[
                    { label: 'Hôm nay', date: dayjs().format('YYYY-MM-DD') },
                    { label: 'Hôm qua', date: dayjs().subtract(1, 'day').format('YYYY-MM-DD') },
                    { label: '2 ngày trước', date: dayjs().subtract(2, 'day').format('YYYY-MM-DD') },
                  ].map((opt) => (
                    <button
                      key={opt.label}
                      type="button"
                      onClick={() => setForm({ ...form, transacted_at: opt.date })}
                      className={`py-1.5 rounded-xl border border-slate-200/70 text-xs font-black cursor-pointer ${
                        form.transacted_at === opt.date ? 'bg-black text-white' : 'bg-white'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                <input
                  type="date"
                  required
                  value={form.transacted_at}
                  onChange={(e) => setForm({ ...form, transacted_at: e.target.value })}
                  className="w-full neo-input rounded-xl px-3 py-2 text-sm font-bold"
                />
              </div>

              <div>
                <label className="block text-sm font-black mb-1">Ghi chú</label>
                <input
                  type="text"
                  placeholder="Cơm trưa, tiền trọ tháng này..."
                  value={form.note}
                  onChange={(e) => setForm({ ...form, note: e.target.value })}
                  className="w-full neo-input rounded-xl px-3 py-2 text-sm font-medium"
                />
              </div>

              <div className="neo-card-sm rounded-xl p-3 space-y-2 bg-[#F5F7FB]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-black uppercase">ẢNH</span>
                  <div className="flex flex-wrap gap-2">
                    <label className="px-2.5 py-1 rounded-lg bg-[#E0E7FF] border border-slate-200/70 text-xs font-black flex items-center gap-1 cursor-pointer">
                      {scanningReceipt ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <ScanLine className="w-3.5 h-3.5" />
                      )}
                      AI SCAN
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        onChange={handleReceiptScan}
                        disabled={scanningReceipt}
                        className="hidden"
                      />
                    </label>
                    <label className="px-2.5 py-1 rounded-lg bg-[#E0F2FE] border border-slate-200/70 text-xs font-black flex items-center gap-1 cursor-pointer">
                      {uploadingImage ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <ImagePlus className="w-3.5 h-3.5" />
                      )}
                      Đính kèm ảnh
                      <input
                        type="file"
                        accept="image/*"
                        onChange={handleUploadImage}
                        disabled={uploadingImage || form.image_uris.length >= 5}
                        className="hidden"
                      />
                    </label>
                  </div>
                </div>

                {form.image_uris.length > 0 && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {form.image_uris.map((url, idx) => (
                      <div
                        key={url}
                        className="relative w-16 h-16 border border-slate-200/70 rounded-lg overflow-hidden"
                      >
                        <a href={url} target="_blank" rel="noreferrer">
                          <img
                            src={url}
                            alt={`Hóa đơn ${idx + 1}`}
                            className="w-full h-full object-cover"
                          />
                        </a>
                        <button
                          type="button"
                          onClick={() =>
                            setForm((prev) => ({
                              ...prev,
                              image_uris: prev.image_uris.filter((u) => u !== url),
                            }))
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
              </div>

              {error && (
                <div className="p-3 rounded-xl bg-[#FFE4E6] border border-slate-200/70 text-sm font-bold text-[#B91C1C]">
                  {error}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="neo-btn bg-white px-4 py-2 rounded-xl text-sm font-bold cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="neo-btn bg-[#22C55E] px-5 py-2 rounded-xl text-sm font-black flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  {saving && <Loader2 className="w-4 h-4 animate-spin" />}
                  {form.id ? 'Lưu thay đổi' : 'Lưu giao dịch'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
