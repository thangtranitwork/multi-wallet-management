import type { CategoryType, WalletType } from './types';

export const WALLET_TYPES: Array<{ id: WalletType; name: string; defaultColor: string }> = [
  { id: 'cash', name: 'Tiền mặt', defaultColor: '#10B981' },
  { id: 'bank', name: 'Ngân hàng', defaultColor: '#22C55E' },
  { id: 'e_wallet', name: 'Ví điện tử', defaultColor: '#14B8A6' },
  { id: 'credit', name: 'Thẻ tín dụng', defaultColor: '#F59E0B' },
  { id: 'savings', name: 'Tiết kiệm / Đầu tư', defaultColor: '#6366F1' },
];

export const WALLET_TYPE_LABELS: Record<WalletType, string> = {
  cash: 'Tiền mặt',
  bank: 'Ngân hàng',
  e_wallet: 'Ví điện tử',
  credit: 'Thẻ tín dụng',
  savings: 'Tiết kiệm / Đầu tư',
};

export const WALLET_COLORS = [
  '#22C55E',
  '#FACC15',
  '#38BDF8',
  '#FB7185',
  '#A855F7',
  '#84CC16',
  '#FB923C',
  '#6366F1',
];

export const DEFAULT_CATEGORIES: Array<{
  id: string;
  name: string;
  type: CategoryType;
  icon: string;
  color: string;
}> = [
  { id: 'cat_food', name: 'Ăn uống', type: 'expense', icon: 'restaurant-outline', color: '#F97316' },
  { id: 'cat_coffee', name: 'Cà phê & Đồ uống', type: 'expense', icon: 'cafe-outline', color: '#B45309' },
  { id: 'cat_transport', name: 'Đi lại & Xăng xe', type: 'expense', icon: 'car-outline', color: '#3B82F6' },
  { id: 'cat_shopping', name: 'Mua sắm', type: 'expense', icon: 'cart-outline', color: '#EC4899' },
  { id: 'cat_bill', name: 'Hóa đơn & Tiện ích', type: 'expense', icon: 'flash-outline', color: '#EAB308' },
  { id: 'cat_home', name: 'Nhà cửa', type: 'expense', icon: 'home-outline', color: '#14B8A6' },
  { id: 'cat_entertainment', name: 'Giải trí', type: 'expense', icon: 'game-controller-outline', color: '#8B5CF6' },
  { id: 'cat_health', name: 'Sức khỏe & Y tế', type: 'expense', icon: 'medkit-outline', color: '#EF4444' },
  { id: 'cat_education', name: 'Học tập & Sách', type: 'expense', icon: 'book-outline', color: '#6366F1' },
  { id: 'cat_other_exp', name: 'Chi tiêu khác', type: 'expense', icon: 'ellipsis-horizontal-outline', color: '#64748B' },
  { id: 'cat_salary', name: 'Tiền lương', type: 'income', icon: 'cash-outline', color: '#10B981' },
  { id: 'cat_bonus', name: 'Thưởng & Tip', type: 'income', icon: 'gift-outline', color: '#06B6D4' },
  { id: 'cat_investment', name: 'Đầu tư & Cổ tức', type: 'income', icon: 'trending-up-outline', color: '#8B5CF6' },
  { id: 'cat_other_inc', name: 'Thu nhập khác', type: 'income', icon: 'wallet-outline', color: '#22C55E' },
];

export function formatVND(amount: number): string {
  const isNegative = amount < 0;
  const formatted = Math.abs(Math.round(amount)).toLocaleString('vi-VN');
  return `${isNegative ? '-' : ''}${formatted} ₫`;
}

export function formatCompactVND(amount: number): string {
  const isNegative = amount < 0;
  const absAmount = Math.abs(amount);
  if (absAmount >= 1_000_000_000) {
    return `${isNegative ? '-' : ''}${(absAmount / 1_000_000_000).toFixed(2)} Tỷ`;
  }
  if (absAmount >= 1_000_000) {
    return `${isNegative ? '-' : ''}${(absAmount / 1_000_000).toFixed(1)} Tr`;
  }
  if (absAmount >= 1_000) {
    return `${isNegative ? '-' : ''}${(absAmount / 1_000).toFixed(0)} K`;
  }
  return `${isNegative ? '-' : ''}${Math.round(absAmount).toLocaleString('vi-VN')} ₫`;
}
