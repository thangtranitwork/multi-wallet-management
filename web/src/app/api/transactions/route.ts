import { NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { requireApiUser } from '@/lib/auth';
import { getDb } from '@/lib/mongodb';
import type { PlannedExpenseDoc, TransactionDoc, WalletDoc } from '@/lib/types';

const creditPlanSchema = z.object({
  enabled: z.boolean(),
  installment_count: z.number().int().min(1).max(60).default(1),
  fee_per_installment: z.number().finite().min(0).default(0),
  first_due_date: z.string().min(1),
  repay_wallet_id: z.string().nullable().optional(),
});

const createTxSchema = z.object({
  type: z.enum(['expense', 'income', 'transfer']),
  amount: z.number().finite().positive('Số tiền phải lớn hơn 0'),
  wallet_id: z.string().min(1, 'Vui lòng chọn ví'),
  to_wallet_id: z.string().nullable().optional(),
  category_id: z.string().nullable().optional(),
  note: z.string().max(500).nullable().optional(),
  transacted_at: z.string().optional(),
  is_amortized: z.number().int().min(0).max(1).optional(),
  image_uris: z.array(z.string().url()).max(5).nullable().optional(),
  credit_plan: creditPlanSchema.optional(),
});

export async function GET(request: Request) {
  const auth = await requireApiUser();
  if (auth.error) return auth.error;

  const { searchParams } = new URL(request.url);
  const walletId = searchParams.get('wallet_id');
  const limit = Math.min(Number(searchParams.get('limit') || 50), 1000);

  const filter: Record<string, unknown> = { userId: auth.user.id };
  if (walletId) {
    filter.$or = [{ wallet_id: walletId }, { to_wallet_id: walletId }];
  }

  const db = await getDb();
  const transactions = await db
    .collection<TransactionDoc>('transactions')
    .find(filter, { projection: { _id: 0 } })
    .sort({ transacted_at: -1, created_at: -1 })
    .limit(limit)
    .toArray();

  return NextResponse.json({ transactions });
}

export async function POST(request: Request) {
  const auth = await requireApiUser();
  if (auth.error) return auth.error;

  const body = await request.json();
  const parsed = createTxSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Dữ liệu giao dịch không hợp lệ' },
      { status: 400 }
    );
  }

  const data = parsed.data;
  if (data.type === 'transfer' && (!data.to_wallet_id || data.to_wallet_id === data.wallet_id)) {
    return NextResponse.json(
      { error: 'Chuyển tiền cần chọn ví đích khác ví nguồn.' },
      { status: 400 }
    );
  }

  const db = await getDb();
  const walletsCol = db.collection<WalletDoc>('wallets');
  const sourceWallet = await walletsCol.findOne({ userId: auth.user.id, id: data.wallet_id });
  if (!sourceWallet) {
    return NextResponse.json({ error: 'Không tìm thấy ví nguồn.' }, { status: 404 });
  }

  if (data.type === 'transfer' && data.to_wallet_id) {
    const destWallet = await walletsCol.findOne({ userId: auth.user.id, id: data.to_wallet_id });
    if (!destWallet) {
      return NextResponse.json({ error: 'Không tìm thấy ví đích.' }, { status: 404 });
    }
  }

  const now = new Date().toISOString();
  const tx: TransactionDoc = {
    id: randomUUID(),
    userId: auth.user.id,
    type: data.type,
    amount: data.amount,
    wallet_id: data.wallet_id,
    to_wallet_id: data.type === 'transfer' ? data.to_wallet_id || null : null,
    category_id: data.type === 'transfer' ? null : data.category_id || null,
    note: data.note?.trim() || null,
    transacted_at: data.transacted_at || now,
    created_at: now,
    is_amortized: data.is_amortized || 0,
    image_uris: data.image_uris && data.image_uris.length > 0 ? data.image_uris : null,
  };

  await db.collection<TransactionDoc>('transactions').insertOne(tx);

  // Cập nhật số dư ví
  if (data.type === 'expense') {
    await walletsCol.updateOne(
      { userId: auth.user.id, id: data.wallet_id },
      { $inc: { balance: -data.amount } }
    );
  } else if (data.type === 'income') {
    await walletsCol.updateOne(
      { userId: auth.user.id, id: data.wallet_id },
      { $inc: { balance: data.amount } }
    );
  } else if (data.type === 'transfer' && data.to_wallet_id) {
    await Promise.all([
      walletsCol.updateOne(
        { userId: auth.user.id, id: data.wallet_id },
        { $inc: { balance: -data.amount } }
      ),
      walletsCol.updateOne(
        { userId: auth.user.id, id: data.to_wallet_id },
        { $inc: { balance: data.amount } }
      ),
    ]);
  }

  // Tạo kế hoạch dự chi / trả góp thẻ tín dụng nếu được bật
  if (data.type === 'expense' && sourceWallet.type === 'credit' && data.credit_plan?.enabled) {
    const count = data.credit_plan.installment_count;
    const fee = data.credit_plan.fee_per_installment;
    const principalPerTerm = Math.round(data.amount / count);
    const baseDate = new Date(data.credit_plan.first_due_date);
    const plans: PlannedExpenseDoc[] = [];

    for (let i = 0; i < count; i++) {
      const target = new Date(baseDate);
      target.setMonth(target.getMonth() + i);
      const targetDate = target.toISOString().slice(0, 10);
      const baseTitle = data.note?.trim() || `Thanh toán ${sourceWallet.name}`;
      plans.push({
        id: randomUUID(),
        userId: auth.user.id,
        title: count > 1 ? `${baseTitle} (${i + 1}/${count})` : baseTitle,
        amount: principalPerTerm + fee,
        target_date: targetDate,
        wallet_id: data.credit_plan.repay_wallet_id || null,
        to_wallet_id: sourceWallet.id,
        category_id: data.category_id || null,
        planned_type: 'credit_payment',
        installment_current: count > 1 ? i + 1 : null,
        installment_total: count > 1 ? count : null,
        fee,
        parent_tx_id: tx.id,
        status: 'pending',
        actual_amount: null,
        note: sourceWallet.name,
        created_at: now,
      });
    }

    if (plans.length > 0) {
      await db.collection<PlannedExpenseDoc>('planned_expenses').insertMany(plans);
    }
  }

  return NextResponse.json({ transaction: tx }, { status: 201 });
}
