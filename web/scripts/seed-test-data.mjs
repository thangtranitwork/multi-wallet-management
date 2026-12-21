import { MongoClient } from 'mongodb';
import dayjs from 'dayjs';

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/multi_wallet_web';
const DB_NAME = process.env.MONGODB_DB || 'multi_wallet_web';

async function main() {
  const client = new MongoClient(MONGODB_URI, { serverSelectionTimeoutMS: 5000 });
  await client.connect();
  const db = client.db(DB_NAME);

  const targetEmail = process.argv[2];
  const user = targetEmail
    ? await db.collection('users').findOne({ email: targetEmail.toLowerCase() })
    : await db.collection('users').findOne({}, { sort: { created_at: 1 } });

  if (!user) {
    console.error('Không tìm thấy tài khoản nào trong DB để seed.');
    process.exit(1);
  }

  const userId = user.id;
  const now = dayjs();

  const wallets = [
    {
      id: 'seed_w_cash',
      userId,
      name: 'Tiền mặt',
      type: 'cash',
      balance: 2450000,
      credit_limit: 0,
      currency: 'VND',
      color: '#22C55E',
      icon: 'cash-outline',
      is_excluded: 0,
      note: 'Ví tiền mặt hàng ngày',
      created_at: now.subtract(60, 'day').toISOString(),
    },
    {
      id: 'seed_w_momo',
      userId,
      name: 'Ví MoMo',
      type: 'e_wallet',
      balance: 830650,
      credit_limit: 0,
      currency: 'VND',
      color: '#FB7185',
      icon: 'phone-portrait-outline',
      is_excluded: 0,
      bank_bin: '971025',
      bank_account: '0367854658',
      created_at: now.subtract(60, 'day').toISOString(),
    },
    {
      id: 'seed_w_mb',
      userId,
      name: 'MB',
      type: 'bank',
      balance: 12500000,
      credit_limit: 0,
      currency: 'VND',
      color: '#38BDF8',
      icon: 'business-outline',
      is_excluded: 0,
      bank_bin: '970422',
      bank_account: '0367854658',
      created_at: now.subtract(60, 'day').toISOString(),
    },
    {
      id: 'seed_w_tcb',
      userId,
      name: 'Techcombank',
      type: 'bank',
      balance: 28600000,
      credit_limit: 0,
      currency: 'VND',
      color: '#FB7185',
      icon: 'business-outline',
      is_excluded: 0,
      bank_bin: '970407',
      bank_account: '19036785465801',
      created_at: now.subtract(60, 'day').toISOString(),
    },
    {
      id: 'seed_w_spay',
      userId,
      name: 'SPayLater',
      type: 'credit',
      balance: -1650000,
      credit_limit: 10000000,
      currency: 'VND',
      color: '#FACC15',
      icon: 'card-outline',
      is_excluded: 0,
      statement_day: 15,
      due_day: 30,
      created_at: now.subtract(60, 'day').toISOString(),
    },
  ];

  const transactions = [
    // Tháng hiện tại
    {
      id: 'seed_tx_01',
      userId,
      type: 'income',
      amount: 24000000,
      wallet_id: 'seed_w_tcb',
      category_id: 'cat_salary',
      note: 'Lương tháng 12',
      transacted_at: now.date(5).hour(9).minute(30).toISOString(),
      created_at: now.date(5).toISOString(),
    },
    {
      id: 'seed_tx_02',
      userId,
      type: 'expense',
      amount: 3800000,
      wallet_id: 'seed_w_tcb',
      category_id: 'cat_home',
      note: 'Tiền phòng & điện nước',
      transacted_at: now.date(6).hour(10).minute(15).toISOString(),
      created_at: now.date(6).toISOString(),
    },
    {
      id: 'seed_tx_03',
      userId,
      type: 'expense',
      amount: 65000,
      wallet_id: 'seed_w_momo',
      category_id: 'cat_coffee',
      note: 'Cà phê sáng với team',
      transacted_at: now.subtract(2, 'day').hour(8).minute(45).toISOString(),
      created_at: now.subtract(2, 'day').toISOString(),
    },
    {
      id: 'seed_tx_04',
      userId,
      type: 'expense',
      amount: 420000,
      wallet_id: 'seed_w_momo',
      category_id: 'cat_shopping',
      note: 'Mua dép & đồ dùng',
      transacted_at: now.subtract(1, 'day').hour(17).minute(14).toISOString(),
      created_at: now.subtract(1, 'day').toISOString(),
    },
    {
      id: 'seed_tx_05',
      userId,
      type: 'expense',
      amount: 145000,
      wallet_id: 'seed_w_momo',
      category_id: 'cat_food',
      note: 'Bún bò & trà đào',
      transacted_at: now.subtract(1, 'day').hour(12).minute(30).toISOString(),
      created_at: now.subtract(1, 'day').toISOString(),
    },
    {
      id: 'seed_tx_06',
      userId,
      type: 'expense',
      amount: 120000,
      wallet_id: 'seed_w_cash',
      category_id: 'cat_transport',
      note: 'Thay nhớt & đổ xăng',
      transacted_at: now.subtract(1, 'day').hour(9).minute(52).toISOString(),
      created_at: now.subtract(1, 'day').toISOString(),
    },
    {
      id: 'seed_tx_07',
      userId,
      type: 'expense',
      amount: 199000,
      wallet_id: 'seed_w_momo',
      category_id: 'cat_bill',
      note: 'Gia hạn gói Internet Viettel',
      transacted_at: now.hour(6).minute(27).toISOString(),
      created_at: now.toISOString(),
    },
    {
      id: 'seed_tx_08',
      userId,
      type: 'income',
      amount: 2500000,
      wallet_id: 'seed_w_mb',
      category_id: 'cat_bonus',
      note: 'Thưởng dự án cuối năm',
      transacted_at: now.subtract(4, 'day').hour(15).minute(0).toISOString(),
      created_at: now.subtract(4, 'day').toISOString(),
    },
    {
      id: 'seed_tx_09',
      userId,
      type: 'expense',
      amount: 1650000,
      wallet_id: 'seed_w_spay',
      category_id: 'cat_shopping',
      note: 'Balo Dây Rút SAIGONSWAGGER',
      transacted_at: now.subtract(5, 'day').hour(20).minute(10).toISOString(),
      created_at: now.subtract(5, 'day').toISOString(),
    },
    // Tháng trước
    {
      id: 'seed_tx_10',
      userId,
      type: 'income',
      amount: 23500000,
      wallet_id: 'seed_w_tcb',
      category_id: 'cat_salary',
      note: 'Lương tháng trước',
      transacted_at: now.subtract(1, 'month').date(5).toISOString(),
      created_at: now.subtract(1, 'month').date(5).toISOString(),
    },
    {
      id: 'seed_tx_11',
      userId,
      type: 'expense',
      amount: 3800000,
      wallet_id: 'seed_w_tcb',
      category_id: 'cat_home',
      note: 'Tiền phòng tháng trước',
      transacted_at: now.subtract(1, 'month').date(7).toISOString(),
      created_at: now.subtract(1, 'month').date(7).toISOString(),
    },
    {
      id: 'seed_tx_12',
      userId,
      type: 'expense',
      amount: 4200000,
      wallet_id: 'seed_w_mb',
      category_id: 'cat_food',
      note: 'Ăn uống tháng trước',
      transacted_at: now.subtract(1, 'month').date(15).toISOString(),
      created_at: now.subtract(1, 'month').date(15).toISOString(),
    },
    {
      id: 'seed_tx_13',
      userId,
      type: 'expense',
      amount: 2900000,
      wallet_id: 'seed_w_mb',
      category_id: 'cat_entertainment',
      note: 'Du lịch cuối tuần',
      transacted_at: now.subtract(1, 'month').date(21).toISOString(),
      created_at: now.subtract(1, 'month').date(21).toISOString(),
    },
    // 2 tháng trước
    {
      id: 'seed_tx_14',
      userId,
      type: 'income',
      amount: 22000000,
      wallet_id: 'seed_w_tcb',
      category_id: 'cat_salary',
      note: 'Lương 2 tháng trước',
      transacted_at: now.subtract(2, 'month').date(5).toISOString(),
      created_at: now.subtract(2, 'month').date(5).toISOString(),
    },
    {
      id: 'seed_tx_15',
      userId,
      type: 'expense',
      amount: 8500000,
      wallet_id: 'seed_w_tcb',
      category_id: 'cat_shopping',
      note: 'Mua màn hình làm việc',
      transacted_at: now.subtract(2, 'month').date(14).toISOString(),
      created_at: now.subtract(2, 'month').date(14).toISOString(),
    },
  ];

  const contacts = [
    {
      id: 'seed_c_1',
      userId,
      name: 'Anh Vũ',
      phone: '0987654321',
      note: 'Đồng nghiệp',
      created_at: now.subtract(20, 'day').toISOString(),
    },
    {
      id: 'seed_c_2',
      userId,
      name: 'Tú',
      phone: '0912345678',
      note: 'Bạn đại học',
      created_at: now.subtract(15, 'day').toISOString(),
    },
  ];

  const debts = [
    {
      id: 'seed_d_1',
      userId,
      type: 'lend',
      person_name: 'Anh Vũ',
      person_phone: '0987654321',
      initial_amount: 320000,
      remaining_amount: 320000,
      wallet_id: 'seed_w_momo',
      due_date: now.add(7, 'day').format('YYYY-MM-DD'),
      status: 'active',
      note: 'Tách từ: Ăn vặt Hồng Bé - Snack Tá Lả Mix Vị',
      created_at: now.toISOString(),
    },
    {
      id: 'seed_d_2',
      userId,
      type: 'lend',
      person_name: 'Tú',
      person_phone: '0912345678',
      initial_amount: 1000000,
      remaining_amount: 600000,
      wallet_id: 'seed_w_mb',
      due_date: now.add(12, 'day').format('YYYY-MM-DD'),
      status: 'partially_paid',
      note: 'Đặt vé xe chung',
      created_at: now.subtract(2, 'day').toISOString(),
    },
    {
      id: 'seed_d_3',
      userId,
      type: 'borrow',
      person_name: 'Minh',
      initial_amount: 500000,
      remaining_amount: 500000,
      wallet_id: 'seed_w_cash',
      due_date: now.add(5, 'day').format('YYYY-MM-DD'),
      status: 'active',
      note: 'Tiền cầu lông tháng 12',
      created_at: now.subtract(3, 'day').toISOString(),
    },
  ];

  const planned = [
    {
      id: 'seed_p_1',
      userId,
      title: 'Balo Dây Rút SAIGONSWAGGER (1/3)',
      amount: 550000,
      target_date: now.add(24, 'day').format('YYYY-MM-DD'),
      wallet_id: 'seed_w_mb',
      to_wallet_id: 'seed_w_spay',
      category_id: 'cat_shopping',
      planned_type: 'credit_payment',
      installment_current: 1,
      installment_total: 3,
      fee: 0,
      parent_tx_id: 'seed_tx_09',
      status: 'pending',
      actual_amount: null,
      note: 'Import sao kê 01/2027',
      created_at: now.toISOString(),
    },
    {
      id: 'seed_p_2',
      userId,
      title: 'Balo Dây Rút SAIGONSWAGGER (2/3)',
      amount: 550000,
      target_date: now.add(24, 'day').add(1, 'month').format('YYYY-MM-DD'),
      wallet_id: 'seed_w_mb',
      to_wallet_id: 'seed_w_spay',
      category_id: 'cat_shopping',
      planned_type: 'credit_payment',
      installment_current: 2,
      installment_total: 3,
      fee: 0,
      parent_tx_id: 'seed_tx_09',
      status: 'pending',
      actual_amount: null,
      note: 'Import sao kê 02/2027',
      created_at: now.toISOString(),
    },
    {
      id: 'seed_p_3',
      userId,
      title: 'Balo Dây Rút SAIGONSWAGGER (3/3)',
      amount: 550000,
      target_date: now.add(24, 'day').add(2, 'month').format('YYYY-MM-DD'),
      wallet_id: 'seed_w_mb',
      to_wallet_id: 'seed_w_spay',
      category_id: 'cat_shopping',
      planned_type: 'credit_payment',
      installment_current: 3,
      installment_total: 3,
      fee: 0,
      parent_tx_id: 'seed_tx_09',
      status: 'pending',
      actual_amount: null,
      note: 'Import sao kê 03/2027',
      created_at: now.toISOString(),
    },
    {
      id: 'seed_p_4',
      userId,
      title: 'Tiền phòng tháng tới',
      amount: 3800000,
      target_date: now.add(15, 'day').format('YYYY-MM-DD'),
      wallet_id: 'seed_w_tcb',
      to_wallet_id: null,
      category_id: 'cat_home',
      planned_type: 'expense',
      installment_current: null,
      installment_total: null,
      fee: 0,
      parent_tx_id: null,
      status: 'pending',
      actual_amount: null,
      note: 'Dự chi cố định hàng tháng',
      created_at: now.toISOString(),
    },
  ];

  async function upsertBatch(colName, docs) {
    const col = db.collection(colName);
    for (const doc of docs) {
      await col.updateOne({ userId, id: doc.id }, { $set: doc }, { upsert: true });
    }
    return docs.length;
  }

  const summary = {
    email: user.email,
    wallets: await upsertBatch('wallets', wallets),
    transactions: await upsertBatch('transactions', transactions),
    contacts: await upsertBatch('contacts', contacts),
    debts: await upsertBatch('debts', debts),
    planned_expenses: await upsertBatch('planned_expenses', planned),
  };

  console.log('SEED_OK:', JSON.stringify(summary));
  await client.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
