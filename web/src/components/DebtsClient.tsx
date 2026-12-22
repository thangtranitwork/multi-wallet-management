'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import dayjs from 'dayjs';
import {
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Plus,
  Printer,
  Search,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { NeoFolderCard } from '@/components/NeoFolderCard';
import { NeoSelect } from '@/components/NeoSelect';
import { formatVND } from '@/lib/constants';
import { buildVietQrUrl } from '@/lib/vietqr';
import type { ContactDoc, DebtDoc, DebtType, WalletDoc } from '@/lib/types';

export function DebtsClient() {
  const [tab, setTab] = useState<'lend' | 'borrow' | 'contacts'>('lend');
  const [debts, setDebts] = useState<DebtDoc[]>([]);
  const [contacts, setContacts] = useState<ContactDoc[]>([]);
  const [wallets, setWallets] = useState<WalletDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hideBalance, setHideBalance] = useState(false);

  const [searchName, setSearchName] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');

  const [showDebtModal, setShowDebtModal] = useState(false);
  const [debtForm, setDebtForm] = useState({
    type: 'lend' as DebtType,
    person_name: '',
    person_phone: '',
    initial_amount: '',
    wallet_id: '',
    due_days: 7,
    due_date: dayjs().add(7, 'day').format('YYYY-MM-DD'),
    note: '',
  });

  const [payDebt, setPayDebt] = useState<DebtDoc | null>(null);
  const [payForm, setPayForm] = useState({ amount: '', wallet_id: '', note: '' });
  const [qrDebt, setQrDebt] = useState<DebtDoc | null>(null);
  const [contactForm, setContactForm] = useState({ name: '', phone: '', note: '' });

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [dRes, cRes, wRes] = await Promise.all([
        fetch('/api/debts'),
        fetch('/api/contacts'),
        fetch('/api/wallets'),
      ]);
      const [dData, cData, wData] = await Promise.all([dRes.json(), cRes.json(), wRes.json()]);
      setDebts(dData.debts || []);
      setContacts(cData.contacts || []);
      setWallets(wData.wallets || []);
    } catch {
      setError('Không thể tải dữ liệu sổ nợ.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const lendActiveCount = useMemo(
    () => debts.filter((d) => d.type === 'lend' && d.status !== 'settled').length,
    [debts]
  );
  const borrowActiveCount = useMemo(
    () => debts.filter((d) => d.type === 'borrow' && d.status !== 'settled').length,
    [debts]
  );

  const totalLend = useMemo(
    () =>
      debts
        .filter((d) => d.type === 'lend' && d.status !== 'settled')
        .reduce((s, d) => s + d.remaining_amount, 0),
    [debts]
  );
  const totalBorrow = useMemo(
    () =>
      debts
        .filter((d) => d.type === 'borrow' && d.status !== 'settled')
        .reduce((s, d) => s + d.remaining_amount, 0),
    [debts]
  );

  const visibleDebts = useMemo(() => {
    const q = searchName.trim().toLowerCase();
    return debts.filter((d) => {
      if (d.type !== (tab === 'borrow' ? 'borrow' : 'lend')) return false;
      if (statusFilter === 'active' && d.status === 'settled') return false;
      if (statusFilter === 'settled' && d.status !== 'settled') return false;
      if (q && !d.person_name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [debts, tab, statusFilter, searchName]);

  const defaultBankWallet = useMemo(
    () => wallets.find((w) => w.bank_bin && w.bank_account) || null,
    [wallets]
  );

  async function handleCreateDebt(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const amount = Number(debtForm.initial_amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      setError('Số tiền phải lớn hơn 0.');
      return;
    }

    setSaving(true);
    try {
      const res = await fetch('/api/debts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: debtForm.type,
          person_name: debtForm.person_name.trim(),
          person_phone: debtForm.person_phone.trim() || null,
          initial_amount: amount,
          wallet_id: debtForm.wallet_id || null,
          due_date: debtForm.due_date || null,
          note: debtForm.note.trim() || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Không thể tạo khoản nợ.');
        return;
      }
      setShowDebtModal(false);
      await loadData();
    } catch {
      setError('Không thể kết nối máy chủ.');
    } finally {
      setSaving(false);
    }
  }

  async function handlePayDebt(e: React.FormEvent) {
    e.preventDefault();
    if (!payDebt) return;
    setError(null);
    const amount = Number(payForm.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      setError('Số tiền thanh toán phải lớn hơn 0.');
      return;
    }

    setSaving(true);
    try {
      const res = await fetch(`/api/debts/${payDebt.id}/payments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amount,
          wallet_id: payForm.wallet_id || null,
          note: payForm.note.trim() || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Không thể ghi nhận thanh toán.');
        return;
      }
      setPayDebt(null);
      await loadData();
    } catch {
      setError('Không thể kết nối máy chủ.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteDebt(debt: DebtDoc) {
    if (!window.confirm(`Xoá khoản nợ với "${debt.person_name}"?`)) return;
    const res = await fetch(`/api/debts/${debt.id}`, { method: 'DELETE' });
    if (res.ok) await loadData();
  }

  async function handleAddContact(e: React.FormEvent) {
    e.preventDefault();
    if (!contactForm.name.trim()) return;
    setSaving(true);
    try {
      const res = await fetch('/api/contacts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: contactForm.name.trim(),
          phone: contactForm.phone.trim() || null,
          note: contactForm.note.trim() || null,
        }),
      });
      if (res.ok) {
        setContactForm({ name: '', phone: '', note: '' });
        await loadData();
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteContact(id: string) {
    if (!window.confirm('Xoá liên hệ này?')) return;
    const res = await fetch(`/api/contacts/${id}`, { method: 'DELETE' });
    if (res.ok) await loadData();
  }

  const qrUrl =
    qrDebt && defaultBankWallet?.bank_bin && defaultBankWallet.bank_account
      ? buildVietQrUrl({
          bankBin: defaultBankWallet.bank_bin,
          bankAccount: defaultBankWallet.bank_account,
          amount: qrDebt.remaining_amount,
          addInfo: qrDebt.note || `Thanh toan ${qrDebt.person_name}`,
        })
      : null;

  const mask = (val: number) => (hideBalance ? '•••••• ₫' : formatVND(val));

  return (
    <div className="space-y-5 max-w-3xl mx-auto">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-2xl sm:text-3xl font-black tracking-tight">Sổ Nợ</h1>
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
            onClick={() => {
              setDebtForm({
                type: tab === 'borrow' ? 'borrow' : 'lend',
                person_name: '',
                person_phone: '',
                initial_amount: '',
                wallet_id: wallets[0]?.id || '',
                due_days: 7,
                due_date: dayjs().add(7, 'day').format('YYYY-MM-DD'),
                note: '',
              });
              setError(null);
              setShowDebtModal(true);
            }}
            className="neo-btn bg-[#FACC15] px-3.5 py-2 rounded-xl text-sm font-black flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" strokeWidth={3} />
            Thêm nợ
          </button>
        </div>
      </div>

      {/* 2 Folder cards PHẢI THU / PHẢI TRẢ */}
      <div className="grid grid-cols-2 gap-3">
        <NeoFolderCard tabLabel="PHẢI THU" tabColor="#22C55E" className="!p-3.5">
          <div className="flex items-center gap-2 text-xs font-bold text-gray-600">
            <span className="w-6 h-6 rounded-lg bg-[#DCFCE7] border border-slate-200/70 flex items-center justify-center">
              <ArrowUpRight className="w-3.5 h-3.5 text-[#15803D]" />
            </span>
            Người khác nợ
          </div>
          <p className="text-lg sm:text-xl font-black text-[#15803D] mt-2">{mask(totalLend)}</p>
        </NeoFolderCard>

        <NeoFolderCard tabLabel="PHẢI TRẢ" tabColor="#FB7185" className="!p-3.5">
          <div className="flex items-center gap-2 text-xs font-bold text-gray-600">
            <span className="w-6 h-6 rounded-lg bg-[#FFE4E6] border border-slate-200/70 flex items-center justify-center">
              <ArrowDownLeft className="w-3.5 h-3.5 text-[#B91C1C]" />
            </span>
            Nợ người khác
          </div>
          <p className="text-lg sm:text-xl font-black text-[#B91C1C] mt-2">{mask(totalBorrow)}</p>
        </NeoFolderCard>
      </div>

      {/* Tabs Cho vay / Đi vay / Danh bạ */}
      <div className="grid grid-cols-3 gap-2">
        <button
          type="button"
          onClick={() => setTab('lend')}
          className={`py-2.5 px-2 rounded-2xl border border-slate-200/70 text-xs sm:text-sm font-black cursor-pointer ${
            tab === 'lend'
              ? 'bg-[#DCFCE7] shadow-[0_6px_16px_-4px_rgba(31,21,66,0.12)]'
              : 'bg-white hover:bg-[#F5F7FB]'
          }`}
        >
          Cho vay ({lendActiveCount})
        </button>
        <button
          type="button"
          onClick={() => setTab('borrow')}
          className={`py-2.5 px-2 rounded-2xl border border-slate-200/70 text-xs sm:text-sm font-black cursor-pointer ${
            tab === 'borrow'
              ? 'bg-[#FFE4E6] shadow-[0_6px_16px_-4px_rgba(31,21,66,0.12)]'
              : 'bg-white hover:bg-[#F5F7FB]'
          }`}
        >
          Đi vay ({borrowActiveCount})
        </button>
        <button
          type="button"
          onClick={() => setTab('contacts')}
          className={`py-2.5 px-2 rounded-2xl border border-slate-200/70 text-xs sm:text-sm font-black flex items-center justify-center gap-1 cursor-pointer ${
            tab === 'contacts'
              ? 'bg-[#FACC15] shadow-[0_6px_16px_-4px_rgba(31,21,66,0.12)]'
              : 'bg-white hover:bg-[#F5F7FB]'
          }`}
        >
          <Users className="w-3.5 h-3.5" />
          Danh bạ
        </button>
      </div>

      {tab !== 'contacts' && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <div className="relative sm:col-span-2">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" />
            <input
              type="text"
              value={searchName}
              onChange={(e) => setSearchName(e.target.value)}
              placeholder="Tìm theo tên người..."
              className="w-full neo-input rounded-xl pl-9 pr-3 py-2 text-sm font-medium"
            />
          </div>
          <NeoSelect
            value={statusFilter}
            onChange={setStatusFilter}
            options={[
              { value: 'all', label: 'Tất cả' },
              { value: 'active', label: 'Đang nợ', color: '#FACC15' },
              { value: 'settled', label: 'Đã tất toán', color: '#22C55E' },
            ]}
          />
        </div>
      )}

      {error && !showDebtModal && !payDebt && (
        <div className="p-3 rounded-xl bg-[#FFE4E6] border border-slate-200/70 text-sm font-bold text-[#B91C1C]">
          {error}
        </div>
      )}

      {loading ? (
        <div className="neo-card rounded-2xl p-8 flex items-center justify-center gap-2 font-bold">
          <Loader2 className="w-5 h-5 animate-spin" />
          Đang tải...
        </div>
      ) : tab === 'contacts' ? (
        <div className="space-y-4">
          <form
            onSubmit={handleAddContact}
            className="neo-card rounded-2xl p-4 grid grid-cols-1 md:grid-cols-4 gap-3"
          >
            <input
              type="text"
              required
              placeholder="Tên liên hệ"
              value={contactForm.name}
              onChange={(e) => setContactForm({ ...contactForm, name: e.target.value })}
              className="neo-input rounded-xl px-3 py-2 text-sm font-medium"
            />
            <input
              type="text"
              placeholder="Số điện thoại"
              value={contactForm.phone}
              onChange={(e) => setContactForm({ ...contactForm, phone: e.target.value })}
              className="neo-input rounded-xl px-3 py-2 text-sm font-medium"
            />
            <input
              type="text"
              placeholder="Ghi chú"
              value={contactForm.note}
              onChange={(e) => setContactForm({ ...contactForm, note: e.target.value })}
              className="neo-input rounded-xl px-3 py-2 text-sm font-medium"
            />
            <button
              type="submit"
              disabled={saving}
              className="neo-btn bg-[#22C55E] rounded-xl px-4 py-2 text-sm font-black cursor-pointer"
            >
              Thêm liên hệ
            </button>
          </form>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {contacts.map((c) => (
              <div
                key={c.id}
                className="neo-card-sm rounded-xl p-4 flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <p className="font-black text-sm truncate">{c.name}</p>
                  {c.phone && <p className="text-xs font-medium text-gray-500">{c.phone}</p>}
                  {c.note && <p className="text-xs font-medium text-gray-500 truncate">{c.note}</p>}
                </div>
                <button
                  type="button"
                  onClick={() => handleDeleteContact(c.id)}
                  className="p-1.5 rounded-lg border border-slate-200/70 bg-[#FFE4E6] cursor-pointer"
                  aria-label="Xoá liên hệ"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>
      ) : visibleDebts.length === 0 ? (
        <div className="neo-card rounded-2xl p-8 text-center font-bold text-gray-600">
          Chưa có khoản nợ nào.
        </div>
      ) : (
        <div className="space-y-4">
          {visibleDebts.map((debt) => {
            const paidAmount = Math.max(0, debt.initial_amount - debt.remaining_amount);
            const paidPercent =
              debt.initial_amount > 0
                ? Math.round((paidAmount / debt.initial_amount) * 100)
                : 0;
            const isOverdue =
              debt.status !== 'settled' &&
              debt.due_date &&
              new Date(debt.due_date).getTime() < Date.now();
            const initialLetter = debt.person_name.trim().charAt(0).toUpperCase() || '?';

            return (
              <NeoFolderCard
                key={debt.id}
                tabLabel={debt.type === 'lend' ? 'CHO VAY' : 'ĐI VAY'}
                tabColor={debt.type === 'lend' ? '#22C55E' : '#FB7185'}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`w-10 h-10 rounded-xl border border-slate-200/70 flex items-center justify-center font-black text-base shrink-0 ${
                        debt.type === 'lend' ? 'bg-[#22C55E]' : 'bg-[#FB7185]'
                      }`}
                    >
                      {initialLetter}
                    </div>
                    <div className="min-w-0">
                      <p className="font-black text-base truncate">{debt.person_name}</p>
                      <p className="text-xs font-medium text-gray-500">
                        Ngày tạo: {dayjs(debt.created_at).format('DD/MM/YYYY')}
                      </p>
                    </div>
                  </div>
                  <span
                    className={`px-2.5 py-0.5 rounded-lg border border-slate-200/70 text-[11px] font-black shrink-0 ${
                      debt.status === 'settled'
                        ? 'bg-[#DCFCE7]'
                        : isOverdue
                        ? 'bg-[#FB7185]'
                        : 'bg-[#FACC15]'
                    }`}
                  >
                    {debt.status === 'settled'
                      ? 'ĐÃ TẤT TOÁN'
                      : isOverdue
                      ? 'QUÁ HẠN'
                      : 'ĐANG NỢ'}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2 mt-3">
                  <div>
                    <p className="text-xs font-semibold text-gray-500">
                      {debt.type === 'lend' ? 'Còn lại cần thu' : 'Còn lại cần trả'}
                    </p>
                    <p
                      className={`text-lg font-black ${
                        debt.type === 'lend' ? 'text-[#15803D]' : 'text-[#B91C1C]'
                      }`}
                    >
                      {mask(debt.remaining_amount)}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-xs font-semibold text-gray-500">Tổng ban đầu</p>
                    <p className="text-sm font-black text-gray-700">{mask(debt.initial_amount)}</p>
                  </div>
                </div>

                <div className="my-2.5">
                  <div className="w-full h-2.5 rounded-full border border-slate-200/70 bg-[#F3F4F6] overflow-hidden">
                    <div
                      className="h-full bg-[#22C55E]"
                      style={{ width: `${paidPercent}%` }}
                    />
                  </div>
                  <p className="text-[11px] font-bold text-gray-600 mt-1">
                    Đã thanh toán {paidPercent}%
                  </p>
                </div>

                {debt.note && (
                  <div className="px-3 py-1.5 rounded-xl bg-[#F5F7FB] border border-slate-200 text-xs font-medium text-gray-700 mb-3 truncate">
                    {debt.note}
                  </div>
                )}

                <div className="flex items-center gap-2">
                  {debt.status !== 'settled' && (
                    <button
                      type="button"
                      onClick={() => {
                        setPayDebt(debt);
                        setPayForm({
                          amount: String(debt.remaining_amount),
                          wallet_id: debt.wallet_id || wallets[0]?.id || '',
                          note: '',
                        });
                        setError(null);
                      }}
                      className="flex-1 neo-btn bg-[#22C55E] py-2 px-3 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      {debt.type === 'lend' ? 'Thu nợ' : 'Trả nợ'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setQrDebt(debt)}
                    className="flex-1 neo-btn bg-white py-2 px-3 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Printer className="w-4 h-4" />
                    In bill
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteDebt(debt)}
                    className="w-9 h-9 rounded-xl border border-slate-200/70 bg-white hover:bg-[#FFE4E6] flex items-center justify-center cursor-pointer shrink-0"
                    aria-label="Xoá khoản nợ"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </NeoFolderCard>
            );
          })}
        </div>
      )}

      {/* Modal Tạo khoản nợ mới */}
      {showDebtModal && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="w-full max-w-md neo-card rounded-2xl p-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-xl font-black">Tạo khoản nợ mới</h2>
              <button
                type="button"
                onClick={() => setShowDebtModal(false)}
                className="p-1.5 rounded-lg border border-slate-200/70 bg-[#F3F4F6] cursor-pointer"
                aria-label="Đóng"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateDebt} className="space-y-3.5">
              <div className="grid grid-cols-2 gap-2 p-1 bg-[#F3F4F6] border border-slate-200/70 rounded-xl">
                <button
                  type="button"
                  onClick={() => setDebtForm({ ...debtForm, type: 'lend' })}
                  className={`py-2 text-xs font-black rounded-lg cursor-pointer ${
                    debtForm.type === 'lend' ? 'bg-[#DCFCE7] border border-slate-200/70' : ''
                  }`}
                >
                  Người khác nợ tôi
                </button>
                <button
                  type="button"
                  onClick={() => setDebtForm({ ...debtForm, type: 'borrow' })}
                  className={`py-2 text-xs font-black rounded-lg cursor-pointer ${
                    debtForm.type === 'borrow' ? 'bg-[#FFE4E6] border border-slate-200/70' : ''
                  }`}
                >
                  Tôi nợ người khác
                </button>
              </div>

              <div>
                <label className="block text-xs font-black mb-1">
                  {debtForm.type === 'lend' ? 'Tên người mượn tiền' : 'Tên người cho vay'}
                </label>
                <input
                  type="text"
                  required
                  list="debt-contacts"
                  placeholder="Anh Nam, Bạn Tuấn, Chị Mai..."
                  value={debtForm.person_name}
                  onChange={(e) => setDebtForm({ ...debtForm, person_name: e.target.value })}
                  className="w-full neo-input rounded-xl px-3 py-2 text-sm font-medium"
                />
                <datalist id="debt-contacts">
                  {contacts.map((c) => (
                    <option key={c.id} value={c.name} />
                  ))}
                </datalist>
              </div>

              <div>
                <label className="block text-xs font-black mb-1">Số tiền</label>
                <input
                  type="number"
                  min="1"
                  required
                  placeholder="0"
                  value={debtForm.initial_amount}
                  onChange={(e) => setDebtForm({ ...debtForm, initial_amount: e.target.value })}
                  className="w-full neo-input rounded-xl px-3 py-2 text-base font-black"
                />
              </div>

              <div>
                <label className="block text-xs font-black mb-1">Số điện thoại</label>
                <input
                  type="text"
                  placeholder="0987654321"
                  value={debtForm.person_phone}
                  onChange={(e) => setDebtForm({ ...debtForm, person_phone: e.target.value })}
                  className="w-full neo-input rounded-xl px-3 py-2 text-sm font-medium"
                />
              </div>

              <div>
                <label className="block text-xs font-black mb-1.5">Hạn thanh toán</label>
                <div className="flex flex-wrap gap-1.5 mb-2">
                  {[3, 7, 15, 30, 60].map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() =>
                        setDebtForm({
                          ...debtForm,
                          due_days: d,
                          due_date: dayjs().add(d, 'day').format('YYYY-MM-DD'),
                        })
                      }
                      className={`px-2.5 py-1 rounded-xl border border-slate-200/70 text-xs font-black cursor-pointer ${
                        debtForm.due_days === d ? 'bg-[#FACC15]' : 'bg-white'
                      }`}
                    >
                      {d} ngày
                    </button>
                  ))}
                </div>
                <input
                  type="date"
                  value={debtForm.due_date}
                  onChange={(e) =>
                    setDebtForm({ ...debtForm, due_days: 0, due_date: e.target.value })
                  }
                  className="w-full neo-input rounded-xl px-3 py-2 text-sm font-medium"
                />
              </div>

              <div>
                <label className="block text-xs font-black mb-1.5">
                  {debtForm.type === 'lend' ? 'Trích tiền cho vay từ ví' : 'Nhận tiền vào ví'}
                </label>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => setDebtForm({ ...debtForm, wallet_id: '' })}
                    className={`px-3 py-1.5 rounded-xl border border-slate-200/70 text-xs font-black cursor-pointer ${
                      debtForm.wallet_id === '' ? 'bg-black text-white' : 'bg-white'
                    }`}
                  >
                    Không trừ ví
                  </button>
                  {wallets.map((w) => (
                    <button
                      key={w.id}
                      type="button"
                      onClick={() => setDebtForm({ ...debtForm, wallet_id: w.id })}
                      className={`px-3 py-1.5 rounded-xl border border-slate-200/70 text-xs font-black cursor-pointer ${
                        debtForm.wallet_id === w.id ? 'bg-black text-white' : 'bg-white'
                      }`}
                    >
                      {w.name}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-black mb-1">Ghi chú</label>
                <input
                  type="text"
                  placeholder="Mượn mua laptop, ăn uống chung..."
                  value={debtForm.note}
                  onChange={(e) => setDebtForm({ ...debtForm, note: e.target.value })}
                  className="w-full neo-input rounded-xl px-3 py-2 text-sm font-medium"
                />
              </div>

              {error && (
                <div className="p-2.5 rounded-xl bg-[#FFE4E6] border border-slate-200/70 text-xs font-bold text-[#B91C1C]">
                  {error}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowDebtModal(false)}
                  className="neo-btn bg-white px-4 py-2 rounded-xl text-sm font-bold cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="neo-btn bg-[#22C55E] px-4 py-2 rounded-xl text-sm font-black cursor-pointer"
                >
                  Lưu khoản nợ
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {payDebt && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="w-full max-w-md neo-card rounded-2xl p-6">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-xl font-black">
                {payDebt.type === 'lend' ? 'Thu nợ' : 'Trả nợ'}
              </h2>
              <button
                type="button"
                onClick={() => setPayDebt(null)}
                className="p-1.5 rounded-lg border border-slate-200/70 bg-[#F3F4F6] cursor-pointer"
                aria-label="Đóng"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handlePayDebt} className="space-y-3">
              <p className="text-sm font-bold">
                {payDebt.person_name} — còn {formatVND(payDebt.remaining_amount)}
              </p>
              <input
                type="number"
                min="1"
                max={payDebt.remaining_amount}
                required
                value={payForm.amount}
                onChange={(e) => setPayForm({ ...payForm, amount: e.target.value })}
                className="w-full neo-input rounded-xl px-3 py-2 text-sm font-bold"
              />
              <NeoSelect
                value={payForm.wallet_id}
                onChange={(val) => setPayForm({ ...payForm, wallet_id: val })}
                placeholder="Cấn trừ không qua ví"
                options={[
                  { value: '', label: 'Cấn trừ không qua ví' },
                  ...wallets.map((w) => ({ value: w.id, label: w.name, color: w.color })),
                ]}
              />
              <input
                type="text"
                placeholder="Ghi chú"
                value={payForm.note}
                onChange={(e) => setPayForm({ ...payForm, note: e.target.value })}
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
                  onClick={() => setPayDebt(null)}
                  className="neo-btn bg-white px-4 py-2 rounded-xl text-sm font-bold cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="neo-btn bg-[#22C55E] px-4 py-2 rounded-xl text-sm font-black cursor-pointer"
                >
                  Xác nhận
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {qrDebt && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="w-full max-w-sm neo-card rounded-2xl p-6 text-center space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-black">Hóa đơn thanh toán</h2>
              <button
                type="button"
                onClick={() => setQrDebt(null)}
                className="p-1.5 rounded-lg border border-slate-200/70 bg-[#F3F4F6] cursor-pointer"
                aria-label="Đóng"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-sm font-bold">
              {qrDebt.person_name} — {formatVND(qrDebt.remaining_amount)}
            </p>
            {qrDebt.note && <p className="text-xs font-medium text-gray-600">{qrDebt.note}</p>}
            {qrUrl ? (
              <img
                src={qrUrl}
                alt="VietQR"
                className="w-full max-w-[260px] mx-auto border border-slate-200/70 rounded-xl bg-white"
              />
            ) : (
              <p className="text-sm font-medium text-gray-600 py-6">
                Vui lòng cấu hình mã BIN và số tài khoản ở một ví ngân hàng để tạo mã QR.
              </p>
            )}
            <button
              type="button"
              onClick={() => window.print()}
              className="w-full neo-btn bg-[#FACC15] py-2 rounded-xl text-sm font-black cursor-pointer"
            >
              In bill
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
