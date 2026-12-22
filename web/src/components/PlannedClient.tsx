'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import dayjs from 'dayjs';
import { Calendar, CheckCircle2, Loader2, Plus, ScanLine, Search, ShieldCheck, Trash2, X } from 'lucide-react';
import { NeoFolderCard } from '@/components/NeoFolderCard';
import { NeoSelect } from '@/components/NeoSelect';
import { formatVND } from '@/lib/constants';
import type { CategoryDoc, PlannedExpenseDoc, WalletDoc } from '@/lib/types';

export function PlannedClient() {
  const [items, setItems] = useState<PlannedExpenseDoc[]>([]);
  const [wallets, setWallets] = useState<WalletDoc[]>([]);
  const [categories, setCategories] = useState<CategoryDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [statusTab, setStatusTab] = useState<'pending' | 'completed' | 'all'>('pending');
  const [filterMonth, setFilterMonth] = useState('');
  const [filterWallet, setFilterWallet] = useState('');
  const [searchText, setSearchText] = useState('');

  const [showModal, setShowModal] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);
  const [importWalletId, setImportWalletId] = useState('');
  const [importRepayId, setImportRepayId] = useState('');
  const [importingStatement, setImportingStatement] = useState(false);
  const [importMessage, setImportMessage] = useState<string | null>(null);
  const [form, setForm] = useState({
    title: '',
    amount: '',
    target_date: dayjs().format('YYYY-MM-DD'),
    planned_type: 'expense' as PlannedExpenseDoc['planned_type'],
    wallet_id: '',
    to_wallet_id: '',
    category_id: '',
    installment_count: '1',
    fee: '0',
    note: '',
  });

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [pRes, wRes, cRes] = await Promise.all([
        fetch('/api/planned'),
        fetch('/api/wallets'),
        fetch('/api/categories'),
      ]);
      const [pData, wData, cData] = await Promise.all([pRes.json(), wRes.json(), cRes.json()]);
      setItems(pData.planned || []);
      setWallets(wData.wallets || []);
      setCategories(cData.categories || []);
    } catch {
      setError('Không thể tải danh sách dự chi.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const walletMap = useMemo(() => new Map(wallets.map((w) => [w.id, w])), [wallets]);

  const liquidAssets = useMemo(
    () =>
      wallets
        .filter((w) => !w.is_excluded && w.balance >= 0)
        .reduce((s, w) => s + w.balance, 0),
    [wallets]
  );

  const nextMonthCutoff = dayjs().add(1, 'month').endOf('month').format('YYYY-MM-DD');
  const nearPendingTotal = useMemo(
    () =>
      items
        .filter((i) => i.status === 'pending' && i.planned_type !== 'income' && i.target_date <= nextMonthCutoff)
        .reduce((s, i) => s + i.amount, 0),
    [items, nextMonthCutoff]
  );
  const safeToSpend = Math.max(0, liquidAssets - nearPendingTotal);

  const monthOptions = useMemo(() => {
    const months = Array.from(new Set(items.map((i) => i.target_date.slice(0, 7)))).sort();
    return [
      { value: '', label: 'Mọi tháng' },
      ...months.map((m) => ({ value: m, label: `Tháng ${dayjs(m).format('MM/YYYY')}` })),
    ];
  }, [items]);

  const visibleItems = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return items.filter((item) => {
      if (statusTab === 'pending' && item.status !== 'pending') return false;
      if (statusTab === 'completed' && item.status !== 'completed') return false;
      if (filterMonth && !item.target_date.startsWith(filterMonth)) return false;
      if (filterWallet && item.wallet_id !== filterWallet && item.to_wallet_id !== filterWallet) {
        return false;
      }
      if (q) {
        const titleMatch = item.title.toLowerCase().includes(q);
        const noteMatch = (item.note || '').toLowerCase().includes(q);
        if (!titleMatch && !noteMatch) return false;
      }
      return true;
    });
  }, [items, statusTab, filterMonth, filterWallet, searchText]);

  const visibleTotal = useMemo(
    () => visibleItems.reduce((s, i) => s + i.amount, 0),
    [visibleItems]
  );

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const amount = Number(form.amount);
    const count = Number(form.installment_count || 1);
    const fee = Number(form.fee || 0);
    if (!Number.isFinite(amount) || amount <= 0) {
      setError('Số tiền phải lớn hơn 0.');
      return;
    }

    setSaving(true);
    try {
      const res = await fetch('/api/planned', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: form.title.trim(),
          amount,
          target_date: form.target_date,
          planned_type: form.planned_type,
          wallet_id: form.wallet_id || null,
          to_wallet_id: form.to_wallet_id || null,
          category_id: form.category_id || null,
          installment_count: count,
          fee,
          note: form.note.trim() || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Không thể tạo dự chi.');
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

  async function handleComplete(item: PlannedExpenseDoc) {
    const fallbackWallet = item.wallet_id || wallets[0]?.id;
    if (!fallbackWallet) {
      setError('Vui lòng tạo ví trước khi tất toán dự chi.');
      return;
    }
    const res = await fetch(`/api/planned/${item.id}/complete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ wallet_id: fallbackWallet }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || 'Không thể tất toán.');
      return;
    }
    await loadData();
  }

  async function handleDelete(id: string) {
    if (!window.confirm('Xoá khoản dự chi này?')) return;
    const res = await fetch(`/api/planned/${id}`, { method: 'DELETE' });
    if (res.ok) await loadData();
  }

  async function handleImportStatement(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!importWalletId) {
      setError('Vui lòng chọn ví tín dụng cần import sao kê.');
      return;
    }
    setError(null);
    setImportMessage(null);
    setImportingStatement(true);
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const str = typeof reader.result === 'string' ? reader.result : '';
          resolve(str.split(',')[1] || '');
        };
        reader.onerror = () => reject(new Error('Không thể đọc file ảnh'));
        reader.readAsDataURL(file);
      });
      const mimeType =
        file.type === 'image/png' || file.type === 'image/webp' ? file.type : 'image/jpeg';
      const res = await fetch('/api/ai/statement-import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          image_base64: base64,
          mime_type: mimeType,
          credit_wallet_id: importWalletId,
          repay_wallet_id: importRepayId || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Không thể import sao kê.');
        return;
      }
      setImportMessage(`Đã thêm ${data.inserted} khoản mới, bỏ qua ${data.skipped} khoản trùng.`);
      await loadData();
    } catch {
      setError('Không thể phân tích ảnh sao kê.');
    } finally {
      setImportingStatement(false);
      e.target.value = '';
    }
  }

  const pendingAllCount = items.filter((i) => i.status === 'pending').length;

  return (
    <div className="space-y-5 max-w-3xl mx-auto">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-3xl font-black tracking-tight">Quản Lý Dự Chi</h1>
          <p className="text-xs font-bold text-gray-500">
            {items.length} khoản · {pendingAllCount} chờ chi
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              const firstCredit = wallets.find((w) => w.type === 'credit')?.id || wallets[0]?.id || '';
              setImportWalletId(firstCredit);
              setImportRepayId(wallets.find((w) => w.type !== 'credit')?.id || '');
              setImportMessage(null);
              setError(null);
              setShowImportModal(true);
            }}
            className="w-10 h-10 rounded-xl bg-white border border-slate-200/70 shadow-sm flex items-center justify-center cursor-pointer"
            aria-label="Import sao kê AI"
          >
            <ScanLine className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={() => {
            setForm({
              title: '',
              amount: '',
              target_date: dayjs().format('YYYY-MM-DD'),
              planned_type: 'expense',
              wallet_id: wallets[0]?.id || '',
              to_wallet_id: '',
              category_id: categories.find((c) => c.type === 'expense')?.id || '',
              installment_count: '1',
              fee: '0',
              note: '',
            });
            setError(null);
            setShowModal(true);
          }}
          className="neo-btn bg-[#22C55E] px-4 py-2 rounded-xl text-sm font-black flex items-center gap-1.5 cursor-pointer"
        >
          <Plus className="w-4 h-4" strokeWidth={3} />
          Thêm
        </button>
        </div>
      </div>

      {/* TIỀN CÓ THỂ TIÊU AN TOÀN */}
      <NeoFolderCard
        tabLabel="TIỀN CÓ THỂ TIÊU AN TOÀN"
        tabColor="#15803D"
        tabTextColor="#FFFFFF"
        bgColor="#ECFDF5"
      >
        <p className="text-xs font-bold text-gray-700 flex items-center gap-1.5">
          <ShieldCheck className="w-4 h-4 text-[#15803D]" />
          Bảo lưu dự chi kỳ tới ({dayjs().format('MM/YYYY')} - {dayjs().add(1, 'month').format('MM/YYYY')})
        </p>
        <p className="text-3xl font-black mt-1">{formatVND(safeToSpend)}</p>
        <div className="mt-3 bg-white border border-slate-200/70 rounded-xl p-2.5 grid grid-cols-3 text-center text-xs">
          <div>
            <p className="font-semibold text-gray-500">Tài sản khả dụng</p>
            <p className="font-black mt-0.5">{formatVND(liquidAssets)}</p>
          </div>
          <div>
            <p className="font-semibold text-gray-500">Dự chi kỳ tới</p>
            <p className="font-black text-[#B91C1C] mt-0.5">{formatVND(nearPendingTotal)}</p>
          </div>
          <div>
            <p className="font-semibold text-gray-500">An toàn</p>
            <p className="font-black text-[#15803D] mt-0.5">{formatVND(safeToSpend)}</p>
          </div>
        </div>
      </NeoFolderCard>

      {/* Segmented Control */}
      <div className="grid grid-cols-3 gap-1 p-1 bg-[#F3F4F6] border border-slate-200/70 rounded-2xl">
        {[
          { id: 'pending', label: 'Chờ chi' },
          { id: 'completed', label: 'Đã chi' },
          { id: 'all', label: 'Tất cả' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setStatusTab(t.id as 'pending' | 'completed' | 'all')}
            className={`py-2 text-xs sm:text-sm font-black rounded-xl cursor-pointer ${
              statusTab === t.id ? 'bg-white border border-slate-200/70 shadow-sm' : 'text-gray-600'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Filters */}
      <div className="space-y-2.5">
        <div className="grid grid-cols-2 gap-2.5">
          <NeoSelect
            value={filterWallet}
            onChange={setFilterWallet}
            placeholder="Tất cả nguồn"
            options={[
              { value: '', label: 'Tất cả nguồn' },
              ...wallets.map((w) => ({ value: w.id, label: w.name, color: w.color })),
            ]}
          />
          <NeoSelect
            value={filterMonth}
            onChange={setFilterMonth}
            options={monthOptions}
          />
        </div>
        <div className="relative">
          <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-500" />
          <input
            type="text"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder="Tìm tiêu đề, ghi chú..."
            className="w-full neo-input rounded-2xl pl-10 pr-4 py-2 text-sm font-medium"
          />
        </div>
      </div>

      {/* Tổng cần chi card */}
      <div className="neo-card rounded-2xl p-4 flex items-center justify-between gap-3">
        <div>
          <p className="text-xs font-black uppercase text-gray-500">TỔNG CẦN CHI</p>
          <p className="text-2xl font-black mt-0.5">{formatVND(visibleTotal)}</p>
        </div>
        <span className="px-3 py-1 rounded-xl bg-[#F3F4F6] border border-slate-200/70 text-xs font-black">
          {visibleItems.length} khoản
        </span>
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
      ) : visibleItems.length === 0 ? (
        <div className="neo-card rounded-2xl p-8 text-center font-bold text-gray-600">
          Không có khoản dự chi nào.
        </div>
      ) : (
        <div className="space-y-3">
          {visibleItems.map((item) => {
            const wallet = item.wallet_id ? walletMap.get(item.wallet_id) : undefined;
            const daysLeft = dayjs(item.target_date).diff(dayjs().startOf('day'), 'day');
            return (
              <div key={item.id} className="neo-card rounded-2xl p-4 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-[#FACC15] border border-slate-200/70 flex items-center justify-center shrink-0">
                      <Calendar className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <p className="font-black text-base truncate">{item.title}</p>
                      <div className="flex flex-wrap gap-1.5 mt-1">
                        {wallet && (
                          <span className="px-2 py-0.5 rounded-md bg-[#FEF9C3] border border-slate-200/70 text-[11px] font-black">
                            {wallet.name}
                          </span>
                        )}
                        {item.installment_total && item.installment_total > 1 && (
                          <span className="px-2 py-0.5 rounded-md bg-[#F3E8FF] border border-slate-200/70 text-[11px] font-black">
                            Kỳ {item.installment_current}/{item.installment_total}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                  <p className="font-black text-lg whitespace-nowrap">{formatVND(item.amount)}</p>
                </div>

                {item.note && (
                  <div className="px-3 py-1.5 rounded-xl bg-[#F5F7FB] border border-slate-200/80 text-xs font-medium text-gray-600">
                    {item.note}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-100">
                  <div className="flex items-center gap-2 text-xs font-bold text-gray-600">
                    <span>Ngày dự chi: {dayjs(item.target_date).format('DD/MM/YYYY')}</span>
                    {item.status === 'pending' && (
                      <span className="px-2 py-0.5 rounded-md bg-[#E0E7FF] border border-slate-200/70 text-[11px] font-black">
                        {daysLeft >= 0 ? `Còn ${daysLeft} ngày` : `Quá ${Math.abs(daysLeft)} ngày`}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    {item.status === 'pending' && (
                      <button
                        type="button"
                        onClick={() => handleComplete(item)}
                        className="neo-btn bg-[#22C55E] px-3 py-1.5 rounded-xl text-xs font-black flex items-center gap-1 cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Đã chi
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleDelete(item.id)}
                      className="p-1.5 rounded-xl border border-slate-200/70 bg-[#FFE4E6] cursor-pointer"
                      aria-label="Xoá dự chi"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {showModal && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="w-full max-w-lg neo-card rounded-2xl p-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-xl font-black">Thêm khoản dự chi</h2>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="p-1.5 rounded-lg border border-slate-200/70 bg-[#F3F4F6] cursor-pointer"
                aria-label="Đóng"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreate} className="space-y-3">
              <input
                type="text"
                required
                placeholder="Tiêu đề"
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                className="w-full neo-input rounded-xl px-3 py-2 text-sm font-medium"
              />
              <div className="grid grid-cols-2 gap-3">
                <input
                  type="number"
                  min="1"
                  required
                  placeholder="Số tiền mỗi kỳ"
                  value={form.amount}
                  onChange={(e) => setForm({ ...form, amount: e.target.value })}
                  className="w-full neo-input rounded-xl px-3 py-2 text-sm font-medium"
                />
                <input
                  type="date"
                  required
                  value={form.target_date}
                  onChange={(e) => setForm({ ...form, target_date: e.target.value })}
                  className="w-full neo-input rounded-xl px-3 py-2 text-sm font-medium"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <input
                  type="number"
                  min="1"
                  max="60"
                  placeholder="Số kỳ trả góp"
                  value={form.installment_count}
                  onChange={(e) => setForm({ ...form, installment_count: e.target.value })}
                  className="w-full neo-input rounded-xl px-3 py-2 text-sm font-medium"
                />
                <input
                  type="number"
                  min="0"
                  placeholder="Phí mỗi kỳ"
                  value={form.fee}
                  onChange={(e) => setForm({ ...form, fee: e.target.value })}
                  className="w-full neo-input rounded-xl px-3 py-2 text-sm font-medium"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <NeoSelect
                  value={form.planned_type}
                  onChange={(val) =>
                    setForm({
                      ...form,
                      planned_type: val as PlannedExpenseDoc['planned_type'],
                    })
                  }
                  options={[
                    { value: 'expense', label: 'Chi tiêu', color: '#FB7185' },
                    { value: 'credit_payment', label: 'Thanh toán thẻ', color: '#F59E0B' },
                    { value: 'transfer', label: 'Chuyển khoản', color: '#38BDF8' },
                    { value: 'income', label: 'Thu nhập', color: '#22C55E' },
                  ]}
                />
                <NeoSelect
                  value={form.wallet_id}
                  onChange={(val) => setForm({ ...form, wallet_id: val })}
                  placeholder="Chọn ví"
                  options={[
                    { value: '', label: 'Chọn ví' },
                    ...wallets.map((w) => ({ value: w.id, label: w.name, color: w.color })),
                  ]}
                />
              </div>
              <input
                type="text"
                placeholder="Ghi chú"
                value={form.note}
                onChange={(e) => setForm({ ...form, note: e.target.value })}
                className="w-full neo-input rounded-xl px-3 py-2 text-sm font-medium"
              />
              {error && (
                <div className="p-2.5 rounded-xl bg-[#FFE4E6] border border-slate-200/70 text-xs font-bold text-[#B91C1C]">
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
                  className="neo-btn bg-[#22C55E] px-4 py-2 rounded-xl text-sm font-black cursor-pointer"
                >
                  Lưu kế hoạch
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {showImportModal && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="w-full max-w-md neo-card rounded-2xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-xl font-black">Import sao kê AI</h2>
              <button
                type="button"
                onClick={() => setShowImportModal(false)}
                className="p-1.5 rounded-lg border border-slate-200/70 bg-[#F3F4F6] cursor-pointer"
                aria-label="Đóng"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-black mb-1">Thẻ tín dụng / Ví trả sau</label>
                <NeoSelect
                  value={importWalletId}
                  onChange={setImportWalletId}
                  placeholder="Chọn thẻ tín dụng"
                  options={wallets.map((w) => ({ value: w.id, label: w.name, color: w.color }))}
                />
              </div>
              <div>
                <label className="block text-xs font-black mb-1">Nguồn tiền trả nợ dự kiến</label>
                <NeoSelect
                  value={importRepayId}
                  onChange={setImportRepayId}
                  placeholder="Chọn sau khi tất toán"
                  options={[
                    { value: '', label: 'Chọn sau khi tất toán' },
                    ...wallets
                      .filter((w) => w.type !== 'credit')
                      .map((w) => ({ value: w.id, label: w.name, color: w.color })),
                  ]}
                />
              </div>
              {error && (
                <div className="p-2.5 rounded-xl bg-[#FFE4E6] border border-slate-200/70 text-xs font-bold text-[#B91C1C]">
                  {error}
                </div>
              )}
              {importMessage && (
                <div className="p-2.5 rounded-xl bg-[#DCFCE7] border border-slate-200/70 text-xs font-bold text-[#15803D]">
                  {importMessage}
                </div>
              )}
              <label className="w-full neo-btn bg-[#FACC15] py-3 rounded-xl text-sm font-black flex items-center justify-center gap-2 cursor-pointer">
                {importingStatement ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <ScanLine className="w-4 h-4" />
                )}
                {importingStatement ? 'Đang phân tích sao kê...' : 'Chọn ảnh sao kê'}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handleImportStatement}
                  disabled={importingStatement}
                  className="hidden"
                />
              </label>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
