'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import dayjs from 'dayjs';
import {
  ArrowLeftRight,
  Clock,
  Eye,
  EyeOff,
  Loader2,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { NeoFolderCard } from '@/components/NeoFolderCard';
import { formatCompactVND, formatVND } from '@/lib/constants';
import type { CategoryDoc, TransactionDoc, WalletDoc } from '@/lib/types';

type PeriodFilter = 'week' | 'this_month' | 'last_month' | 'year' | 'all';

export function AnalyticsClient() {
  const [transactions, setTransactions] = useState<TransactionDoc[]>([]);
  const [categories, setCategories] = useState<CategoryDoc[]>([]);
  const [wallets, setWallets] = useState<WalletDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [hideBalance, setHideBalance] = useState(false);

  const [mainTab, setMainTab] = useState<'overview' | 'compare'>('overview');
  const [period, setPeriod] = useState<PeriodFilter>('this_month');
  const [selectedCompareMonths, setSelectedCompareMonths] = useState<string[]>([
    dayjs().subtract(1, 'month').format('YYYY-MM'),
    dayjs().format('YYYY-MM'),
  ]);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [tRes, cRes, wRes] = await Promise.all([
        fetch('/api/transactions?limit=1000'),
        fetch('/api/categories'),
        fetch('/api/wallets'),
      ]);
      const [tData, cData, wData] = await Promise.all([tRes.json(), cRes.json(), wRes.json()]);
      setTransactions(tData.transactions || []);
      setCategories(cData.categories || []);
      setWallets(wData.wallets || []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const catMap = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);

  const periodRange = useMemo(() => {
    const now = dayjs();
    if (period === 'week') {
      const start = now.subtract(6, 'day').startOf('day');
      return { start, end: now.endOf('day'), days: 7 };
    }
    if (period === 'this_month') {
      const start = now.startOf('month');
      return { start, end: now.endOf('day'), days: Math.max(1, now.date()) };
    }
    if (period === 'last_month') {
      const prev = now.subtract(1, 'month');
      return { start: prev.startOf('month'), end: prev.endOf('month'), days: prev.daysInMonth() };
    }
    if (period === 'year') {
      const start = now.startOf('year');
      return {
        start,
        end: now.endOf('day'),
        days: Math.max(1, now.diff(start, 'day') + 1),
      };
    }
    return { start: dayjs('2000-01-01'), end: now.endOf('day'), days: 30 };
  }, [period]);

  const periodTxs = useMemo(
    () =>
      transactions.filter((t) => {
        const d = dayjs(t.transacted_at);
        return !d.isBefore(periodRange.start) && !d.isAfter(periodRange.end);
      }),
    [transactions, periodRange]
  );

  const periodIncome = useMemo(
    () => periodTxs.filter((t) => t.type === 'income').reduce((s, t) => s + t.amount, 0),
    [periodTxs]
  );
  const periodExpense = useMemo(
    () => periodTxs.filter((t) => t.type === 'expense').reduce((s, t) => s + t.amount, 0),
    [periodTxs]
  );
  const surplus = periodIncome - periodExpense;
  const savingRate = periodIncome > 0 ? Math.round(((periodIncome - periodExpense) / periodIncome) * 100) : 0;
  const totalFlow = periodIncome + periodExpense;
  const incomeShare = totalFlow > 0 ? Math.round((periodIncome / totalFlow) * 100) : 50;
  const expenseShare = 100 - incomeShare;
  const avgExpensePerDay = Math.round(periodExpense / periodRange.days);

  // Insights & Top ngày chi nhiều nhất
  const dailyTotals = useMemo(() => {
    const map = new Map<string, { date: string; income: number; expense: number }>();
    for (const tx of periodTxs) {
      const d = dayjs(tx.transacted_at).format('YYYY-MM-DD');
      const cur = map.get(d) || { date: d, income: 0, expense: 0 };
      if (tx.type === 'income') cur.income += tx.amount;
      if (tx.type === 'expense') cur.expense += tx.amount;
      map.set(d, cur);
    }
    return Array.from(map.values());
  }, [periodTxs]);

  const maxExpenseDay = useMemo(
    () => [...dailyTotals].sort((a, b) => b.expense - a.expense)[0] || null,
    [dailyTotals]
  );
  const maxIncomeDay = useMemo(
    () => [...dailyTotals].sort((a, b) => b.income - a.income)[0] || null,
    [dailyTotals]
  );
  const expenseDaysCount = dailyTotals.filter((d) => d.expense > 0).length;
  const noSpendDaysCount = Math.max(0, periodRange.days - expenseDaysCount);
  const avgActiveSpendDay = expenseDaysCount > 0 ? Math.round(periodExpense / expenseDaysCount) : 0;
  const largestExpenseTx = useMemo(
    () =>
      periodTxs
        .filter((t) => t.type === 'expense')
        .sort((a, b) => b.amount - a.amount)[0] || null,
    [periodTxs]
  );
  const top5ExpenseDays = useMemo(
    () => [...dailyTotals].filter((d) => d.expense > 0).sort((a, b) => b.expense - a.expense).slice(0, 5),
    [dailyTotals]
  );

  // Cơ cấu chi tiêu
  const categoryBreakdown = useMemo(() => {
    const map = new Map<string, { name: string; color: string; amount: number }>();
    for (const tx of periodTxs) {
      if (tx.type !== 'expense') continue;
      const cat = tx.category_id ? catMap.get(tx.category_id) : undefined;
      const key = cat?.id || 'uncategorized';
      const cur = map.get(key) || {
        name: cat?.name || 'Khác / Chưa phân loại',
        color: cat?.color || '#94A3B8',
        amount: 0,
      };
      cur.amount += tx.amount;
      map.set(key, cur);
    }
    return Array.from(map.values()).sort((a, b) => b.amount - a.amount);
  }, [periodTxs, catMap]);

  const pieGradient = useMemo(() => {
    if (periodExpense <= 0 || categoryBreakdown.length === 0) {
      return 'conic-gradient(#E5E7EB 0deg 360deg)';
    }
    let acc = 0;
    const stops = categoryBreakdown.map((item) => {
      const start = (acc / periodExpense) * 360;
      acc += item.amount;
      const end = (acc / periodExpense) * 360;
      return `${item.color} ${start.toFixed(1)}deg ${end.toFixed(1)}deg`;
    });
    return `conic-gradient(${stops.join(', ')})`;
  }, [categoryBreakdown, periodExpense]);

  // Phân bố tài sản
  const positiveWallets = useMemo(
    () => wallets.filter((w) => !w.is_excluded && w.balance > 0).sort((a, b) => b.balance - a.balance),
    [wallets]
  );
  const totalPositiveBalance = positiveWallets.reduce((s, w) => s + w.balance, 0);

  // So sánh kỳ
  const recent6Months = useMemo(
    () =>
      Array.from({ length: 6 }, (_, i) =>
        dayjs().subtract(5 - i, 'month').format('YYYY-MM')
      ),
    []
  );

  const compareSeries = useMemo(() => {
    const sorted = [...selectedCompareMonths].sort();
    return sorted.map((m) => {
      const list = transactions.filter((t) => dayjs(t.transacted_at).format('YYYY-MM') === m);
      const income = list.filter((t) => t.type === 'income').reduce((s, t) => s + t.amount, 0);
      const expense = list.filter((t) => t.type === 'expense').reduce((s, t) => s + t.amount, 0);
      return { month: m, label: `Tháng ${dayjs(m).format('M')}`, income, expense, net: income - expense };
    });
  }, [transactions, selectedCompareMonths]);

  const maxCompareBar = Math.max(
    1,
    ...compareSeries.flatMap((m) => [m.income, m.expense])
  );
  const compareIncomeTotal = compareSeries.reduce((s, m) => s + m.income, 0);
  const compareExpenseTotal = compareSeries.reduce((s, m) => s + m.expense, 0);
  const compareAvgExpense = compareSeries.length > 0 ? Math.round(compareExpenseTotal / compareSeries.length) : 0;

  const mask = (val: number) => (hideBalance ? '•••••• ₫' : formatVND(val));

  return (
    <div className="space-y-5 max-w-3xl mx-auto">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-2xl sm:text-3xl font-black tracking-tight">Báo Cáo & Phân Tích</h1>
        <button
          type="button"
          onClick={() => setHideBalance((v) => !v)}
          className="neo-btn bg-[#FACC15] px-3 py-2 rounded-xl text-xs font-black flex items-center gap-1.5 cursor-pointer"
        >
          {hideBalance ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
          {hideBalance ? 'Hiện số' : 'Ẩn số'}
        </button>
      </div>

      {/* Main tabs Tổng quan | So sánh kỳ */}
      <div className="grid grid-cols-2 gap-2.5">
        <button
          type="button"
          onClick={() => setMainTab('overview')}
          className={`py-2.5 rounded-2xl border border-slate-200/70 text-sm font-black flex items-center justify-center gap-2 cursor-pointer ${
            mainTab === 'overview' ? 'bg-white shadow-[0_6px_16px_-4px_rgba(31,21,66,0.12)]' : 'bg-[#F3F4F6] text-gray-600'
          }`}
        >
          <Clock className="w-4 h-4" />
          Tổng quan
        </button>
        <button
          type="button"
          onClick={() => setMainTab('compare')}
          className={`py-2.5 rounded-2xl border border-slate-200/70 text-sm font-black flex items-center justify-center gap-2 cursor-pointer ${
            mainTab === 'compare' ? 'bg-white shadow-[0_6px_16px_-4px_rgba(31,21,66,0.12)]' : 'bg-[#F3F4F6] text-gray-600'
          }`}
        >
          <ArrowLeftRight className="w-4 h-4" />
          So sánh kỳ
        </button>
      </div>

      {loading ? (
        <div className="neo-card rounded-2xl p-8 flex items-center justify-center gap-2 font-bold">
          <Loader2 className="w-5 h-5 animate-spin" />
          Đang tải...
        </div>
      ) : mainTab === 'overview' ? (
        <div className="space-y-5">
          {/* Period Pills */}
          <div className="flex flex-wrap gap-2">
            {[
              { id: 'week', label: 'Tuần này' },
              { id: 'this_month', label: 'Tháng này' },
              { id: 'last_month', label: 'Tháng trước' },
              { id: 'year', label: 'Năm nay' },
              { id: 'all', label: 'Tất cả' },
            ].map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setPeriod(p.id as PeriodFilter)}
                className={`px-3.5 py-1.5 rounded-xl border border-slate-200/70 text-xs font-black cursor-pointer ${
                  period === p.id ? 'bg-[#FACC15] shadow-sm' : 'bg-white'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          {/* DÒNG TIỀN THEO KỲ */}
          <NeoFolderCard tabLabel="DÒNG TIỀN THEO KỲ" tabColor="#22C55E">
            <div className="grid grid-cols-3 gap-2 text-center">
              <div>
                <p className="text-[11px] font-bold text-gray-500 uppercase">Tổng thu</p>
                <p className="text-sm sm:text-base font-black text-[#15803D] mt-0.5">{mask(periodIncome)}</p>
              </div>
              <div>
                <p className="text-[11px] font-bold text-gray-500 uppercase">Tổng chi</p>
                <p className="text-sm sm:text-base font-black text-[#B91C1C] mt-0.5">{mask(periodExpense)}</p>
              </div>
              <div>
                <p className="text-[11px] font-bold text-gray-500 uppercase">Thặng dư</p>
                <p className="text-sm sm:text-base font-black text-[#2563EB] mt-0.5">{mask(surplus)}</p>
              </div>
            </div>

            <div className="mt-4">
              <p className="text-xs font-bold text-center text-gray-600 mb-1.5">
                Tương quan Thu ({incomeShare}%) - Chi ({expenseShare}%)
              </p>
              <div className="w-full h-3 rounded-full border border-slate-200/70 overflow-hidden flex">
                <div className="bg-[#22C55E] h-full" style={{ width: `${incomeShare}%` }} />
                <div className="bg-[#FB7185] h-full" style={{ width: `${expenseShare}%` }} />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 mt-4">
              <div className="neo-card-sm rounded-xl p-3 text-center">
                <p className="text-[11px] font-bold text-gray-500 uppercase">Tỷ lệ tiết kiệm</p>
                <p className="text-lg font-black text-[#15803D] mt-0.5">{savingRate}%</p>
              </div>
              <div className="neo-card-sm rounded-xl p-3 text-center">
                <p className="text-[11px] font-bold text-gray-500 uppercase">Chi tiêu TB / ngày</p>
                <p className="text-lg font-black mt-0.5">{mask(avgExpensePerDay)}</p>
              </div>
            </div>
          </NeoFolderCard>

          {/* INSIGHTS CHI TIÊU */}
          <NeoFolderCard tabLabel="INSIGHTS CHI TIÊU" tabColor="#FB7185">
            <div className="grid grid-cols-2 gap-3">
              <div className="neo-card-sm rounded-xl p-3">
                <div className="w-7 h-7 rounded-lg bg-[#FFE4E6] border border-slate-200/70 flex items-center justify-center mb-2">
                  <TrendingUp className="w-4 h-4 text-[#B91C1C]" />
                </div>
                <p className="text-[10px] font-black uppercase text-gray-500">Ngày chi nhiều nhất</p>
                <p className="text-sm font-black text-[#B91C1C] mt-0.5">
                  {maxExpenseDay ? mask(maxExpenseDay.expense) : '0 ₫'}
                </p>
                <p className="text-[11px] font-medium text-gray-500">
                  {maxExpenseDay ? dayjs(maxExpenseDay.date).format('DD/MM/YYYY') : '—'}
                </p>
              </div>

              <div className="neo-card-sm rounded-xl p-3">
                <div className="w-7 h-7 rounded-lg bg-[#DCFCE7] border border-slate-200/70 flex items-center justify-center mb-2">
                  <TrendingDown className="w-4 h-4 text-[#15803D]" />
                </div>
                <p className="text-[10px] font-black uppercase text-gray-500">Ngày thu nhiều nhất</p>
                <p className="text-sm font-black text-[#15803D] mt-0.5">
                  {maxIncomeDay ? mask(maxIncomeDay.income) : '0 ₫'}
                </p>
                <p className="text-[11px] font-medium text-gray-500">
                  {maxIncomeDay ? dayjs(maxIncomeDay.date).format('DD/MM/YYYY') : '—'}
                </p>
              </div>

              <div className="neo-card-sm rounded-xl p-3">
                <div className="w-7 h-7 rounded-lg bg-[#E0F2FE] border border-slate-200/70 flex items-center justify-center mb-2">
                  <ShieldCheck className="w-4 h-4 text-[#2563EB]" />
                </div>
                <p className="text-[10px] font-black uppercase text-gray-500">Ngày không chi</p>
                <p className="text-sm font-black text-[#15803D] mt-0.5">{noSpendDaysCount}</p>
                <p className="text-[11px] font-medium text-gray-500">ngày trong kỳ</p>
              </div>

              <div className="neo-card-sm rounded-xl p-3">
                <p className="text-[10px] font-black uppercase text-gray-500 mt-9">TB ngày có chi</p>
                <p className="text-sm font-black mt-0.5">{mask(avgActiveSpendDay)}</p>
                <p className="text-[11px] font-medium text-gray-500">mỗi ngày có chi</p>
              </div>
            </div>

            {largestExpenseTx && (
              <div className="mt-3 neo-card-sm rounded-xl p-3 flex items-center justify-between gap-2 bg-[#F5F7FB]">
                <div className="min-w-0">
                  <p className="text-[10px] font-black uppercase text-gray-500">Khoản chi lớn nhất</p>
                  <p className="text-sm font-black truncate">{largestExpenseTx.note || 'Chi tiêu'}</p>
                  <p className="text-[11px] font-medium text-gray-500">
                    {dayjs(largestExpenseTx.transacted_at).format('DD/MM/YYYY')}
                  </p>
                </div>
                <p className="text-sm font-black text-[#B91C1C] shrink-0">
                  {mask(largestExpenseTx.amount)}
                </p>
              </div>
            )}
          </NeoFolderCard>

          {/* TOP NGÀY CHI NHIỀU NHẤT */}
          {top5ExpenseDays.length > 0 && (
            <NeoFolderCard tabLabel="TOP NGÀY CHI NHIỀU NHẤT" tabColor="#FB923C">
              <div className="space-y-2.5">
                {top5ExpenseDays.map((d, idx) => {
                  const maxVal = top5ExpenseDays[0]?.expense || 1;
                  const pct = Math.max(8, Math.round((d.expense / maxVal) * 100));
                  return (
                    <div key={d.date} className="space-y-1">
                      <div className="flex items-center justify-between text-xs font-bold">
                        <span>
                          <span className="px-1.5 py-0.5 rounded bg-[#FFE4E6] border border-slate-200/70 font-black mr-1.5">
                            #{idx + 1}
                          </span>
                          {dayjs(d.date).format('DD/MM/YYYY')}
                        </span>
                        <span className="font-black text-[#B91C1C]">{mask(d.expense)}</span>
                      </div>
                      <div className="w-full h-2 rounded-full bg-[#F3F4F6] border border-slate-200/70 overflow-hidden">
                        <div className="h-full bg-[#FB7185]" style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </NeoFolderCard>
          )}

          {/* CƠ CẤU CHI TIÊU */}
          <NeoFolderCard tabLabel="CƠ CẤU CHI TIÊU" tabColor="#FACC15">
            <div className="flex flex-col sm:flex-row items-center gap-6">
              <div className="relative w-44 h-44 rounded-full border border-slate-200/70 shadow-[0_6px_16px_-4px_rgba(31,21,66,0.12)] shrink-0 flex items-center justify-center" style={{ background: pieGradient }}>
                <div className="w-24 h-24 rounded-full bg-white border border-slate-200/70 flex flex-col items-center justify-center text-center px-2">
                  <span className="text-[10px] font-black uppercase text-gray-500">Tổng chi</span>
                  <span className="text-xs font-black">{hideBalance ? '••••' : formatCompactVND(periodExpense)}</span>
                  <span className="text-[10px] font-semibold text-gray-500">
                    {categoryBreakdown.length} danh mục
                  </span>
                </div>
              </div>

              <div className="flex-1 w-full space-y-2">
                {categoryBreakdown.length === 0 ? (
                  <p className="text-sm font-medium text-gray-500">Chưa có dữ liệu chi tiêu trong kỳ.</p>
                ) : (
                  categoryBreakdown.map((item) => {
                    const pct = periodExpense > 0 ? Math.round((item.amount / periodExpense) * 100) : 0;
                    return (
                      <div key={item.name} className="flex items-center justify-between gap-2 text-xs sm:text-sm">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className="w-3.5 h-3.5 rounded-sm border border-slate-200/70 shrink-0"
                            style={{ backgroundColor: item.color }}
                          />
                          <span className="font-bold truncate">{item.name}</span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="font-black">{mask(item.amount)}</span>
                          <span className="px-1.5 py-0.5 rounded bg-[#FEF9C3] border border-slate-200/70 text-[11px] font-black">
                            {pct}%
                          </span>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </NeoFolderCard>

          {/* PHÂN BỐ TÀI SẢN */}
          <NeoFolderCard tabLabel="PHÂN BỐ TÀI SẢN" tabColor="#38BDF8">
            <div className="space-y-2.5">
              {positiveWallets.length === 0 ? (
                <p className="text-sm font-medium text-gray-500">Chưa có nguồn tiền dương.</p>
              ) : (
                positiveWallets.map((w) => {
                  const pct = totalPositiveBalance > 0 ? Math.round((w.balance / totalPositiveBalance) * 100) : 0;
                  return (
                    <div key={w.id} className="space-y-1">
                      <div className="flex items-center justify-between text-xs font-bold">
                        <span className="flex items-center gap-2">
                          <span
                            className="w-2.5 h-2.5 rounded-full border border-slate-200/70"
                            style={{ backgroundColor: w.color }}
                          />
                          {w.name}
                        </span>
                        <span>
                          {mask(w.balance)} <span className="text-gray-500 ml-1">{pct}%</span>
                        </span>
                      </div>
                      <div className="w-full h-2 rounded-full bg-[#F3F4F6] border border-slate-200/70 overflow-hidden">
                        <div className="h-full" style={{ width: `${pct}%`, backgroundColor: w.color }} />
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </NeoFolderCard>
        </div>
      ) : (
        <div className="space-y-5">
          {/* Chọn các tháng so sánh */}
          <div className="flex flex-wrap gap-2">
            {recent6Months.map((m) => {
              const selected = selectedCompareMonths.includes(m);
              return (
                <button
                  key={m}
                  type="button"
                  onClick={() =>
                    setSelectedCompareMonths((prev) =>
                      prev.includes(m)
                        ? prev.length > 1
                          ? prev.filter((x) => x !== m)
                          : prev
                        : [...prev, m]
                    )
                  }
                  className={`px-3.5 py-1.5 rounded-xl border border-slate-200/70 text-xs font-black cursor-pointer ${
                    selected ? 'bg-[#FACC15] shadow-sm' : 'bg-white'
                  }`}
                >
                  Tháng {dayjs(m).format('M')}
                </button>
              );
            })}
          </div>

          <NeoFolderCard tabLabel="BIỂU ĐỒ THU CHI THEO THÁNG" tabColor="#6366F1" tabTextColor="#FFFFFF">
            <div className="flex items-center gap-4 text-xs font-bold mb-4">
              <span className="flex items-center gap-1.5">
                <span className="w-3 h-3 bg-[#22C55E] border border-slate-200/70 rounded-sm inline-block" />
                Thu nhập
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-3 h-3 bg-[#FB7185] border border-slate-200/70 rounded-sm inline-block" />
                Chi tiêu
              </span>
            </div>

            <div className="h-56 flex items-end justify-around gap-3 pt-4">
              {compareSeries.map((m) => (
                <div key={m.month} className="flex-1 flex flex-col items-center gap-2 h-full max-w-[100px]">
                  <div className="flex-1 w-full flex items-end justify-center gap-2">
                    <div
                      className="w-5 sm:w-7 bg-[#22C55E] border border-slate-200/70 rounded-t-lg"
                      style={{ height: `${Math.max(6, (m.income / maxCompareBar) * 100)}%` }}
                      title={`Thu: ${formatVND(m.income)}`}
                    />
                    <div
                      className="w-5 sm:w-7 bg-[#FB7185] border border-slate-200/70 rounded-t-lg"
                      style={{ height: `${Math.max(6, (m.expense / maxCompareBar) * 100)}%` }}
                      title={`Chi: ${formatVND(m.expense)}`}
                    />
                  </div>
                  <p className="text-xs font-black">{m.label}</p>
                </div>
              ))}
            </div>
          </NeoFolderCard>

          <NeoFolderCard tabLabel="TỔNG HỢP CÁC THÁNG ĐÃ CHỌN" tabColor="#FACC15">
            <div className="grid grid-cols-3 gap-2 text-center">
              <div>
                <p className="text-[11px] font-bold text-gray-500 uppercase">Tổng thu</p>
                <p className="text-sm sm:text-base font-black text-[#15803D] mt-0.5">{mask(compareIncomeTotal)}</p>
              </div>
              <div>
                <p className="text-[11px] font-bold text-gray-500 uppercase">Tổng chi</p>
                <p className="text-sm sm:text-base font-black text-[#B91C1C] mt-0.5">{mask(compareExpenseTotal)}</p>
              </div>
              <div>
                <p className="text-[11px] font-bold text-gray-500 uppercase">TB chi / tháng</p>
                <p className="text-sm sm:text-base font-black mt-0.5">{mask(compareAvgExpense)}</p>
              </div>
            </div>
          </NeoFolderCard>

          <NeoFolderCard tabLabel="CHI TIẾT TỪNG THÁNG" tabColor="#38BDF8">
            <div className="space-y-3">
              {compareSeries.map((m) => (
                <div key={m.month} className="neo-card-sm rounded-xl p-3">
                  <p className="font-black text-sm mb-2">{m.label}</p>
                  <div className="grid grid-cols-3 gap-2 text-xs">
                    <div>
                      <p className="text-gray-500 font-semibold">Thu</p>
                      <p className="font-black text-[#15803D]">{mask(m.income)}</p>
                    </div>
                    <div>
                      <p className="text-gray-500 font-semibold">Chi</p>
                      <p className="font-black text-[#B91C1C]">{mask(m.expense)}</p>
                    </div>
                    <div>
                      <p className="text-gray-500 font-semibold">Ròng</p>
                      <p className="font-black">{mask(m.net)}</p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </NeoFolderCard>
        </div>
      )}
    </div>
  );
}
