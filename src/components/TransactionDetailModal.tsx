import React, { useState, useEffect, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  Pressable,
  ScrollView,
  Image,
  ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import dayjs from 'dayjs';
import * as ImagePicker from 'expo-image-picker';
import { useSQLiteContext } from 'expo-sqlite';
import { useWallet } from '../context/WalletContext';
import { Transaction, Category, Wallet, PlannedExpense } from '../types';
import * as queries from '../database/queries';
import { THEME, formatVND } from '../constants';
import { hapticLight, hapticMedium, hapticSuccess, hapticError } from '../utils/haptics';
import { DeleteConfirmModal } from './DeleteConfirmModal';
import { InvoicePrintModal } from './InvoicePrintModal';
import { EditBillItemsModal } from './EditBillItemsModal';
import { useCustomAlert } from './CustomAlertModal';
import { useSecurity } from '../context/SecurityContext';
import { findMatchingDebtForMember } from '../utils/invoiceGenerator';
import {
  parseImageUris,
  saveReceiptImages,
  deleteReceiptFiles,
  analyzeReceiptImages,
  getGeminiApiKey,
} from '../services/geminiService';

interface TransactionDetailModalProps {
  visible: boolean;
  onClose: () => void;
  transaction: Transaction | null;
  onSplit?: (tx: Transaction) => void;
  onDelete?: (tx: Transaction) => void;
  onRecreate?: (tx: Transaction) => void;
}

export const TransactionDetailModal: React.FC<TransactionDetailModalProps> = ({
  visible,
  onClose,
  transaction,
  onSplit,
  onDelete,
  onRecreate,
}) => {
  const db = useSQLiteContext();
  const {
    wallets,
    debts,
    categories,
    updateTransactionCategory,
    updateTransactionWallet,
    updateTransactionTime,
    updateTransactionDetails,
    updateTransactionAmortized,
    updateCreditTransactionDueDate,
    updateTransactionImages,
    updateTransactionItems,
    removeTransaction,
    isBalanceHidden,
  } = useWallet();
  const { showAlert, showConfirm, AlertModalComponent } = useCustomAlert(false);

  const [isChangingCategory, setIsChangingCategory] = useState(false);
  const [isChangingWallet, setIsChangingWallet] = useState(false);
  const [transferWalletTarget, setTransferWalletTarget] = useState<'source' | 'destination'>('source');
  const [isChangingTime, setIsChangingTime] = useState(false);
  const [selectedDate, setSelectedDate] = useState<Date>(new Date());
  const [pickerMonth, setPickerMonth] = useState<Date>(new Date());
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);

  // Credit installment / planned expense link
  const [linkedPlans, setLinkedPlans] = useState<PlannedExpense[]>([]);
  const [isEditingDueDate, setIsEditingDueDate] = useState(false);
  const [newDueDate, setNewDueDate] = useState<string>('');
  const [isAmortized, setIsAmortized] = useState(false);

  const parsedBill = useMemo(() => {
    if (!transaction?.items) return null;
    try {
      const data = JSON.parse(transaction.items);
      if (Array.isArray(data)) {
        return { items: data, members: [], adjustments: [] };
      }
      return data;
    } catch {
      return null;
    }
  }, [transaction?.items]);

  const { temporarilyBypassLock } = useSecurity();

  // Receipt image states
  const [viewingImageUri, setViewingImageUri] = useState<string | null>(null);
  const [isAttachingImages, setIsAttachingImages] = useState<boolean>(false);
  const [isScanningReceipt, setIsScanningReceipt] = useState<boolean>(false);
  const [showPrintModal, setShowPrintModal] = useState<boolean>(false);
  const [editItemsModalVisible, setEditItemsModalVisible] = useState<boolean>(false);

  const splitInfo = useMemo(() => {
    if (!transaction) return { isSplit: false, fullSum: 0, splitNames: '' };
    const rawItemsSum = (parsedBill?.items || []).reduce((s: number, it: any) => s + ((it.price || 0) * (it.quantity || 1)), 0);
    const netAdj = Array.isArray(parsedBill?.adjustments)
      ? parsedBill.adjustments.reduce((sum: number, adj: any) => sum + (adj.type === 'fee' ? (adj.amount || 0) : -(adj.amount || 0)), 0)
      : 0;
    const fullSum = Math.max(0, rawItemsSum + netAdj);
    const splitMatch = transaction.note?.match(/\[(?:Trả hộ 100% - )?Đã tách cho ([^\]]+)\]/i);
    const isSplit = Boolean(splitMatch || (parsedBill?.members && parsedBill.members.length > 1));
    const splitNames = splitMatch
      ? splitMatch[1]
      : (parsedBill?.members
          ?.filter((m: any) => m.id !== 'me')
          ?.map((m: any) => m.name)
          ?.join(', ') || 'bạn bè');
    return { isSplit, fullSum, splitNames };
  }, [transaction, parsedBill]);

  const handleSaveBillItems = async (
    newItems: any[],
    newAdjustments: any[],
    newTotal: number
  ) => {
    if (!transaction) return;
    try {
      const payload = {
        items: newItems,
        adjustments: newAdjustments,
        members: parsedBill?.members || [],
        includeMeInSplit: parsedBill?.includeMeInSplit,
      };
      await updateTransactionItems(transaction.id, JSON.stringify(payload));
      hapticSuccess();

      if (splitInfo.isSplit) {
        showAlert('Thành công', 'Đã cập nhật danh sách món của hóa đơn tách tiền thành công!');
      } else if (newTotal > 0 && Math.abs(newTotal - transaction.amount) > 100) {
        showConfirm(
          'Cập nhật số tiền',
          `Tổng hóa đơn mới sau khi chỉnh sửa là ${formatVND(newTotal)}, khác với số tiền giao dịch (${formatVND(transaction.amount)}).\n\nBạn có muốn cập nhật số tiền giao dịch thành ${formatVND(newTotal)} theo danh sách món mới không?`,
          async () => {
            await updateTransactionDetails(transaction.id, { amount: newTotal });
            hapticSuccess();
          }
        );
      } else {
        showAlert('Thành công', 'Đã cập nhật danh sách món thành công!');
      }
    } catch (err: any) {
      showAlert('Lỗi', err?.message || 'Không thể lưu danh sách món.');
    }
  };

  const handleScanReceipt = async (imageUris: string[]) => {
    if (!transaction || imageUris.length === 0) return;
    try {
      const apiKey = await getGeminiApiKey(db);
      if (!apiKey) {
        hapticLight();
        showAlert(
          'Chưa cài đặt Gemini API Key',
          'Vui lòng vào Cài đặt để thêm Gemini API Key để AI có thể tự động bóc tách các món từ ảnh hóa đơn.'
        );
        return;
      }

      hapticMedium();
      setIsScanningReceipt(true);
      const res = await analyzeReceiptImages(db, imageUris, categories, wallets);

      const hasScannedItems = Boolean(res.items && res.items.length > 0);
      const hasScannedAdj = Boolean(res.adjustments && res.adjustments.length > 0);

      if (hasScannedItems || hasScannedAdj) {
        const scannedItems = res.items || [];
        const scannedAdjustments = res.adjustments || [];
        const payload = {
          items: scannedItems,
          adjustments: scannedAdjustments,
          members: parsedBill?.members || res.members || [],
          includeMeInSplit: parsedBill?.includeMeInSplit,
        };
        await updateTransactionItems(transaction.id, JSON.stringify(payload));
        hapticSuccess();

        const rawItemsSum =
          res.items_sum ||
          scannedItems.reduce((s, it) => s + ((it.price || 0) * (it.quantity || 1)), 0);
        const netScannedAdj = scannedAdjustments.reduce(
          (sum, adj) => sum + (adj.type === 'fee' ? (adj.amount || 0) : -(adj.amount || 0)),
          0
        );
        const calculatedSum = hasScannedItems
          ? Math.max(0, rawItemsSum + netScannedAdj)
          : Math.max(0, transaction.amount + netScannedAdj);
        const splitMatch = transaction.note?.match(/\[(?:Trả hộ 100% - )?Đã tách cho ([^\]]+)\]/i);

        if (calculatedSum > 0 && Math.abs(calculatedSum - transaction.amount) > 100) {
          if (splitMatch) {
            showAlert(
              'Bóc tách thành công',
              `Gemini AI đã bóc tách ${scannedItems.length} món${scannedAdjustments.length > 0 ? ` và ${scannedAdjustments.length} phí/voucher` : ''} vào hóa đơn (tổng bill: ${formatVND(calculatedSum)}).\n\nVì giao dịch này đã tách tiền cho ${splitMatch[1]}, số tiền chi tiêu của bạn (${formatVND(transaction.amount)}) được giữ nguyên!`
            );
          } else {
            showConfirm(
              `Đã bóc tách ${scannedItems.length} món`,
              `Gemini AI nhận diện được ${scannedItems.length} món${scannedAdjustments.length > 0 ? ` và ${scannedAdjustments.length} phí/voucher` : ''} với tổng tiền là ${formatVND(calculatedSum)}, khác với số tiền giao dịch hiện tại (${formatVND(transaction.amount)}).\n\nBạn có muốn cập nhật số tiền giao dịch thành ${formatVND(calculatedSum)} không?`,
              async () => {
                await updateTransactionDetails(transaction.id, { amount: calculatedSum });
                hapticSuccess();
              }
            );
          }
        } else {
          showAlert(
            'Bóc tách thành công',
            `Gemini AI đã bóc tách thành công ${scannedItems.length} món${scannedAdjustments.length > 0 ? ` và ${scannedAdjustments.length} phí/voucher` : ''} vào giao dịch!`
          );
        }
      } else {
        hapticLight();
        showAlert(
          'Không tìm thấy danh sách món',
          'AI đã phân tích ảnh nhưng không tìm thấy danh sách các món cụ thể trên hóa đơn.'
        );
      }
    } catch (err: any) {
      hapticError();
      showAlert('Lỗi phân tích hóa đơn', err?.message || 'Không thể phân tích ảnh hóa đơn');
    } finally {
      setIsScanningReceipt(false);
    }
  };

  const handleAddImagesFromLibrary = async () => {
    if (!transaction) return;
    try {
      temporarilyBypassLock(120000);
      hapticLight();
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        showAlert('Cần cấp quyền', 'Vui lòng cấp quyền truy cập ảnh để thêm hóa đơn.');
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsMultipleSelection: true,
        quality: 0.8,
      });
      if (!result.canceled && result.assets && result.assets.length > 0) {
        setIsAttachingImages(true);
        const newUris = result.assets.map(a => a.uri);
        const persistentUris = await saveReceiptImages(newUris, db);
        const currentUris = parseImageUris(transaction.image_uris);
        const updatedUris = [...currentUris, ...persistentUris];
        await updateTransactionImages(transaction.id, updatedUris);
        hapticSuccess();
        setTimeout(() => {
          showConfirm(
            'Phân tích lại hóa đơn bằng AI?',
            'Bạn vừa thêm ảnh hóa đơn mới. Bạn có muốn Gemini AI phân tích ảnh và bóc tách lại danh sách các món không?',
            () => {
              handleScanReceipt(updatedUris);
            }
          );
        }, 300);
      }
    } catch (err: any) {
      hapticError();
      showAlert('Lỗi', err?.message || 'Không thể chọn ảnh');
    } finally {
      setIsAttachingImages(false);
    }
  };

  const handleAddImageFromCamera = async () => {
    if (!transaction) return;
    try {
      temporarilyBypassLock(120000);
      hapticLight();
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        showAlert('Cần cấp quyền', 'Vui lòng cấp quyền máy ảnh để chụp hóa đơn.');
        return;
      }
      const result = await ImagePicker.launchCameraAsync({
        allowsEditing: false,
        quality: 0.8,
      });
      if (!result.canceled && result.assets && result.assets.length > 0) {
        setIsAttachingImages(true);
        const persistentUris = await saveReceiptImages([result.assets[0].uri], db);
        const currentUris = parseImageUris(transaction.image_uris);
        const updatedUris = [...currentUris, ...persistentUris];
        await updateTransactionImages(transaction.id, updatedUris);
        hapticSuccess();
        setTimeout(() => {
          showConfirm(
            'Phân tích lại hóa đơn bằng AI?',
            'Bạn vừa chụp ảnh hóa đơn mới. Bạn có muốn Gemini AI phân tích ảnh và bóc tách lại danh sách các món không?',
            () => {
              handleScanReceipt(updatedUris);
            }
          );
        }, 300);
      }
    } catch (err: any) {
      hapticError();
      showAlert('Lỗi', err?.message || 'Không thể chụp ảnh');
    } finally {
      setIsAttachingImages(false);
    }
  };

  const handleRemoveImage = (indexToRemove: number) => {
    if (!transaction) return;
    showConfirm(
      'Xóa ảnh hóa đơn',
      'Bạn có chắc chắn muốn xóa ảnh hóa đơn này khỏi giao dịch?',
      async () => {
        try {
          const currentUris = parseImageUris(transaction.image_uris);
          const uriToRemove = currentUris[indexToRemove];
          const remainingUris = currentUris.filter((_, idx) => idx !== indexToRemove);
          await updateTransactionImages(transaction.id, remainingUris);
          if (uriToRemove) {
            await deleteReceiptFiles([uriToRemove]);
          }
          hapticSuccess();
        } catch (err: any) {
          hapticError();
          showAlert('Lỗi', err?.message || 'Không thể xóa ảnh');
        }
      }
    );
  };

  useEffect(() => {
    let isMounted = true;
    if (transaction?.id && visible) {
      queries.getPlannedExpensesByParentTxId(db, transaction.id)
        .then(plans => {
          if (isMounted) {
            setLinkedPlans(plans);
            const pendingFirst = plans.find(p => p.status === 'pending');
            if (pendingFirst?.target_date) {
              setNewDueDate(pendingFirst.target_date.substring(0, 10));
            } else {
              setNewDueDate(dayjs().format('YYYY-MM-DD'));
            }
          }
        })
        .catch(() => {
          if (isMounted) setLinkedPlans([]);
        });
    } else {
      setLinkedPlans([]);
      setIsEditingDueDate(false);
    }
    return () => {
      isMounted = false;
    };
  }, [transaction?.id, visible]);

  useEffect(() => {
    if (transaction) {
      const parsed = dayjs(transaction.transacted_at);
      const initialDate = parsed.isValid() ? parsed.toDate() : new Date();
      setSelectedDate(initialDate);
      setPickerMonth(initialDate);
    }
    setIsChangingCategory(false);
    setIsChangingWallet(false);
    setIsChangingTime(false);
    setShowDeleteConfirm(false);
    setIsAmortized(Boolean(transaction?.is_amortized));
  }, [transaction?.id, transaction?.is_amortized, visible]);

  const handleToggleAmortized = async () => {
    if (!transaction) return;
    const nextVal = !isAmortized;
    setIsAmortized(nextVal);
    hapticLight();
    try {
      await updateTransactionAmortized(transaction.id, nextVal);
      hapticSuccess();
    } catch (err: any) {
      setIsAmortized(!nextVal);
      hapticError();
      showAlert('Lỗi', 'Không thể cập nhật thiết lập trải đều: ' + (err?.message || 'Lỗi không xác định'));
    }
  };

  if (!transaction) return null;

  const isAdjustment = transaction.type === 'adjustment';
  const adjDelta =
    isAdjustment && typeof transaction.balance_delta === 'number' && !isNaN(transaction.balance_delta)
      ? transaction.balance_delta
      : null;
  const isLegacyAdjustment = isAdjustment && (adjDelta === null || adjDelta === 0);

  const isIncome =
    transaction.type === 'income' ||
    transaction.type === 'debt_collect' ||
    transaction.type === 'debt_borrow' ||
    (adjDelta !== null && adjDelta > 0);

  const isExpense =
    transaction.type === 'expense' ||
    transaction.type === 'debt_lend' ||
    transaction.type === 'debt_repay' ||
    (adjDelta !== null && adjDelta < 0);

  const isTransfer = transaction.type === 'transfer';
  const isDebt = transaction.type.startsWith('debt_');
  const canChangeWallet = !isLegacyAdjustment;

  // Category change is eligible for expense & income transactions
  const canChangeCategory = transaction.type === 'expense' || transaction.type === 'income';
  const availableCategories = categories.filter(
    c => c.type === (transaction.type === 'income' ? 'income' : 'expense')
  );

  let typeLabel = 'Giao dịch';
  let typeBadgeBg = '#E5E7EB';
  let typeColor = '#000000';
  let typeIcon: any = 'receipt-outline';

  if (transaction.type === 'expense') {
    if (transaction.amount === 0) {
      typeLabel = 'Chi tiêu (Trả hộ 100%)';
      typeBadgeBg = '#FEF3C7';
      typeColor = '#B45309';
      typeIcon = 'people-outline';
    } else {
      typeLabel = 'Khoản chi tiêu';
      typeBadgeBg = '#FFE4E6';
      typeColor = '#E11D48';
      typeIcon = 'arrow-down-circle';
    }
  } else if (transaction.type === 'income') {
    typeLabel = 'Khoản thu nhập';
    typeBadgeBg = '#DCFCE7';
    typeColor = '#15803D';
    typeIcon = 'arrow-up-circle';
  } else if (transaction.type === 'transfer') {
    typeLabel = 'Chuyển tiền nội bộ';
    typeBadgeBg = '#E0F2FE';
    typeColor = '#0284C7';
    typeIcon = 'swap-horizontal';
  } else if (transaction.type === 'debt_lend') {
    typeLabel = 'Cho vay';
    typeBadgeBg = '#FEF08A';
    typeColor = '#854D0E';
    typeIcon = 'send';
  } else if (transaction.type === 'debt_borrow') {
    typeLabel = 'Đi vay';
    typeBadgeBg = '#FEF9C3';
    typeColor = '#A16207';
    typeIcon = 'download';
  } else if (transaction.type === 'debt_collect') {
    typeLabel = 'Thu hồi nợ';
    typeBadgeBg = '#DCFCE7';
    typeColor = '#15803D';
    typeIcon = 'checkmark-circle';
  } else if (transaction.type === 'debt_repay') {
    typeLabel = 'Trả nợ vay';
    typeBadgeBg = '#FCE7F3';
    typeColor = '#9D174D';
    typeIcon = 'refresh-circle';
  } else if (transaction.type === 'adjustment') {
    typeLabel =
      adjDelta !== null && adjDelta > 0
        ? 'Cân đối số dư (Tăng)'
        : adjDelta !== null && adjDelta < 0
        ? 'Cân đối số dư (Giảm)'
        : 'Cân đối số dư';
    typeBadgeBg =
      adjDelta !== null && adjDelta > 0
        ? '#DCFCE7'
        : adjDelta !== null && adjDelta < 0
        ? '#FFE4E6'
        : '#F3F4F6';
    typeColor =
      adjDelta !== null && adjDelta > 0
        ? '#15803D'
        : adjDelta !== null && adjDelta < 0
        ? '#E11D48'
        : '#4B5563';
    typeIcon = 'sync-outline';
  }

  // --- Category Change ---
  const handleSelectCategory = async (cat: Category) => {
    if (isUpdating) return;
    hapticLight();
    setIsUpdating(true);
    try {
      await updateTransactionCategory(transaction.id, cat.id);
      hapticSuccess();
      setIsChangingCategory(false);
    } catch (err: any) {
      hapticError();
      showAlert('Lỗi', err?.message || 'Không thể cập nhật danh mục');
    } finally {
      setIsUpdating(false);
    }
  };

  // --- Wallet Change ---
  const handleSelectWallet = (w: Wallet) => {
    if (isUpdating) return;
    hapticLight();

    if (isTransfer) {
      if (transferWalletTarget === 'source') {
        if (w.id === transaction.to_wallet_id) {
          hapticError();
          showAlert('Không hợp lệ', 'Ví gửi không thể trùng với ví nhận');
          return;
        }
      } else {
        if (w.id === transaction.wallet_id) {
          hapticError();
          showAlert('Không hợp lệ', 'Ví nhận không thể trùng với ví gửi');
          return;
        }
      }
    }

    const targetLabel = isTransfer
      ? transferWalletTarget === 'source'
        ? 'ví gửi'
        : 'ví nhận'
      : 'nguồn tiền';

    showConfirm(
      'Đổi nguồn tiền',
      `Bạn có muốn đổi ${targetLabel} sang "${w.name}"? Số dư các ví sẽ được tự động điều chỉnh.`,
      async () => {
        setIsUpdating(true);
        try {
          if (isTransfer && transferWalletTarget === 'destination') {
            await updateTransactionWallet(transaction.id, transaction.wallet_id, w.id);
          } else {
            await updateTransactionWallet(transaction.id, w.id, transaction.to_wallet_id);
          }
          hapticSuccess();
          setIsChangingWallet(false);
        } catch (err: any) {
          hapticError();
          showAlert('Lỗi', err?.message || 'Không thể cập nhật nguồn tiền');
        } finally {
          setIsUpdating(false);
        }
      },
      { confirmText: 'Đồng ý', cancelText: 'Hủy' }
    );
  };

  // --- Date & Time Controls ---
  const getFormattedDateLabel = (date: Date) => {
    const d = dayjs(date);
    const now = dayjs();
    const timeStr = d.format('HH:mm');
    if (d.isSame(now, 'day')) {
      return `Hôm nay • ${timeStr}`;
    }
    if (d.isSame(now.subtract(1, 'day'), 'day')) {
      return `Hôm qua • ${timeStr}`;
    }
    if (d.isSame(now.subtract(2, 'day'), 'day')) {
      return `2 ngày trước • ${timeStr}`;
    }
    return `${d.format('DD/MM/YYYY')} • ${timeStr}`;
  };

  const isSelectedToday = dayjs(selectedDate).isSame(dayjs(), 'day');
  const isSelectedYesterday = dayjs(selectedDate).isSame(dayjs().subtract(1, 'day'), 'day');
  const isSelectedTwoDaysAgo = dayjs(selectedDate).isSame(dayjs().subtract(2, 'day'), 'day');

  const setToday = () => {
    const now = new Date();
    setSelectedDate(prev => {
      const next = new Date(now);
      next.setHours(prev.getHours(), prev.getMinutes(), 0, 0);
      return next;
    });
    setPickerMonth(new Date());
  };

  const setYesterday = () => {
    const y = dayjs().subtract(1, 'day').toDate();
    setSelectedDate(prev => {
      const next = new Date(y);
      next.setHours(prev.getHours(), prev.getMinutes(), 0, 0);
      return next;
    });
    setPickerMonth(y);
  };

  const setTwoDaysAgo = () => {
    const d = dayjs().subtract(2, 'day').toDate();
    setSelectedDate(prev => {
      const next = new Date(d);
      next.setHours(prev.getHours(), prev.getMinutes(), 0, 0);
      return next;
    });
    setPickerMonth(d);
  };

  const selectDay = (dayNum: number) => {
    const d = dayjs(pickerMonth).date(dayNum).toDate();
    setSelectedDate(prev => {
      const next = new Date(d);
      next.setHours(prev.getHours(), prev.getMinutes(), 0, 0);
      return next;
    });
  };

  const adjustHour = (delta: number) => {
    setSelectedDate(prev => {
      const next = new Date(prev);
      let h = (next.getHours() + delta) % 24;
      if (h < 0) h += 24;
      next.setHours(h);
      return next;
    });
  };

  const adjustMinute = (delta: number) => {
    setSelectedDate(prev => {
      const next = new Date(prev);
      let m = (next.getMinutes() + delta) % 60;
      if (m < 0) m += 60;
      next.setMinutes(m);
      return next;
    });
  };

  const setPresetTime = (hour: number, minute: number) => {
    setSelectedDate(prev => {
      const next = new Date(prev);
      next.setHours(hour, minute, 0, 0);
      return next;
    });
  };

  const setNowTime = () => {
    const now = new Date();
    setSelectedDate(prev => {
      const next = new Date(prev);
      next.setHours(now.getHours(), now.getMinutes(), 0, 0);
      return next;
    });
  };

  const getCalendarDays = () => {
    const startOfMonth = dayjs(pickerMonth).startOf('month');
    const daysInMonth = startOfMonth.daysInMonth();
    const startDayOfWeek = (startOfMonth.day() + 6) % 7;
    const days: Array<{ dayNum: number | null }> = [];

    for (let i = 0; i < startDayOfWeek; i++) {
      days.push({ dayNum: null });
    }
    for (let i = 1; i <= daysInMonth; i++) {
      days.push({ dayNum: i });
    }
    return days;
  };

  const handleSaveTime = async () => {
    if (isUpdating) return;
    hapticLight();
    setIsUpdating(true);
    try {
      await updateTransactionTime(transaction.id, selectedDate.toISOString());
      hapticSuccess();
      setIsChangingTime(false);
    } catch (err: any) {
      hapticError();
      showAlert('Lỗi', err?.message || 'Không thể cập nhật thời gian giao dịch');
    } finally {
      setIsUpdating(false);
    }
  };

  // --- Credit Installment Due Date Adjustments ---
  const adjustDueDateDays = (days: number) => {
    hapticLight();
    setNewDueDate(prev => {
      const current = dayjs(prev).isValid() ? dayjs(prev) : dayjs();
      return current.add(days, 'day').format('YYYY-MM-DD');
    });
  };

  const adjustDueDateMonths = (months: number) => {
    hapticLight();
    setNewDueDate(prev => {
      const current = dayjs(prev).isValid() ? dayjs(prev) : dayjs();
      return current.add(months, 'month').format('YYYY-MM-DD');
    });
  };

  const handleSaveDueDate = async () => {
    if (!transaction || !newDueDate || isUpdating) return;
    setIsUpdating(true);
    hapticLight();
    try {
      await updateCreditTransactionDueDate({
        txId: transaction.id,
        newFirstDueDate: newDueDate,
      });
      const updated = await queries.getPlannedExpensesByParentTxId(db, transaction.id);
      setLinkedPlans(updated);
      setIsEditingDueDate(false);
      hapticSuccess();
      showAlert('Thành công', 'Đã cập nhật hạn thanh toán và dời lịch dự chi các kỳ tương ứng!');
    } catch (err: any) {
      hapticError();
      showAlert('Lỗi', err?.message || 'Không thể cập nhật hạn thanh toán');
    } finally {
      setIsUpdating(false);
    }
  };



  const txDate = dayjs(transaction.transacted_at).locale('vi');
  const rawDate = txDate.format('dddd, DD/MM/YYYY');
  const formattedDate = rawDate.charAt(0).toUpperCase() + rawDate.slice(1);
  const formattedTime = txDate.format('HH:mm');

  const currentWallet = wallets.find(w => w.id === transaction.wallet_id);
  const currentToWallet = transaction.to_wallet_id
    ? wallets.find(w => w.id === transaction.to_wallet_id)
    : null;

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          {/* Header */}
          <View style={styles.header}>
            <View style={styles.headerLeft}>
              <View style={styles.titleBadge}>
                <Ionicons name="receipt-outline" size={16} color="#000000" />
                <Text style={styles.headerTitle}>Chi Tiết Giao Dịch</Text>
              </View>
            </View>
            <Pressable style={styles.closeBtn} onPress={onClose}>
              <Ionicons name="close" size={22} color={THEME.textSecondary} />
            </Pressable>
          </View>

          <ScrollView style={styles.scrollArea} showsVerticalScrollIndicator={false}>
            {/* Amount & Type Hero Card */}
            <View style={styles.heroCard}>
              <View style={[styles.typeBadge, { backgroundColor: typeBadgeBg }]}>
                <Ionicons name={typeIcon} size={14} color={typeColor} />
                <Text style={[styles.typeBadgeText, { color: typeColor }]}>{typeLabel}</Text>
              </View>

              <Text
                style={[
                  styles.heroAmount,
                  transaction.amount === 0
                    ? { color: '#6B7280' }
                    : isIncome
                    ? styles.incomeColor
                    : isExpense
                    ? styles.expenseColor
                    : isTransfer
                    ? styles.transferColor
                    : undefined,
                ]}
                numberOfLines={1}
                adjustsFontSizeToFit
              >
                {isBalanceHidden
                  ? '••••••'
                  : transaction.amount === 0
                  ? '0 ₫'
                  : `${isIncome ? '+' : isExpense ? '-' : ''}${formatVND(transaction.amount)}`}
              </Text>

              <Text style={styles.heroSubDate}>
                {formattedDate} lúc {formattedTime}
              </Text>
            </View>

            {/* Wallet Section with Change Wallet Feature */}
            <View style={styles.sectionCard}>
              <View style={styles.sectionHeaderRow}>
                <View style={styles.sectionTitleGroup}>
                  <Ionicons name="wallet-outline" size={18} color="#000000" />
                  <Text style={styles.sectionTitle}>
                    {isTransfer ? 'Ví chuyển & nhận' : 'Nguồn tiền'}
                  </Text>
                </View>
                {canChangeWallet && (
                  <Pressable
                    style={styles.actionToggleBtn}
                    onPress={() => {
                      hapticLight();
                      setIsChangingWallet(!isChangingWallet);
                    }}
                  >
                    <Ionicons
                      name={isChangingWallet ? 'chevron-up' : 'create-outline'}
                      size={15}
                      color="#000000"
                    />
                    <Text style={styles.actionToggleText}>
                      {isChangingWallet ? 'Thu gọn' : 'Đổi ví'}
                    </Text>
                  </Pressable>
                )}
              </View>

              {/* Current Wallet Info */}
              <View style={styles.walletDisplayBox}>
                <View style={styles.walletItemRow}>
                  <View style={[styles.walletDot, { backgroundColor: currentWallet?.color || THEME.primary }]} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.walletRoleLabel}>
                      {isTransfer ? 'Ví gửi:' : 'Ví giao dịch:'}
                    </Text>
                    <Text style={styles.walletNameText}>
                      {transaction.wallet_name || 'Ví không xác định'}
                    </Text>
                  </View>
                  <Text style={styles.walletBalanceBadge}>
                    {isBalanceHidden ? '••••••' : formatVND(currentWallet?.balance || 0)}
                  </Text>
                </View>

                {isTransfer && (
                  <View style={[styles.walletItemRow, { marginTop: 8, paddingTop: 8, borderTopWidth: 1, borderTopColor: '#E5E7EB' }]}>
                    <View style={[styles.walletDot, { backgroundColor: currentToWallet?.color || '#0284C7' }]} />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.walletRoleLabel}>Ví nhận:</Text>
                      <Text style={styles.walletNameText}>
                        {transaction.to_wallet_name || 'Ví không xác định'}
                      </Text>
                    </View>
                    <Text style={[styles.walletBalanceBadge, { color: '#0284C7' }]}>
                      {isBalanceHidden ? '••••••' : formatVND(currentToWallet?.balance || 0)}
                    </Text>
                  </View>
                )}
              </View>

              {/* Wallet Picker List */}
              {isChangingWallet && (
                <View style={styles.pickerContainer}>
                  {isTransfer && (
                    <View style={styles.transferTargetTabs}>
                      <Pressable
                        style={[
                          styles.transferTargetTab,
                          transferWalletTarget === 'source' && styles.transferTargetTabActive,
                        ]}
                        onPress={() => setTransferWalletTarget('source')}
                      >
                        <Text
                          style={[
                            styles.transferTargetTabText,
                            transferWalletTarget === 'source' && styles.transferTargetTabTextActive,
                          ]}
                        >
                          Đổi ví gửi
                        </Text>
                      </Pressable>
                      <Pressable
                        style={[
                          styles.transferTargetTab,
                          transferWalletTarget === 'destination' && styles.transferTargetTabActive,
                        ]}
                        onPress={() => setTransferWalletTarget('destination')}
                      >
                        <Text
                          style={[
                            styles.transferTargetTabText,
                            transferWalletTarget === 'destination' && styles.transferTargetTabTextActive,
                          ]}
                        >
                          Đổi ví nhận
                        </Text>
                      </Pressable>
                    </View>
                  )}

                  <Text style={styles.pickerLabel}>
                    {isTransfer
                      ? transferWalletTarget === 'source'
                        ? 'Chọn ví gửi mới:'
                        : 'Chọn ví nhận mới:'
                      : 'Chọn nguồn tiền mới để chuyển sang:'}
                  </Text>

                  <View style={styles.walletsGrid}>
                    {wallets.map(w => {
                      const isSelected = isTransfer
                        ? transferWalletTarget === 'source'
                          ? transaction.wallet_id === w.id
                          : transaction.to_wallet_id === w.id
                        : transaction.wallet_id === w.id;

                      const isOtherTransferWallet = isTransfer && (
                        transferWalletTarget === 'source'
                          ? transaction.to_wallet_id === w.id
                          : transaction.wallet_id === w.id
                      );

                      return (
                        <Pressable
                          key={w.id}
                          style={[
                            styles.walletChip,
                            isSelected && styles.walletChipSelected,
                            isOtherTransferWallet && styles.walletChipDisabled,
                          ]}
                          onPress={() => handleSelectWallet(w)}
                          disabled={isUpdating || isSelected || isOtherTransferWallet}
                        >
                          <View style={[styles.walletChipIconBox, { backgroundColor: w.color || THEME.primary }]}>
                            <Ionicons name={(w.icon as any) || 'wallet-outline'} size={16} color="#000000" />
                          </View>
                          <View style={{ flex: 1 }}>
                            <Text style={[styles.walletChipName, isSelected && styles.walletChipNameSelected]} numberOfLines={1}>
                              {w.name}
                            </Text>
                            <Text style={styles.walletChipSub}>
                              {isBalanceHidden ? '••••••' : formatVND(w.balance)}
                            </Text>
                          </View>
                          {isSelected ? (
                            <Ionicons name="checkmark-circle" size={18} color="#000000" />
                          ) : isOtherTransferWallet ? (
                            <Text style={styles.disabledChipTag}>Đang dùng</Text>
                          ) : (
                            <Ionicons name="chevron-forward" size={16} color="#9CA3AF" />
                          )}
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              )}
            </View>

            {/* Time Section with Change Time Feature */}
            <View style={styles.sectionCard}>
              <View style={styles.sectionHeaderRow}>
                <View style={styles.sectionTitleGroup}>
                  <Ionicons name="time-outline" size={18} color="#000000" />
                  <Text style={styles.sectionTitle}>Thời gian ghi nhận</Text>
                </View>
                <Pressable
                  style={styles.actionToggleBtn}
                  onPress={() => {
                    hapticLight();
                    if (!isChangingTime) {
                      const d = dayjs(transaction.transacted_at).toDate();
                      setSelectedDate(d);
                      setPickerMonth(d);
                    }
                    setIsChangingTime(!isChangingTime);
                  }}
                >
                  <Ionicons
                    name={isChangingTime ? 'chevron-up' : 'calendar-outline'}
                    size={15}
                    color="#000000"
                  />
                  <Text style={styles.actionToggleText}>
                    {isChangingTime ? 'Thu gọn' : 'Đổi ngày/giờ'}
                  </Text>
                </Pressable>
              </View>

              {/* Current Date Display */}
              <View style={styles.timeDisplayBanner}>
                <View style={styles.timeIconBox}>
                  <Ionicons name="calendar" size={18} color="#000000" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.timeMainText}>{getFormattedDateLabel(selectedDate)}</Text>
                  <Text style={styles.timeSubText}>
                    {dayjs(selectedDate).format('DD/MM/YYYY - HH:mm')}
                  </Text>
                </View>
              </View>

              {/* Expandable Time Picker */}
              {isChangingTime && (
                <View style={styles.pickerContainer}>
                  {/* Quick Date Chips */}
                  <View style={styles.quickDateChipsRow}>
                    <Pressable
                      style={[styles.quickChip, isSelectedToday && styles.quickChipActive]}
                      onPress={setToday}
                    >
                      <Text style={[styles.quickChipText, isSelectedToday && styles.quickChipTextActive]}>
                        Hôm nay
                      </Text>
                    </Pressable>
                    <Pressable
                      style={[styles.quickChip, isSelectedYesterday && styles.quickChipActive]}
                      onPress={setYesterday}
                    >
                      <Text style={[styles.quickChipText, isSelectedYesterday && styles.quickChipTextActive]}>
                        Hôm qua
                      </Text>
                    </Pressable>
                    <Pressable
                      style={[styles.quickChip, isSelectedTwoDaysAgo && styles.quickChipActive]}
                      onPress={setTwoDaysAgo}
                    >
                      <Text style={[styles.quickChipText, isSelectedTwoDaysAgo && styles.quickChipTextActive]}>
                        2 ngày trước
                      </Text>
                    </Pressable>
                  </View>

                  {/* Calendar Month Navigation */}
                  <View style={styles.monthNavRow}>
                    <Pressable
                      style={styles.monthNavBtn}
                      onPress={() => setPickerMonth(prev => dayjs(prev).subtract(1, 'month').toDate())}
                    >
                      <Ionicons name="chevron-back" size={16} color="#000000" />
                    </Pressable>
                    <Text style={styles.monthNavTitle}>
                      Tháng {dayjs(pickerMonth).format('M, YYYY')}
                    </Text>
                    <Pressable
                      style={styles.monthNavBtn}
                      onPress={() => setPickerMonth(prev => dayjs(prev).add(1, 'month').toDate())}
                    >
                      <Ionicons name="chevron-forward" size={16} color="#000000" />
                    </Pressable>
                  </View>

                  {/* Weekday Labels */}
                  <View style={styles.weekHeaderRow}>
                    {['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'].map((w, idx) => (
                      <Text
                        key={idx}
                        style={[styles.weekHeaderText, idx === 6 && { color: '#E11D48' }]}
                      >
                        {w}
                      </Text>
                    ))}
                  </View>

                  {/* Days Grid */}
                  <View style={styles.daysGrid}>
                    {getCalendarDays().map((slot, idx) => {
                      if (slot.dayNum === null) {
                        return <View key={idx} style={styles.dayCellEmpty} />;
                      }
                      const cellDate = dayjs(pickerMonth).date(slot.dayNum);
                      const isSelected = dayjs(selectedDate).isSame(cellDate, 'day');
                      const isToday = cellDate.isSame(dayjs(), 'day');

                      return (
                        <Pressable
                          key={idx}
                          style={[
                            styles.dayCell,
                            isSelected && styles.dayCellSelected,
                            isToday && !isSelected && styles.dayCellToday,
                          ]}
                          onPress={() => selectDay(slot.dayNum!)}
                        >
                          <Text
                            style={[
                              styles.dayCellText,
                              isSelected && styles.dayCellTextSelected,
                              isToday && !isSelected && styles.dayCellTextToday,
                            ]}
                          >
                            {slot.dayNum}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>

                  {/* Time Presets */}
                  <Text style={styles.timeSectionLabel}>Khung giờ thông dụng:</Text>
                  <View style={styles.timePresetsRow}>
                    <Pressable style={styles.timePresetChip} onPress={() => setPresetTime(8, 0)}>
                      <Text style={styles.timePresetText}>08:00</Text>
                    </Pressable>
                    <Pressable style={styles.timePresetChip} onPress={() => setPresetTime(12, 30)}>
                      <Text style={styles.timePresetText}>12:30</Text>
                    </Pressable>
                    <Pressable style={styles.timePresetChip} onPress={() => setPresetTime(18, 0)}>
                      <Text style={styles.timePresetText}>18:00</Text>
                    </Pressable>
                    <Pressable style={styles.timePresetChip} onPress={() => setPresetTime(20, 30)}>
                      <Text style={styles.timePresetText}>20:30</Text>
                    </Pressable>
                    <Pressable style={[styles.timePresetChip, { backgroundColor: THEME.popYellow }]} onPress={setNowTime}>
                      <Text style={styles.timePresetText}>Bây giờ</Text>
                    </Pressable>
                  </View>

                  {/* Hour & Minute Steppers */}
                  <View style={styles.stepperContainer}>
                    <View style={styles.stepperBox}>
                      <Text style={styles.stepperLabel}>GIỜ</Text>
                      <View style={styles.stepperControlRow}>
                        <Pressable style={styles.stepperBtn} onPress={() => adjustHour(-1)}>
                          <Ionicons name="remove" size={16} color="#000000" />
                        </Pressable>
                        <Text style={styles.stepperValue}>
                          {String(selectedDate.getHours()).padStart(2, '0')}
                        </Text>
                        <Pressable style={styles.stepperBtn} onPress={() => adjustHour(1)}>
                          <Ionicons name="add" size={16} color="#000000" />
                        </Pressable>
                      </View>
                    </View>

                    <Text style={styles.stepperColon}>:</Text>

                    <View style={styles.stepperBox}>
                      <Text style={styles.stepperLabel}>PHÚT</Text>
                      <View style={styles.stepperControlRow}>
                        <Pressable style={styles.stepperBtn} onPress={() => adjustMinute(-5)}>
                          <Ionicons name="remove" size={16} color="#000000" />
                        </Pressable>
                        <Text style={styles.stepperValue}>
                          {String(selectedDate.getMinutes()).padStart(2, '0')}
                        </Text>
                        <Pressable style={styles.stepperBtn} onPress={() => adjustMinute(5)}>
                          <Ionicons name="add" size={16} color="#000000" />
                        </Pressable>
                      </View>
                    </View>
                  </View>

                  {/* Save Time Button */}
                  <Pressable
                    style={styles.saveTimeBtn}
                    onPress={handleSaveTime}
                    disabled={isUpdating}
                  >
                    <Ionicons name="checkmark-done" size={18} color="#000000" />
                    <Text style={styles.saveTimeBtnText}>Lưu thời gian mới</Text>
                  </Pressable>
                </View>
              )}
            </View>

            {/* Category Section with Change Category Feature */}
            {canChangeCategory && (
              <View style={styles.sectionCard}>
                <View style={styles.sectionHeaderRow}>
                  <View style={styles.sectionTitleGroup}>
                    <Ionicons name="pricetags-outline" size={18} color="#000000" />
                    <Text style={styles.sectionTitle}>Danh mục</Text>
                  </View>
                  <Pressable
                    style={styles.actionToggleBtn}
                    onPress={() => {
                      hapticLight();
                      setIsChangingCategory(!isChangingCategory);
                    }}
                  >
                    <Ionicons
                      name={isChangingCategory ? 'chevron-up' : 'create-outline'}
                      size={15}
                      color="#000000"
                    />
                    <Text style={styles.actionToggleText}>
                      {isChangingCategory ? 'Thu gọn' : 'Đổi danh mục'}
                    </Text>
                  </Pressable>
                </View>

                {/* Current Category Card */}
                <View style={styles.currentCategoryCard}>
                  <View
                    style={[
                      styles.categoryIconBox,
                      { backgroundColor: transaction.category_color || THEME.popPink },
                    ]}
                  >
                    <Ionicons
                      name={(transaction.category_icon as any) || 'cart-outline'}
                      size={20}
                      color="#000000"
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.currentCategoryName}>
                      {transaction.category_name || 'Chưa phân loại'}
                    </Text>
                    <Text style={styles.currentCategorySub}>
                      {isChangingCategory
                        ? 'Chọn danh mục mới bên dưới:'
                        : 'Chạm "Đổi danh mục" nếu muốn phân loại lại'}
                    </Text>
                  </View>
                </View>

                {/* Categories Picker Grid */}
                {isChangingCategory && (
                  <View style={styles.pickerContainer}>
                    <Text style={styles.pickerLabel}>Danh sách danh mục có sẵn:</Text>
                    <View style={styles.categoriesGrid}>
                      {availableCategories.map(cat => {
                        const isSelected = transaction.category_id === cat.id;
                        return (
                          <Pressable
                            key={cat.id}
                            style={[
                              styles.catChip,
                              isSelected && styles.catChipSelected,
                            ]}
                            onPress={() => handleSelectCategory(cat)}
                            disabled={isUpdating}
                          >
                            <View
                              style={[
                                styles.catChipIconBox,
                                { backgroundColor: cat.color || THEME.primary },
                              ]}
                            >
                              <Ionicons
                                name={(cat.icon as any) || 'pricetag-outline'}
                                size={16}
                                color="#000000"
                              />
                            </View>
                            <Text
                              style={[
                                styles.catChipText,
                                isSelected && styles.catChipTextSelected,
                              ]}
                              numberOfLines={1}
                            >
                              {cat.name}
                            </Text>
                            {isSelected && (
                              <Ionicons name="checkmark-circle" size={16} color="#000000" />
                            )}
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>
                )}
              </View>
            )}

            {/* Note & Debt Partner Info */}
            {(transaction.note || (isDebt && transaction.person_name)) && (
              <View style={styles.sectionCard}>
                {isDebt && transaction.person_name && (
                  <View style={styles.infoDetailRow}>
                    <View style={styles.infoLabelGroup}>
                      <Ionicons name="person-outline" size={17} color="#D97706" />
                      <Text style={styles.infoDetailLabel}>Đối tác / Người liên quan:</Text>
                    </View>
                    <View style={[styles.infoValueBadge, { backgroundColor: '#FEF3C7' }]}>
                      <Text style={[styles.infoValueText, { color: '#92400E', fontWeight: '800' }]} numberOfLines={1}>
                        {transaction.person_name}
                      </Text>
                    </View>
                  </View>
                )}

                {transaction.note && (
                  <View style={[styles.infoDetailRow, isDebt && transaction.person_name && { marginTop: 8, paddingTop: 8, borderTopWidth: 1, borderTopColor: '#E5E7EB' }]}>
                    <View style={styles.infoLabelGroup}>
                      <Ionicons name="chatbubble-ellipses-outline" size={17} color="#6B7280" />
                      <Text style={styles.infoDetailLabel}>Ghi chú:</Text>
                    </View>
                    <Text style={styles.noteValueText}>{transaction.note}</Text>
                  </View>
                )}
              </View>
            )}

            {/* Receipt Images Section */}
            {transaction && (
              <View style={styles.sectionCard}>
                <View style={styles.sectionHeaderRow}>
                  <View style={styles.sectionTitleGroup}>
                    <Ionicons name="images-outline" size={18} color="#000000" />
                    <Text style={styles.sectionTitle} numberOfLines={1}>
                      Ảnh {parseImageUris(transaction.image_uris).length > 0 ? `(${parseImageUris(transaction.image_uris).length})` : ''}
                    </Text>
                  </View>

                  <View style={{ flexDirection: 'row', gap: 6, flexShrink: 0 }}>
                    <Pressable
                      style={styles.actionToggleBtn}
                      onPress={handleAddImageFromCamera}
                      disabled={isAttachingImages}
                    >
                      <Ionicons name="camera-outline" size={14} color="#000000" />
                      <Text style={styles.actionToggleText}>Chụp</Text>
                    </Pressable>
                    <Pressable
                      style={styles.actionToggleBtn}
                      onPress={handleAddImagesFromLibrary}
                      disabled={isAttachingImages}
                    >
                      <Ionicons name="images-outline" size={14} color="#000000" />
                      <Text style={styles.actionToggleText}>Thêm</Text>
                    </Pressable>
                  </View>
                </View>

                {isAttachingImages ? (
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingVertical: 12, gap: 8 }}>
                    <ActivityIndicator size="small" color="#000000" />
                    <Text style={{ fontSize: 12, fontWeight: '700', color: '#4B5563' }}>Đang lưu hình ảnh...</Text>
                  </View>
                ) : parseImageUris(transaction.image_uris).length > 0 ? (
                  <>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.receiptGalleryScroll}
                  >
                    {parseImageUris(transaction.image_uris).map((uri, idx) => (
                      <View key={idx} style={styles.receiptThumbWrapper}>
                        <Pressable onPress={() => setViewingImageUri(uri)}>
                          <Image source={{ uri }} style={styles.receiptThumbnail} />
                        </Pressable>
                        <Pressable
                          style={styles.receiptRemoveBtn}
                          onPress={() => handleRemoveImage(idx)}
                        >
                          <Ionicons name="close" size={12} color="#FFFFFF" />
                        </Pressable>
                      </View>
                    ))}
                  </ScrollView>
                  <View style={styles.receiptActionsBar}>
                    <Pressable
                      style={styles.aiScanReceiptBtn}
                      onPress={() => handleScanReceipt(parseImageUris(transaction.image_uris))}
                      disabled={isScanningReceipt}
                    >
                      {isScanningReceipt ? (
                        <ActivityIndicator size="small" color="#4338CA" />
                      ) : (
                        <Ionicons name="sparkles" size={13} color="#4338CA" />
                      )}
                      <Text style={styles.aiScanReceiptBtnText}>
                        {isScanningReceipt ? 'AI đang bóc tách món...' : 'Bóc tách món bằng AI'}
                      </Text>
                    </Pressable>
                  </View>
                  </>
                ) : (
                  <View style={styles.emptyReceiptBox}>
                    <Text style={styles.emptyReceiptText}>Chưa có hóa đơn hoặc chứng từ đính kèm cho giao dịch này.</Text>
                  </View>
                )}
              </View>
            )}

            {/* Credit Installment & Linked Planned Expenses Section */}
            {linkedPlans.length > 0 && (
              <View style={styles.sectionCard}>
                <View style={styles.sectionHeaderRow}>
                  <View style={styles.sectionTitleGroup}>
                    <Ionicons name="calendar-outline" size={18} color="#000000" />
                    <Text style={styles.sectionTitle}>
                      Kế hoạch thanh toán / Ngày dự chi ({linkedPlans.length} kỳ)
                    </Text>
                  </View>
                  <Pressable
                    style={styles.actionToggleBtn}
                    onPress={() => {
                      hapticLight();
                      setIsEditingDueDate(!isEditingDueDate);
                    }}
                  >
                    <Ionicons
                      name={isEditingDueDate ? 'chevron-up' : 'calendar'}
                      size={15}
                      color="#000000"
                    />
                    <Text style={styles.actionToggleText}>
                      {isEditingDueDate ? 'Thu gọn' : 'Đổi hạn'}
                    </Text>
                  </Pressable>
                </View>

                {/* Status summary */}
                <View style={styles.creditSummaryBox}>
                  <View style={styles.creditSummaryRow}>
                    <Text style={styles.creditSummaryLabel}>Đã thanh toán:</Text>
                    <Text style={styles.creditSummaryVal}>
                      {linkedPlans.filter(p => p.status === 'executed').length} / {linkedPlans.length} kỳ
                    </Text>
                  </View>
                  <View style={styles.creditSummaryRow}>
                    <Text style={styles.creditSummaryLabel}>Còn nợ lại:</Text>
                    <Text style={[styles.creditSummaryVal, { color: '#E11D48' }]}>
                      {formatVND(
                        linkedPlans
                          .filter(p => p.status === 'pending')
                          .reduce((acc, cur) => acc + cur.amount, 0)
                      )}
                    </Text>
                  </View>
                </View>

                {/* Edit Due Date Accordion */}
                {isEditingDueDate && (
                  <View style={styles.creditEditDueDateCard}>
                    <Text style={styles.creditEditTitle}>
                      Điều chỉnh ngày đến hạn kỳ kế tiếp:
                    </Text>
                    <Text style={styles.creditEditSubtitle}>
                      Các kỳ tiếp theo sẽ tự động được dời tương ứng mỗi tháng một lần.
                    </Text>

                    {/* Quick Date Chips */}
                    <View style={styles.creditQuickChipsRow}>
                      <Pressable
                        style={[
                          styles.creditQuickChip,
                          newDueDate === dayjs().format('YYYY-MM-DD') && styles.creditQuickChipActive,
                        ]}
                        onPress={() => {
                          hapticLight();
                          setNewDueDate(dayjs().format('YYYY-MM-DD'));
                        }}
                      >
                        <Text
                          style={[
                            styles.creditQuickChipText,
                            newDueDate === dayjs().format('YYYY-MM-DD') && styles.creditQuickChipTextActive,
                          ]}
                        >
                          Hôm nay
                        </Text>
                      </Pressable>
                      <Pressable
                        style={[
                          styles.creditQuickChip,
                          newDueDate === dayjs().add(15, 'day').format('YYYY-MM-DD') && styles.creditQuickChipActive,
                        ]}
                        onPress={() => {
                          hapticLight();
                          setNewDueDate(dayjs().add(15, 'day').format('YYYY-MM-DD'));
                        }}
                      >
                        <Text
                          style={[
                            styles.creditQuickChipText,
                            newDueDate === dayjs().add(15, 'day').format('YYYY-MM-DD') && styles.creditQuickChipTextActive,
                          ]}
                        >
                          +15 ngày
                        </Text>
                      </Pressable>
                      <Pressable
                        style={[
                          styles.creditQuickChip,
                          newDueDate === dayjs().add(30, 'day').format('YYYY-MM-DD') && styles.creditQuickChipActive,
                        ]}
                        onPress={() => {
                          hapticLight();
                          setNewDueDate(dayjs().add(30, 'day').format('YYYY-MM-DD'));
                        }}
                      >
                        <Text
                          style={[
                            styles.creditQuickChipText,
                            newDueDate === dayjs().add(30, 'day').format('YYYY-MM-DD') && styles.creditQuickChipTextActive,
                          ]}
                        >
                          +30 ngày
                        </Text>
                      </Pressable>
                      <Pressable
                        style={[
                          styles.creditQuickChip,
                          newDueDate === dayjs().add(45, 'day').format('YYYY-MM-DD') && styles.creditQuickChipActive,
                        ]}
                        onPress={() => {
                          hapticLight();
                          setNewDueDate(dayjs().add(45, 'day').format('YYYY-MM-DD'));
                        }}
                      >
                        <Text
                          style={[
                            styles.creditQuickChipText,
                            newDueDate === dayjs().add(45, 'day').format('YYYY-MM-DD') && styles.creditQuickChipTextActive,
                          ]}
                        >
                          +45 ngày
                        </Text>
                      </Pressable>
                    </View>

                    {/* Stepper controls */}
                    <View style={styles.creditStepperContainer}>
                      <View style={styles.creditStepperBox}>
                        <Text style={styles.creditStepperLabel}>NGÀY</Text>
                        <View style={styles.creditStepperRow}>
                          <Pressable style={styles.creditStepBtn} onPress={() => adjustDueDateDays(-1)}>
                            <Ionicons name="remove" size={16} color="#000000" />
                          </Pressable>
                          <Text style={styles.creditStepValue}>
                            {dayjs(newDueDate).isValid() ? dayjs(newDueDate).format('DD') : '--'}
                          </Text>
                          <Pressable style={styles.creditStepBtn} onPress={() => adjustDueDateDays(1)}>
                            <Ionicons name="add" size={16} color="#000000" />
                          </Pressable>
                        </View>
                      </View>

                      <Text style={styles.creditStepperSlash}>/</Text>

                      <View style={styles.creditStepperBox}>
                        <Text style={styles.creditStepperLabel}>THÁNG</Text>
                        <View style={styles.creditStepperRow}>
                          <Pressable style={styles.creditStepBtn} onPress={() => adjustDueDateMonths(-1)}>
                            <Ionicons name="remove" size={16} color="#000000" />
                          </Pressable>
                          <Text style={styles.creditStepValue}>
                            {dayjs(newDueDate).isValid() ? dayjs(newDueDate).format('MM') : '--'}
                          </Text>
                          <Pressable style={styles.creditStepBtn} onPress={() => adjustDueDateMonths(1)}>
                            <Ionicons name="add" size={16} color="#000000" />
                          </Pressable>
                        </View>
                      </View>

                      <Text style={styles.creditStepperSlash}>/</Text>

                      <View style={styles.creditStepperBox}>
                        <Text style={styles.creditStepperLabel}>NĂM</Text>
                        <View style={styles.creditStepperRow}>
                          <Text style={styles.creditStepValue}>
                            {dayjs(newDueDate).isValid() ? dayjs(newDueDate).format('YYYY') : '----'}
                          </Text>
                        </View>
                      </View>
                    </View>

                    {/* Save Button */}
                    <Pressable
                      style={styles.saveDueDateBtn}
                      onPress={handleSaveDueDate}
                      disabled={isUpdating}
                    >
                      <Ionicons name="checkmark-circle" size={18} color="#000000" />
                      <Text style={styles.saveDueDateBtnText}>Lưu hạn thanh toán mới</Text>
                    </Pressable>
                  </View>
                )}

                {/* Plan Terms List */}
                <View style={styles.creditTermsList}>
                  {linkedPlans.map((plan, idx) => {
                    const isPaid = plan.status === 'executed';
                    const isFirstPending = !isPaid && linkedPlans.findIndex(p => p.status === 'pending') === idx;
                    const formattedPlanDate = plan.target_date
                      ? dayjs(plan.target_date).format('DD/MM/YYYY')
                      : 'Không có hạn';

                    return (
                      <View
                        key={plan.id}
                        style={[
                          styles.creditTermItem,
                          isFirstPending && styles.creditTermItemHighlight,
                          isPaid && styles.creditTermItemPaid,
                        ]}
                      >
                        <View style={styles.creditTermLeft}>
                          <View
                            style={[
                              styles.creditTermBadge,
                              isPaid
                                ? { backgroundColor: '#DCFCE7' }
                                : isFirstPending
                                ? { backgroundColor: THEME.popYellow }
                                : { backgroundColor: '#F3F4F6' },
                            ]}
                          >
                            <Text style={styles.creditTermBadgeText}>
                              {plan.installment_current && plan.installment_total
                                ? `Kỳ ${plan.installment_current}/${plan.installment_total}`
                                : `Kỳ ${idx + 1}`}
                            </Text>
                          </View>
                          <View>
                            <Text style={styles.creditTermDate}>
                              Hạn: {formattedPlanDate}
                            </Text>
                            {isFirstPending && (
                              <Text style={styles.creditTermDueTag}>Kỳ sắp tới cần trả</Text>
                            )}
                          </View>
                        </View>

                        <View style={styles.creditTermRight}>
                          <Text style={[styles.creditTermAmount, isPaid && { color: '#9CA3AF' }]}>
                            {formatVND(plan.amount)}
                          </Text>
                          <View
                            style={[
                              styles.creditStatusPill,
                              isPaid
                                ? { backgroundColor: '#DCFCE7', borderColor: '#16A34A' }
                                : { backgroundColor: '#FEF3C7', borderColor: '#D97706' },
                            ]}
                          >
                            <Ionicons
                              name={isPaid ? 'checkmark' : 'time-outline'}
                              size={12}
                              color={isPaid ? '#16A34A' : '#D97706'}
                            />
                            <Text
                              style={[
                                styles.creditStatusPillText,
                                { color: isPaid ? '#16A34A' : '#D97706' },
                              ]}
                            >
                              {isPaid ? 'Đã trả' : 'Chờ trả'}
                            </Text>
                          </View>
                        </View>
                      </View>
                    );
                  })}
                </View>
              </View>
            )}

            {/* Amortization Setting (Trải đều thống kê theo tháng) */}
            {(transaction.type === 'expense' || transaction.type === 'income') && (
              <View style={styles.amortizeCardShadow}>
                <View style={styles.cardShadowBlock} />
                <View style={styles.amortizeCardInner}>
                  <View style={styles.amortizeHeaderRow}>
                    <View style={styles.amortizeIconBox}>
                      <Ionicons name="git-merge-outline" size={20} color="#000000" />
                    </View>
                    <View style={{ flex: 1, paddingRight: 8 }}>
                      <View style={styles.amortizeTitleRow}>
                        <Text style={styles.amortizeTitle}>Trải đều thống kê theo tháng</Text>
                        {isAmortized && (
                          <View style={styles.amortizeActiveBadge}>
                            <Text style={styles.amortizeActiveBadgeText}>ĐANG BẬT</Text>
                          </View>
                        )}
                      </View>
                      <Text style={styles.amortizeSubtitle}>
                        Chia đều số tiền này cho mọi ngày trong tháng trên biểu đồ dòng tiền (tiền trọ, học phí, tiền lương) để không làm lệch biểu đồ.
                      </Text>
                    </View>

                    {/* Neo-Brutalist Switch */}
                    <Pressable
                      style={[
                        styles.neoSwitchTrack,
                        isAmortized && styles.neoSwitchTrackActive,
                      ]}
                      onPress={handleToggleAmortized}
                    >
                      <View
                        style={[
                          styles.neoSwitchThumb,
                          isAmortized && styles.neoSwitchThumbActive,
                        ]}
                      />
                    </Pressable>
                  </View>

                  {isAmortized && (
                    <View style={styles.amortizeDetailBox}>
                      <Ionicons name="information-circle-outline" size={16} color="#4338CA" />
                      <Text style={styles.amortizeDetailText}>
                        Mỗi ngày trong tháng {dayjs(transaction.transacted_at).format('MM/YYYY')} được phân bổ{' '}
                        <Text style={{ fontWeight: '800', color: '#000000' }}>
                          {formatVND(Math.round(transaction.amount / dayjs(transaction.transacted_at).daysInMonth()))}
                        </Text>
                        /ngày trên biểu đồ thống kê.
                      </Text>
                    </View>
                  )}
                </View>
              </View>
            )}

            {/* Bill Items Breakdown if present */}
            {parsedBill && parsedBill.items && parsedBill.items.length > 0 && (
              <View style={styles.billItemsCardShadow}>
                <View style={styles.cardShadowBlock} />
                <View style={styles.billItemsCardInner}>
                  <View style={styles.billItemsHeader}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1, minWidth: 0 }}>
                      <Ionicons name="receipt-outline" size={17} color="#000000" />
                      <Text style={styles.billItemsTitle} numberOfLines={1}>
                        Món trong đơn
                      </Text>
                    </View>
                    <View style={{ flexDirection: 'row', gap: 5, alignItems: 'center', flexShrink: 0 }}>
                      <Pressable
                        style={styles.editBillHeaderBtn}
                        onPress={() => {
                          hapticLight();
                          setEditItemsModalVisible(true);
                        }}
                      >
                        <Ionicons name="create-outline" size={12} color="#000000" />
                        <Text style={styles.editBillHeaderBtnText}>Sửa món</Text>
                      </Pressable>
                    </View>
                  </View>
                  {parsedBill.items.map((it: any, idx: number) => {
                    const memberMap = new Map<string, string>(
                      (parsedBill.members || []).map((m: any) => [m.id, m.name])
                    );
                    const hasQuantities = it.memberQuantities && Object.keys(it.memberQuantities).length > 0;
                    const hasAssigned = Array.isArray(it.assignedMemberIds) && it.assignedMemberIds.length > 0;

                    let allocationText = '';
                    if (hasQuantities) {
                      const parts = Object.entries(it.memberQuantities)
                        .filter(([_, q]) => Number(q) > 0)
                        .map(([mId, q]) => `${memberMap.get(mId) || (mId === 'me' ? 'Bạn' : 'Người khác')} ×${q}`);
                      if (parts.length > 0) allocationText = parts.join(' • ');
                    } else if (hasAssigned && (parsedBill.members || []).length > 1) {
                      const names = it.assignedMemberIds.map(
                        (mId: string) => memberMap.get(mId) || (mId === 'me' ? 'Bạn' : 'Người khác')
                      );
                      if (names.length > 0) allocationText = names.join(', ');
                    }

                    return (
                      <View key={it.id || idx} style={styles.billItemRowContainer}>
                        <View style={styles.billItemRow}>
                          <View style={{ flex: 1, paddingRight: 8 }}>
                            <Text style={styles.billItemName}>
                              {it.name} {it.quantity > 1 ? `× ${it.quantity}` : ''}
                            </Text>
                          </View>
                          <Text style={styles.billItemPrice}>
                            {formatVND((it.price || 0) * (it.quantity || 1))}
                          </Text>
                        </View>
                        {!!allocationText && (
                          <View style={styles.billItemAssignedRow}>
                            <Ionicons name="people-outline" size={11} color="#4B5563" />
                            <Text style={styles.billItemAssignedBadgeText} numberOfLines={1}>
                              {allocationText}
                            </Text>
                          </View>
                        )}
                      </View>
                    );
                  })}
                  {Array.isArray(parsedBill.adjustments) &&
                    parsedBill.adjustments.map((adj: any) => (
                      <View key={adj.id} style={styles.billItemRow}>
                        <Text
                          style={[
                            styles.billItemName,
                            { fontStyle: 'italic', color: THEME.textSecondary },
                          ]}
                        >
                          {adj.type === 'fee' ? 'Phí' : 'Voucher'}: {adj.name}
                        </Text>
                        <Text
                          style={[
                            styles.billItemPrice,
                            adj.type === 'discount' && { color: '#059669' },
                          ]}
                        >
                          {adj.type === 'discount' ? '-' : '+'}
                          {formatVND(adj.amount)}
                        </Text>
                      </View>
                    ))}

                  {/* Summary of items & discrepancy or split breakdown */}
                  {(() => {
                    const fullSum = splitInfo.fullSum;
                    const isSplit = splitInfo.isSplit;
                    const splitTargetName = splitInfo.splitNames;
                    const diff = Math.abs(fullSum - transaction.amount);
                    const splitAmount = Math.max(0, fullSum - transaction.amount);

                    let totalDebtInitial = 0;
                    let totalDebtPaid = 0;
                    let totalDebtRemaining = 0;
                    if (debts && debts.length > 0) {
                      const membersToCheck = (parsedBill?.members && parsedBill.members.length > 1)
                        ? parsedBill.members.filter((m: any) => m.id !== 'me' && !m.isPayer).map((m: any) => m.name)
                        : splitTargetName.split(',').map((s: string) => s.trim()).filter(Boolean);

                      membersToCheck.forEach((name: string) => {
                        const match = findMatchingDebtForMember(name, 0, transaction, debts);
                        if (match) {
                          const init = match.initial_amount || match.remaining_amount;
                          const rem = match.remaining_amount;
                          const paid = Math.max(0, init - rem);
                          totalDebtInitial += init;
                          totalDebtPaid += paid;
                          totalDebtRemaining += rem;
                        }
                      });
                    }

                    if (isSplit) {
                      return (
                        <View style={styles.splitBillInfoBox}>
                          <View style={styles.splitBillInfoHeader}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
                              <Ionicons name="git-branch-outline" size={16} color="#000000" />
                              <Text style={styles.splitBillInfoTitle}>Hóa đơn đã được tách tiền</Text>
                            </View>
                            <View style={styles.splitBadge}>
                              <Text style={styles.splitBadgeText}>ĐÃ TÁCH</Text>
                            </View>
                          </View>

                          <View style={styles.splitBillDivider} />

                          <View style={styles.splitBillRow}>
                            <Text style={styles.splitBillLabel}>Tổng hóa đơn gốc:</Text>
                            <Text style={styles.splitBillVal}>{formatVND(fullSum)}</Text>
                          </View>

                          <View style={styles.splitBillRow}>
                            <Text style={styles.splitBillLabel}>Đã tách cho {splitTargetName}:</Text>
                            <Text style={[styles.splitBillVal, { color: '#DC2626' }]}>
                              -{formatVND(splitAmount)}
                            </Text>
                          </View>

                          {totalDebtPaid > 0 && (
                            <View style={styles.splitBillRow}>
                              <Text style={styles.splitBillLabel}>Đã thu nợ:</Text>
                              <Text style={[styles.splitBillVal, { color: '#059669', fontWeight: '800' }]}>
                                +{formatVND(totalDebtPaid)}
                              </Text>
                            </View>
                          )}

                          {totalDebtPaid > 0 && (
                            <View style={styles.splitBillRow}>
                              <Text style={styles.splitBillLabel}>Còn lại cần thu:</Text>
                              <Text style={[styles.splitBillVal, { color: totalDebtRemaining > 0 ? '#DC2626' : '#059669', fontWeight: '800' }]}>
                                {totalDebtRemaining > 0 ? formatVND(totalDebtRemaining) : 'Đã tất toán'}
                              </Text>
                            </View>
                          )}

                          <View style={[styles.splitBillRow, { paddingTop: 6, marginTop: 4, borderTopWidth: 1.5, borderTopColor: '#E5E7EB' }]}>
                            <Text style={[styles.splitBillLabel, { fontWeight: '800', color: '#000000' }]}>
                              Phần bạn chi trả:
                            </Text>
                            <Text style={[styles.splitBillVal, { fontWeight: '900', color: '#000000', fontSize: 13.5 }]}>
                              {transaction.amount === 0 ? '0 ₫ (Trả hộ 100%)' : formatVND(transaction.amount)}
                            </Text>
                          </View>

                          <Text style={styles.splitBillHelpText}>
                            {transaction.amount === 0
                              ? 'Bạn đã trả hộ 100% hóa đơn này cho bạn bè. Toàn bộ các phần chia đã được tự động ghi nhận vào Sổ Nợ.'
                              : 'Khoản chia đã được tự động ghi nhận vào Sổ Nợ. Số tiền của giao dịch này được giữ đúng theo phần bạn thực chi.'}
                          </Text>

                          <Pressable
                            style={styles.splitBillPrintBtn}
                            onPress={() => {
                              hapticLight();
                              setShowPrintModal(true);
                            }}
                          >
                            <Ionicons name="print-outline" size={15} color="#000000" />
                            <Text style={styles.splitBillPrintBtnText}>
                              In / Xuất hóa đơn
                            </Text>
                          </Pressable>
                        </View>
                      );
                    }

                    return (
                      <View>
                        <View style={styles.billItemsSummaryRow}>
                          <Text style={styles.billItemsSummaryLabel}>Tổng tiền các món:</Text>
                          <Text style={styles.billItemsSummaryVal}>{formatVND(fullSum)}</Text>
                        </View>
                        {diff > 100 && (
                          <View style={styles.itemsDiscrepancyBox}>
                            <Text style={styles.itemsDiscrepancyTitle}>
                              ⚠️ Tổng món ({formatVND(fullSum)}) chênh lệch với số tiền giao dịch ({formatVND(transaction.amount)}).
                            </Text>
                            <Pressable
                              style={styles.itemsDiscrepancyBtn}
                              onPress={() => {
                                showConfirm(
                                  'Cập nhật số tiền',
                                  `Cập nhật số tiền giao dịch từ ${formatVND(transaction.amount)} thành ${formatVND(fullSum)} theo tổng món?`,
                                  async () => {
                                    await updateTransactionDetails(transaction.id, { amount: fullSum });
                                    hapticSuccess();
                                  }
                                );
                              }}
                            >
                              <Text style={styles.itemsDiscrepancyBtnText}>
                                Áp dụng {formatVND(fullSum)} vào giao dịch
                              </Text>
                            </Pressable>
                          </View>
                        )}
                      </View>
                    );
                  })()}
                </View>
              </View>
            )}

            {/* Nút thêm danh sách món nếu giao dịch chưa có chi tiết bill */}
            {(!parsedBill || !parsedBill.items || parsedBill.items.length === 0) && (
              <View style={styles.emptyBillItemsContainer}>
                <Pressable
                  style={styles.addBillItemsRowBtn}
                  onPress={() => {
                    hapticLight();
                    setEditItemsModalVisible(true);
                  }}
                >
                  <Ionicons name="receipt-outline" size={15} color="#000000" />
                  <Text style={styles.addBillItemsRowBtnText}>+ Thêm danh sách món & chi tiết hóa đơn</Text>
                </Pressable>
              </View>
            )}

            {/* Actions: Split Bill & Delete */}
            <View style={styles.actionsSection}>
              {transaction.type === 'expense' && onSplit && (() => {
                const splitMatch = transaction.note?.match(/\[(?:Trả hộ 100% - )?Đã tách cho ([^\]]+)\]/i);
                return (
                  <Pressable
                    style={styles.splitActionBtn}
                    onPress={() => {
                      hapticLight();
                      onSplit(transaction);
                    }}
                  >
                    <View style={styles.cardShadowBlockSm} />
                    <View style={styles.splitActionInner}>
                      <View style={styles.splitActionIconBox}>
                        <Ionicons
                          name={splitMatch ? "git-branch" : "people-outline"}
                          size={18}
                          color="#000000"
                        />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.splitActionTitle}>
                          {splitMatch ? 'Tách thêm / Chia lại hóa đơn' : 'Chia hóa đơn'}
                        </Text>
                        <Text style={styles.splitActionSub}>
                          {splitMatch
                            ? `Đã chia cho ${splitMatch[1]} • Chạm nếu muốn điều chỉnh lại`
                            : 'Chuyển một phần chi tiêu này thành khoản người khác nợ'}
                        </Text>
                      </View>
                      <Ionicons
                        name="chevron-forward"
                        size={18}
                        color="#000000"
                      />
                    </View>
                  </Pressable>
                );
              })()}

              {/* Custom Delete Trigger */}
              <Pressable
                style={styles.deleteActionBtn}
                onPress={() => {
                  hapticLight();
                  setShowDeleteConfirm(true);
                }}
              >
                <Ionicons name="trash-outline" size={18} color="#EF4444" />
                <Text style={styles.deleteActionText}>Xóa giao dịch này</Text>
              </Pressable>
            </View>

            <View style={{ height: 40 }} />
          </ScrollView>
        </View>
      </View>

      {/* Custom Neo-brutalist Delete Confirmation Modal (NO system Alert) */}
      <DeleteConfirmModal
        visible={showDeleteConfirm}
        transaction={transaction}
        isBalanceHidden={isBalanceHidden}
        onClose={() => setShowDeleteConfirm(false)}
        onConfirmDelete={async (tx) => {
          await removeTransaction(tx.id);
          onDelete?.(tx);
          setShowDeleteConfirm(false);
          onClose();
        }}
        onRecreate={onRecreate ? (tx) => {
          setShowDeleteConfirm(false);
          onClose();
          onRecreate(tx);
        } : undefined}
      />
      {/* Invoice Print & Share Modal */}
      <InvoicePrintModal
        visible={showPrintModal}
        onClose={() => setShowPrintModal(false)}
        transaction={transaction}
        parsedBill={parsedBill}
        wallets={wallets}
        debts={debts}
      />
      {/* Edit Bill Items Modal */}
      <EditBillItemsModal
        visible={editItemsModalVisible}
        onClose={() => setEditItemsModalVisible(false)}
        initialItems={parsedBill?.items || []}
        initialAdjustments={parsedBill?.adjustments || []}
        targetAmount={splitInfo.isSplit && splitInfo.fullSum > 0 ? splitInfo.fullSum : transaction?.amount}
        isSplitBill={splitInfo.isSplit}
        myShareAmount={splitInfo.isSplit ? transaction?.amount : undefined}
        onSave={handleSaveBillItems}
      />
      {AlertModalComponent}

      {/* Fullscreen Image Preview Modal */}
      <Modal
        visible={!!viewingImageUri}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setViewingImageUri(null)}
      >
        <View style={styles.fullscreenModalBackdrop}>
          <Pressable
            style={styles.fullscreenCloseBtn}
            onPress={() => setViewingImageUri(null)}
          >
            <Ionicons name="close" size={24} color="#FFFFFF" />
          </Pressable>
          {viewingImageUri && (
            <Image
              source={{ uri: viewingImageUri }}
              style={styles.fullscreenImage}
              resizeMode="contain"
            />
          )}
        </View>
      </Modal>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.65)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: THEME.bg,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingTop: 18,
    paddingHorizontal: 20,
    maxHeight: '90%',
    borderTopWidth: 3,
    borderLeftWidth: 2.5,
    borderRightWidth: 2.5,
    borderColor: '#000000',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  titleBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: '900',
    color: '#000000',
    letterSpacing: -0.5,
  },
  closeBtn: {
    padding: 6,
    borderRadius: 10,
    backgroundColor: '#FFFFFF',
    borderWidth: 2,
    borderColor: '#000000',
  },
  scrollArea: {
    flexGrow: 1,
  },
  heroCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    borderWidth: 2.5,
    borderColor: '#000000',
    paddingVertical: 18,
    paddingHorizontal: 16,
    alignItems: 'center',
    marginBottom: 16,
    shadowColor: '#000000',
    shadowOffset: { width: 3, height: 3 },
    shadowOpacity: 1,
    shadowRadius: 0,
    elevation: 4,
  },
  typeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1.5,
    borderColor: '#000000',
    marginBottom: 10,
  },
  typeBadgeText: {
    fontSize: 12,
    fontWeight: '800',
  },
  heroAmount: {
    fontSize: 32,
    fontWeight: '900',
    color: '#000000',
    letterSpacing: -0.5,
    marginBottom: 6,
  },
  incomeColor: {
    color: '#15803D',
  },
  expenseColor: {
    color: '#E11D48',
  },
  transferColor: {
    color: '#0284C7',
  },
  heroSubDate: {
    fontSize: 13,
    fontWeight: '700',
    color: '#6B7280',
  },
  sectionCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    borderWidth: 2,
    borderColor: '#000000',
    padding: 14,
    marginBottom: 14,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
    gap: 8,
  },
  sectionTitleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
    flexShrink: 1,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '900',
    color: '#000000',
    flexShrink: 1,
  },
  actionToggleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: THEME.primary,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1.5,
    borderColor: '#000000',
  },
  actionToggleText: {
    fontSize: 12,
    fontWeight: '800',
    color: '#000000',
  },
  walletDisplayBox: {
    backgroundColor: '#F9FAFB',
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: '#E5E7EB',
    padding: 12,
  },
  walletItemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  walletDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#000000',
  },
  walletRoleLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#6B7280',
  },
  walletNameText: {
    fontSize: 14,
    fontWeight: '800',
    color: '#000000',
  },
  walletBalanceBadge: {
    fontSize: 13,
    fontWeight: '800',
    color: '#000000',
  },
  transferTargetTabs: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 12,
  },
  transferTargetTab: {
    flex: 1,
    paddingVertical: 8,
    alignItems: 'center',
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: '#000000',
    backgroundColor: '#F3F4F6',
  },
  transferTargetTabActive: {
    backgroundColor: THEME.primary,
  },
  transferTargetTabText: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#4B5563',
  },
  transferTargetTabTextActive: {
    color: '#000000',
  },
  walletsGrid: {
    gap: 8,
  },
  walletChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#F9FAFB',
    padding: 10,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: '#000000',
  },
  walletChipSelected: {
    backgroundColor: '#FEF08A',
  },
  walletChipDisabled: {
    opacity: 0.5,
    borderColor: '#D1D5DB',
  },
  walletChipIconBox: {
    width: 32,
    height: 32,
    borderRadius: 8,
    borderWidth: 1.5,
    borderColor: '#000000',
    justifyContent: 'center',
    alignItems: 'center',
  },
  walletChipName: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#000000',
  },
  walletChipNameSelected: {
    fontWeight: '900',
  },
  walletChipSub: {
    fontSize: 11,
    fontWeight: '600',
    color: '#6B7280',
  },
  disabledChipTag: {
    fontSize: 10,
    fontWeight: '800',
    color: '#9CA3AF',
  },
  timeDisplayBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#F9FAFB',
    padding: 12,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: '#E5E7EB',
  },
  timeIconBox: {
    width: 36,
    height: 36,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: '#000000',
    backgroundColor: THEME.popYellow,
    justifyContent: 'center',
    alignItems: 'center',
  },
  timeMainText: {
    fontSize: 14,
    fontWeight: '800',
    color: '#000000',
  },
  timeSubText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#6B7280',
    marginTop: 2,
  },
  quickDateChipsRow: {
    flexDirection: 'row',
    gap: 6,
    marginBottom: 12,
  },
  quickChip: {
    flex: 1,
    paddingVertical: 7,
    alignItems: 'center',
    borderRadius: 8,
    borderWidth: 1.5,
    borderColor: '#000000',
    backgroundColor: '#F3F4F6',
  },
  quickChipActive: {
    backgroundColor: '#000000',
  },
  quickChipText: {
    fontSize: 11.5,
    fontWeight: '800',
    color: '#000000',
  },
  quickChipTextActive: {
    color: '#FFFFFF',
  },
  monthNavRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
    paddingHorizontal: 4,
  },
  monthNavBtn: {
    padding: 6,
    borderRadius: 8,
    borderWidth: 1.5,
    borderColor: '#000000',
    backgroundColor: '#F3F4F6',
  },
  monthNavTitle: {
    fontSize: 13,
    fontWeight: '900',
    color: '#000000',
  },
  weekHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    marginBottom: 6,
  },
  weekHeaderText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#6B7280',
    width: 32,
    textAlign: 'center',
  },
  daysGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-start',
    gap: 4,
    marginBottom: 12,
  },
  dayCellEmpty: {
    width: 34,
    height: 34,
  },
  dayCell: {
    width: 34,
    height: 34,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    backgroundColor: '#FFFFFF',
  },
  dayCellSelected: {
    backgroundColor: THEME.popYellow,
    borderColor: '#000000',
    borderWidth: 1.5,
  },
  dayCellToday: {
    borderColor: '#000000',
    borderWidth: 1.5,
  },
  dayCellText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#000000',
  },
  dayCellTextSelected: {
    fontWeight: '900',
  },
  dayCellTextToday: {
    fontWeight: '900',
  },
  timeSectionLabel: {
    fontSize: 11.5,
    fontWeight: '800',
    color: '#6B7280',
    textTransform: 'uppercase',
    marginBottom: 8,
  },
  timePresetsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 14,
  },
  timePresetChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1.5,
    borderColor: '#000000',
    backgroundColor: '#F3F4F6',
  },
  timePresetText: {
    fontSize: 11.5,
    fontWeight: '800',
    color: '#000000',
  },
  stepperContainer: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 12,
    marginBottom: 14,
  },
  stepperBox: {
    alignItems: 'center',
  },
  stepperLabel: {
    fontSize: 10,
    fontWeight: '800',
    color: '#6B7280',
    marginBottom: 4,
  },
  stepperControlRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#F3F4F6',
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: '#000000',
    padding: 3,
  },
  stepperBtn: {
    width: 28,
    height: 28,
    borderRadius: 6,
    backgroundColor: '#FFFFFF',
    borderWidth: 1.5,
    borderColor: '#000000',
    justifyContent: 'center',
    alignItems: 'center',
  },
  stepperValue: {
    fontSize: 16,
    fontWeight: '900',
    color: '#000000',
    minWidth: 32,
    textAlign: 'center',
  },
  stepperColon: {
    fontSize: 20,
    fontWeight: '900',
    color: '#000000',
    marginTop: 14,
  },
  saveTimeBtn: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 6,
    backgroundColor: THEME.popYellow,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: '#000000',
  },
  saveTimeBtnText: {
    fontSize: 13,
    fontWeight: '900',
    color: '#000000',
  },
  currentCategoryCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#F9FAFB',
    padding: 10,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: '#E5E7EB',
  },
  categoryIconBox: {
    width: 44,
    height: 44,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: '#000000',
    justifyContent: 'center',
    alignItems: 'center',
  },
  currentCategoryName: {
    fontSize: 16,
    fontWeight: '900',
    color: '#000000',
  },
  currentCategorySub: {
    fontSize: 11,
    fontWeight: '600',
    color: '#6B7280',
    marginTop: 2,
  },
  pickerContainer: {
    marginTop: 12,
    borderTopWidth: 1.5,
    borderTopColor: '#E5E7EB',
    paddingTop: 12,
  },
  pickerLabel: {
    fontSize: 11.5,
    fontWeight: '800',
    color: '#6B7280',
    textTransform: 'uppercase',
    marginBottom: 8,
  },
  categoriesGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  catChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#F3F4F6',
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: '#000000',
  },
  catChipSelected: {
    backgroundColor: '#FEF08A',
    borderColor: '#000000',
  },
  catChipIconBox: {
    width: 26,
    height: 26,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#000000',
    justifyContent: 'center',
    alignItems: 'center',
  },
  catChipText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#000000',
  },
  catChipTextSelected: {
    fontWeight: '900',
  },
  infoDetailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 4,
  },
  infoLabelGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  infoDetailLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: '#000000',
  },
  infoValueBadge: {
    backgroundColor: '#F3F4F6',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1.5,
    borderColor: '#000000',
    maxWidth: '55%',
  },
  infoValueText: {
    fontSize: 13,
    fontWeight: '800',
    color: '#000000',
  },
  noteValueText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#374151',
    flex: 1,
    textAlign: 'right',
    marginLeft: 12,
  },
  actionsSection: {
    gap: 10,
    marginTop: 6,
  },
  splitActionBtn: {
    position: 'relative',
    marginRight: 3,
    marginBottom: 3,
  },
  splitActionInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 2,
    borderColor: '#000000',
  },
  splitActionIconBox: {
    width: 38,
    height: 38,
    borderRadius: 10,
    backgroundColor: '#FEF08A',
    borderWidth: 1.5,
    borderColor: '#000000',
    justifyContent: 'center',
    alignItems: 'center',
  },
  splitActionTitle: {
    fontSize: 14,
    fontWeight: '900',
    color: '#000000',
  },
  splitActionSub: {
    fontSize: 11.5,
    fontWeight: '600',
    color: '#4B5563',
    marginTop: 2,
  },
  deleteActionBtn: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FFFFFF',
    paddingVertical: 13,
    borderRadius: 14,
    borderWidth: 2,
    borderColor: '#EF4444',
  },
  deleteActionText: {
    fontSize: 14,
    fontWeight: '800',
    color: '#EF4444',
  },
  creditSummaryBox: {
    backgroundColor: '#F9FAFB',
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: '#E5E7EB',
    padding: 12,
    marginBottom: 10,
    gap: 6,
  },
  creditSummaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  creditSummaryLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: '#4B5563',
  },
  creditSummaryVal: {
    fontSize: 13.5,
    fontWeight: '900',
    color: '#000000',
  },
  creditEditDueDateCard: {
    backgroundColor: '#FEF9C3',
    borderRadius: 14,
    borderWidth: 2,
    borderColor: '#000000',
    padding: 12,
    marginBottom: 12,
  },
  creditEditTitle: {
    fontSize: 13,
    fontWeight: '900',
    color: '#000000',
  },
  creditEditSubtitle: {
    fontSize: 11,
    fontWeight: '600',
    color: '#713F12',
    marginTop: 2,
    marginBottom: 10,
  },
  creditQuickChipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 10,
  },
  creditQuickChip: {
    backgroundColor: '#FFFFFF',
    paddingVertical: 5,
    paddingHorizontal: 9,
    borderRadius: 8,
    borderWidth: 1.5,
    borderColor: '#000000',
  },
  creditQuickChipActive: {
    backgroundColor: '#FACC15',
  },
  creditQuickChipText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#000000',
  },
  creditQuickChipTextActive: {
    fontWeight: '900',
  },
  creditStepperContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginBottom: 12,
  },
  creditStepperBox: {
    alignItems: 'center',
  },
  creditStepperLabel: {
    fontSize: 10,
    fontWeight: '800',
    color: '#713F12',
    marginBottom: 2,
  },
  creditStepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: '#000000',
    paddingHorizontal: 4,
    paddingVertical: 3,
    gap: 4,
  },
  creditStepBtn: {
    width: 26,
    height: 26,
    backgroundColor: '#FEF08A',
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#000000',
    justifyContent: 'center',
    alignItems: 'center',
  },
  creditStepValue: {
    fontSize: 13,
    fontWeight: '900',
    color: '#000000',
    paddingHorizontal: 6,
    minWidth: 32,
    textAlign: 'center',
  },
  creditStepperSlash: {
    fontSize: 18,
    fontWeight: '900',
    color: '#000000',
    marginTop: 12,
  },
  saveDueDateBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#FACC15',
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: '#000000',
    paddingVertical: 10,
  },
  saveDueDateBtnText: {
    fontSize: 13,
    fontWeight: '900',
    color: '#000000',
  },
  creditTermsList: {
    gap: 8,
  },
  creditTermItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: '#E5E7EB',
    padding: 10,
  },
  creditTermItemHighlight: {
    borderColor: '#EAB308',
    backgroundColor: '#FEFCE8',
  },
  creditTermItemPaid: {
    opacity: 0.65,
    backgroundColor: '#F9FAFB',
  },
  creditTermLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
    marginRight: 8,
  },
  creditTermBadge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#000000',
  },
  creditTermBadgeText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#000000',
  },
  creditTermDate: {
    fontSize: 12,
    fontWeight: '700',
    color: '#374151',
  },
  creditTermDueTag: {
    fontSize: 10,
    fontWeight: '800',
    color: '#D97706',
    marginTop: 1,
  },
  creditTermRight: {
    alignItems: 'flex-end',
    gap: 4,
  },
  creditTermAmount: {
    fontSize: 13,
    fontWeight: '900',
    color: '#000000',
  },
  creditStatusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    borderWidth: 1,
  },
  creditStatusPillText: {
    fontSize: 10,
    fontWeight: '800',
  },
  cardShadowBlock: {
    position: 'absolute',
    top: 4,
    left: 4,
    right: -4,
    bottom: -4,
    backgroundColor: '#000000',
    borderRadius: 16,
  },
  cardShadowBlockSm: {
    position: 'absolute',
    top: 3,
    left: 3,
    right: -3,
    bottom: -3,
    backgroundColor: '#000000',
    borderRadius: 14,
  },
  amortizeCardShadow: {
    position: 'relative',
    marginBottom: 16,
    marginRight: 4,
  },
  amortizeCardInner: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 2,
    borderColor: '#000000',
    padding: 14,
  },
  amortizeHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  amortizeIconBox: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: '#EEF2FF',
    borderWidth: 2,
    borderColor: '#000000',
    justifyContent: 'center',
    alignItems: 'center',
  },
  amortizeTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
    marginBottom: 2,
  },
  amortizeTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: '#000000',
  },
  amortizeActiveBadge: {
    backgroundColor: '#DCFCE7',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#000000',
  },
  amortizeActiveBadgeText: {
    fontSize: 9,
    fontWeight: '900',
    color: '#15803D',
  },
  amortizeSubtitle: {
    fontSize: 11,
    color: '#4B5563',
    lineHeight: 16,
    marginTop: 2,
  },
  neoSwitchTrack: {
    width: 48,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#E5E7EB',
    borderWidth: 2,
    borderColor: '#000000',
    padding: 2,
    justifyContent: 'center',
  },
  neoSwitchTrackActive: {
    backgroundColor: '#10B981',
  },
  neoSwitchThumb: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: '#FFFFFF',
    borderWidth: 1.5,
    borderColor: '#000000',
  },
  neoSwitchThumbActive: {
    transform: [{ translateX: 20 }],
    backgroundColor: '#FFFFFF',
  },
  amortizeDetailBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#EEF2FF',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#C7D2FE',
    marginTop: 12,
  },
  amortizeDetailText: {
    fontSize: 11,
    color: '#374151',
    flex: 1,
    lineHeight: 16,
  },
  receiptGalleryScroll: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingTop: 8,
  },
  receiptActionsBar: {
    marginTop: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  aiScanReceiptBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#EEF2FF',
    borderWidth: 1.5,
    borderColor: '#6366F1',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  aiScanReceiptBtnText: {
    fontSize: 12,
    fontWeight: '800',
    color: '#4338CA',
  },
  itemsDiscrepancyBox: {
    marginTop: 10,
    padding: 10,
    backgroundColor: '#FEF3C7',
    borderWidth: 1.5,
    borderColor: '#D97706',
    borderRadius: 8,
    gap: 6,
  },
  itemsDiscrepancyTitle: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#92400E',
    lineHeight: 16,
  },
  itemsDiscrepancyBtn: {
    alignSelf: 'flex-start',
    backgroundColor: '#D97706',
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  itemsDiscrepancyBtnText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  billItemsSummaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderTopWidth: 1.5,
    borderTopColor: '#000000',
    paddingTop: 8,
    marginTop: 8,
  },
  billItemsSummaryLabel: {
    fontSize: 12,
    fontWeight: '800',
    color: '#000000',
  },
  billItemsSummaryVal: {
    fontSize: 13,
    fontWeight: '900',
    color: '#000000',
  },
  receiptThumbWrapper: {
    position: 'relative',
    width: 72,
    height: 72,
  },
  receiptThumbnail: {
    width: 72,
    height: 72,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: '#000000',
    backgroundColor: '#E2E8F0',
  },
  receiptRemoveBtn: {
    position: 'absolute',
    top: -6,
    right: -6,
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: '#EF4444',
    borderWidth: 1.5,
    borderColor: '#000000',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 10,
  },
  emptyReceiptBox: {
    backgroundColor: '#F9FAFB',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderStyle: 'dashed',
    borderRadius: 8,
    padding: 12,
    marginTop: 8,
    alignItems: 'center',
  },
  emptyReceiptText: {
    fontSize: 11.5,
    color: '#9CA3AF',
    fontStyle: 'italic',
  },
  fullscreenModalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.95)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  fullscreenCloseBtn: {
    position: 'absolute',
    top: 50,
    right: 20,
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(255, 255, 255, 0.25)',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 100,
  },
  fullscreenImage: {
    width: '94%',
    height: '80%',
  },
  billItemsCardShadow: {
    position: 'relative',
    marginBottom: 16,
    marginRight: 4,
  },
  billItemsCardInner: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 2.5,
    borderColor: '#000000',
    padding: 14,
  },
  billItemsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 10,
    paddingBottom: 6,
    borderBottomWidth: 1.5,
    borderBottomColor: '#E5E7EB',
  },
  billItemsTitle: {
    fontSize: 13,
    fontWeight: '900',
    color: '#000000',
  },
  billItemRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 2,
  },
  billItemName: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#000000',
  },
  billItemPrice: {
    fontSize: 12.5,
    fontWeight: '900',
    color: '#000000',
  },
  billItemRowContainer: {
    paddingVertical: 5,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#F3F4F6',
  },
  billItemAssignedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 2,
    paddingLeft: 2,
  },
  billItemAssignedBadgeText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#4B5563',
  },
  splitBillInfoBox: {
    marginTop: 12,
    padding: 12,
    backgroundColor: '#F9FAFB',
    borderWidth: 1.5,
    borderColor: '#000000',
    borderRadius: 12,
    gap: 6,
  },
  splitBillInfoHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  splitBillInfoTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: '#000000',
  },
  splitBadge: {
    backgroundColor: '#FFE600',
    borderWidth: 1.5,
    borderColor: '#000000',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  splitBadgeText: {
    fontSize: 10,
    fontWeight: '900',
    color: '#000000',
    letterSpacing: 0.5,
  },
  splitBillDivider: {
    height: 1.5,
    backgroundColor: '#E5E7EB',
    marginVertical: 3,
  },
  splitBillRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 8,
  },
  splitBillLabel: {
    flex: 1,
    fontSize: 12,
    fontWeight: '600',
    color: '#374151',
  },
  splitBillVal: {
    flexShrink: 0,
    fontSize: 12.5,
    fontWeight: '800',
    color: '#111827',
    textAlign: 'right',
  },
  splitBillHelpText: {
    fontSize: 11,
    lineHeight: 15,
    color: '#4B5563',
    fontStyle: 'italic',
    marginTop: 4,
  },
  printBillHeaderBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3.5,
    backgroundColor: '#F3F4F6',
    borderWidth: 1.5,
    borderColor: '#000000',
    paddingHorizontal: 7,
    paddingVertical: 3.5,
    borderRadius: 6,
  },
  printBillHeaderBtnText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#000000',
  },
  editBillHeaderBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3.5,
    backgroundColor: '#FEF08A',
    borderWidth: 1.5,
    borderColor: '#000000',
    paddingHorizontal: 7,
    paddingVertical: 3.5,
    borderRadius: 6,
  },
  editBillHeaderBtnText: {
    fontSize: 11,
    fontWeight: '900',
    color: '#000000',
  },
  emptyBillItemsContainer: {
    marginBottom: 16,
  },
  addBillItemsRowBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#FFFFFF',
    borderWidth: 1.5,
    borderColor: '#000000',
    borderStyle: 'dashed',
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 16,
  },
  addBillItemsRowBtnText: {
    fontSize: 12,
    fontWeight: '800',
    color: '#000000',
  },
  splitBillPrintBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#FFFFFF',
    borderWidth: 1.5,
    borderColor: '#000000',
    borderRadius: 8,
    paddingVertical: 8,
    paddingHorizontal: 12,
    marginTop: 6,
    shadowColor: '#000000',
    shadowOffset: { width: 1.5, height: 1.5 },
    shadowOpacity: 1,
    shadowRadius: 0,
    elevation: 2,
  },
  splitBillPrintBtnText: {
    fontSize: 12,
    fontWeight: '800',
    color: '#000000',
  },
});

