'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import Link from 'next/link';
import dayjs from 'dayjs';
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  PieChart,
  Settings,
  ShieldCheck,
  Wallet,
} from 'lucide-react';
import { NeoFolderCard } from '@/components/NeoFolderCard';
import { formatVND } from '@/lib/constants';
import type { DebtDoc, PlannedExpenseDoc, TransactionDoc, WalletDoc } from '@/lib/types';

const WEEKDAYS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];

export function DashboardClient() {
  const [wallets, setWallets] = useState<WalletDoc[]>([]);
  const [transactions, setTransactions] = useState<TransactionDoc[]>([]);
  const [planned, setPlanned] = useState<PlannedExpenseDoc[]>([]);
  const [debts, setDebts] = useState<DebtDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [hideBalance, setHideBalance] = useState(false);
  const [calendarMonth, setCalendarMonth] = useState(dayjs().startOf('month'));
  const [selectedDay, setSelectedDay] = useState<string>(dayjs().format('YYYY-MM-DD'));

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [wRes, tRes, pRes, dRes] = await Promise.all([
        fetch('/api/wallets'),
        fetch('/api/transactions?limit=1000'),
        fetch('/api/planned'),
        fetch('/api/debts'),
      ]);
      if (wRes.ok) {
        const wData = await wRes.json();
        setWallets(wData.wallets || []);
      }
      if (tRes.ok) {
        const tData = await tRes.json();
        setTransactions(tData.transactions || []);
      }
      if (pRes.ok) {
        const pData = await pRes.json();
        setPlanned(pData.planned || []);
      }
      if (dRes.ok) {
        const dData = await dRes.json();
        setDebts(dData.debts || []);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const includedWallets = useMemo(() => wallets.filter((w) => !w.is_excluded), [wallets]);
  const liquidAssets = useMemo(
    () => includedWallets.filter((w) => w.balance >= 0).reduce((s, w) => s + w.balance, 0),
    [includedWallets]
  );
  const creditDebt = useMemo(
    () =>
      includedWallets
        .filter((w) => w.balance < 0)
        .reduce((s, w) => s + Math.abs(w.balance), 0),
    [includedWallets]
  );
  const borrowDebt = useMemo(
    () =>
      debts
        .filter((d) => d.type === 'borrow' && d.status !== 'settled')
        .reduce((s, d) => s + d.remaining_amount, 0),
    [debts]
  );
  const totalPayable = creditDebt + borrowDebt;
  const netWorth = liquidAssets - totalPayable;

  // Dự chi kỳ tới (trong tháng hiện tại & tháng kế tiếp)
  const nextMonthCutoff = dayjs().add(1, 'month').endOf('month').format('YYYY-MM-DD');
  const pendingPlanned = useMemo(
    () =>
      planned
        .filter((p) => p.status === 'pending' && p.planned_type !== 'income')
        .sort((a, b) => a.target_date.localeCompare(b.target_date)),
    [planned]
  );
  const nearPlanned = useMemo(
    () => pendingPlanned.filter((p) => p.target_date <= nextMonthCutoff),
    [pendingPlanned, nextMonthCutoff]
  );
  const reservedPlannedAmount = useMemo(
    () => nearPlanned.reduce((s, p) => s + p.amount, 0),
    [nearPlanned]
  );
  const safeToSpend = Math.max(0, liquidAssets - reservedPlannedAmount);
  const nearestPlanned = pendingPlanned[0] || null;
  const nearestDaysLeft = nearestPlanned
    ? Math.max(0, dayjs(nearestPlanned.target_date).diff(dayjs().startOf('day'), 'day'))
    : null;

  // Lịch thu chi tháng
  const monthKey = calendarMonth.format('YYYY-MM');
  const monthTxs = useMemo(
    () => transactions.filter((t) => dayjs(t.transacted_at).format('YYYY-MM') === monthKey),
    [transactions, monthKey]
  );
  const monthIncome = useMemo(
    () => monthTxs.filter((t) => t.type === 'income').reduce((s, t) => s + t.amount, 0),
    [monthTxs]
  );
  const monthExpense = useMemo(
    () => monthTxs.filter((t) => t.type === 'expense').reduce((s, t) => s + t.amount, 0),
    [monthTxs]
  );

  const dayActivityMap = useMemo(() => {
    const map = new Map<string, { hasIncome: boolean; hasExpense: boolean }>();
    for (const tx of monthTxs) {
      const key = dayjs(tx.transacted_at).format('YYYY-MM-DD');
      const cur = map.get(key) || { hasIncome: false, hasExpense: false };
      if (tx.type === 'income') cur.hasIncome = true;
      if (tx.type === 'expense') cur.hasExpense = true;
      map.set(key, cur);
    }
    return map;
  }, [monthTxs]);

  const calendarCells = useMemo(() => {
    const daysInMonth = calendarMonth.daysInMonth();
    const jsDay = calendarMonth.day(); // 0=CN, 1=T2 ... 6=T7
    const leadingBlanks = jsDay === 0 ? 6 : jsDay - 1;
    const cells: Array<{ date: string; dayNum: number } | null> = [];
    for (let i = 0; i < leadingBlanks; i++) cells.push(null);
    for (let d = 1; d <= daysInMonth; d++) {
      const dateStr = calendarMonth.date(d).format('YYYY-MM-DD');
      cells.push({ date: dateStr, dayNum: d });
    }
    return cells;
  }, [calendarMonth]);

  const selectedDayTxs = useMemo(
    () => transactions.filter((t) => dayjs(t.transacted_at).format('YYYY-MM-DD') === selectedDay),
    [transactions, selectedDay]
  );

  const todayWeekdayIdx = (() => {
    const d = dayjs().day();
    return d === 0 ? 6 : d - 1;
  })();

  const mask = (amount: number) => (hideBalance ? '•••••••• ₫' : formatVND(amount));

  return (
    <div className="space-y-5 max-w-2xl mx-auto">
      {/* Header */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-full bg-gradient-to-br from-[#351C6A] to-[#6D28D9] shadow-[0_6px_16px_-4px_rgba(53,28,106,0.35)] flex items-center justify-center">
            <Wallet className="w-5 h-5 text-white" strokeWidth={2.25} />
          </div>
          <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-[#161822]">Ví Của Tôi</h1>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setHideBalance((v) => !v)}
            className="w-10 h-10 rounded-full bg-[#EDE9FE] text-[#351C6A] shadow-sm flex items-center justify-center cursor-pointer hover:bg-[#DDD6FE] transition"
            aria-label={hideBalance ? 'Hiện số dư' : 'Ẩn số dư'}
          >
            {hideBalance ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
          </button>
          <Link
            href="/settings"
            className="w-10 h-10 rounded-full bg-white text-slate-700 shadow-sm border border-slate-100 flex items-center justify-center hover:bg-slate-50 transition"
            aria-label="Cài đặt"
          >
            <Settings className="w-4 h-4" />
          </Link>
        </div>
      </div>

      {/* TỔNG TÀI SẢN RÒNG */}
      <NeoFolderCard tabLabel="TỔNG TÀI SẢN RÒNG" tabColor="#D9F5EE" tabTextColor="#0F766E">
        <div className="flex items-start justify-between gap-2">
          <p className="text-3xl sm:text-4xl font-extrabold tracking-tight text-[#161822]">
            {loading ? '...' : mask(netWorth)}
          </p>
          <button
            type="button"
            onClick={() => setHideBalance((v) => !v)}
            className="text-slate-400 hover:text-[#351C6A] cursor-pointer"
            aria-label="Ẩn hiện số"
          >
            {hideBalance ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
          </button>
        </div>

        <div className="grid grid-cols-7 gap-2 my-4">
          {WEEKDAYS.map((day, idx) => (
            <div key={day} className="flex flex-col items-center gap-1.5">
              <div
                className={`w-3.5 h-8 rounded-full transition ${
                  idx === todayWeekdayIdx
                    ? 'bg-gradient-to-b from-[#351C6A] to-[#7C3AED] shadow-sm'
                    : 'bg-[#F1F4F8]'
                }`}
              />
              <span
                className={`text-[11px] font-semibold ${
                  idx === todayWeekdayIdx ? 'text-[#351C6A] font-bold' : 'text-slate-400'
                }`}
              >
                {day}
              </span>
            </div>
          ))}
        </div>

        <div className="border-t border-slate-100 pt-3.5 grid grid-cols-2 divide-x divide-slate-100">
          <div className="pr-3">
            <p className="text-xs font-medium text-slate-500">Tài sản khả dụng</p>
            <p className="text-sm sm:text-base font-bold text-[#0F766E] mt-0.5">
              {mask(liquidAssets)}
            </p>
          </div>
          <div className="pl-3">
            <p className="text-xs font-medium text-slate-500">Tổng nợ phải trả</p>
            <p className="text-sm sm:text-base font-bold text-[#E11D48] mt-0.5">
              {mask(totalPayable)}
            </p>
          </div>
        </div>
      </NeoFolderCard>

      {/* Banner Báo Cáo & Phân Tích Dòng Tiền */}
      <Link
        href="/analytics"
        className="neo-card rounded-[24px] p-4 flex items-center justify-between gap-3 hover:-translate-y-0.5 transition"
      >
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-[#EDE9FE] text-[#351C6A] flex items-center justify-center shrink-0">
            <PieChart className="w-5 h-5" strokeWidth={2.25} />
          </div>
          <div>
            <p className="font-bold text-sm sm:text-base text-[#161822]">Báo Cáo & Phân Tích Dòng Tiền</p>
            <p className="text-xs font-medium text-slate-500">
              Thu & Chi kỳ này · Xem chi tiết
            </p>
          </div>
        </div>
        <span className="w-9 h-9 rounded-full bg-[#351C6A] text-white flex items-center justify-center shrink-0">
          <ChevronRight className="w-4 h-4" strokeWidth={2.5} />
        </span>
      </Link>

      {/* KẾ HOẠCH DỰ CHI & TIỀN AN TOÀN */}
      <NeoFolderCard
        tabLabel="KẾ HOẠCH DỰ CHI & TIỀN AN TOÀN"
        tabColor="#D9F5EE"
        tabTextColor="#0F766E"
        bgColor="#F4FBF9"
      >
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-slate-600 flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-[#0F766E]" />
              Tiền có thể tiêu an toàn
            </p>
            <p className="text-2xl sm:text-3xl font-extrabold text-[#161822] mt-0.5">{mask(safeToSpend)}</p>
            <p className="text-xs font-medium text-slate-500 mt-1">
              Đã bảo lưu {mask(reservedPlannedAmount)} cho {nearPlanned.length} khoản kỳ tới
            </p>
          </div>

          <Link href="/planned" className="flex flex-col items-center gap-1 shrink-0">
            <span className="w-10 h-10 rounded-full bg-white text-[#351C6A] shadow-sm flex items-center justify-center">
              <Calendar className="w-4 h-4" strokeWidth={2.25} />
            </span>
            <span className="text-[11px] font-bold text-[#351C6A]">Chi tiết &gt;</span>
          </Link>
        </div>

        {nearestPlanned && (
          <div className="mt-3 bg-white/90 rounded-2xl px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs shadow-sm">
            <span className="font-semibold text-slate-700 truncate">
              <span className="text-[#FB7185] mr-1">●</span> Gần nhất: {nearestPlanned.title}
            </span>
            <span className="px-2.5 py-1 rounded-full bg-[#FFE4EA] text-[#BE123C] font-bold shrink-0">
              Còn {nearestDaysLeft} ngày
            </span>
          </div>
        )}
      </NeoFolderCard>

      {/* LỊCH THU CHI THÁNG */}
      <NeoFolderCard tabLabel="LỊCH THU CHI THÁNG" tabColor="#FEF3C7" tabTextColor="#B45309">
        <div className="flex items-center justify-between mb-3">
          <button
            type="button"
            onClick={() => setCalendarMonth((m) => m.subtract(1, 'month'))}
            className="w-9 h-9 rounded-full bg-[#F1F4F8] text-slate-700 flex items-center justify-center cursor-pointer hover:bg-slate-200/70 transition"
            aria-label="Tháng trước"
          >
            <ChevronLeft className="w-4 h-4" strokeWidth={2.25} />
          </button>
          <p className="text-base sm:text-lg font-extrabold text-[#161822]">
            Tháng {calendarMonth.format('MM/YYYY')}
          </p>
          <button
            type="button"
            onClick={() => setCalendarMonth((m) => m.add(1, 'month'))}
            className="w-9 h-9 rounded-full bg-[#F1F4F8] text-slate-700 flex items-center justify-center cursor-pointer hover:bg-slate-200/70 transition"
            aria-label="Tháng sau"
          >
            <ChevronRight className="w-4 h-4" strokeWidth={2.25} />
          </button>
        </div>

        <div className="rounded-2xl grid grid-cols-2 divide-x divide-slate-200/70 py-2.5 px-3 mb-4 bg-[#F5F7FB]">
          <div className="text-center pr-2">
            <p className="text-xs font-medium text-slate-500">Tổng thu</p>
            <p className="text-sm font-bold text-[#0F766E]">{mask(monthIncome)}</p>
          </div>
          <div className="text-center pl-2">
            <p className="text-xs font-medium text-slate-500">Tổng chi</p>
            <p className="text-sm font-bold text-[#E11D48]">{mask(monthExpense)}</p>
          </div>
        </div>

        <div className="grid grid-cols-7 gap-1 text-center mb-1">
          {WEEKDAYS.map((d) => (
            <div key={d} className="text-[11px] font-bold text-slate-400 py-1">
              {d}
            </div>
          ))}
        </div>

        <div className="grid grid-cols-7 gap-1">
          {calendarCells.map((cell, idx) => {
            if (!cell) return <div key={`blank_${idx}`} className="h-11" />;
            const act = dayActivityMap.get(cell.date);
            const isSelected = cell.date === selectedDay;
            const isToday = cell.date === dayjs().format('YYYY-MM-DD');

            return (
              <button
                key={cell.date}
                type="button"
                onClick={() => setSelectedDay(cell.date)}
                className={`h-11 rounded-2xl flex flex-col items-center justify-center gap-0.5 cursor-pointer transition ${
                  isSelected
                    ? 'bg-[#EDE9FE] text-[#351C6A] shadow-sm'
                    : 'hover:bg-[#F5F7FB]'
                }`}
              >
                <span
                  className={`text-xs font-semibold px-2 py-0.5 rounded-full ${
                    isToday ? 'bg-[#351C6A] text-white font-bold' : ''
                  }`}
                >
                  {cell.dayNum}
                </span>
                <div className="flex items-center gap-1 h-1.5">
                  {act?.hasIncome && <span className="w-1.5 h-1.5 rounded-full bg-[#14B8A6]" />}
                  {act?.hasExpense && <span className="w-1.5 h-1.5 rounded-full bg-[#FB7185]" />}
                </div>
              </button>
            );
          })}
        </div>

        {/* Chi tiết ngày đang chọn */}
        <div className="mt-4 pt-3 border-t border-slate-100">
          <div className="flex items-center justify-between mb-2">
            <p className="text-xs font-bold uppercase text-slate-500">
              Giao dịch ngày {dayjs(selectedDay).format('DD/MM/YYYY')}
            </p>
            <Link href="/transactions" className="text-xs font-bold text-[#351C6A] hover:underline">
              Xem tất cả
            </Link>
          </div>
          {selectedDayTxs.length === 0 ? (
            <p className="text-xs font-medium text-slate-400">Không có giao dịch trong ngày này.</p>
          ) : (
            <div className="space-y-2">
              {selectedDayTxs.slice(0, 5).map((tx) => (
                <div
                  key={tx.id}
                  className="flex items-center justify-between text-xs bg-[#F5F7FB] rounded-2xl px-3.5 py-2.5"
                >
                  <span className="font-semibold text-slate-700 truncate pr-2">{tx.note || tx.type}</span>
                  <span
                    className={`font-bold whitespace-nowrap ${
                      tx.type === 'expense'
                        ? 'text-[#E11D48]'
                        : tx.type === 'income'
                        ? 'text-[#0F766E]'
                        : 'text-[#161822]'
                    }`}
                  >
                    {tx.type === 'expense' ? '-' : tx.type === 'income' ? '+' : ''}
                    {mask(tx.amount)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </NeoFolderCard>
    </div>
  );
}
