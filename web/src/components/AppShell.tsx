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
  { href: '/dashboard', label: 'Tổng quan', icon: Home, activeBg: 'bg-[#FACC15]' },
  { href: '/wallets', label: 'Ví tiền', icon: Wallet, activeBg: 'bg-[#22C55E]' },
  { href: '/transactions', label: 'Giao dịch', icon: ReceiptText, activeBg: 'bg-[#38BDF8]' },
  { href: '/debts', label: 'Sổ nợ', icon: Users, activeBg: 'bg-[#FB7185]' },
  { href: '/planned', label: 'Dự chi', icon: CalendarClock, activeBg: 'bg-[#FB923C]' },
  { href: '/split-bill', label: 'Chia tiền', icon: Split, activeBg: 'bg-[#84CC16]' },
  { href: '/analytics', label: 'Báo cáo', icon: PieChart, activeBg: 'bg-[#A855F7]' },
  { href: '/ai', label: 'Trợ lý AI', icon: Sparkles, activeBg: 'bg-[#38BDF8]' },
  { href: '/settings', label: 'Cài đặt', icon: Settings, activeBg: 'bg-[#E2E8F0]' },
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
    <div className="min-h-screen flex flex-col md:flex-row bg-[#FAF8F5]">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex md:w-64 md:min-h-screen bg-white border-r-[2.5px] border-black p-4 flex-col justify-between gap-4 print:hidden">
        <div>
          <div className="flex items-center gap-3 mb-5">
            <div className="w-10 h-10 rounded-xl bg-[#FACC15] border-2 border-black shadow-[2px_2px_0_#000] flex items-center justify-center">
              <Wallet className="w-5 h-5 text-black" strokeWidth={2.5} />
            </div>
            <div>
              <p className="font-black text-lg leading-tight">Ví Của Tôi</p>
              <p className="text-[11px] font-semibold text-gray-500">Quản lý chi tiêu</p>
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
                  className={`flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-sm font-bold whitespace-nowrap transition ${
                    active
                      ? `${item.activeBg} border-2 border-black shadow-[3px_3px_0_#000]`
                      : 'border-2 border-transparent hover:border-black hover:bg-[#F3F4F6]'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" strokeWidth={2.5} />
                  {item.label}
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="pt-3 border-t-2 border-black flex flex-col gap-2">
          <div className="min-w-0">
            <p className="text-sm font-black truncate">{user.name}</p>
            <p className="text-xs font-medium text-gray-500 truncate">{user.email}</p>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="neo-btn bg-[#FFE4E6] px-3 py-2 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" strokeWidth={2.5} />
            Đăng xuất
          </button>
        </div>
      </aside>

      <main className="flex-1 px-4 pt-4 pb-24 md:p-8 max-w-5xl w-full mx-auto">
        {children}
      </main>

      {/* Floating AI Copilot button on mobile */}
      {!isActive('/ai') && (
        <Link
          href="/ai"
          aria-label="Trợ lý AI"
          className="md:hidden fixed right-4 bottom-20 z-30 w-12 h-12 rounded-full bg-[#38BDF8] border-[2.5px] border-black shadow-[3px_3px_0_#000] flex items-center justify-center active:translate-x-[2px] active:translate-y-[2px] print:hidden"
        >
          <Sparkles className="w-5 h-5 text-black" strokeWidth={2.5} />
        </Link>
      )}

      {/* Mobile Bottom Tab Bar - Khớp 5 tab của bản mobile */}
      <nav
        aria-label="Điều hướng chính"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white border-t-[2.5px] border-black px-2 pb-[max(0.45rem,env(safe-area-inset-bottom))] pt-1.5 print:hidden"
      >
        <div className="grid grid-cols-5 items-end max-w-md mx-auto">
          <Link
            href="/dashboard"
            className={`flex flex-col items-center gap-0.5 py-1 text-[11px] font-bold ${
              isActive('/dashboard') ? 'text-black font-black' : 'text-gray-500'
            }`}
          >
            <span
              className={`px-2.5 py-1 rounded-xl ${
                isActive('/dashboard') ? 'bg-[#DCFCE7] border-2 border-black' : ''
              }`}
            >
              <Home className="w-4 h-4" strokeWidth={2.5} />
            </span>
            Tổng quan
          </Link>

          <Link
            href="/wallets"
            className={`flex flex-col items-center gap-0.5 py-1 text-[11px] font-bold ${
              isActive('/wallets') ? 'text-black font-black' : 'text-gray-500'
            }`}
          >
            <span
              className={`px-2.5 py-1 rounded-xl ${
                isActive('/wallets') ? 'bg-[#DCFCE7] border-2 border-black' : ''
              }`}
            >
              <Wallet className="w-4 h-4" strokeWidth={2.5} />
            </span>
            Ví tiền
          </Link>

          <div className="flex justify-center -mt-6">
            <Link
              href="/transactions?new=1"
              aria-label="Ghi chép giao dịch"
              className="w-13 h-13 rounded-2xl bg-[#FACC15] border-[2.5px] border-black shadow-[3px_3px_0_#000] flex items-center justify-center active:translate-x-[2px] active:translate-y-[2px] active:shadow-[1px_1px_0_#000]"
            >
              <Plus className="w-7 h-7 text-black" strokeWidth={3} />
            </Link>
          </div>

          <Link
            href="/debts"
            className={`flex flex-col items-center gap-0.5 py-1 text-[11px] font-bold ${
              isActive('/debts') ? 'text-black font-black' : 'text-gray-500'
            }`}
          >
            <span
              className={`px-2.5 py-1 rounded-xl ${
                isActive('/debts') ? 'bg-[#DCFCE7] border-2 border-black' : ''
              }`}
            >
              <Users className="w-4 h-4" strokeWidth={2.5} />
            </span>
            Sổ nợ
          </Link>

          <Link
            href="/transactions"
            className={`flex flex-col items-center gap-0.5 py-1 text-[11px] font-bold ${
              isActive('/transactions') ? 'text-black font-black' : 'text-gray-500'
            }`}
          >
            <span
              className={`px-2.5 py-1 rounded-xl ${
                isActive('/transactions') ? 'bg-[#DCFCE7] border-2 border-black' : ''
              }`}
            >
              <ReceiptText className="w-4 h-4" strokeWidth={2.5} />
            </span>
            Giao dịch
          </Link>
        </div>
      </nav>
    </div>
  );
}
