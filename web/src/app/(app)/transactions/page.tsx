import { Suspense } from 'react';
import { TransactionsClient } from '@/components/TransactionsClient';

export default function TransactionsPage() {
  return (
    <Suspense fallback={<div className="neo-card rounded-2xl p-8 text-center font-bold">Đang tải...</div>}>
      <TransactionsClient />
    </Suspense>
  );
}
