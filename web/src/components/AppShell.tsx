'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Home,
  Wallet,
  ReceiptText,
  Users,
  CalendarClock,
  PieChart,
  Split,
  Settings,
  Sparkles,
  LogOut,
  Plus,
} from 'lucide-react';
import type { SessionUser } from '@/lib/types';

const DESKTOP_NAV_ITEMS = [
  { href: '/dashboard', label: 'Tổng quan', icon: Home, activeBg: 'bg-[#EDE9FE] text-[#351C6A]' },
  { href: '/wallets', label: 'Ví tiền', icon: Wallet, activeBg: 'bg-[#D9F5EE] text-[#0F766E]' },
  { href: '/transactions', label: 'Giao dịch', icon: ReceiptText, activeBg: 'bg-[#E0F2FE] text-[#0369A1]' },
  { href: '/debts', label: 'Sổ nợ', icon: Users, activeBg: 'bg-[#FFE4EA] text-[#BE123C]' },
  { href: '/planned', label: 'Dự chi', icon: CalendarClock, activeBg: 'bg-[#FFEDD5] text-[#C2410C]' },
  { href: '/split-bill', label: 'Chia tiền', icon: Split, activeBg: 'bg-[#ECFCCB] text-[#3F6212]' },
  { href: '/analytics', label: 'Báo cáo', icon: PieChart, activeBg: 'bg-[#F3E8FF] text-[#6B21A8]' },
  { href: '/ai', label: 'Trợ lý AI', icon: Sparkles, activeBg: 'bg-[#351C6A] text-white' },
  { href: '/settings', label: 'Cài đặt', icon: Settings, activeBg: 'bg-[#F1F4F8] text-[#161822]' },
];

export function AppShell({
  user,
  children,
}: {
  user: SessionUser;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();

  async function handleLogout() {
    await fetch('/api/auth/logout', { method: 'POST' });
    router.push('/login');
    router.refresh();
  }

  const isActive = (href: string) => pathname === href || pathname.startsWith(`${href}/`);

  return (
    <div className="min-h-screen flex flex-col md:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex md:w-64 md:min-h-screen bg-white/85 backdrop-blur-md border-r border-slate-200/70 p-5 flex-col justify-between gap-4 print:hidden">
        <div>
          <div className="flex items-center gap-3 mb-6">
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-[#351C6A] to-[#6D28D9] shadow-[0_8px_20px_-4px_rgba(53,28,106,0.4)] flex items-center justify-center">
              <Wallet className="w-5 h-5 text-white" strokeWidth={2.25} />
            </div>
            <div>
              <p className="font-extrabold text-lg leading-tight text-[#161822]">Ví Của Tôi</p>
              <p className="text-xs font-medium text-slate-400">Quản lý chi tiêu</p>
            </div>
          </div>

          <nav className="flex flex-col gap-1.5">
            {DESKTOP_NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = isActive(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-sm whitespace-nowrap transition ${
                    active
                      ? `${item.activeBg} font-bold shadow-[0_4px_12px_-4px_rgba(31,21,66,0.12)]`
                      : 'text-slate-500 font-semibold hover:bg-slate-100/80 hover:text-slate-900'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" strokeWidth={2.25} />
                  {item.label}
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="pt-4 border-t border-slate-200/70 flex flex-col gap-2.5">
          <div className="min-w-0 px-1">
            <p className="text-sm font-bold text-[#161822] truncate">{user.name}</p>
            <p className="text-xs font-medium text-slate-400 truncate">{user.email}</p>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="neo-btn bg-[#FFE4EA] text-[#BE123C] px-3 py-2.5 rounded-2xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" strokeWidth={2.25} />
            Đăng xuất
          </button>
        </div>
      </aside>

      <main className="flex-1 px-4 pt-5 pb-28 md:p-8 max-w-5xl w-full mx-auto">
        {children}
      </main>

      {/* Floating AI Copilot button on mobile */}
      {!isActive('/ai') && (
        <Link
          href="/ai"
          aria-label="Trợ lý AI"
          className="md:hidden fixed right-4 bottom-24 z-30 w-12 h-12 rounded-full bg-gradient-to-br from-[#351C6A] to-[#7C3AED] shadow-[0_10px_24px_-4px_rgba(53,28,106,0.45)] flex items-center justify-center active:scale-95 transition print:hidden"
        >
          <Sparkles className="w-5 h-5 text-white" strokeWidth={2.25} />
        </Link>
      )}

      {/* Mobile Floating Bottom Tab Bar */}
      <nav
        aria-label="Điều hướng chính"
        className="md:hidden fixed bottom-3 left-3 right-3 z-40 rounded-[28px] bg-white/95 backdrop-blur-md border border-slate-100 shadow-[0_14px_34px_-6px_rgba(31,21,66,0.16)] px-2 pb-[max(0.4rem,env(safe-area-inset-bottom))] pt-1.5 print:hidden"
      >
        <div className="grid grid-cols-5 items-center max-w-md mx-auto">
          <Link
            href="/dashboard"
            className={`flex flex-col items-center gap-0.5 py-1.5 text-[10px] font-semibold transition ${
              isActive('/dashboard') ? 'text-[#351C6A] font-bold' : 'text-slate-400'
            }`}
          >
            <span
              className={`p-1.5 rounded-full transition ${
                isActive('/dashboard') ? 'bg-[#EDE9FE]' : ''
              }`}
            >
              <Home className="w-4 h-4" strokeWidth={2.25} />
            </span>
            Tổng quan
          </Link>

          <Link
            href="/wallets"
            className={`flex flex-col items-center gap-0.5 py-1.5 text-[10px] font-semibold transition ${
              isActive('/wallets') ? 'text-[#351C6A] font-bold' : 'text-slate-400'
            }`}
          >
            <span
              className={`p-1.5 rounded-full transition ${
                isActive('/wallets') ? 'bg-[#EDE9FE]' : ''
              }`}
            >
              <Wallet className="w-4 h-4" strokeWidth={2.25} />
            </span>
            Ví tiền
          </Link>

          <div className="flex justify-center -mt-5">
            <Link
              href="/transactions?new=1"
              aria-label="Ghi chép giao dịch"
              className="w-13 h-13 rounded-full bg-gradient-to-br from-[#351C6A] to-[#6D28D9] shadow-[0_10px_24px_-4px_rgba(53,28,106,0.45)] flex items-center justify-center active:scale-95 transition"
            >
              <Plus className="w-6 h-6 text-white" strokeWidth={2.75} />
            </Link>
          </div>

          <Link
            href="/debts"
            className={`flex flex-col items-center gap-0.5 py-1.5 text-[10px] font-semibold transition ${
              isActive('/debts') ? 'text-[#351C6A] font-bold' : 'text-slate-400'
            }`}
          >
            <span
              className={`p-1.5 rounded-full transition ${
                isActive('/debts') ? 'bg-[#EDE9FE]' : ''
              }`}
            >
              <Users className="w-4 h-4" strokeWidth={2.25} />
            </span>
            Sổ nợ
          </Link>

          <Link
            href="/transactions"
            className={`flex flex-col items-center gap-0.5 py-1.5 text-[10px] font-semibold transition ${
              isActive('/transactions') ? 'text-[#351C6A] font-bold' : 'text-slate-400'
            }`}
          >
            <span
              className={`p-1.5 rounded-full transition ${
                isActive('/transactions') ? 'bg-[#EDE9FE]' : ''
              }`}
            >
              <ReceiptText className="w-4 h-4" strokeWidth={2.25} />
            </span>
            Giao dịch
          </Link>
        </div>
      </nav>
    </div>
  );
}
