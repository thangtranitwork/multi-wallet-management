'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowUpDown,
  Banknote,
  Building2,
  Check,
  Copy,
  CreditCard,
  Eye,
  EyeOff,
  Loader2,
  MoreVertical,
  Pencil,
  Plus,
  QrCode,
  ReceiptText,
  Smartphone,
  Trash2,
  TrendingUp,
  X,
} from 'lucide-react';
import { NeoFolderCard } from '@/components/NeoFolderCard';
import { NeoSelect } from '@/components/NeoSelect';
import { formatVND, WALLET_COLORS, WALLET_TYPES } from '@/lib/constants';
import { buildVietQrUrl } from '@/lib/vietqr';
import type { WalletDoc, WalletType } from '@/lib/types';

interface WalletFormState {
  id: string | null;
  name: string;
  type: WalletType;
  balance: string;
  credit_limit: string;
  color: string;
  is_excluded: boolean;
  statement_day: string;
  due_day: string;
  bank_bin: string;
  bank_account: string;
  note: string;
}

const EMPTY_FORM: WalletFormState = {
  id: null,
  name: '',
  type: 'bank',
  balance: '0',
  credit_limit: '0',
  color: WALLET_COLORS[0],
  is_excluded: false,
  statement_day: '',
  due_day: '',
  bank_bin: '',
  bank_account: '',
  note: '',
};

const TAB_META: Record<WalletType, { label: string; color: string }> = {
  cash: { label: 'TIỀN MẶT', color: '#22C55E' },
  bank: { label: 'NGÂN HÀNG', color: '#38BDF8' },
  e_wallet: { label: 'VÍ ĐIỆN TỬ', color: '#FB7185' },
  credit: { label: 'THẺ TÍN DỤNG', color: '#FACC15' },
  savings: { label: 'TIẾT KIỆM', color: '#A855F7' },
};

const QUICK_BANKS = [
  { value: '', label: 'Tự nhập mã BIN' },
  { value: '970436', label: 'Vietcombank' },
  { value: '970407', label: 'Techcombank' },
  { value: '970422', label: 'MB Bank' },
  { value: '970415', label: 'VietinBank' },
  { value: '970418', label: 'BIDV' },
  { value: '970416', label: 'ACB' },
  { value: '970423', label: 'TPBank' },
  { value: '970432', label: 'VPBank' },
  { value: '971025', label: 'MoMo' },
];

function WalletTypeIcon({ type }: { type: WalletType }) {
  switch (type) {
    case 'cash':
      return <Banknote className="w-5 h-5" strokeWidth={2.5} />;
    case 'bank':
      return <Building2 className="w-5 h-5" strokeWidth={2.5} />;
    case 'e_wallet':
      return <Smartphone className="w-5 h-5" strokeWidth={2.5} />;
    case 'credit':
      return <CreditCard className="w-5 h-5" strokeWidth={2.5} />;
    case 'savings':
      return <TrendingUp className="w-5 h-5" strokeWidth={2.5} />;
  }
}

export function WalletsClient() {
  const [wallets, setWallets] = useState<WalletDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hideBalance, setHideBalance] = useState(false);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);

  const [showModal, setShowModal] = useState(false);
  const [form, setForm] = useState<WalletFormState>(EMPTY_FORM);

  const [adjustWallet, setAdjustWallet] = useState<WalletDoc | null>(null);
  const [adjustBalance, setAdjustBalance] = useState('');
  const [adjustNote, setAdjustNote] = useState('');

  const [qrWallet, setQrWallet] = useState<WalletDoc | null>(null);
  const [qrAmount, setQrAmount] = useState('');
  const [copiedAccount, setCopiedAccount] = useState(false);

  const loadWallets = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/wallets');
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Không thể tải danh sách nguồn tiền.');
        return;
      }
      setWallets(data.wallets || []);
    } catch {
      setError('Không thể kết nối máy chủ.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadWallets();
  }, [loadWallets]);

  function openCreate() {
    setForm(EMPTY_FORM);
    setError(null);
    setShowModal(true);
  }

  function openEdit(wallet: WalletDoc) {
    setOpenMenuId(null);
    setForm({
      id: wallet.id,
      name: wallet.name,
      type: wallet.type,
      balance: String(wallet.balance),
      credit_limit: String(wallet.credit_limit || 0),
      color: wallet.color,
      is_excluded: Boolean(wallet.is_excluded),
      statement_day: wallet.statement_day ? String(wallet.statement_day) : '',
      due_day: wallet.due_day ? String(wallet.due_day) : '',
      bank_bin: wallet.bank_bin || '',
      bank_account: wallet.bank_account || '',
      note: wallet.note || '',
    });
    setError(null);
    setShowModal(true);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    const balance = Number(form.balance);
    const creditLimit = Number(form.credit_limit || 0);
    if (!Number.isFinite(balance) || !Number.isFinite(creditLimit)) {
      setError('Số tiền không hợp lệ.');
      return;
    }

    const payload = {
      name: form.name.trim(),
      type: form.type,
      balance,
      credit_limit: form.type === 'credit' ? creditLimit : 0,
      color: form.color,
      is_excluded: form.is_excluded ? 1 : 0,
      statement_day: form.type === 'credit' && form.statement_day ? Number(form.statement_day) : null,
      due_day: form.type === 'credit' && form.due_day ? Number(form.due_day) : null,
      bank_bin: form.bank_bin.trim() || null,
      bank_account: form.bank_account.trim() || null,
      note: form.note.trim() || null,
    };

    setSaving(true);
    try {
      const url = form.id ? `/api/wallets/${form.id}` : '/api/wallets';
      const method = form.id ? 'PATCH' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Không thể lưu nguồn tiền.');
        return;
      }
      setShowModal(false);
      await loadWallets();
    } catch {
      setError('Không thể kết nối máy chủ.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(wallet: WalletDoc) {
    setOpenMenuId(null);
    if (!window.confirm(`Xoá nguồn tiền "${wallet.name}"?`)) return;
    setError(null);
    try {
      const res = await fetch(`/api/wallets/${wallet.id}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Không thể xoá nguồn tiền.');
        return;
      }
      await loadWallets();
    } catch {
      setError('Không thể kết nối máy chủ.');
    }
  }

  async function handleAdjustSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!adjustWallet) return;
    const nextBalance = Number(adjustBalance);
    if (!Number.isFinite(nextBalance)) {
      setError('Số dư mới không hợp lệ.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/wallets/${adjustWallet.id}/adjust`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          new_balance: nextBalance,
          note: adjustNote.trim() || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Không thể cập nhật số dư thực tế.');
        return;
      }
      setAdjustWallet(null);
      await loadWallets();
    } catch {
      setError('Không thể kết nối máy chủ.');
    } finally {
      setSaving(false);
    }
  }

  const includedWallets = useMemo(() => wallets.filter((w) => !w.is_excluded), [wallets]);
  const includedTotal = useMemo(
    () => includedWallets.reduce((sum, w) => sum + w.balance, 0),
    [includedWallets]
  );
  const qrCapableWallets = useMemo(
    () => wallets.filter((w) => w.bank_bin && w.bank_account),
    [wallets]
  );

  const qrImageUrl =
    qrWallet?.bank_bin && qrWallet.bank_account
      ? buildVietQrUrl({
          bankBin: qrWallet.bank_bin,
          bankAccount: qrWallet.bank_account,
          amount: Number(qrAmount || 0),
        })
      : null;

  const mask = (val: number) => (hideBalance ? '•••••••• ₫' : formatVND(val));

  return (
    <div className="space-y-5 max-w-3xl mx-auto">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-2xl sm:text-3xl font-black tracking-tight">Nguồn Tiền</h1>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setHideBalance((v) => !v)}
            className="w-10 h-10 rounded-xl bg-white border border-slate-200/70 shadow-sm flex items-center justify-center cursor-pointer"
            aria-label={hideBalance ? 'Hiện số dư' : 'Ẩn số dư'}
          >
            {hideBalance ? <Eye className="w-5 h-5" /> : <EyeOff className="w-5 h-5" />}
          </button>
          <button
            type="button"
            onClick={openCreate}
            className="neo-btn bg-[#FACC15] px-3.5 py-2 rounded-xl text-sm font-black flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" strokeWidth={3} />
            Thêm ví
          </button>
        </div>
      </div>

      <NeoFolderCard tabLabel="TỔNG TÀI SẢN KHẢ DỤNG" tabColor="#22C55E">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-black uppercase text-gray-600">TỔNG TIỀN CÁC VÍ</p>
          <span className="px-2.5 py-0.5 rounded-lg bg-[#FACC15] border border-slate-200/70 text-xs font-black">
            {includedWallets.length} nguồn
          </span>
        </div>
        <p className="text-3xl font-black mt-2">{mask(includedTotal)}</p>
      </NeoFolderCard>

      {error && !showModal && !adjustWallet && (
        <div className="p-3 rounded-xl bg-[#FFE4E6] border border-slate-200/70 text-sm font-bold text-[#B91C1C]">
          {error}
        </div>
      )}

      {loading ? (
        <div className="neo-card rounded-2xl p-8 flex items-center justify-center gap-2 font-bold">
          <Loader2 className="w-5 h-5 animate-spin" />
          Đang tải...
        </div>
      ) : wallets.length === 0 ? (
        <div className="neo-card rounded-2xl p-8 text-center">
          <p className="font-bold text-gray-600 mb-3">Chưa có nguồn tiền nào.</p>
          <button
            type="button"
            onClick={openCreate}
            className="neo-btn bg-[#FACC15] px-4 py-2 rounded-xl text-sm font-black cursor-pointer"
          >
            Tạo ví đầu tiên
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {wallets.map((w) => {
            const tab = TAB_META[w.type];
            const hasQr = Boolean(w.bank_bin && w.bank_account);
            return (
              <NeoFolderCard key={w.id} tabLabel={tab.label} tabColor={tab.color}>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className="w-11 h-11 rounded-xl border border-slate-200/70 flex items-center justify-center shrink-0"
                      style={{ backgroundColor: w.color }}
                    >
                      <WalletTypeIcon type={w.type} />
                    </div>
                    <div className="min-w-0">
                      <p className="font-black text-lg truncate">{w.name}</p>
                      <p className="text-xs font-semibold text-gray-500">
                        Đơn vị: {w.currency || 'VND'}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 relative shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setQrWallet(w);
                        setQrAmount('');
                        setCopiedAccount(false);
                      }}
                      className={`w-9 h-9 rounded-xl border border-slate-200/70 flex items-center justify-center cursor-pointer ${
                        hasQr ? 'bg-[#FEF9C3]' : 'bg-white'
                      }`}
                      aria-label="Mã QR"
                    >
                      <QrCode className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setOpenMenuId((cur) => (cur === w.id ? null : w.id))}
                      className="w-9 h-9 rounded-xl border border-slate-200/70 bg-white flex items-center justify-center cursor-pointer"
                      aria-label="Tuỳ chọn"
                    >
                      <MoreVertical className="w-4 h-4" />
                    </button>
                    {openMenuId === w.id && (
                      <div className="absolute right-0 top-11 z-20 w-40 bg-white border border-slate-200/70 rounded-xl shadow-[0_6px_16px_-4px_rgba(31,21,66,0.12)] p-1 space-y-1">
                        <button
                          type="button"
                          onClick={() => openEdit(w)}
                          className="w-full px-2.5 py-1.5 rounded-lg text-left text-xs font-bold hover:bg-[#FEF9C3] flex items-center gap-2 cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          Chỉnh sửa
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(w)}
                          className="w-full px-2.5 py-1.5 rounded-lg text-left text-xs font-bold text-[#B91C1C] hover:bg-[#FFE4E6] flex items-center gap-2 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Xoá nguồn tiền
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                <div className="my-3 pt-3 border-t border-slate-100">
                  <p className="text-[11px] font-black uppercase text-gray-500">SỐ DƯ</p>
                  <p className="text-2xl font-black mt-0.5">{mask(w.balance)}</p>
                  {w.type === 'credit' && w.credit_limit > 0 && (
                    <p className="text-xs font-semibold text-gray-600 mt-0.5">
                      Hạn mức: {mask(w.credit_limit)}
                    </p>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setAdjustWallet(w);
                      setAdjustBalance(String(w.balance));
                      setAdjustNote('');
                      setError(null);
                    }}
                    className="py-2 px-3 rounded-xl border border-slate-200/70 bg-[#F5F7FB] hover:bg-[#FEF9C3] text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <ArrowUpDown className="w-3.5 h-3.5" />
                    Cân đối số dư
                  </button>
                  <Link
                    href={`/transactions?wallet_id=${encodeURIComponent(w.id)}`}
                    className="py-2 px-3 rounded-xl border border-slate-200/70 bg-[#F5F7FB] hover:bg-[#E0F2FE] text-xs font-black flex items-center justify-center gap-1.5"
                  >
                    <ReceiptText className="w-3.5 h-3.5" />
                    Lịch sử
                  </Link>
                </div>
              </NeoFolderCard>
            );
          })}
        </div>
      )}

      {/* Modal Chỉnh sửa / Thêm nguồn tiền */}
      {showModal && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="w-full max-w-lg neo-card rounded-2xl p-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-xl font-black">
                {form.id ? 'Chỉnh sửa nguồn tiền' : 'Thêm nguồn tiền'}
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
              <div>
                <label className="block text-sm font-bold mb-1">Tên nguồn tiền</label>
                <input
                  type="text"
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="Ví MoMo, MB, Techcombank..."
                  className="w-full neo-input rounded-xl px-3 py-2 text-sm font-bold"
                />
              </div>

              <div>
                <label className="block text-sm font-bold mb-2">Loại nguồn tiền</label>
                <div className="grid grid-cols-2 gap-2">
                  {WALLET_TYPES.map((t) => {
                    const active = form.type === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setForm({ ...form, type: t.id })}
                        className={`px-3 py-2 rounded-xl border border-slate-200/70 text-xs font-black flex items-center gap-2 cursor-pointer ${
                          active ? 'bg-[#FACC15] shadow-sm' : 'bg-white'
                        }`}
                      >
                        <WalletTypeIcon type={t.id} />
                        <span className="truncate">{t.name}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-sm font-bold mb-1">Số dư hiện tại</label>
                <input
                  type="number"
                  step="1"
                  required
                  value={form.balance}
                  onChange={(e) => setForm({ ...form, balance: e.target.value })}
                  className="w-full neo-input rounded-xl px-3 py-2 text-sm font-bold"
                />
              </div>

              {form.type === 'credit' && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-sm font-bold mb-1">Hạn mức</label>
                    <input
                      type="number"
                      min="0"
                      value={form.credit_limit}
                      onChange={(e) => setForm({ ...form, credit_limit: e.target.value })}
                      className="w-full neo-input rounded-xl px-3 py-2 text-sm font-medium"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-bold mb-1">Ngày chốt</label>
                    <input
                      type="number"
                      min="1"
                      max="31"
                      value={form.statement_day}
                      onChange={(e) => setForm({ ...form, statement_day: e.target.value })}
                      className="w-full neo-input rounded-xl px-3 py-2 text-sm font-medium"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-bold mb-1">Ngày đến hạn</label>
                    <input
                      type="number"
                      min="1"
                      max="31"
                      value={form.due_day}
                      onChange={(e) => setForm({ ...form, due_day: e.target.value })}
                      className="w-full neo-input rounded-xl px-3 py-2 text-sm font-medium"
                    />
                  </div>
                </div>
              )}

              <div className="space-y-3 p-3.5 rounded-xl bg-[#F5F7FB] border border-slate-200/70">
                <p className="text-xs font-black uppercase">Thông tin VietQR NAPAS 24/7</p>
                <NeoSelect
                  value={QUICK_BANKS.some((b) => b.value === form.bank_bin) ? form.bank_bin : ''}
                  onChange={(bin) => {
                    if (bin) setForm({ ...form, bank_bin: bin });
                  }}
                  placeholder="Chọn nhanh ngân hàng / ví"
                  options={QUICK_BANKS}
                />
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold mb-1">Mã BIN</label>
                    <input
                      type="text"
                      value={form.bank_bin}
                      onChange={(e) => setForm({ ...form, bank_bin: e.target.value })}
                      placeholder="971025"
                      className="w-full neo-input rounded-xl px-3 py-2 text-sm font-medium"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold mb-1">Số tài khoản / SĐT ví</label>
                    <input
                      type="text"
                      value={form.bank_account}
                      onChange={(e) => setForm({ ...form, bank_account: e.target.value })}
                      className="w-full neo-input rounded-xl px-3 py-2 text-sm font-medium"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-sm font-bold mb-2">Màu sắc đại diện</label>
                <div className="flex flex-wrap gap-2">
                  {WALLET_COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setForm({ ...form, color: c })}
                      className={`w-7 h-7 rounded-full border border-slate-200/70 cursor-pointer ${
                        form.color === c ? 'ring-2 ring-offset-2 ring-[#351C6A]' : ''
                      }`}
                      style={{ backgroundColor: c }}
                      aria-label={c}
                    />
                  ))}
                </div>
              </div>

              <label className="flex items-center gap-2 text-sm font-bold cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.is_excluded}
                  onChange={(e) => setForm({ ...form, is_excluded: e.target.checked })}
                  className="w-4 h-4 accent-[#351C6A]"
                />
                Loại trừ khỏi tổng tài sản
              </label>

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
                  {form.id ? 'Lưu thay đổi' : 'Tạo ví'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Cân đối số dư */}
      {adjustWallet && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="w-full max-w-md neo-card rounded-2xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-xl font-black">Cân đối: {adjustWallet.name}</h2>
              <button
                type="button"
                onClick={() => setAdjustWallet(null)}
                className="p-1.5 rounded-lg border border-slate-200/70 bg-[#F3F4F6] cursor-pointer"
                aria-label="Đóng"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="neo-card-sm rounded-xl p-3.5 bg-[#F5F7FB]">
              <p className="text-xs font-bold text-gray-600">Số dư hiện tại trên sổ sách:</p>
              <p className="text-2xl font-black mt-0.5">{formatVND(adjustWallet.balance)}</p>
            </div>

            <form onSubmit={handleAdjustSubmit} className="space-y-3">
              <div>
                <label className="block text-sm font-bold mb-1">Số dư thực tế mới</label>
                <input
                  type="number"
                  required
                  value={adjustBalance}
                  onChange={(e) => setAdjustBalance(e.target.value)}
                  className="w-full neo-input rounded-xl px-3 py-2.5 text-lg font-black"
                />
              </div>
              <div>
                <label className="block text-sm font-bold mb-1">Lý do điều chỉnh</label>
                <input
                  type="text"
                  placeholder="Kiểm đếm tiền mặt, cân đối ví..."
                  value={adjustNote}
                  onChange={(e) => setAdjustNote(e.target.value)}
                  className="w-full neo-input rounded-xl px-3 py-2 text-sm font-medium"
                />
              </div>
              {error && (
                <div className="p-2.5 rounded-xl bg-[#FFE4E6] border border-slate-200/70 text-xs font-bold text-[#B91C1C]">
                  {error}
                </div>
              )}
              <button
                type="submit"
                disabled={saving}
                className="w-full neo-btn bg-[#FACC15] py-3 rounded-xl text-sm font-black flex items-center justify-center gap-2 cursor-pointer"
              >
                {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" strokeWidth={3} />}
                Cập nhật số dư thực tế
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Modal MÃ QR */}
      {qrWallet && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="w-full max-w-md neo-card rounded-2xl p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-lg font-black uppercase">MÃ QR: {qrWallet.name}</h2>
                <p className="text-xs font-medium text-gray-500">
                  Quét mã để nhận tiền hoặc thanh toán
                </p>
              </div>
              <button
                type="button"
                onClick={() => setQrWallet(null)}
                className="p-1.5 rounded-lg border border-slate-200/70 bg-[#F3F4F6] cursor-pointer"
                aria-label="Đóng"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {qrCapableWallets.length > 0 && (
              <div>
                <p className="text-[11px] font-black uppercase text-gray-600 mb-1.5">
                  VÍ NHẬN THANH TOÁN
                </p>
                <div className="flex flex-wrap gap-2">
                  {qrCapableWallets.map((w) => (
                    <button
                      key={w.id}
                      type="button"
                      onClick={() => {
                        setQrWallet(w);
                        setCopiedAccount(false);
                      }}
                      className={`px-3 py-1 rounded-xl border border-slate-200/70 text-xs font-black cursor-pointer ${
                        w.id === qrWallet.id ? 'bg-[#FACC15] shadow-sm' : 'bg-white'
                      }`}
                    >
                      {w.name}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="neo-card-sm rounded-2xl p-4 bg-white flex flex-col items-center">
              {qrImageUrl ? (
                <img
                  src={qrImageUrl}
                  alt={`QR ${qrWallet.name}`}
                  className="w-full max-w-[260px] rounded-xl"
                />
              ) : (
                <p className="text-sm font-medium text-gray-600 py-8 text-center">
                  Nguồn tiền này chưa cấu hình mã BIN và số tài khoản để tạo VietQR.
                </p>
              )}
            </div>

            {qrWallet.bank_account && (
              <div className="neo-card-sm rounded-xl p-3 flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-gray-600">Số TK / SĐT ví:</span>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(qrWallet.bank_account || '');
                    setCopiedAccount(true);
                  }}
                  className="px-2.5 py-1 rounded-lg bg-[#DCFCE7] border border-slate-200/70 text-xs font-black flex items-center gap-1.5 cursor-pointer"
                >
                  {qrWallet.bank_account}
                  {copiedAccount ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                </button>
              </div>
            )}

            <div>
              <label className="block text-xs font-black uppercase mb-1">Số tiền</label>
              <input
                type="number"
                min="0"
                placeholder="0"
                value={qrAmount}
                onChange={(e) => setQrAmount(e.target.value)}
                className="w-full neo-input rounded-xl px-3 py-2 text-sm font-bold"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
