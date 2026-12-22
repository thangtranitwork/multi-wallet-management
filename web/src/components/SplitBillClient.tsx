'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Plus,
  Printer,
  QrCode,
  ReceiptText,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { NeoFolderCard } from '@/components/NeoFolderCard';
import { NeoSelect } from '@/components/NeoSelect';
import { formatVND } from '@/lib/constants';
import { buildVietQrUrl, roundUpToStep } from '@/lib/vietqr';
import type { ContactDoc, TransactionDoc, WalletDoc } from '@/lib/types';

interface BillMember {
  id: string;
  name: string;
  isPayer: boolean;
}

interface BillItem {
  id: string;
  name: string;
  price: number;
  quantity: number;
  assignedMemberIds: string[];
  memberQuantities: Record<string, number>;
}

interface BillAdjustment {
  id: string;
  name: string;
  type: 'fee' | 'discount';
  amount: number;
}

interface QuickMember {
  id: string;
  name: string;
  amount: number;
}

export function SplitBillClient() {
  const [activeTab, setActiveTab] = useState<'itemized' | 'quick'>('itemized');
  const [billTitle, setBillTitle] = useState('Hóa đơn chia tiền');
  const [transactionAmount, setTransactionAmount] = useState('0');
  const [includeMeInSplit, setIncludeMeInSplit] = useState(true);
  const [round1k, setRound1k] = useState(false);

  // Dữ liệu tham chiếu
  const [wallets, setWallets] = useState<WalletDoc[]>([]);
  const [contacts, setContacts] = useState<ContactDoc[]>([]);
  const [recentExpenses, setRecentExpenses] = useState<TransactionDoc[]>([]);
  const [selectedTxId, setSelectedTxId] = useState('');
  const [selectedBankWalletId, setSelectedBankWalletId] = useState('');

  // Thành viên dùng chung
  const [members, setMembers] = useState<BillMember[]>([
    { id: 'me', name: 'Tôi', isPayer: true },
  ]);
  const [newMemberName, setNewMemberName] = useState('');
  const [showContactPicker, setShowContactPicker] = useState(false);

  // Tab 1: Chia theo món
  const [items, setItems] = useState<BillItem[]>([]);
  const [newItemName, setNewItemName] = useState('');
  const [newItemPrice, setNewItemPrice] = useState('');
  const [newItemQty, setNewItemQty] = useState('1');

  const [adjustments, setAdjustments] = useState<BillAdjustment[]>([]);
  const [adjType, setAdjType] = useState<'fee' | 'discount'>('fee');
  const [adjName, setAdjName] = useState('');
  const [adjAmount, setAdjAmount] = useState('');

  // Tab 2: Chia nhanh
  const [quickTotal, setQuickTotal] = useState('0');
  const [quickMembers, setQuickMembers] = useState<QuickMember[]>([]);

  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadRefs = useCallback(async () => {
    const [wRes, cRes, tRes] = await Promise.all([
      fetch('/api/wallets'),
      fetch('/api/contacts'),
      fetch('/api/transactions?limit=50'),
    ]);
    if (wRes.ok) {
      const wData = await wRes.json();
      const list: WalletDoc[] = wData.wallets || [];
      setWallets(list);
      const firstBank = list.find((w) => w.bank_bin && w.bank_account);
      if (firstBank) setSelectedBankWalletId(firstBank.id);
    }
    if (cRes.ok) {
      const cData = await cRes.json();
      setContacts(cData.contacts || []);
    }
    if (tRes.ok) {
      const tData = await tRes.json();
      const exps = ((tData.transactions || []) as TransactionDoc[]).filter(
        (t) => t.type === 'expense'
      );
      setRecentExpenses(exps);
    }
  }, []);

  useEffect(() => {
    loadRefs();
  }, [loadRefs]);

  function handleSelectTransaction(txId: string) {
    setSelectedTxId(txId);
    const tx = recentExpenses.find((t) => t.id === txId);
    if (!tx) return;
    setBillTitle(tx.note || 'Hóa đơn chia tiền');
    setTransactionAmount(String(tx.amount));
    setQuickTotal(String(tx.amount));
  }

  function addMember(name: string) {
    const trimmed = name.trim();
    if (!trimmed) return;
    if (members.some((m) => m.name.toLowerCase() === trimmed.toLowerCase())) return;
    const id = `m_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
    setMembers((prev) => [...prev, { id, name: trimmed, isPayer: false }]);
    setQuickMembers((prev) => [...prev, { id, name: trimmed, amount: 0 }]);
    setNewMemberName('');
  }

  function removeMember(id: string) {
    setMembers((prev) => prev.filter((m) => m.id !== id));
    setQuickMembers((prev) => prev.filter((m) => m.id !== id));
    setItems((prev) =>
      prev.map((item) => ({
        ...item,
        assignedMemberIds: item.assignedMemberIds.filter((a) => a !== id),
      }))
    );
  }

  function handleAddItem(e: React.FormEvent) {
    e.preventDefault();
    const price = Number(newItemPrice);
    const qty = Math.max(1, Number(newItemQty || 1));
    if (!newItemName.trim() || !Number.isFinite(price) || price <= 0) return;

    const eligibleIds = (includeMeInSplit ? members : members.filter((m) => !m.isPayer)).map(
      (m) => m.id
    );
    setItems((prev) => [
      ...prev,
      {
        id: `i_${Date.now()}`,
        name: newItemName.trim(),
        price,
        quantity: qty,
        assignedMemberIds: eligibleIds,
        memberQuantities: {},
      },
    ]);
    setNewItemName('');
    setNewItemPrice('');
    setNewItemQty('1');
  }

  function toggleItemMember(itemId: string, memberId: string) {
    setItems((prev) =>
      prev.map((item) => {
        if (item.id !== itemId) return item;
        const exists = item.assignedMemberIds.includes(memberId);
        return {
          ...item,
          assignedMemberIds: exists
            ? item.assignedMemberIds.filter((id) => id !== memberId)
            : [...item.assignedMemberIds, memberId],
        };
      })
    );
  }

  function setMemberItemQty(itemId: string, memberId: string, qtyVal: number) {
    setItems((prev) =>
      prev.map((item) => {
        if (item.id !== itemId) return item;
        return {
          ...item,
          memberQuantities: {
            ...item.memberQuantities,
            [memberId]: Math.max(0, qtyVal),
          },
        };
      })
    );
  }

  function handleAddAdjustment() {
    const amount = Number(adjAmount);
    if (!adjName.trim() || !Number.isFinite(amount) || amount <= 0) return;
    setAdjustments((prev) => [
      ...prev,
      { id: `adj_${Date.now()}`, name: adjName.trim(), type: adjType, amount },
    ]);
    setAdjName('');
    setAdjAmount('');
  }

  // Tính toán chia theo món theo đúng logic splitBillCalculator.ts
  const itemizedCalc = useMemo(() => {
    const payer = members.find((m) => m.isPayer) || members[0];
    const others = members.filter((m) => m.id !== payer?.id);
    const eligible = !includeMeInSplit && others.length > 0 ? others : members;

    let totalFees = 0;
    let totalDiscounts = 0;
    for (const a of adjustments) {
      if (a.type === 'fee') totalFees += Math.max(0, a.amount);
      else totalDiscounts += Math.max(0, a.amount);
    }
    const netAdj = totalFees - totalDiscounts;
    const adjPerPerson = eligible.length > 0 ? netAdj / eligible.length : 0;

    const itemTotals: Record<string, number> = {};
    const memberLines: Record<string, Array<{ name: string; amount: number }>> = {};
    for (const m of members) {
      itemTotals[m.id] = 0;
      memberLines[m.id] = [];
    }

    let itemsSum = 0;
    let unassignedCount = 0;

    for (const item of items) {
      const lineTotal = item.price * item.quantity;
      itemsSum += lineTotal;
      const assigned = item.assignedMemberIds.filter((id) =>
        eligible.some((m) => m.id === id)
      );
      if (assigned.length === 0) {
        unassignedCount++;
        continue;
      }

      const customQty = assigned.some((id) => (item.memberQuantities[id] || 0) > 0);
      if (customQty) {
        const sumQty = assigned.reduce((s, id) => s + (item.memberQuantities[id] || 0), 0);
        for (const id of assigned) {
          const share = sumQty > 0 ? ((item.memberQuantities[id] || 0) / sumQty) * lineTotal : 0;
          itemTotals[id] += share;
          if (share > 0) memberLines[id].push({ name: item.name, amount: Math.round(share) });
        }
      } else {
        const share = lineTotal / assigned.length;
        for (const id of assigned) {
          itemTotals[id] += share;
          memberLines[id].push({ name: item.name, amount: Math.round(share) });
        }
      }
    }

    const shares = members.map((m) => {
      const isEligible = eligible.some((e) => e.id === m.id);
      const raw = isEligible ? Math.max(0, (itemTotals[m.id] || 0) + adjPerPerson) : 0;
      const finalAmount = round1k ? roundUpToStep(raw, 1000) : Math.round(raw);
      return {
        ...m,
        itemsAmount: Math.round(itemTotals[m.id] || 0),
        adjAmount: isEligible ? Math.round(adjPerPerson) : 0,
        finalAmount,
        lines: memberLines[m.id] || [],
      };
    });

    const calculatedTotal = itemsSum + netAdj;
    const txAmt = Number(transactionAmount || 0);
    return {
      shares,
      itemsSum,
      netAdj,
      calculatedTotal,
      diffWithTx: txAmt > 0 ? calculatedTotal - txAmt : 0,
      unassignedCount,
    };
  }, [members, items, adjustments, includeMeInSplit, round1k, transactionAmount]);

  function splitQuickEqually() {
    const total = Math.max(0, Number(quickTotal || 0));
    const others = members.filter((m) => !m.isPayer);
    const divisor = includeMeInSplit ? members.length : Math.max(1, others.length);
    const rawEach = divisor > 0 ? total / divisor : 0;
    const each = round1k ? roundUpToStep(rawEach, 1000) : Math.round(rawEach);
    setQuickMembers(
      others.map((m) => ({
        id: m.id,
        name: m.name,
        amount: each,
      }))
    );
  }

  const finalDebtShares = useMemo(() => {
    if (activeTab === 'itemized') {
      return itemizedCalc.shares
        .filter((s) => !s.isPayer && s.finalAmount > 0)
        .map((s) => ({
          id: s.id,
          name: s.name,
          amount: s.finalAmount,
          lines: s.lines,
        }));
    }
    return quickMembers
      .filter((m) => m.amount > 0)
      .map((m) => ({
        id: m.id,
        name: m.name,
        amount: m.amount,
        lines: [] as Array<{ name: string; amount: number }>,
      }));
  }, [activeTab, itemizedCalc.shares, quickMembers]);

  const selectedBank = useMemo(
    () => wallets.find((w) => w.id === selectedBankWalletId) || null,
    [wallets, selectedBankWalletId]
  );

  async function handleCreateDebts() {
    setError(null);
    setMessage(null);
    if (finalDebtShares.length === 0) {
      setError('Chưa có phần tiền của thành viên nào để tạo nợ.');
      return;
    }

    setSaving(true);
    try {
      for (const s of finalDebtShares) {
        const res = await fetch('/api/debts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            type: 'lend',
            person_name: s.name,
            initial_amount: s.amount,
            note: `Tách từ: ${billTitle}`,
            items: s.lines.length > 0 ? JSON.stringify(s.lines) : null,
          }),
        });
        if (!res.ok) {
          const d = await res.json();
          setError(d.error || 'Không thể lưu khoản nợ.');
          return;
        }
      }
      setMessage(`Đã tạo ${finalDebtShares.length} khoản cho vay vào Sổ Nợ.`);
    } catch {
      setError('Không thể kết nối máy chủ.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-5 max-w-4xl mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-3xl font-black tracking-tight">Chia Hóa Đơn</h1>
          <p className="text-xs font-bold text-gray-500">
            Chia theo từng món hoặc chia nhanh, xuất hóa đơn VietQR
          </p>
        </div>
        <button
          type="button"
          onClick={() => window.print()}
          className="neo-btn bg-[#FACC15] px-4 py-2 rounded-xl text-sm font-black flex items-center gap-1.5 cursor-pointer print:hidden"
        >
          <Printer className="w-4 h-4" />
          In bill
        </button>
      </div>

      {/* Chọn từ giao dịch chi tiêu có sẵn hoặc nhập mới */}
      <NeoFolderCard tabLabel="THÔNG TIN HÓA ĐƠN" tabColor="#FACC15" className="print:hidden">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="sm:col-span-2">
            <label className="block text-xs font-black mb-1">
              Lấy từ giao dịch gần đây
            </label>
            <NeoSelect
              value={selectedTxId}
              onChange={handleSelectTransaction}
              placeholder="Nhập hóa đơn mới hoặc chọn giao dịch..."
              options={[
                { value: '', label: 'Nhập hóa đơn mới' },
                ...recentExpenses.map((tx) => ({
                  value: tx.id,
                  label: `${tx.note || 'Chi tiêu'} (${formatVND(tx.amount)})`,
                })),
              ]}
            />
          </div>
          <div>
            <label className="block text-xs font-black mb-1">Tổng tiền hóa đơn</label>
            <input
              type="number"
              min="0"
              value={activeTab === 'itemized' ? transactionAmount : quickTotal}
              onChange={(e) => {
                setTransactionAmount(e.target.value);
                setQuickTotal(e.target.value);
              }}
              className="w-full neo-input rounded-xl px-3 py-2 text-sm font-black"
            />
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-3">
          <div>
            <label className="block text-xs font-black mb-1">Tên hóa đơn</label>
            <input
              type="text"
              value={billTitle}
              onChange={(e) => setBillTitle(e.target.value)}
              className="w-full neo-input rounded-xl px-3 py-2 text-sm font-bold"
            />
          </div>
          <div>
            <label className="block text-xs font-black mb-1">Tài khoản nhận VietQR</label>
            <NeoSelect
              value={selectedBankWalletId}
              onChange={setSelectedBankWalletId}
              placeholder="Chọn ví ngân hàng"
              options={[
                { value: '', label: 'Chọn ví ngân hàng' },
                ...wallets
                  .filter((w) => w.bank_bin && w.bank_account)
                  .map((w) => ({
                    value: w.id,
                    label: w.name,
                    hint: w.bank_account || undefined,
                    color: w.color,
                  })),
              ]}
            />
          </div>
        </div>
      </NeoFolderCard>

      {/* Thành viên tham gia */}
      <NeoFolderCard tabLabel="THÀNH VIÊN THAM GIA" tabColor="#38BDF8" className="print:hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div className="flex flex-wrap gap-2">
            {members.map((m) => (
              <span
                key={m.id}
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full border border-slate-200/70 text-xs font-black ${
                  m.isPayer ? 'bg-[#FACC15]' : 'bg-[#DCFCE7]'
                }`}
              >
                {m.name}
                {m.isPayer && ' (Trả tiền)'}
                {!m.isPayer && (
                  <button
                    type="button"
                    onClick={() => removeMember(m.id)}
                    className="cursor-pointer"
                    aria-label={`Xoá ${m.name}`}
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                )}
              </span>
            ))}
          </div>
          <label className="flex items-center gap-2 text-xs font-black cursor-pointer">
            <input
              type="checkbox"
              checked={!includeMeInSplit}
              onChange={(e) => setIncludeMeInSplit(!e.target.checked)}
              className="w-4 h-4 accent-[#351C6A]"
            />
            Tôi chỉ trả hộ (Tôi 0 ₫)
          </label>
        </div>

        <div className="flex flex-wrap gap-2">
          <input
            type="text"
            placeholder="Nhập tên thành viên..."
            value={newMemberName}
            onChange={(e) => setNewMemberName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                addMember(newMemberName);
              }
            }}
            className="flex-1 min-w-[160px] neo-input rounded-xl px-3 py-2 text-sm font-medium"
          />
          <button
            type="button"
            onClick={() => addMember(newMemberName)}
            className="neo-btn bg-[#22C55E] px-3.5 py-2 rounded-xl text-xs font-black flex items-center gap-1 cursor-pointer"
          >
            <UserPlus className="w-4 h-4" />
            Thêm người
          </button>
          <button
            type="button"
            onClick={() => setShowContactPicker(true)}
            className="neo-btn bg-[#FACC15] px-3.5 py-2 rounded-xl text-xs font-black flex items-center gap-1 cursor-pointer"
          >
            <Users className="w-4 h-4" />
            Danh bạ
          </button>
        </div>
      </NeoFolderCard>

      {/* Tabs Chia theo món | Chia nhanh */}
      <div className="grid grid-cols-2 gap-2 p-1 bg-[#F3F4F6] border border-slate-200/70 rounded-2xl print:hidden">
        <button
          type="button"
          onClick={() => setActiveTab('itemized')}
          className={`py-2.5 text-xs sm:text-sm font-black rounded-xl cursor-pointer ${
            activeTab === 'itemized' ? 'bg-white border border-slate-200/70 shadow-sm' : 'text-gray-600'
          }`}
        >
          Chia theo món
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('quick')}
          className={`py-2.5 text-xs sm:text-sm font-black rounded-xl cursor-pointer ${
            activeTab === 'quick' ? 'bg-white border border-slate-200/70 shadow-sm' : 'text-gray-600'
          }`}
        >
          Chia nhanh
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Cột trái: Nhập món / phụ phí hoặc Chia nhanh */}
        <div className="space-y-4 print:hidden">
          {activeTab === 'itemized' ? (
            <>
              <NeoFolderCard tabLabel="DANH SÁCH MÓN" tabColor="#A855F7" tabTextColor="#FFFFFF">
                <form onSubmit={handleAddItem} className="grid grid-cols-12 gap-2 mb-4">
                  <input
                    type="text"
                    required
                    placeholder="Tên món"
                    value={newItemName}
                    onChange={(e) => setNewItemName(e.target.value)}
                    className="col-span-5 neo-input rounded-xl px-2.5 py-2 text-xs font-bold"
                  />
                  <input
                    type="number"
                    min="1"
                    required
                    placeholder="Đơn giá"
                    value={newItemPrice}
                    onChange={(e) => setNewItemPrice(e.target.value)}
                    className="col-span-3 neo-input rounded-xl px-2.5 py-2 text-xs font-bold"
                  />
                  <input
                    type="number"
                    min="1"
                    value={newItemQty}
                    onChange={(e) => setNewItemQty(e.target.value)}
                    className="col-span-2 neo-input rounded-xl px-2 py-2 text-xs font-bold text-center"
                  />
                  <button
                    type="submit"
                    className="col-span-2 neo-btn bg-[#22C55E] rounded-xl flex items-center justify-center cursor-pointer"
                    aria-label="Thêm món"
                  >
                    <Plus className="w-4 h-4" strokeWidth={3} />
                  </button>
                </form>

                {items.length === 0 ? (
                  <p className="text-xs font-medium text-gray-500 text-center py-4">
                    Chưa có món nào. Thêm món ở trên để chia theo người dùng.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {items.map((item) => (
                      <div key={item.id} className="neo-card-sm rounded-xl p-3 space-y-2 bg-[#F5F7FB]">
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <p className="font-black text-sm">
                              {item.name} × {item.quantity}
                            </p>
                            <p className="text-xs font-bold text-[#15803D]">
                              {formatVND(item.price * item.quantity)}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => setItems((prev) => prev.filter((x) => x.id !== item.id))}
                            className="p-1 rounded-lg border border-slate-200/70 bg-[#FFE4E6] cursor-pointer"
                            aria-label="Xoá món"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        <div className="flex flex-wrap gap-1.5">
                          {members
                            .filter((m) => includeMeInSplit || !m.isPayer)
                            .map((m) => {
                              const active = item.assignedMemberIds.includes(m.id);
                              return (
                                <div key={m.id} className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => toggleItemMember(item.id, m.id)}
                                    className={`px-2 py-0.5 rounded-lg border border-slate-200/70 text-[11px] font-black cursor-pointer ${
                                      active ? 'bg-[#22C55E]' : 'bg-white'
                                    }`}
                                  >
                                    {m.name}
                                  </button>
                                  {active && item.quantity > 1 && (
                                    <input
                                      type="number"
                                      min="0"
                                      placeholder="SL"
                                      value={item.memberQuantities[m.id] || ''}
                                      onChange={(e) =>
                                        setMemberItemQty(item.id, m.id, Number(e.target.value))
                                      }
                                      className="w-11 neo-input rounded-md px-1 py-0.5 text-[11px] font-bold text-center"
                                    />
                                  )}
                                </div>
                              );
                            })}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </NeoFolderCard>

              <NeoFolderCard tabLabel="PHỤ PHÍ & GIẢM GIÁ" tabColor="#FB923C">
                <div className="grid grid-cols-12 gap-2 mb-3">
                  <div className="col-span-4">
                    <NeoSelect
                      value={adjType}
                      onChange={(v) => setAdjType(v as 'fee' | 'discount')}
                      options={[
                        { value: 'fee', label: 'Phụ phí (+)', color: '#FB7185' },
                        { value: 'discount', label: 'Giảm giá (-)', color: '#22C55E' },
                      ]}
                    />
                  </div>
                  <input
                    type="text"
                    placeholder="Phí ship, voucher..."
                    value={adjName}
                    onChange={(e) => setAdjName(e.target.value)}
                    className="col-span-4 neo-input rounded-xl px-2.5 py-2 text-xs font-medium"
                  />
                  <input
                    type="number"
                    min="1"
                    placeholder="Số tiền"
                    value={adjAmount}
                    onChange={(e) => setAdjAmount(e.target.value)}
                    className="col-span-2 neo-input rounded-xl px-2 py-2 text-xs font-bold"
                  />
                  <button
                    type="button"
                    onClick={handleAddAdjustment}
                    className="col-span-2 neo-btn bg-[#FACC15] rounded-xl flex items-center justify-center cursor-pointer"
                    aria-label="Thêm điều chỉnh"
                  >
                    <Plus className="w-4 h-4" strokeWidth={3} />
                  </button>
                </div>

                {adjustments.length > 0 && (
                  <div className="space-y-1.5">
                    {adjustments.map((a) => (
                      <div
                        key={a.id}
                        className="flex items-center justify-between px-3 py-1.5 rounded-xl bg-[#F5F7FB] border border-slate-200/70 text-xs font-bold"
                      >
                        <span>
                          {a.name} ({a.type === 'fee' ? 'Phụ phí' : 'Giảm giá'})
                        </span>
                        <div className="flex items-center gap-2">
                          <span className={a.type === 'fee' ? 'text-[#B91C1C]' : 'text-[#15803D]'}>
                            {a.type === 'fee' ? '+' : '-'}
                            {formatVND(a.amount)}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setAdjustments((prev) => prev.filter((x) => x.id !== a.id))
                            }
                            className="cursor-pointer"
                            aria-label="Xoá"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </NeoFolderCard>
            </>
          ) : (
            <NeoFolderCard tabLabel="CHIA NHANH THEO NGƯỜI" tabColor="#84CC16">
              <div className="flex items-center justify-between gap-2 mb-3">
                <span className="text-xs font-bold text-gray-600">
                  Tổng chia: {formatVND(Number(quickTotal || 0))}
                </span>
                <button
                  type="button"
                  onClick={splitQuickEqually}
                  className="neo-btn bg-[#FACC15] px-3 py-1.5 rounded-xl text-xs font-black cursor-pointer"
                >
                  Chia đều tự động
                </button>
              </div>
              {quickMembers.length === 0 ? (
                <p className="text-xs font-medium text-gray-500 text-center py-4">
                  Thêm ít nhất 1 thành viên ở khung trên để chia tiền.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {quickMembers.map((qm) => (
                    <div key={qm.id} className="flex items-center justify-between gap-3">
                      <span className="font-black text-sm truncate">{qm.name}</span>
                      <input
                        type="number"
                        min="0"
                        value={qm.amount}
                        onChange={(e) =>
                          setQuickMembers((prev) =>
                            prev.map((x) =>
                              x.id === qm.id ? { ...x, amount: Number(e.target.value || 0) } : x
                            )
                          )
                        }
                        className="w-36 neo-input rounded-xl px-3 py-1.5 text-sm font-black text-right"
                      />
                    </div>
                  ))}
                </div>
              )}
            </NeoFolderCard>
          )}
        </div>

        {/* Cột phải: Hóa đơn tổng kết + QR từng người */}
        <NeoFolderCard tabLabel="HÓA ĐƠN CHI TIẾT & VIETQR" tabColor="#22C55E">
          <div className="flex items-center justify-between border-b-2 border-slate-200/70 pb-3 mb-3">
            <div>
              <p className="font-black text-base flex items-center gap-1.5">
                <ReceiptText className="w-4 h-4" />
                {billTitle}
              </p>
              {activeTab === 'itemized' && itemizedCalc.unassignedCount > 0 && (
                <p className="text-[11px] font-bold text-[#B91C1C]">
                  Còn {itemizedCalc.unassignedCount} món chưa gán người ăn
                </p>
              )}
            </div>
            <label className="flex items-center gap-1.5 text-xs font-black cursor-pointer print:hidden">
              <input
                type="checkbox"
                checked={round1k}
                onChange={(e) => setRound1k(e.target.checked)}
                className="w-4 h-4 accent-[#351C6A]"
              />
              Làm tròn 1.000 ₫
            </label>
          </div>

          <div className="space-y-3">
            {finalDebtShares.length === 0 ? (
              <p className="text-sm font-medium text-gray-500 py-6 text-center">
                Chưa có khoản tiền cần thu của thành viên.
              </p>
            ) : (
              finalDebtShares.map((s) => {
                const qr =
                  selectedBank?.bank_bin && selectedBank.bank_account
                    ? buildVietQrUrl({
                        bankBin: selectedBank.bank_bin,
                        bankAccount: selectedBank.bank_account,
                        amount: s.amount,
                        addInfo: `${billTitle} - ${s.name}`,
                      })
                    : null;
                return (
                  <div
                    key={s.id}
                    className="neo-card-sm rounded-xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[#F5F7FB]"
                  >
                    <div className="min-w-0 space-y-1">
                      <p className="font-black text-base">{s.name}</p>
                      <p className="text-lg font-black text-[#15803D]">{formatVND(s.amount)}</p>
                      {s.lines.length > 0 && (
                        <ul className="text-[11px] font-medium text-gray-600 space-y-0.5">
                          {s.lines.map((l, idx) => (
                            <li key={idx}>
                              • {l.name}: {formatVND(l.amount)}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                    {qr ? (
                      <img
                        src={qr}
                        alt={`QR ${s.name}`}
                        className="w-28 h-28 border border-slate-200/70 rounded-lg bg-white shrink-0"
                      />
                    ) : (
                      <div className="flex items-center gap-1 text-xs font-semibold text-gray-500">
                        <QrCode className="w-4 h-4" />
                        Chưa chọn ví QR
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {error && (
            <div className="mt-3 p-3 rounded-xl bg-[#FFE4E6] border border-slate-200/70 text-xs font-bold text-[#B91C1C]">
              {error}
            </div>
          )}
          {message && (
            <div className="mt-3 p-3 rounded-xl bg-[#DCFCE7] border border-slate-200/70 text-xs font-bold text-[#15803D] flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4" />
              {message}
            </div>
          )}

          <button
            type="button"
            disabled={saving || finalDebtShares.length === 0}
            onClick={handleCreateDebts}
            className="mt-4 w-full neo-btn bg-[#22C55E] py-3 rounded-xl text-sm font-black cursor-pointer print:hidden disabled:opacity-50"
          >
            {saving ? 'Đang lưu...' : 'Lưu các khoản cho vay vào Sổ Nợ'}
          </button>
        </NeoFolderCard>
      </div>

      {/* Modal chọn từ Danh bạ */}
      {showContactPicker && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="w-full max-w-sm neo-card rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-black">Chọn từ Danh bạ</h2>
              <button
                type="button"
                onClick={() => setShowContactPicker(false)}
                className="p-1.5 rounded-lg border border-slate-200/70 bg-[#F3F4F6] cursor-pointer"
                aria-label="Đóng"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {contacts.length === 0 ? (
              <p className="text-xs font-medium text-gray-500 py-4 text-center">
                Chưa có liên hệ nào trong Sổ Nợ → Danh bạ.
              </p>
            ) : (
              <div className="space-y-2 max-h-64 overflow-y-auto">
                {contacts.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      addMember(c.name);
                      setShowContactPicker(false);
                    }}
                    className="w-full neo-card-sm rounded-xl p-3 text-left hover:bg-[#FEF9C3] cursor-pointer"
                  >
                    <p className="font-black text-sm">{c.name}</p>
                    {c.phone && <p className="text-xs font-medium text-gray-500">{c.phone}</p>}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
