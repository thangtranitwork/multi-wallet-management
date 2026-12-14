import React, { useState, useEffect, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  Pressable,
  ScrollView,
  TextInput,
  ActivityIndicator,
  Image,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { useSQLiteContext } from 'expo-sqlite';
import dayjs from 'dayjs';
import { useWallet } from '../context/WalletContext';
import { useSecurity } from '../context/SecurityContext';
import { useCustomAlert } from './CustomAlertModal';
import { THEME, formatVND } from '../constants';
import { hapticLight, hapticMedium, hapticSuccess, hapticError } from '../utils/haptics';
import {
  analyzeCreditStatementImages,
  computeDefaultStatementDueDate,
  matchImportedItemsWithExisting,
  StatementImportedItem,
} from '../services/statementImportService';

interface StatementImportModalProps {
  visible: boolean;
  onClose: () => void;
  defaultCreditWalletId?: string;
}

export const StatementImportModal: React.FC<StatementImportModalProps> = ({
  visible,
  onClose,
  defaultCreditWalletId,
}) => {
  const db = useSQLiteContext();
  const { wallets, plannedExpenses, addPlannedExpensesBatch, isBalanceHidden } = useWallet();
  const { temporarilyBypassLock } = useSecurity();
  const { showAlert, AlertModalComponent } = useCustomAlert(false);

  const creditWallets = useMemo(
    () => wallets.filter((w) => w.type === 'credit'),
    [wallets]
  );

  const [selectedWalletId, setSelectedWalletId] = useState<string>('');
  const [imageUris, setImageUris] = useState<string[]>([]);
  const [isScanning, setIsScanning] = useState<boolean>(false);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [scannedItems, setScannedItems] = useState<StatementImportedItem[]>([]);
  const [detectedStatementMonth, setDetectedStatementMonth] = useState<string | null>(null);
  const [targetDate, setTargetDate] = useState<string>(dayjs().add(1, 'month').format('YYYY-MM-DD'));
  const [selectionOverrides, setSelectionOverrides] = useState<Record<string, boolean>>({});
  const [hasScanned, setHasScanned] = useState<boolean>(false);

  useEffect(() => {
    if (visible) {
      const initialW =
        (defaultCreditWalletId &&
          creditWallets.find((w) => w.id === defaultCreditWalletId)) ||
        creditWallets[0];
      setSelectedWalletId(initialW?.id || '');
      setImageUris([]);
      setScannedItems([]);
      setDetectedStatementMonth(null);
      setSelectionOverrides({});
      setHasScanned(false);
      setIsScanning(false);
      setIsSaving(false);
      setTargetDate(
        computeDefaultStatementDueDate(
          dayjs().format('YYYY-MM'),
          initialW?.due_day,
          initialW?.statement_day
        )
      );
    }
  }, [visible, defaultCreditWalletId, creditWallets]);

  const selectedWallet = useMemo(
    () => creditWallets.find((w) => w.id === selectedWalletId) || null,
    [creditWallets, selectedWalletId]
  );

  const targetMonth = useMemo(() => {
    if (/^\d{4}-\d{2}/.test(targetDate)) {
      return targetDate.substring(0, 7);
    }
    return dayjs().format('YYYY-MM');
  }, [targetDate]);

  // Đối chiếu trùng lặp realtime mỗi khi đổi ví hoặc đổi tháng trên targetDate
  const matchedItems = useMemo(() => {
    if (!selectedWalletId || scannedItems.length === 0) return [];
    const matched = matchImportedItemsWithExisting(
      scannedItems,
      selectedWalletId,
      targetMonth,
      plannedExpenses
    );
    return matched.map((item) => ({
      ...item,
      selected:
        selectionOverrides[item.id] !== undefined
          ? selectionOverrides[item.id]
          : item.selected,
    }));
  }, [scannedItems, selectedWalletId, targetMonth, plannedExpenses, selectionOverrides]);

  const newCount = useMemo(
    () => matchedItems.filter((i) => !i.isDuplicate).length,
    [matchedItems]
  );
  const dupCount = useMemo(
    () => matchedItems.filter((i) => i.isDuplicate).length,
    [matchedItems]
  );
  const selectedItems = useMemo(
    () => matchedItems.filter((i) => i.selected),
    [matchedItems]
  );
  const selectedTotalAmount = useMemo(
    () => selectedItems.reduce((sum, i) => sum + i.amount, 0),
    [selectedItems]
  );

  const handleSelectWallet = (walletId: string) => {
    hapticLight();
    setSelectedWalletId(walletId);
    const w = creditWallets.find((item) => item.id === walletId);
    if (w) {
      const baseMonth = detectedStatementMonth || dayjs().format('YYYY-MM');
      setTargetDate(
        computeDefaultStatementDueDate(baseMonth, w.due_day, w.statement_day)
      );
    }
  };

  const handlePickImages = async () => {
    try {
      temporarilyBypassLock(120000);
      hapticLight();
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        showAlert('Cần quyền truy cập', 'Vui lòng cấp quyền thư viện ảnh để chọn ảnh sao kê.');
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsMultipleSelection: true,
        quality: 0.9,
      });

      if (!result.canceled && result.assets && result.assets.length > 0) {
        const uris = result.assets.map((a) => a.uri);
        setImageUris(uris);
        setScannedItems([]);
        setSelectionOverrides({});
        setHasScanned(false);
      }
    } catch (err: any) {
      showAlert('Lỗi chọn ảnh', err?.message || 'Không thể mở thư viện ảnh.');
    }
  };

  const handleScanImages = async () => {
    if (imageUris.length === 0) {
      hapticError();
      showAlert('Chưa có ảnh', 'Vui lòng chọn ít nhất 1 ảnh sao kê trước khi quét.');
      return;
    }
    if (!selectedWalletId) {
      hapticError();
      showAlert('Chưa chọn ví', 'Vui lòng chọn ví tín dụng cần đối chiếu.');
      return;
    }

    hapticMedium();
    setIsScanning(true);
    try {
      const scanRes = await analyzeCreditStatementImages(db, imageUris);
      setScannedItems(scanRes.items);
      setDetectedStatementMonth(scanRes.statement_month);
      setSelectionOverrides({});
      setHasScanned(true);

      const baseMonth = scanRes.statement_month || dayjs().format('YYYY-MM');
      setTargetDate(
        computeDefaultStatementDueDate(
          baseMonth,
          selectedWallet?.due_day,
          selectedWallet?.statement_day
        )
      );

      if (scanRes.items.length === 0) {
        showAlert('Không tìm thấy khoản chi', 'AI không đọc được danh sách giao dịch từ ảnh đã chọn.');
      } else {
        hapticSuccess();
      }
    } catch (err: any) {
      hapticError();
      showAlert('Lỗi quét ảnh sao kê', err?.message || 'Không thể phân tích ảnh sao kê.');
    } finally {
      setIsScanning(false);
    }
  };

  const handleToggleItem = (id: string, currentVal: boolean) => {
    hapticLight();
    setSelectionOverrides((prev) => ({
      ...prev,
      [id]: !currentVal,
    }));
  };

  const handleSelectAllNew = () => {
    hapticLight();
    const next: Record<string, boolean> = {};
    for (const item of matchedItems) {
      next[item.id] = !item.isDuplicate;
    }
    setSelectionOverrides(next);
  };

  const handleImport = async () => {
    if (selectedItems.length === 0) {
      hapticError();
      showAlert('Chưa chọn khoản nào', 'Vui lòng chọn ít nhất 1 khoản để import vào dự chi.');
      return;
    }
    if (!dayjs(targetDate, 'YYYY-MM-DD', true).isValid()) {
      hapticError();
      showAlert('Ngày không hợp lệ', 'Vui lòng nhập ngày đến hạn theo định dạng YYYY-MM-DD.');
      return;
    }

    hapticMedium();
    setIsSaving(true);
    try {
      await addPlannedExpensesBatch(
        selectedItems.map((item) => ({
          title: item.title,
          amount: item.amount,
          target_date: targetDate,
          wallet_id: null,
          to_wallet_id: selectedWalletId,
          category_id: null,
          planned_type: 'credit_payment',
          installment_current: item.installment_current,
          installment_total: item.installment_total,
          fee: 0,
          note: `Import sao kê ${dayjs(targetDate).format('MM/YYYY')}`,
        }))
      );
      hapticSuccess();
      showAlert(
        'Import thành công',
        `Đã thêm ${selectedItems.length} khoản vào dự chi tháng ${dayjs(targetDate).format('MM/YYYY')} cho ví ${selectedWallet?.name || ''}.`
      );
      onClose();
    } catch (err: any) {
      hapticError();
      showAlert('Lỗi import', err?.message || 'Không thể lưu các khoản dự chi.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent={true}
      onRequestClose={onClose}
    >
      <View style={styles.backdrop}>
        <View style={styles.container}>
          {/* Header */}
          <View style={styles.header}>
            <View style={styles.headerLeft}>
              <View style={styles.headerIcon}>
                <Ionicons name="scan-outline" size={20} color="#000000" />
              </View>
              <View>
                <Text style={styles.headerTitle}>Import Sao Kê Thẻ</Text>
                <Text style={styles.headerSub}>Quét ảnh hóa đơn • Tự lọc trùng</Text>
              </View>
            </View>
            <Pressable style={styles.closeBtn} onPress={onClose}>
              <Ionicons name="close" size={20} color="#000000" />
            </Pressable>
          </View>

          {creditWallets.length === 0 ? (
            <View style={styles.emptyBox}>
              <Ionicons name="card-outline" size={40} color="#9CA3AF" />
              <Text style={styles.emptyTitle}>Chưa có ví tín dụng nào</Text>
              <Text style={styles.emptySub}>
                Vui lòng tạo ít nhất 1 ví loại Thẻ tín dụng để sử dụng tính năng import sao kê.
              </Text>
            </View>
          ) : (
            <ScrollView style={styles.scrollArea} showsVerticalScrollIndicator={false}>
              {/* 1. Chọn ví tín dụng */}
              <Text style={styles.sectionLabel}>1. CHỌN VÍ TÍN DỤNG / TRẢ SAU *</Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={styles.walletScroll}
              >
                {creditWallets.map((w) => {
                  const isSelected = selectedWalletId === w.id;
                  return (
                    <Pressable
                      key={w.id}
                      style={[styles.walletChip, isSelected && styles.walletChipActive]}
                      onPress={() => handleSelectWallet(w.id)}
                    >
                      <Ionicons
                        name="card-outline"
                        size={14}
                        color={isSelected ? '#FFFFFF' : '#000000'}
                        style={{ marginRight: 6 }}
                      />
                      <Text
                        style={[
                          styles.walletChipText,
                          isSelected && styles.walletChipTextActive,
                        ]}
                      >
                        {w.name}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>

              {/* 2. Chọn ảnh sao kê */}
              <Text style={[styles.sectionLabel, { marginTop: 14 }]}>
                2. CHỌN ẢNH SAO KÊ (CÓ THỂ CHỌN NHIỀU ẢNH) *
              </Text>
              <View style={styles.imageActionsRow}>
                <Pressable style={styles.pickImageBtn} onPress={handlePickImages}>
                  <Ionicons name="images-outline" size={18} color="#000000" />
                  <Text style={styles.pickImageBtnText}>
                    {imageUris.length > 0
                      ? `Đã chọn ${imageUris.length} ảnh • Đổi ảnh`
                      : 'Chọn ảnh từ thư viện'}
                  </Text>
                </Pressable>

                {imageUris.length > 0 && (
                  <Pressable
                    style={[styles.scanBtn, isScanning && { opacity: 0.6 }]}
                    onPress={handleScanImages}
                    disabled={isScanning}
                  >
                    {isScanning ? (
                      <ActivityIndicator size="small" color="#FFFFFF" />
                    ) : (
                      <>
                        <Ionicons name="sparkles" size={16} color="#FACC15" />
                        <Text style={styles.scanBtnText}>
                          {hasScanned ? 'Quét lại' : 'Quét AI'}
                        </Text>
                      </>
                    )}
                  </Pressable>
                )}
              </View>

              {imageUris.length > 0 && (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  style={styles.previewImageScroll}
                >
                  {imageUris.map((uri, idx) => (
                    <View key={`${uri}_${idx}`} style={styles.thumbWrap}>
                      <Image source={{ uri }} style={styles.thumbImg} />
                      <View style={styles.thumbBadge}>
                        <Text style={styles.thumbBadgeText}>#{idx + 1}</Text>
                      </View>
                    </View>
                  ))}
                </ScrollView>
              )}

              {/* 3. Ngày đến hạn & Kết quả đối chiếu */}
              {hasScanned && (
                <View style={{ marginTop: 16 }}>
                  <Text style={styles.sectionLabel}>
                    3. NGÀY DỰ CHI / ĐẾN HẠN THANH TOÁN (YYYY-MM-DD)
                  </Text>
                  <View style={styles.dateRow}>
                    <Ionicons name="calendar-outline" size={18} color="#000000" />
                    <TextInput
                      style={styles.dateInput}
                      value={targetDate}
                      onChangeText={setTargetDate}
                      placeholder="YYYY-MM-DD"
                      placeholderTextColor="#9CA3AF"
                    />
                    <Text style={styles.monthTag}>
                      Kỳ {dayjs(targetDate).isValid() ? dayjs(targetDate).format('MM/YYYY') : targetMonth}
                    </Text>
                  </View>

                  <View style={styles.dateQuickRow}>
                    <Pressable
                      style={styles.dateQuickChip}
                      onPress={() => {
                        hapticLight();
                        const base = dayjs(targetDate).isValid() ? dayjs(targetDate) : dayjs();
                        setTargetDate(base.subtract(1, 'month').format('YYYY-MM-DD'));
                      }}
                    >
                      <Text style={styles.dateQuickChipText}>-1 tháng</Text>
                    </Pressable>
                    <Pressable
                      style={styles.dateQuickChip}
                      onPress={() => {
                        hapticLight();
                        const base = dayjs(targetDate).isValid() ? dayjs(targetDate) : dayjs();
                        setTargetDate(base.add(1, 'month').format('YYYY-MM-DD'));
                      }}
                    >
                      <Text style={styles.dateQuickChipText}>+1 tháng</Text>
                    </Pressable>
                    {(selectedWallet?.due_day || selectedWallet?.statement_day) && (
                      <Pressable
                        style={styles.dateQuickChip}
                        onPress={() => {
                          hapticLight();
                          const prefDay = selectedWallet.due_day || selectedWallet.statement_day || 1;
                          const cur = dayjs(targetDate).isValid() ? dayjs(targetDate) : dayjs();
                          const clamped = Math.min(prefDay, cur.daysInMonth());
                          setTargetDate(cur.date(clamped).format('YYYY-MM-DD'));
                        }}
                      >
                        <Text style={styles.dateQuickChipText}>
                          Ngày {selectedWallet.due_day || selectedWallet.statement_day}
                        </Text>
                      </Pressable>
                    )}
                    <Pressable
                      style={styles.dateQuickChip}
                      onPress={() => {
                        hapticLight();
                        const cur = dayjs(targetDate).isValid() ? dayjs(targetDate) : dayjs();
                        setTargetDate(cur.endOf('month').format('YYYY-MM-DD'));
                      }}
                    >
                      <Text style={styles.dateQuickChipText}>Cuối tháng</Text>
                    </Pressable>
                  </View>

                  {/* Summary bar */}
                  <View style={styles.summaryBanner}>
                    <View style={styles.summaryStat}>
                      <Text style={styles.summaryNum}>{matchedItems.length}</Text>
                      <Text style={styles.summaryLbl}>Đọc được</Text>
                    </View>
                    <View style={styles.summaryDivider} />
                    <View style={styles.summaryStat}>
                      <Text style={[styles.summaryNum, { color: '#047857' }]}>{newCount}</Text>
                      <Text style={styles.summaryLbl}>Khoản mới</Text>
                    </View>
                    <View style={styles.summaryDivider} />
                    <View style={styles.summaryStat}>
                      <Text style={[styles.summaryNum, { color: '#D97706' }]}>{dupCount}</Text>
                      <Text style={styles.summaryLbl}>Đã tồn tại</Text>
                    </View>
                  </View>

                  {matchedItems.length > 0 && (
                    <View style={styles.listHeaderRow}>
                      <Text style={styles.listHeaderTitle}>
                        DANH SÁCH ĐỐI CHIẾU ({selectedItems.length} ĐƯỢC CHỌN)
                      </Text>
                      <Pressable onPress={handleSelectAllNew}>
                        <Text style={styles.selectNewLink}>Chỉ chọn khoản mới</Text>
                      </Pressable>
                    </View>
                  )}

                  {matchedItems.map((item) => (
                    <Pressable
                      key={item.id}
                      style={[
                        styles.itemCard,
                        item.isDuplicate && styles.itemCardDup,
                        item.selected && styles.itemCardSelected,
                      ]}
                      onPress={() => handleToggleItem(item.id, item.selected)}
                    >
                      <View
                        style={[
                          styles.checkbox,
                          item.selected && styles.checkboxChecked,
                        ]}
                      >
                        {item.selected && (
                          <Ionicons name="checkmark" size={14} color="#FFFFFF" />
                        )}
                      </View>

                      <View style={styles.itemBody}>
                        <Text style={styles.itemTitle} numberOfLines={2}>
                          {item.title}
                        </Text>

                        <View style={styles.itemBadgesRow}>
                          {item.installment_current != null &&
                            item.installment_total != null && (
                              <View style={styles.instBadge}>
                                <Text style={styles.instBadgeText}>
                                  Kỳ {item.installment_current}/{item.installment_total}
                                </Text>
                              </View>
                            )}

                          {item.isDuplicate ? (
                            <View style={styles.dupBadge}>
                              <Ionicons name="copy-outline" size={11} color="#92400E" />
                              <Text style={styles.dupBadgeText}>
                                {item.matchReason || 'Đã tồn tại'}
                              </Text>
                            </View>
                          ) : (
                            <View style={styles.newBadge}>
                              <Text style={styles.newBadgeText}>Mới</Text>
                            </View>
                          )}
                        </View>
                      </View>

                      <Text style={styles.itemAmount}>
                        {isBalanceHidden ? '••••••' : formatVND(item.amount)}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              )}

              <View style={{ height: 24 }} />
            </ScrollView>
          )}

          {/* Footer Import Button */}
          {hasScanned && matchedItems.length > 0 && (
            <View style={styles.footer}>
              <View style={styles.footerInfo}>
                <Text style={styles.footerSub}>
                  Đã chọn {selectedItems.length} khoản
                </Text>
                <Text style={styles.footerTotal}>
                  {isBalanceHidden ? '•••••• ₫' : formatVND(selectedTotalAmount)}
                </Text>
              </View>

              <Pressable
                style={[
                  styles.importBtn,
                  (selectedItems.length === 0 || isSaving) && { opacity: 0.5 },
                ]}
                onPress={handleImport}
                disabled={selectedItems.length === 0 || isSaving}
              >
                {isSaving ? (
                  <ActivityIndicator size="small" color="#000000" />
                ) : (
                  <>
                    <Ionicons name="download-outline" size={18} color="#000000" />
                    <Text style={styles.importBtnText}>Import Dự Chi</Text>
                  </>
                )}
              </Pressable>
            </View>
          )}
        </View>
      </View>
      {AlertModalComponent}
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.55)',
    justifyContent: 'flex-end',
  },
  container: {
    backgroundColor: THEME.bg,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 2,
    borderLeftWidth: 2,
    borderRightWidth: 2,
    borderColor: '#000000',
    maxHeight: '92%',
    paddingTop: 16,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingBottom: 12,
    borderBottomWidth: 2,
    borderBottomColor: '#E5E7EB',
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  headerIcon: {
    width: 38,
    height: 38,
    borderRadius: 10,
    backgroundColor: '#FDE047',
    borderWidth: 2,
    borderColor: '#000000',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: '900',
    color: '#000000',
  },
  headerSub: {
    fontSize: 11,
    fontWeight: '700',
    color: '#6B7280',
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: '#FFFFFF',
    borderWidth: 2,
    borderColor: '#000000',
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollArea: {
    paddingHorizontal: 18,
    paddingTop: 14,
  },
  sectionLabel: {
    fontSize: 11,
    fontWeight: '900',
    color: '#374151',
    letterSpacing: 0.4,
    marginBottom: 8,
  },
  walletScroll: {
    flexDirection: 'row',
  },
  walletChip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: '#FFFFFF',
    borderWidth: 2,
    borderColor: '#000000',
    marginRight: 8,
  },
  walletChipActive: {
    backgroundColor: '#000000',
  },
  walletChipText: {
    fontSize: 13,
    fontWeight: '800',
    color: '#000000',
  },
  walletChipTextActive: {
    color: '#FFFFFF',
  },
  imageActionsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  pickImageBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#FFFFFF',
    borderWidth: 2,
    borderColor: '#000000',
    borderRadius: 12,
    paddingVertical: 11,
    paddingHorizontal: 12,
  },
  pickImageBtnText: {
    fontSize: 13,
    fontWeight: '800',
    color: '#000000',
  },
  scanBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#000000',
    borderRadius: 12,
    paddingVertical: 11,
    paddingHorizontal: 16,
  },
  scanBtnText: {
    fontSize: 13,
    fontWeight: '900',
    color: '#FFFFFF',
  },
  previewImageScroll: {
    marginTop: 10,
  },
  thumbWrap: {
    position: 'relative',
    marginRight: 8,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: '#000000',
    overflow: 'hidden',
  },
  thumbImg: {
    width: 64,
    height: 86,
    resizeMode: 'cover',
  },
  thumbBadge: {
    position: 'absolute',
    bottom: 2,
    right: 2,
    backgroundColor: 'rgba(0,0,0,0.75)',
    borderRadius: 4,
    paddingHorizontal: 4,
    paddingVertical: 1,
  },
  thumbBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  dateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderWidth: 2,
    borderColor: '#000000',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 8,
  },
  dateInput: {
    flex: 1,
    fontSize: 14,
    fontWeight: '800',
    color: '#000000',
    paddingVertical: 2,
  },
  monthTag: {
    fontSize: 11,
    fontWeight: '900',
    color: '#047857',
    backgroundColor: '#DCFCE7',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  dateQuickRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 8,
  },
  dateQuickChip: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1.5,
    borderColor: '#000000',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  dateQuickChipText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#000000',
  },
  summaryBanner: {
    marginTop: 12,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderWidth: 2,
    borderColor: '#000000',
    borderRadius: 14,
    paddingVertical: 10,
  },
  summaryStat: {
    flex: 1,
    alignItems: 'center',
  },
  summaryNum: {
    fontSize: 17,
    fontWeight: '900',
    color: '#000000',
  },
  summaryLbl: {
    fontSize: 11,
    fontWeight: '700',
    color: '#6B7280',
  },
  summaryDivider: {
    width: 1,
    height: 28,
    backgroundColor: '#E5E7EB',
  },
  listHeaderRow: {
    marginTop: 14,
    marginBottom: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  listHeaderTitle: {
    fontSize: 11,
    fontWeight: '900',
    color: '#374151',
  },
  selectNewLink: {
    fontSize: 12,
    fontWeight: '800',
    color: '#0284C7',
  },
  itemCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderWidth: 2,
    borderColor: '#E5E7EB',
    borderRadius: 14,
    padding: 10,
    marginBottom: 8,
    gap: 10,
  },
  itemCardSelected: {
    borderColor: '#000000',
  },
  itemCardDup: {
    backgroundColor: '#FFFBEB',
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: '#000000',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxChecked: {
    backgroundColor: '#000000',
  },
  itemBody: {
    flex: 1,
  },
  itemTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: '#000000',
  },
  itemBadgesRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 4,
  },
  instBadge: {
    backgroundColor: '#E0F2FE',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  instBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#0369A1',
  },
  dupBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  dupBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#92400E',
  },
  newBadge: {
    backgroundColor: '#DCFCE7',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  newBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#047857',
  },
  itemAmount: {
    fontSize: 13,
    fontWeight: '900',
    color: '#000000',
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingVertical: 14,
    backgroundColor: '#FFFFFF',
    borderTopWidth: 2,
    borderTopColor: '#000000',
  },
  footerInfo: {
    flex: 1,
  },
  footerSub: {
    fontSize: 11,
    fontWeight: '700',
    color: '#6B7280',
  },
  footerTotal: {
    fontSize: 16,
    fontWeight: '900',
    color: '#000000',
  },
  importBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FDE047',
    borderWidth: 2,
    borderColor: '#000000',
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  importBtnText: {
    fontSize: 14,
    fontWeight: '900',
    color: '#000000',
  },
  emptyBox: {
    padding: 36,
    alignItems: 'center',
    gap: 8,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '900',
    color: '#000000',
  },
  emptySub: {
    fontSize: 13,
    fontWeight: '600',
    color: '#6B7280',
    textAlign: 'center',
  },
});
