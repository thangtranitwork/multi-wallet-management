import React, { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useSQLiteContext } from 'expo-sqlite';
import dayjs from 'dayjs';
import {
  Wallet,
  Transaction,
  Debt,
  Category,
  FinancialSummary,
  CategorySpending,
  PlannedExpense,
  ContactPerson,
} from '../types';
import * as queries from '../database/queries';
import * as backup from '../database/backup';
import * as LocalAuthentication from 'expo-local-authentication';
import { hapticLight, hapticSuccess, hapticError } from '../utils/haptics';
import { loadCloudBackupConfig, saveCloudBackupConfig } from '../services/cloudBackupStorage';
import { uploadBackupToDrive, refreshGoogleAccessToken } from '../services/googleDriveService';
import { syncWidgetData } from '../services/widgetSyncService';
import { refreshHabitReminders } from '../services/habitNotificationService';
import { deleteReceiptFiles, parseImageUris, purgeReceiptImagesOlderThan } from '../services/geminiService';
import { normalizeToIsoString } from '../utils/dateUtils';
import { findBankByName } from '../constants/banks';
import { generateId } from '../utils/idGenerator';
import { logger } from '../services/loggerService';
import { encryptBackupPayload, decryptBackupPayload } from '../utils/backupEncryption';

interface WalletContextType {
  wallets: Wallet[];
  transactions: Transaction[];
  debts: Debt[];
  categories: Category[];
  plannedExpenses: PlannedExpense[];
  summary: FinancialSummary | null;
  categorySpendings: CategorySpending[];
  totalPendingPlanned: number;
  totalAllPendingPlanned: number;
  liquidAvailableBalance: number;
  safeToSpendBalance: number;
  isLoading: boolean;
  isBalanceHidden: boolean;
  toggleHideBalance: () => Promise<void> | void;
  activeWalletFilter: string | null;
  setActiveWalletFilter: (id: string | null) => void;
  activeDateFilter: string | null;
  setActiveDateFilter: (date: string | null) => void;
  refreshData: () => Promise<void>;
  updateCreditTransactionDueDate: (params: { txId: string; newFirstDueDate: string }) => Promise<void>;
  contacts: ContactPerson[];
  recentDebtPersons: Array<{ name: string; phone?: string | null }>;
  addContact: (contact: { name: string; phone?: string | null; note?: string | null }) => Promise<ContactPerson>;
  editContact: (contact: Partial<ContactPerson> & { id: string }) => Promise<void>;
  removeContact: (id: string) => Promise<void>;
  addTransaction: (tx: {
    type: 'expense' | 'income' | 'transfer';
    amount: number;
    wallet_id: string;
    to_wallet_id?: string | null;
    category_id?: string | null;
    note?: string;
    transacted_at?: string;
    image_uris?: string[] | null;
    items?: string | null;
  }) => Promise<void>;
  removeTransaction: (id: string) => Promise<void>;
  updateTransactionCategory: (transactionId: string, categoryId: string | null) => Promise<void>;
  updateTransactionWallet: (transactionId: string, walletId: string, toWalletId?: string | null) => Promise<void>;
  updateTransactionTime: (transactionId: string, transactedAt: string) => Promise<void>;
  updateTransactionDetails: (
    id: string,
    updates: {
      amount?: number;
      note?: string;
      wallet_id?: string;
      to_wallet_id?: string | null;
      category_id?: string | null;
      transacted_at?: string;
    }
  ) => Promise<void>;
  updateTransactionAmortized: (transactionId: string, isAmortized: boolean) => Promise<void>;
  updateTransactionImages: (transactionId: string, imageUris: string[]) => Promise<void>;
  updateTransactionItems: (transactionId: string, items: string | null) => Promise<void>;
  purgeReceiptImages: (olderThanDays: number) => Promise<{ cleanedTransactions: number; cleanedImages: number; freedFormatted: string; cutoffDateStr: string }>;
  splitTransaction: (transactionId: string, splits: queries.SplitItem[], updatedOriginalItems?: string | null) => Promise<void>;
  addWallet: (wallet: Omit<Wallet, 'id' | 'created_at'>) => Promise<void>;
  editWallet: (wallet: Partial<Wallet> & { id: string }) => Promise<void>;
  adjustBalance: (walletId: string, newBalance: number, note?: string, includeInReports?: boolean) => Promise<void>;
  removeWallet: (id: string) => Promise<void>;
  addCreditExpenseWithPlan: (params: {
    creditWalletId: string;
    amount: number;
    categoryId?: string | null;
    note?: string;
    transactedAt: string;
    isInstallment?: boolean;
    installmentCount?: number;
    paidInstallmentCount?: number;
    feePerInstallment?: number;
    firstDueDate: string;
    image_uris?: string[] | null;
    items?: string | null;
  }) => Promise<void>;
  addDebt: (debt: {
    type: 'lend' | 'borrow';
    person_name: string;
    person_phone?: string | null;
    initial_amount: number;
    wallet_id?: string | null;
    due_date?: string | null;
    note?: string;
    items?: string | null;
  }) => Promise<void>;
  payOrCollectDebt: (params: {
    debtId: string;
    amount: number;
    walletId: string;
    note?: string;
  }) => Promise<void>;
  removeDebt: (id: string, refundToWallet?: boolean) => Promise<void>;
  offsetDebts: (personName: string) => Promise<{ offsetAmount: number; settledCount: number }>;
  addCategory: (category: Omit<Category, 'id'> & { id?: string }) => Promise<void>;
  editCategory: (category: Partial<Category> & { id: string }) => Promise<void>;
  removeCategory: (id: string) => Promise<void>;
  addPlannedExpense: (
    planned: Omit<PlannedExpense, 'id' | 'created_at' | 'status'>
  ) => Promise<void>;
  addPlannedExpensesBatch: (
    plannedList: Array<Omit<PlannedExpense, 'id' | 'created_at' | 'status'>>
  ) => Promise<void>;
  editPlannedExpense: (
    planned: Partial<PlannedExpense> & { id: string }
  ) => Promise<void>;
  executePlannedExpense: (params: {
    id: string;
    walletId: string;
    actualAmount?: number;
    note?: string;
  }) => Promise<void>;
  removePlannedExpense: (id: string) => Promise<void>;
  exportDataToJsonString: () => Promise<string>;
  importDataFromJsonString: (
    jsonStr: string,
    mode?: 'replace' | 'merge'
  ) => Promise<{
    success: boolean;
    walletsCount: number;
    transactionsCount: number;
    debtsCount: number;
    contactsCount?: number;
  }>;
  resetAllData: () => Promise<void>;
}

const WalletContext = createContext<WalletContextType | undefined>(undefined);

export const WalletProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const db = useSQLiteContext();

  const [wallets, setWallets] = useState<Wallet[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [debts, setDebts] = useState<Debt[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [plannedExpenses, setPlannedExpenses] = useState<PlannedExpense[]>([]);
  const [contacts, setContacts] = useState<ContactPerson[]>([]);
  const [recentDebtPersons, setRecentDebtPersons] = useState<Array<{ name: string; phone?: string | null }>>([]);
  const [summary, setSummary] = useState<FinancialSummary | null>(null);
  const [categorySpendings, setCategorySpendings] = useState<CategorySpending[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isBalanceHidden, setIsBalanceHidden] = useState<boolean>(false);
  const [activeWalletFilter, setActiveWalletFilter] = useState<string | null>(null);
  const [activeDateFilter, setActiveDateFilter] = useState<string | null>(null);

  const toggleHideBalance = useCallback(async () => {
    if (!isBalanceHidden) {
      // Đang hiển thị -> Muốn che: che ngay lập tức
      hapticLight();
      setIsBalanceHidden(true);
      if (summary) {
        await syncWidgetData({
          totalAssets: summary.totalAssets,
          monthlyIncome: summary.monthIncome,
          monthlyExpense: summary.monthExpense,
          isHidden: true,
        });
      }
      return;
    }

    // Đang che -> Muốn hiển thị: BẮT BUỘC quét vân tay / sinh trắc học
    try {
      const hasHardware = await LocalAuthentication.hasHardwareAsync();
      const isEnrolled = await LocalAuthentication.isEnrolledAsync();

      if (hasHardware && isEnrolled) {
        const result = await LocalAuthentication.authenticateAsync({
          promptMessage: 'Quét vân tay để hiển thị số tiền',
          fallbackLabel: 'Sử dụng mật khẩu thiết bị',
          cancelLabel: 'Hủy',
          disableDeviceFallback: false,
        });

        if (result.success) {
          hapticSuccess();
          setIsBalanceHidden(false);
          if (summary) {
            await syncWidgetData({
              totalAssets: summary.totalAssets,
              monthlyIncome: summary.monthIncome,
              monthlyExpense: summary.monthExpense,
              isHidden: false,
            });
          }
        } else {
          hapticError();
        }
      } else {
        // Thiết bị không có vân tay / chưa cài vân tay -> mở trực tiếp
        hapticLight();
        setIsBalanceHidden(false);
        if (summary) {
          await syncWidgetData({
            totalAssets: summary.totalAssets,
            monthlyIncome: summary.monthIncome,
            monthlyExpense: summary.monthExpense,
            isHidden: false,
          });
        }
      }
    } catch {
      setIsBalanceHidden(false);
    }
  }, [isBalanceHidden, summary]);

  const refreshData = useCallback(async () => {
    if (!db) return;
    try {
      setIsLoading(true);
      // Run queries sequentially to prevent multi-threaded SQLite race condition / NPE in prepareAsync
      const fetchedWallets = await queries.getWallets(db);
      const fetchedTxs = await queries.getTransactions(db);
      const fetchedDebts = await queries.getDebts(db);
      const fetchedCategories = await queries.getCategories(db);
      const fetchedPlanned = await queries.getPlannedExpenses(db);
      const fetchedSummary = await queries.getFinancialSummary(db);
      const fetchedSpendings = await queries.getCategorySpending(db);
      const fetchedContacts = await queries.getContacts(db);
      const fetchedRecentDebtPersons = await queries.getRecentDebtPersons(db);

      const sortedTxs = [...fetchedTxs].sort((a, b) => {
        const timeA = new Date(a.transacted_at).getTime() || 0;
        const timeB = new Date(b.transacted_at).getTime() || 0;
        return timeB - timeA;
      });

      setWallets(fetchedWallets);
      setTransactions(sortedTxs);
      setDebts(fetchedDebts);
      setCategories(fetchedCategories);
      setPlannedExpenses(fetchedPlanned);
      setSummary(fetchedSummary);
      setCategorySpendings(fetchedSpendings);
      setContacts(fetchedContacts);
      setRecentDebtPersons(fetchedRecentDebtPersons);

      // Tự động đồng bộ số dư ra Android Home Screen Widget
      if (fetchedSummary) {
        const lockVal = await queries.getAppSetting(db, 'is_app_lock_enabled', 'false');
        await syncWidgetData({
          totalAssets: fetchedSummary.totalAssets,
          monthlyIncome: fetchedSummary.monthIncome,
          monthlyExpense: fetchedSummary.monthExpense,
          isAppLockEnabled: lockVal === 'true',
          walletCount: fetchedWallets.length,
        });
      }

      // Cập nhật lịch nhắc nhở thói quen thông minh (Smart Absence Check & Peak Hours)
      refreshHabitReminders(fetchedTxs, fetchedCategories).catch((err) => {
        console.warn('Lỗi cập nhật lịch nhắc nhở thói quen:', err);
      });
    } catch (error) {
      logger.captureError('SQLITE_REFRESH_DATA', error, { action: 'refreshData' });
      console.error('Lỗi tải dữ liệu SQLite:', error);
    } finally {
      setIsLoading(false);
    }
  }, [db]);

  const liquidAvailableBalance = useMemo(() => {
    return wallets.reduce((sum, w) => {
      if (w.is_excluded) return sum;
      if (w.type === 'credit') {
        return sum + (w.balance > 0 ? w.balance : 0);
      }
      return sum + w.balance;
    }, 0);
  }, [wallets]);

  const totalAllPendingPlanned = useMemo(() => {
    return plannedExpenses
      .filter(p => p.status === 'pending')
      .reduce((sum, p) => sum + p.amount, 0);
  }, [plannedExpenses]);

  // Dự chi trong chu kỳ tới: tháng hiện tại và tháng kế tiếp (target_date <= endOfNextMonth)
  const totalPendingPlanned = useMemo(() => {
    const endOfNextMonth = dayjs().add(1, 'month').endOf('month').format('YYYY-MM-DD');
    return plannedExpenses
      .filter(p => {
        if (p.status !== 'pending') return false;
        if (!p.target_date) return true;
        const dateStr = p.target_date.substring(0, 10);
        return dateStr <= endOfNextMonth;
      })
      .reduce((sum, p) => sum + p.amount, 0);
  }, [plannedExpenses]);

  const safeToSpendBalance = useMemo(() => {
    return Math.max(0, liquidAvailableBalance - totalPendingPlanned);
  }, [liquidAvailableBalance, totalPendingPlanned]);

  useEffect(() => {
    refreshData();
  }, [refreshData]);

  const isMountedRef = useRef<boolean>(true);
  const dbRef = useRef(db);
  const autoBackupTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    dbRef.current = db;
  }, [db]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (autoBackupTimerRef.current) {
        clearTimeout(autoBackupTimerRef.current);
        autoBackupTimerRef.current = null;
      }
    };
  }, []);

  const triggerAutoBackup = useCallback(() => {
    if (autoBackupTimerRef.current) {
      clearTimeout(autoBackupTimerRef.current);
    }
    // Debounce 8 giây sau lần thao tác cuối để upload nền
    autoBackupTimerRef.current = setTimeout(async () => {
      if (!isMountedRef.current) return;
      const currentDb = dbRef.current;
      if (!currentDb) return;

      try {
        const conf = await loadCloudBackupConfig(currentDb);
        if (!isMountedRef.current) return;
        if (conf.isLinked && conf.autoBackupEnabled && (conf.accessToken || conf.refreshToken)) {
          let activeToken = conf.accessToken;
          const rawData = await backup.exportAllData(currentDb);
          if (!isMountedRef.current) return;
          const jsonStr = await encryptBackupPayload(rawData);
          let uploadRes = await uploadBackupToDrive(activeToken, jsonStr);

          // Nếu token hết hạn và có refreshToken, tự động làm mới token và thử lại
          if (!uploadRes.success && conf.refreshToken) {
            const refreshRes = await refreshGoogleAccessToken(conf.refreshToken, conf.customClientId);
            if (refreshRes.success && refreshRes.accessToken) {
              activeToken = refreshRes.accessToken;
              await saveCloudBackupConfig(currentDb, { accessToken: activeToken });
              uploadRes = await uploadBackupToDrive(activeToken, jsonStr);
            }
          }

          if (!isMountedRef.current) return;
          if (uploadRes.success) {
            await saveCloudBackupConfig(currentDb, {
              lastBackupTime: dayjs().format('HH:mm DD/MM/YYYY'),
              lastBackupFileName: uploadRes.fileName,
            });
          }
        }
      } catch (err: any) {
        // Bỏ qua nếu ứng dụng đã unmount hoặc database SQLite đang đóng/re-init
        const errMsg = String(err?.message || err || '');
        if (
          !isMountedRef.current ||
          errMsg.includes('closed resource') ||
          errMsg.includes('NativeDatabase') ||
          errMsg.includes('closed')
        ) {
          return;
        }
        console.warn('Auto-backup skipped or error:', err);
      }
    }, 8000);
  }, []);

  const addTransaction = async (tx: {
    type: 'expense' | 'income' | 'transfer';
    amount: number;
    wallet_id: string;
    to_wallet_id?: string | null;
    category_id?: string | null;
    note?: string;
    transacted_at?: string;
    image_uris?: string[] | null;
    items?: string | null;
  }) => {
    try {
      const id = generateId('tx');
      await queries.createTransaction(db, {
        id,
        ...tx,
        transacted_at: normalizeToIsoString(tx.transacted_at),
      });
      await refreshData();
      triggerAutoBackup();
    } catch (err) {
      logger.captureError('ADD_TRANSACTION_FAILED', err, { tx });
      throw err;
    }
  };

  const removeTransaction = async (id: string) => {
    try {
      const targetTx = transactions.find((t) => t.id === id);
      if (targetTx?.image_uris) {
        deleteReceiptFiles(parseImageUris(targetTx.image_uris));
      }
      await queries.deleteTransaction(db, id);
      await refreshData();
      triggerAutoBackup();
    } catch (err) {
      logger.captureError('REMOVE_TRANSACTION_FAILED', err, { transactionId: id });
      throw err;
    }
  };

  const updateTransactionImages = async (transactionId: string, imageUris: string[]) => {
    try {
      await queries.updateTransactionImages(db, transactionId, imageUris);
      await refreshData();
      triggerAutoBackup();
    } catch (err) {
      logger.captureError('UPDATE_TX_IMAGES_FAILED', err, { transactionId });
      throw err;
    }
  };

  const updateTransactionItems = async (transactionId: string, items: string | null) => {
    try {
      await queries.updateTransactionItems(db, transactionId, items);
      await refreshData();
      triggerAutoBackup();
    } catch (err) {
      logger.captureError('UPDATE_TX_ITEMS_FAILED', err, { transactionId });
      throw err;
    }
  };

  const purgeReceiptImages = async (olderThanDays: number) => {
    const result = await purgeReceiptImagesOlderThan(db, olderThanDays);
    await refreshData();
    triggerAutoBackup();
    return result;
  };

  const updateTransactionCategory = async (transactionId: string, categoryId: string | null) => {
    try {
      await queries.updateTransactionCategory(db, transactionId, categoryId);
      await refreshData();
      triggerAutoBackup();
    } catch (err) {
      logger.captureError('UPDATE_TX_CAT_FAILED', err, { transactionId, categoryId });
      throw err;
    }
  };

  const updateTransactionWallet = async (
    transactionId: string,
    walletId: string,
    toWalletId?: string | null
  ) => {
    try {
      await queries.updateTransactionWallet(db, transactionId, walletId, toWalletId);
      await refreshData();
      triggerAutoBackup();
    } catch (err) {
      logger.captureError('UPDATE_TX_WALLET_FAILED', err, { transactionId, walletId, toWalletId });
      throw err;
    }
  };

  const updateTransactionTime = async (transactionId: string, transactedAt: string) => {
    try {
      await queries.updateTransactionTime(db, transactionId, normalizeToIsoString(transactedAt));
      await refreshData();
      triggerAutoBackup();
    } catch (err) {
      logger.captureError('UPDATE_TX_TIME_FAILED', err, { transactionId, transactedAt });
      throw err;
    }
  };

  const updateTransactionDetails = async (
    id: string,
    updates: {
      amount?: number;
      note?: string;
      wallet_id?: string;
      to_wallet_id?: string | null;
      category_id?: string | null;
      transacted_at?: string;
    }
  ) => {
    try {
      const normalizedUpdates = {
        ...updates,
        ...(updates.transacted_at ? { transacted_at: normalizeToIsoString(updates.transacted_at) } : {}),
      };
      await queries.updateTransactionDetails(db, id, normalizedUpdates);
      await refreshData();
      triggerAutoBackup();
    } catch (err) {
      logger.captureError('UPDATE_TX_DETAILS_FAILED', err, { id, updates });
      throw err;
    }
  };

  const updateTransactionAmortized = async (transactionId: string, isAmortized: boolean) => {
    await queries.updateTransactionAmortized(db, transactionId, isAmortized);
    await refreshData();
    triggerAutoBackup();
  };

  const splitTransaction = async (
    transactionId: string,
    splits: queries.SplitItem[],
    updatedOriginalItems?: string | null
  ) => {
    await queries.splitTransactionIntoDebts(db, transactionId, splits, updatedOriginalItems);
    await refreshData();
    triggerAutoBackup();
  };

  const addContact = async (contact: {
    name: string;
    phone?: string | null;
    note?: string | null;
  }) => {
    const id = generateId('c');
    const newContact: ContactPerson = {
      id,
      name: contact.name.trim(),
      phone: contact.phone?.trim() || null,
      note: contact.note?.trim() || null,
      created_at: new Date().toISOString(),
    };
    await queries.createContact(db, newContact);
    await refreshData();
    triggerAutoBackup();
    return newContact;
  };

  const editContact = async (contact: Partial<ContactPerson> & { id: string }) => {
    await queries.updateContact(db, contact);
    await refreshData();
    triggerAutoBackup();
  };

  const removeContact = async (id: string) => {
    await queries.deleteContact(db, id);
    await refreshData();
    triggerAutoBackup();
  };

  const addWallet = async (wallet: Omit<Wallet, 'id' | 'created_at'>) => {
    const id = generateId('w');
    let finalBin = wallet.bank_bin;
    if (!finalBin && wallet.name) {
      const detected = findBankByName(wallet.name);
      if (detected) {
        finalBin = detected.bin;
      }
    }
    await queries.createWallet(db, {
      id,
      ...wallet,
      bank_bin: finalBin ?? null,
    });
    await refreshData();
    triggerAutoBackup();
  };

  const editWallet = async (wallet: Partial<Wallet> & { id: string }) => {
    await queries.updateWallet(db, wallet);
    await refreshData();
    triggerAutoBackup();
  };

  const adjustBalance = async (
    walletId: string,
    newBalance: number,
    note?: string,
    includeInReports: boolean = false
  ) => {
    await queries.adjustWalletBalance(db, walletId, newBalance, note, includeInReports);
    await refreshData();
    triggerAutoBackup();
  };

  const removeWallet = async (id: string) => {
    await queries.deleteWallet(db, id);
    await refreshData();
    triggerAutoBackup();
  };

  const addCreditExpenseWithPlan = async (params: {
    creditWalletId: string;
    amount: number;
    categoryId?: string | null;
    note?: string;
    transactedAt: string;
    isInstallment?: boolean;
    installmentCount?: number;
    paidInstallmentCount?: number;
    feePerInstallment?: number;
    firstDueDate: string;
    image_uris?: string[] | null;
    items?: string | null;
  }) => {
    await queries.createCreditExpenseWithPlan(db, params);
    await refreshData();
    triggerAutoBackup();
  };

  const updateCreditTransactionDueDate = async (params: {
    txId: string;
    newFirstDueDate: string;
  }) => {
    await queries.updateCreditTransactionDueDate(db, params);
    await refreshData();
    triggerAutoBackup();
  };

  const addDebt = async (debt: {
    type: 'lend' | 'borrow';
    person_name: string;
    person_phone?: string | null;
    initial_amount: number;
    wallet_id?: string | null;
    due_date?: string | null;
    note?: string;
    items?: string | null;
  }) => {
    const id = generateId('debt');
    await queries.createDebt(db, {
      id,
      ...debt,
    });
    await refreshData();
    triggerAutoBackup();
  };

  const payOrCollectDebt = async (params: {
    debtId: string;
    amount: number;
    walletId: string;
    note?: string;
  }) => {
    await queries.processDebtPayment(db, params);
    await refreshData();
    triggerAutoBackup();
  };

  const removeDebt = async (id: string, refundToWallet: boolean = false) => {
    await queries.deleteDebt(db, id, refundToWallet);
    await refreshData();
    triggerAutoBackup();
  };

  const offsetDebts = async (personName: string) => {
    const result = await queries.offsetDebtsForPerson(db, personName);
    await refreshData();
    triggerAutoBackup();
    return result;
  };

  const addCategory = async (category: Omit<Category, 'id'> & { id?: string }) => {
    const newCat: Category = {
      id: category.id || generateId('cat'),
      name: category.name,
      type: category.type,
      icon: category.icon,
      color: category.color,
    };
    await queries.createCategory(db, newCat);
    await refreshData();
    triggerAutoBackup();
  };

  const editCategory = async (category: Partial<Category> & { id: string }) => {
    await queries.updateCategory(db, category);
    await refreshData();
    triggerAutoBackup();
  };

  const removeCategory = async (id: string) => {
    await queries.deleteCategory(db, id);
    await refreshData();
    triggerAutoBackup();
  };

  const addPlannedExpense = async (
    planned: Omit<PlannedExpense, 'id' | 'created_at' | 'status'>
  ) => {
    try {
      const id = generateId('pe');
      await queries.createPlannedExpense(db, {
        id,
        ...planned,
      });
      await refreshData();
      triggerAutoBackup();
    } catch (err) {
      logger.captureError('ADD_PLANNED_EXPENSE_FAILED', err, { planned });
      throw err;
    }
  };

  const addPlannedExpensesBatch = async (
    plannedList: Array<Omit<PlannedExpense, 'id' | 'created_at' | 'status'>>
  ) => {
    if (!plannedList || plannedList.length === 0) return;
    try {
      const itemsWithIds = plannedList.map((p) => ({
        id: generateId('pe'),
        ...p,
      }));
      await queries.createPlannedExpensesBatch(db, itemsWithIds);
      await refreshData();
      triggerAutoBackup();
    } catch (err) {
      logger.captureError('ADD_PLANNED_EXPENSES_BATCH_FAILED', err, {
        count: plannedList.length,
      });
      throw err;
    }
  };

  const editPlannedExpense = async (
    planned: Partial<PlannedExpense> & { id: string }
  ) => {
    try {
      await queries.updatePlannedExpense(db, planned);
      await refreshData();
      triggerAutoBackup();
    } catch (err) {
      logger.captureError('EDIT_PLANNED_EXPENSE_FAILED', err, { planned });
      throw err;
    }
  };

  const executePlannedExpense = async (params: {
    id: string;
    walletId: string;
    actualAmount?: number;
    transactedAt?: string;
    note?: string;
  }) => {
    try {
      const planned = plannedExpenses.find(p => p.id === params.id);
      const actualAmount = params.actualAmount ?? (planned ? planned.amount : 0);
      await queries.executePlannedExpense(db, {
        id: params.id,
        walletId: params.walletId,
        actualAmount,
        transactedAt: params.transactedAt,
        note: params.note,
      });
      await refreshData();
      triggerAutoBackup();
    } catch (err) {
      logger.captureError('EXECUTE_PLANNED_EXPENSE_FAILED', err, { params });
      throw err;
    }
  };

  const removePlannedExpense = async (id: string) => {
    try {
      await queries.deletePlannedExpense(db, id);
      await refreshData();
      triggerAutoBackup();
    } catch (err) {
      logger.captureError('REMOVE_PLANNED_EXPENSE_FAILED', err, { id });
      throw err;
    }
  };

  const exportDataToJsonString = async (): Promise<string> => {
    const data = await backup.exportAllData(db);
    return await encryptBackupPayload(data);
  };

  const importDataFromJsonString = async (
    jsonStr: string,
    mode: 'replace' | 'merge' = 'replace'
  ) => {
    if (autoBackupTimerRef.current) {
      clearTimeout(autoBackupTimerRef.current);
      autoBackupTimerRef.current = null;
    }
    const parsed = await decryptBackupPayload(jsonStr);
    const result = await backup.importAllData(db, parsed, mode);
    await refreshData();
    return result;
  };

  const resetAllData = async () => {
    if (autoBackupTimerRef.current) {
      clearTimeout(autoBackupTimerRef.current);
      autoBackupTimerRef.current = null;
    }
    await backup.resetDatabase(db);
    await refreshData();
  };

  const contextValue = useMemo(
    () => ({
      wallets,
      transactions,
      debts,
      categories,
      plannedExpenses,
      contacts,
      recentDebtPersons,
      addContact,
      editContact,
      removeContact,
      summary,
      categorySpendings,
      totalPendingPlanned,
      totalAllPendingPlanned,
      liquidAvailableBalance,
      safeToSpendBalance,
      isLoading,
      isBalanceHidden,
      toggleHideBalance,
      activeWalletFilter,
      setActiveWalletFilter,
      activeDateFilter,
      setActiveDateFilter,
      refreshData,
      updateCreditTransactionDueDate,
      addTransaction,
      removeTransaction,
      updateTransactionCategory,
      updateTransactionWallet,
      updateTransactionTime,
      updateTransactionDetails,
      updateTransactionAmortized,
      updateTransactionImages,
      updateTransactionItems,
      purgeReceiptImages,
      splitTransaction,
      addWallet,
      editWallet,
      adjustBalance,
      removeWallet,
      addCreditExpenseWithPlan,
      addDebt,
      payOrCollectDebt,
      removeDebt,
      offsetDebts,
      addCategory,
      editCategory,
      removeCategory,
      addPlannedExpense,
      addPlannedExpensesBatch,
      editPlannedExpense,
      executePlannedExpense,
      removePlannedExpense,
      exportDataToJsonString,
      importDataFromJsonString,
      resetAllData,
    }),
    [
      wallets,
      transactions,
      debts,
      categories,
      plannedExpenses,
      contacts,
      recentDebtPersons,
      summary,
      categorySpendings,
      totalPendingPlanned,
      totalAllPendingPlanned,
      liquidAvailableBalance,
      safeToSpendBalance,
      isLoading,
      isBalanceHidden,
      activeWalletFilter,
      activeDateFilter,
      toggleHideBalance,
      refreshData,
    ]
  );

  return (
    <WalletContext.Provider value={contextValue}>
      {children}
    </WalletContext.Provider>
  );
};

export const useWallet = () => {
  const context = useContext(WalletContext);
  if (!context) {
    throw new Error('useWallet phải được sử dụng bên trong WalletProvider');
  }
  return context;
};
