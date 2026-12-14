import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  Pressable,
  ScrollView,
  TextInput,
  Image,
  Switch,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import * as FileSystem from 'expo-file-system/legacy';
import { useSQLiteContext } from 'expo-sqlite';
import { Ionicons } from '@expo/vector-icons';
import { useCustomAlert } from './CustomAlertModal';
import { getCloudinaryConfig, uploadToCloudinary } from '../services/cloudinaryService';
import { useWallet } from '../context/WalletContext';
import { useSecurity } from '../context/SecurityContext';
import { Wallet, WalletType } from '../types';
import { THEME, WALLET_TYPES, WALLET_COLORS, WALLET_ICONS, formatVND } from '../constants';
import { VIETNAMESE_BANKS, findBankByBin, findBankByName, BankInfo } from '../constants/banks';
import { hapticLight, hapticSuccess, hapticError } from '../utils/haptics';

interface WalletModalProps {
  visible: boolean;
  onClose: () => void;
  targetWallet?: Wallet | null;
  wallet?: Wallet | null;
  isAdjustMode?: boolean;
  mode?: 'create' | 'edit' | 'adjust';
}

export const WalletModal: React.FC<WalletModalProps> = ({
  visible,
  onClose,
  targetWallet = null,
  wallet = null,
  isAdjustMode = false,
  mode,
}) => {
  const { addWallet, editWallet, adjustBalance, removeWallet } = useWallet();
  const { temporarilyBypassLock } = useSecurity();
  const { showAlert, showConfirm, AlertModalComponent } = useCustomAlert(false);
  const db = useSQLiteContext();

  const currentWallet = wallet || targetWallet || null;
  const isAdjust = mode === 'adjust' || isAdjustMode;

  const [name, setName] = useState<string>('');
  const [type, setType] = useState<WalletType>('bank');
  const [balanceStr, setBalanceStr] = useState<string>('0');
  const [creditLimitStr, setCreditLimitStr] = useState<string>('0');
  const [statementDayStr, setStatementDayStr] = useState<string>('');
  const [dueDayStr, setDueDayStr] = useState<string>('');
  const [bankBin, setBankBin] = useState<string>('970422');
  const [bankAccount, setBankAccount] = useState<string>('');
  const [isBankPickerOpen, setIsBankPickerOpen] = useState<boolean>(false);
  const [bankSearchText, setBankSearchText] = useState<string>('');
  const [qrImageUri, setQrImageUri] = useState<string | null>(null);
  const [color, setColor] = useState<string>(WALLET_COLORS[0]);
  const [icon, setIcon] = useState<string>(WALLET_ICONS[0]);
  const [isExcluded, setIsExcluded] = useState<boolean>(false);
  const [note, setNote] = useState<string>('');

  // Cho chế độ Điều chỉnh số dư
  const [adjustBalanceStr, setAdjustBalanceStr] = useState<string>('0');
  const [adjustNote, setAdjustNote] = useState<string>('');
  const [includeInReports, setIncludeInReports] = useState<boolean>(false);

  useEffect(() => {
    if (visible) {
      if (currentWallet) {
        if (isAdjust) {
          const initialAdjustVal =
            currentWallet.type === 'credit'
              ? Math.abs(Math.min(0, currentWallet.balance)).toString()
              : currentWallet.balance.toString();
          setAdjustBalanceStr(initialAdjustVal);
          setAdjustNote('');
          setIncludeInReports(false);
        } else {
          setName(currentWallet.name);
          setType(currentWallet.type);
          setBalanceStr(currentWallet.balance.toString());
          setCreditLimitStr((currentWallet.credit_limit || 0).toString());
          setStatementDayStr(currentWallet.statement_day ? currentWallet.statement_day.toString() : '');
          setDueDayStr(currentWallet.due_day ? currentWallet.due_day.toString() : '');
          setBankBin(currentWallet.bank_bin || (currentWallet.type === 'e_wallet' ? '971025' : '970422'));
          setBankAccount(currentWallet.bank_account || '');
          setIsBankPickerOpen(false);
          setBankSearchText('');
          setQrImageUri(currentWallet.qr_image_uri || null);
          setColor(currentWallet.color || WALLET_COLORS[0]);
          setIcon(currentWallet.icon || WALLET_ICONS[0]);
          setIsExcluded(currentWallet.is_excluded === 1);
          setNote(currentWallet.note || '');
        }
      } else {
        setName('');
        setType('bank');
        setBalanceStr('0');
        setCreditLimitStr('0');
        setStatementDayStr('');
        setDueDayStr('');
        setBankBin('970422');
        setBankAccount('');
        setIsBankPickerOpen(false);
        setBankSearchText('');
        setQrImageUri(null);
        setColor(WALLET_COLORS[1]);
        setIcon('business-outline');
        setIsExcluded(false);
        setNote('');
      }
    }
  }, [visible, currentWallet, isAdjust]);

  const handlePickQR = async () => {
    try {
      temporarilyBypassLock(120000);
      hapticLight();
      const permissionResult = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permissionResult.granted) {
        showAlert('Cần quyền truy cập', 'Vui lòng cấp quyền truy cập thư viện ảnh để tải lên mã QR.');
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: false,
        quality: 1,
      });

      if (!result.canceled && result.assets && result.assets.length > 0) {
        const src = result.assets[0].uri;
        let finalUri = src;

        try {
          const cfg = await getCloudinaryConfig(db);
          if (cfg.enabled && cfg.cloudName && cfg.uploadPreset) {
            const uploadRes = await uploadToCloudinary(src, cfg, 'multi_wallet_qrs');
            if (uploadRes.secureUrl) {
              finalUri = uploadRes.secureUrl;
            }
          }
        } catch (e) {
          console.warn('Lỗi tải QR lên Cloudinary:', e);
        }

        if (finalUri === src) {
          const qrDir = `${FileSystem.documentDirectory}wallet_qrs/`;
          const dirInfo = await FileSystem.getInfoAsync(qrDir);
          if (!dirInfo.exists) {
            await FileSystem.makeDirectoryAsync(qrDir, { intermediates: true });
          }

          const ext = src.split('.').pop() || 'jpg';
          finalUri = `${qrDir}qr_${Date.now()}.${ext}`;
          await FileSystem.copyAsync({ from: src, to: finalUri });
        }

        setQrImageUri(finalUri);
        hapticSuccess();
      }
    } catch (err: any) {
      hapticError();
      showAlert('Lỗi', err?.message || 'Không thể chọn ảnh mã QR');
    }
  };

  const handleRemoveQR = () => {
    hapticLight();
    setQrImageUri(null);
  };

  const handleSave = async () => {
    if (isAdjust && currentWallet) {
      const rawInput = parseInt(adjustBalanceStr.replace(/[^0-9-]/g, ''), 10);
      if (isNaN(rawInput)) {
        showAlert('Thiếu thông tin', 'Vui lòng nhập số tiền hợp lệ');
        return;
      }
      if (currentWallet.type === 'credit' && rawInput < 0) {
        showAlert('Giá trị không hợp lệ', 'Vui lòng nhập dư nợ thực tế dưới dạng số dương hoặc 0');
        return;
      }
      const newBal = currentWallet.type === 'credit' ? -Math.abs(rawInput) : rawInput;
      try {
        await adjustBalance(currentWallet.id, newBal, adjustNote.trim(), includeInReports);
        onClose();
      } catch (err: any) {
        showAlert('Lỗi', err?.message || 'Không thể điều chỉnh số dư');
      }
      return;
    }

    if (!name.trim()) {
      showAlert('Thiếu thông tin', 'Vui lòng nhập tên nguồn tiền / ví');
      return;
    }

    const bal = parseInt(balanceStr.replace(/[^0-9-]/g, ''), 10) || 0;
    const limit = parseInt(creditLimitStr.replace(/[^0-9-]/g, ''), 10) || 0;
    const stmtDayRaw = parseInt(statementDayStr.replace(/[^0-9]/g, ''), 10);
    const dueDayRaw = parseInt(dueDayStr.replace(/[^0-9]/g, ''), 10);
    const stmtDay = stmtDayRaw >= 1 && stmtDayRaw <= 31 ? stmtDayRaw : null;
    const dueDay = dueDayRaw >= 1 && dueDayRaw <= 31 ? dueDayRaw : null;
    const finalQr = type === 'cash' ? null : qrImageUri;
    const cleanBin = (type === 'bank' || type === 'credit' || type === 'e_wallet') ? (bankBin || null) : null;
    const cleanAccount = (type === 'bank' || type === 'credit' || type === 'e_wallet') ? (bankAccount.trim() || null) : null;

    try {
      if (currentWallet) {
        await editWallet({
          id: currentWallet.id,
          name: name.trim(),
          type,
          credit_limit: type === 'credit' ? limit : 0,
          statement_day: type === 'credit' ? stmtDay : null,
          due_day: type === 'credit' ? dueDay : null,
          bank_bin: cleanBin,
          bank_account: cleanAccount,
          qr_image_uri: finalQr,
          color,
          icon,
          is_excluded: isExcluded ? 1 : 0,
          note: note.trim(),
        });
      } else {
        await addWallet({
          name: name.trim(),
          type,
          balance: type === 'credit' ? -Math.abs(bal) : bal,
          credit_limit: type === 'credit' ? limit : 0,
          statement_day: type === 'credit' ? stmtDay : null,
          due_day: type === 'credit' ? dueDay : null,
          bank_bin: cleanBin,
          bank_account: cleanAccount,
          qr_image_uri: finalQr,
          currency: 'VND',
          color,
          icon,
          is_excluded: isExcluded ? 1 : 0,
          note: note.trim(),
        });
      }
      onClose();
    } catch (err: any) {
      showAlert('Lỗi', err?.message || 'Không thể lưu ví');
    }
  };

  const handleDelete = () => {
    if (!currentWallet) return;
    showConfirm(
      'Xóa nguồn tiền',
      `Bạn có chắc chắn muốn xóa "${currentWallet.name}"? Toàn bộ giao dịch liên quan sẽ bị xóa.`,
      async () => {
        await removeWallet(currentWallet.id);
        onClose();
      },
      { destructive: true, confirmText: 'Xóa vĩnh viễn' }
    );
  };

  return (
    <Modal visible={visible} animationType="slide" transparent={true} onRequestClose={onClose}>
      <View style={styles.modalBackdrop}>
        <View style={styles.modalContent}>
          {/* Header */}
          <View style={styles.header}>
            <Text style={styles.headerTitle} numberOfLines={1}>
              {isAdjust
                ? `Cân đối: ${currentWallet?.name}`
                : currentWallet
                ? 'Chỉnh sửa nguồn tiền'
                : 'Thêm nguồn tiền mới'}
            </Text>
            <Pressable style={styles.closeBtn} onPress={onClose}>
              <Ionicons name="close" size={22} color={THEME.textSecondary} />
            </Pressable>
          </View>

          <ScrollView style={styles.scrollArea} showsVerticalScrollIndicator={false}>
            {isAdjust && currentWallet ? (
              <>
                <View style={styles.adjustInfoBox}>
                  <Text style={styles.adjustLabel}>
                    {currentWallet.type === 'credit'
                      ? currentWallet.balance > 0
                        ? 'Số dư thừa hiện tại trên sổ sách:'
                        : 'Dư nợ hiện tại trên sổ sách:'
                      : 'Số dư hiện tại trên sổ sách:'}
                  </Text>
                  <Text style={styles.adjustCurrentVal}>
                    {currentWallet.type === 'credit'
                      ? currentWallet.balance > 0
                        ? `+${formatVND(currentWallet.balance)}`
                        : formatVND(Math.abs(currentWallet.balance))
                      : formatVND(currentWallet.balance)}
                  </Text>
                  {(() => {
                    const parsedNew = parseInt(adjustBalanceStr.replace(/[^0-9-]/g, ''), 10);
                    if (isNaN(parsedNew)) return null;
                    if (currentWallet.type === 'credit') {
                      const targetBalance = -Math.abs(parsedNew);
                      const diffBalance = targetBalance - currentWallet.balance;
                      if (diffBalance === 0) {
                        return (
                          <View style={[styles.diffBadge, { backgroundColor: '#F3F4F6' }]}>
                            <Ionicons name="checkmark-circle-outline" size={16} color="#6B7280" />
                            <Text style={[styles.diffText, { color: '#6B7280' }]}>
                              Dư nợ không thay đổi
                            </Text>
                          </View>
                        );
                      }
                      const isDebtIncreased = diffBalance < 0;
                      return (
                        <View
                          style={[
                            styles.diffBadge,
                            { backgroundColor: isDebtIncreased ? '#FEE2E2' : '#DCFCE7' },
                          ]}
                        >
                          <Ionicons
                            name={isDebtIncreased ? 'arrow-up-circle' : 'arrow-down-circle'}
                            size={16}
                            color={isDebtIncreased ? '#E11D48' : '#15803D'}
                          />
                          <Text
                            style={[
                              styles.diffText,
                              { color: isDebtIncreased ? '#E11D48' : '#15803D' },
                            ]}
                          >
                            {isDebtIncreased
                              ? `Tăng dư nợ: +${formatVND(Math.abs(diffBalance))}`
                              : `Giảm dư nợ: -${formatVND(Math.abs(diffBalance))}`}
                          </Text>
                        </View>
                      );
                    }
                    const diff = parsedNew - currentWallet.balance;
                    if (diff === 0) {
                      return (
                        <View style={[styles.diffBadge, { backgroundColor: '#F3F4F6' }]}>
                          <Ionicons name="checkmark-circle-outline" size={16} color="#6B7280" />
                          <Text style={[styles.diffText, { color: '#6B7280' }]}>
                            Số dư không thay đổi
                          </Text>
                        </View>
                      );
                    }
                    const isIncrease = diff > 0;
                    return (
                      <View
                        style={[
                          styles.diffBadge,
                          { backgroundColor: isIncrease ? '#DCFCE7' : '#FEE2E2' },
                        ]}
                      >
                        <Ionicons
                          name={isIncrease ? 'arrow-up-circle' : 'arrow-down-circle'}
                          size={16}
                          color={isIncrease ? '#15803D' : '#E11D48'}
                        />
                        <Text
                          style={[
                            styles.diffText,
                            { color: isIncrease ? '#15803D' : '#E11D48' },
                          ]}
                        >
                          Chênh lệch: {isIncrease ? '+' : ''}{formatVND(diff)} • {isIncrease ? 'Ghi nhận tiền vào' : 'Ghi nhận hao hụt'}
                        </Text>
                      </View>
                    );
                  })()}
                </View>

                <View style={styles.sectionContainer}>
                  <Text style={styles.sectionLabel}>
                    {currentWallet.type === 'credit'
                      ? 'Dư nợ thực tế mới (*)'
                      : 'Số dư thực tế mới (*)'}
                  </Text>
                  <TextInput
                    style={styles.inputLarge}
                    keyboardType="numeric"
                    value={adjustBalanceStr}
                    onChangeText={setAdjustBalanceStr}
                    placeholder="0"
                    placeholderTextColor={THEME.textMuted}
                    autoFocus={true}
                    selectTextOnFocus={true}
                  />
                </View>

                <View style={styles.sectionContainer}>
                  <Text style={styles.sectionLabel}>Lý do điều chỉnh (tùy chọn)</Text>
                  <TextInput
                    style={styles.input}
                    value={adjustNote}
                    onChangeText={setAdjustNote}
                    placeholder="Ví dụ: Kiểm đếm tiền mặt, cân đối ví..."
                    placeholderTextColor={THEME.textMuted}
                  />
                </View>

                {/* Toggle include in monthly reports */}
                <View style={[styles.switchRow, { marginTop: 8 }]}>
                  <View style={styles.switchTextContainer}>
                    <Text style={styles.switchTitle}>Ghi nhận vào Báo cáo Thu/Chi tháng</Text>
                    <Text style={styles.switchSubtitle}>
                      {includeInReports
                        ? 'Chênh lệch sẽ được cộng vào Thu nhập/Chi tiêu tháng này.'
                        : 'Khuyên dùng: Chỉ cập nhật số dư ví, không làm sai lệch báo cáo thu chi.'}
                    </Text>
                  </View>
                  <Switch
                    value={includeInReports}
                    onValueChange={setIncludeInReports}
                    trackColor={{ false: '#E5E7EB', true: THEME.primary }}
                    thumbColor="#FFFFFF"
                  />
                </View>
              </>
            ) : (
              <>
                {/* Wallet Name */}
                <View style={styles.sectionContainer}>
                  <Text style={styles.sectionLabel}>Tên nguồn tiền / Ví (*)</Text>
                  <TextInput
                    style={styles.input}
                    placeholder="Ví dụ: Vietcombank, MoMo, Techcombank, MB..."
                    placeholderTextColor={THEME.textMuted}
                    value={name}
                    onChangeText={(text) => {
                      setName(text);
                      const detected = findBankByName(text);
                      if (detected) {
                        setBankBin(detected.bin);
                        if (!currentWallet) {
                          if (detected.isEWallet) {
                            if (type !== 'e_wallet') {
                              setType('e_wallet');
                              setIcon('phone-portrait-outline');
                              if (detected.bin === '971025') {
                                setColor('#A50064');
                              } else {
                                setColor('#14B8A6');
                              }
                            }
                          } else {
                            if (type === 'cash' || type === 'e_wallet') {
                              setType('bank');
                              setIcon('business-outline');
                            }
                          }
                        }
                      }
                    }}
                  />
                  {(() => {
                    const detected = findBankByName(name);
                    if (!detected) return null;
                    return (
                      <View style={styles.autoDetectedBadge}>
                        <Ionicons name="sparkles" size={13} color="#047857" />
                        <Text style={styles.autoDetectedText}>
                          Tự động nhận diện: <Text style={{ fontWeight: '800' }}>{detected.shortName}</Text> (BIN: {detected.bin})
                        </Text>
                      </View>
                    );
                  })()}
                </View>

                {/* Wallet Type */}
                <View style={styles.sectionContainer}>
                  <Text style={styles.sectionLabel}>Loại nguồn tiền</Text>
                  <View style={styles.typeGrid}>
                    {WALLET_TYPES.map(t => {
                      const isSelected = type === t.id;
                      return (
                        <Pressable
                          key={t.id}
                          style={[styles.typeItem, isSelected && styles.typeItemSelected]}
                          onPress={() => {
                            setType(t.id as WalletType);
                            setColor(t.defaultColor);
                            setIcon(t.icon);
                            if (t.id === 'e_wallet') {
                              if (!bankBin || bankBin === '970422') {
                                setBankBin('971025');
                              }
                            } else if (t.id === 'bank') {
                              if (bankBin === '971025') {
                                setBankBin('970422');
                              }
                            }
                          }}
                        >
                          <Ionicons
                            name={(t.icon as any) || 'wallet-outline'}
                            size={18}
                            color={isSelected ? '#000000' : THEME.textSecondary}
                          />
                          <Text
                            style={[
                              styles.typeText,
                              isSelected && { color: '#000000', fontWeight: '900' },
                            ]}
                          >
                            {t.name}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>

                {/* Initial Balance (Only when create) */}
                {!currentWallet && (
                  <View style={styles.sectionContainer}>
                    <Text style={styles.sectionLabel}>
                      {type === 'credit' ? 'Dư nợ ban đầu' : 'Số dư ban đầu'}
                    </Text>
                    <TextInput
                      style={styles.inputLarge}
                      keyboardType="numeric"
                      value={balanceStr}
                      onChangeText={setBalanceStr}
                      placeholder="0"
                      placeholderTextColor={THEME.textMuted}
                    />
                  </View>
                )}

                {/* Credit Limit & Billing Cycle (If Credit Card) */}
                {type === 'credit' && (
                  <>
                    <View style={styles.sectionContainer}>
                      <Text style={styles.sectionLabel}>Hạn mức thẻ tín dụng</Text>
                      <TextInput
                        style={styles.inputLarge}
                        keyboardType="numeric"
                        value={creditLimitStr}
                        onChangeText={setCreditLimitStr}
                        placeholder="0"
                        placeholderTextColor={THEME.textMuted}
                      />
                    </View>

                    <View style={styles.sectionContainer}>
                      <Text style={styles.sectionLabel}>Chu kỳ sao kê & thanh toán (tùy chọn)</Text>
                      <View style={{ flexDirection: 'row', gap: 10 }}>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.subFieldLabel}>Ngày chốt sao kê</Text>
                          <TextInput
                            style={styles.input}
                            keyboardType="numeric"
                            value={statementDayStr}
                            onChangeText={setStatementDayStr}
                            placeholder="VD: 24"
                            placeholderTextColor={THEME.textMuted}
                            maxLength={2}
                          />
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.subFieldLabel}>Ngày đến hạn trả</Text>
                          <TextInput
                            style={styles.input}
                            keyboardType="numeric"
                            value={dueDayStr}
                            onChangeText={setDueDayStr}
                            placeholder="VD: 10"
                            placeholderTextColor={THEME.textMuted}
                            maxLength={2}
                          />
                        </View>
                      </View>
                      <Text style={styles.helperText}>
                        Ví dụ: Shopee SPayLater chốt sao kê ngày 24, đến hạn thanh toán ngày 10 hàng tháng.
                      </Text>
                    </View>
                  </>
                )}

                {/* Bank / E-Wallet Selection & Account Number (VietQR NAPAS 24/7) */}
                {(type === 'bank' || type === 'credit' || type === 'e_wallet') && (
                  <View style={styles.sectionContainer}>
                    <Text style={styles.sectionLabel}>
                      {type === 'e_wallet' ? 'Thông tin ví điện tử (VietQR NAPAS 24/7)' : 'Thông tin ngân hàng'}
                    </Text>
                    
                    <Text style={styles.subFieldLabel}>
                      {type === 'e_wallet' ? 'Ví điện tử / Đơn vị thụ hưởng' : 'Ngân hàng thụ hưởng'}
                    </Text>
                    <Pressable
                      style={styles.bankSelectBtn}
                      onPress={() => {
                        hapticLight();
                        setIsBankPickerOpen(true);
                      }}
                    >
                      {findBankByBin(bankBin)?.logo ? (
                        <Image
                          source={{ uri: findBankByBin(bankBin)!.logo }}
                          style={styles.bankSelectedLogo}
                          resizeMode="contain"
                        />
                      ) : null}
                      <View style={{ flex: 1 }}>
                        <Text style={styles.bankSelectName}>
                          {findBankByBin(bankBin)?.shortName || (bankBin.trim() ? `Mã BIN: ${bankBin.trim()}` : (type === 'e_wallet' ? 'Chọn ví / đơn vị...' : 'Chọn ngân hàng...'))}
                        </Text>
                        <Text style={styles.bankSelectFull} numberOfLines={1}>
                          {findBankByBin(bankBin)?.name || (bankBin.trim() ? 'Mã BIN tự nhập thủ công (NAPAS 24/7)' : (type === 'e_wallet' ? 'Nhấn để chọn ví hoặc ngân hàng' : 'Nhấn để chọn ngân hàng'))}
                        </Text>
                      </View>
                      <Ionicons name="chevron-down" size={18} color="#000000" />
                    </Pressable>

                    {/* Manual BIN Code Input */}
                    <View style={{ marginTop: 8 }}>
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                        <Text style={styles.subFieldLabel}>Mã định danh BIN (NAPAS 24/7)</Text>
                        {!!findBankByBin(bankBin) ? (
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
                            <Ionicons name="checkmark-circle" size={12} color="#047857" />
                            <Text style={{ fontSize: 11, color: '#047857', fontWeight: '700' }}>
                              {findBankByBin(bankBin)?.shortName}
                            </Text>
                          </View>
                        ) : bankBin.trim().length > 0 ? (
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
                            <Ionicons name="create-outline" size={12} color="#D97706" />
                            <Text style={{ fontSize: 11, color: '#D97706', fontWeight: '700' }}>
                              Tự nhập thủ công
                            </Text>
                          </View>
                        ) : null}
                      </View>
                      <TextInput
                        style={styles.input}
                        keyboardType="numeric"
                        value={bankBin}
                        onChangeText={(txt) => setBankBin(txt.replace(/[^0-9]/g, ''))}
                        placeholder="Nhập mã BIN 6 số (VD: 971025 cho MoMo, 970436 cho VCB...)"
                        placeholderTextColor={THEME.textMuted}
                        maxLength={8}
                      />
                    </View>

                    <View style={{ marginTop: 8 }}>
                      <Text style={styles.subFieldLabel}>
                        {type === 'e_wallet' ? 'Số tài khoản / Số điện thoại đăng ký ví' : 'Số tài khoản ngân hàng'}
                      </Text>
                      <TextInput
                        style={styles.input}
                        keyboardType="numeric"
                        value={bankAccount}
                        onChangeText={setBankAccount}
                        placeholder={type === 'e_wallet' ? 'Ví dụ: 0367854658' : 'Ví dụ: 0367854658 hoặc 1903...'}
                        placeholderTextColor={THEME.textMuted}
                      />
                    </View>
                    <Text style={styles.helperText}>
                      {type === 'e_wallet'
                        ? 'Hỗ trợ tạo mã VietQR NAPAS 24/7 cho MoMo, Viettel Money hoặc bất kỳ ví điện tử nào có mã BIN và SĐT/STK.'
                        : 'Khi điền Ngân hàng & STK, app sẽ tự động tạo mã VietQR chuẩn NAPAS 24/7 khi in hóa đơn hoặc nhận tiền.'}
                    </Text>
                  </View>
                )}

                {/* QR Image Upload for Wallets (All types except cash) */}
                {type !== 'cash' && (
                  <View style={styles.sectionContainer}>
                    <Text style={styles.sectionLabel}>Ảnh mã QR nhận tiền • Thanh toán</Text>
                    {qrImageUri ? (
                      <View style={styles.qrPreviewCard}>
                        <View style={styles.qrThumbWrap}>
                          <Image
                            source={{ uri: qrImageUri }}
                            style={styles.qrThumb}
                            resizeMode="contain"
                          />
                        </View>
                        <View style={styles.qrPreviewInfo}>
                          <Text style={styles.qrPreviewTitle}>Đã lưu ảnh mã QR</Text>
                          <Text style={styles.qrPreviewDesc}>
                            Mã QR sẵn sàng hiển thị khi bấm icon QR trên thẻ ví
                          </Text>
                          <View style={styles.qrPreviewActions}>
                            <Pressable style={styles.qrActionBtn} onPress={handlePickQR}>
                              <Ionicons name="image-outline" size={13} color="#000000" />
                              <Text style={styles.qrActionBtnText}>Đổi ảnh</Text>
                            </Pressable>
                            <Pressable
                              style={[styles.qrActionBtn, styles.qrDeleteBtn]}
                              onPress={handleRemoveQR}
                            >
                              <Ionicons name="trash-outline" size={13} color="#DC2626" />
                              <Text style={[styles.qrActionBtnText, { color: '#DC2626' }]}>Xóa</Text>
                            </Pressable>
                          </View>
                        </View>
                      </View>
                    ) : (
                      <Pressable style={styles.qrUploadTrigger} onPress={handlePickQR}>
                        <View style={styles.qrUploadIconCircle}>
                          <Ionicons name="cloud-upload-outline" size={20} color="#000000" />
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.qrUploadTitle}>Tải lên ảnh mã QR từ máy</Text>
                          <Text style={styles.qrUploadSubtitle}>
                            Ảnh chụp mã QR từ app ngân hàng, MoMo, ZaloPay, Cake...
                          </Text>
                        </View>
                        <Ionicons name="chevron-forward" size={18} color="#6B7280" />
                      </Pressable>
                    )}
                  </View>
                )}

                {/* Color Palette */}
                <View style={styles.sectionContainer}>
                  <Text style={styles.sectionLabel}>Màu sắc đại diện</Text>
                  <View style={styles.colorPalette}>
                    {WALLET_COLORS.map(c => (
                      <Pressable
                        key={c}
                        style={[
                          styles.colorCircle,
                          { backgroundColor: c },
                          color === c && styles.colorCircleSelected,
                        ]}
                        onPress={() => setColor(c)}
                      >
                        {color === c && (
                          <Ionicons name="checkmark" size={16} color="#FFFFFF" />
                        )}
                      </Pressable>
                    ))}
                  </View>
                </View>

                {/* Icon Selection */}
                <View style={styles.sectionContainer}>
                  <Text style={styles.sectionLabel}>Biểu tượng Icon</Text>
                  <View style={styles.iconPalette}>
                    {WALLET_ICONS.map(ic => (
                      <Pressable
                        key={ic}
                        style={[styles.iconBox, icon === ic && styles.iconBoxSelected]}
                        onPress={() => setIcon(ic)}
                      >
                        <Ionicons
                          name={ic as any}
                          size={22}
                          color={icon === ic ? THEME.primary : THEME.textSecondary}
                        />
                      </Pressable>
                    ))}
                  </View>
                </View>

                {/* Exclude from Net Worth Toggle */}
                <View style={styles.switchRow}>
                  <View style={styles.switchTextContainer}>
                    <Text style={styles.switchTitle}>Không tính vào Tổng tài sản</Text>
                    <Text style={styles.switchSubtitle}>
                      Bỏ qua ví này khi tính Tài sản ròng (Net Worth)
                    </Text>
                  </View>
                  <Switch
                    value={isExcluded}
                    onValueChange={setIsExcluded}
                    trackColor={{ false: THEME.surfaceLight, true: THEME.primary }}
                    thumbColor="#FFFFFF"
                  />
                </View>

                {/* Note */}
                <View style={styles.sectionContainer}>
                  <Text style={styles.sectionLabel}>Ghi chú</Text>
                  <TextInput
                    style={styles.input}
                    placeholder="Ghi chú thêm về ví này..."
                    placeholderTextColor={THEME.textMuted}
                    value={note}
                    onChangeText={setNote}
                  />
                </View>
              </>
            )}

            {/* Action Buttons */}
            <Pressable style={styles.saveBtn} onPress={handleSave}>
              <Ionicons name="checkmark-sharp" size={20} color="#000000" />
              <Text style={styles.saveBtnText}>
                {isAdjust
                  ? 'Cập nhật số dư thực tế'
                  : currentWallet
                  ? 'Lưu thay đổi'
                  : 'Tạo nguồn tiền'}
              </Text>
            </Pressable>

            {currentWallet && !isAdjust && (
              <Pressable style={styles.deleteBtn} onPress={handleDelete}>
                <Ionicons name="trash-outline" size={18} color="#EF4444" />
                <Text style={styles.deleteBtnText}>Xóa nguồn tiền này</Text>
              </Pressable>
            )}
          </ScrollView>
        </View>

        {/* Bank Picker Modal */}
        {isBankPickerOpen && (
          <View style={styles.bankPickerOverlay}>
            <View style={styles.bankPickerModal}>
              <View style={styles.bankPickerHeader}>
                <Text style={styles.bankPickerTitle}>CHỌN NGÂN HÀNG / VÍ THỤ HƯỞNG</Text>
                <Pressable
                  style={styles.bankPickerCloseBtn}
                  onPress={() => setIsBankPickerOpen(false)}
                >
                  <Ionicons name="close" size={20} color="#000000" />
                </Pressable>
              </View>

              <View style={styles.bankSearchBox}>
                <Ionicons name="search-outline" size={16} color="#6B7280" />
                <TextInput
                  style={styles.bankSearchInput}
                  placeholder="Tìm: MoMo, MB, VCB, TCB, ACB, Viettel..."
                  placeholderTextColor={THEME.textMuted}
                  value={bankSearchText}
                  onChangeText={setBankSearchText}
                  autoFocus
                />
                {bankSearchText ? (
                  <Pressable onPress={() => setBankSearchText('')}>
                    <Ionicons name="close-circle" size={16} color="#6B7280" />
                  </Pressable>
                ) : null}
              </View>

              <ScrollView style={styles.bankListScroll} showsVerticalScrollIndicator={false}>
                {/* Custom manual BIN action if user typed numbers in search */}
                {bankSearchText.trim().length >= 4 && /^\d+$/.test(bankSearchText.trim()) && (
                  <Pressable
                    style={[
                      styles.bankListItem,
                      { backgroundColor: '#FEF3C7', borderColor: '#F59E0B', borderWidth: 1, marginBottom: 8 },
                    ]}
                    onPress={() => {
                      hapticLight();
                      setBankBin(bankSearchText.trim());
                      setIsBankPickerOpen(false);
                    }}
                  >
                    <View style={[styles.bankListCodeBadge, { backgroundColor: '#FDE68A' }]}>
                      <Text style={[styles.bankListCodeText, { color: '#B45309' }]}>CUSTOM</Text>
                    </View>
                    <View style={styles.bankListTextCol}>
                      <Text style={[styles.bankListShortName, { color: '#B45309' }]}>
                        Sử dụng mã BIN: {bankSearchText.trim()}
                      </Text>
                      <Text style={styles.bankListFullName}>
                        Thiết lập mã BIN thủ công này cho VietQR NAPAS
                      </Text>
                    </View>
                    <Ionicons name="arrow-forward-circle" size={20} color="#D97706" />
                  </Pressable>
                )}

                {VIETNAMESE_BANKS.filter(b => {
                  if (!bankSearchText.trim()) return true;
                  const q = bankSearchText.toLowerCase();
                  return (
                    b.shortName.toLowerCase().includes(q) ||
                    b.name.toLowerCase().includes(q) ||
                    b.code.toLowerCase().includes(q) ||
                    b.bin.includes(q)
                  );
                }).map(b => {
                  const isSelected = bankBin === b.bin;
                  return (
                    <Pressable
                      key={b.bin}
                      style={[
                        styles.bankListItem,
                        isSelected && styles.bankListItemSelected,
                      ]}
                      onPress={() => {
                        hapticLight();
                        setBankBin(b.bin);
                        if (!name.trim() || name === 'Tài khoản ngân hàng' || name === 'Ví điện tử') {
                          setName(b.bin === '971025' ? 'Ví MoMo' : b.shortName);
                        }
                        if (b.bin === '971025' || b.bin === '971005' || b.bin === '971011') {
                          setType('e_wallet');
                          setIcon('phone-portrait-outline');
                          if (b.bin === '971025') {
                            setColor('#A50064');
                          }
                        }
                        setIsBankPickerOpen(false);
                      }}
                    >
                      <View style={styles.bankListCodeBadge}>
                        {b.logo ? (
                          <Image
                            source={{ uri: b.logo }}
                            style={styles.bankListLogoImg}
                            resizeMode="contain"
                          />
                        ) : (
                          <Text style={styles.bankListCodeText}>{b.code}</Text>
                        )}
                      </View>
                      <View style={styles.bankListTextCol}>
                        <Text style={styles.bankListShortName}>{b.shortName}</Text>
                        <Text style={styles.bankListFullName} numberOfLines={1}>{b.name}</Text>
                      </View>
                      {isSelected && (
                        <Ionicons name="checkmark-circle" size={20} color="#047857" />
                      )}
                    </Pressable>
                  );
                })}
              </ScrollView>
            </View>
          </View>
        )}

        {AlertModalComponent}
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.65)',
    justifyContent: 'flex-end',
  },
  modalContent: {
    backgroundColor: THEME.bg,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingTop: 18,
    paddingBottom: 28,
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
  headerTitle: {
    fontSize: 20,
    fontWeight: '900',
    color: '#000000',
    flex: 1,
    marginRight: 8,
  },
  closeBtn: {
    padding: 6,
    borderRadius: 8,
    borderWidth: 1.5,
    borderColor: '#000000',
    backgroundColor: '#FFFFFF',
  },
  scrollArea: {
    maxHeight: 520,
  },
  adjustInfoBox: {
    backgroundColor: '#FFFFFF',
    padding: 16,
    borderRadius: 14,
    marginBottom: 16,
    borderWidth: 2,
    borderColor: '#000000',
  },
  adjustLabel: {
    fontSize: 12,
    fontWeight: '800',
    color: '#6B7280',
    marginBottom: 4,
  },
  adjustCurrentVal: {
    fontSize: 22,
    fontWeight: '900',
    color: '#000000',
  },
  diffBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1.5,
    borderColor: '#000000',
    marginTop: 10,
  },
  diffText: {
    fontSize: 12,
    fontWeight: '800',
  },
  sectionContainer: {
    marginBottom: 16,
  },
  sectionLabel: {
    fontSize: 13,
    fontWeight: '800',
    color: '#000000',
    marginBottom: 8,
  },
  input: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    fontWeight: '700',
    color: '#000000',
    borderWidth: 2,
    borderColor: '#000000',
  },
  inputLarge: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 22,
    fontWeight: '900',
    color: '#000000',
    borderWidth: 2,
    borderColor: '#000000',
  },
  typeGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  typeItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: '#000000',
  },
  typeItemSelected: {
    borderColor: '#000000',
    backgroundColor: THEME.popYellow,
  },
  typeText: {
    fontSize: 13,
    fontWeight: '800',
    color: '#000000',
  },
  colorPalette: {
    flexDirection: 'row',
    gap: 10,
    flexWrap: 'wrap',
  },
  colorCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 2,
    borderColor: '#000000',
    justifyContent: 'center',
    alignItems: 'center',
  },
  colorCircleSelected: {
    borderWidth: 3,
    borderColor: '#000000',
    transform: [{ scale: 1.15 }],
  },
  iconPalette: {
    flexDirection: 'row',
    gap: 10,
    flexWrap: 'wrap',
  },
  iconBox: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: '#FFFFFF',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 2,
    borderColor: '#000000',
  },
  iconBoxSelected: {
    borderColor: '#000000',
    backgroundColor: THEME.popYellow,
  },
  switchRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    padding: 14,
    borderRadius: 14,
    marginBottom: 16,
    borderWidth: 2,
    borderColor: '#000000',
  },
  switchTextContainer: {
    flex: 1,
    marginRight: 10,
  },
  switchTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: '#000000',
    marginBottom: 2,
  },
  switchSubtitle: {
    fontSize: 11,
    fontWeight: '600',
    color: '#6B7280',
  },
  subFieldLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: '#000000',
    marginBottom: 6,
  },
  helperText: {
    fontSize: 11,
    fontWeight: '500',
    color: '#6B7280',
    marginTop: 6,
    lineHeight: 16,
  },
  saveBtn: {
    flexDirection: 'row',
    height: 52,
    backgroundColor: THEME.popYellow,
    borderRadius: 16,
    justifyContent: 'center',
    alignItems: 'center',
    gap: 8,
    marginTop: 8,
    marginBottom: 12,
    borderWidth: 2.5,
    borderColor: '#000000',
  },
  saveBtnText: {
    fontSize: 16,
    fontWeight: '900',
    color: '#000000',
  },
  deleteBtn: {
    flexDirection: 'row',
    height: 44,
    borderRadius: 14,
    justifyContent: 'center',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FEE2E2',
    marginBottom: 16,
    borderWidth: 2,
    borderColor: '#EF4444',
  },
  deleteBtnText: {
    fontSize: 14,
    fontWeight: '800',
    color: '#DC2626',
  },
  qrPreviewCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#FFFFFF',
    padding: 12,
    borderRadius: 14,
    borderWidth: 2,
    borderColor: '#000000',
  },
  qrThumbWrap: {
    width: 64,
    height: 64,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: '#000000',
    backgroundColor: '#F8FAFC',
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  qrThumb: {
    width: 60,
    height: 60,
  },
  qrPreviewInfo: {
    flex: 1,
  },
  qrPreviewTitle: {
    fontSize: 13,
    fontWeight: '900',
    color: '#000000',
    marginBottom: 2,
  },
  qrPreviewDesc: {
    fontSize: 11,
    color: '#64748B',
    lineHeight: 15,
    marginBottom: 8,
  },
  qrPreviewActions: {
    flexDirection: 'row',
    gap: 8,
    flexWrap: 'wrap',
  },
  qrActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#000000',
  },
  qrDeleteBtn: {
    backgroundColor: '#FEE2E2',
    borderColor: '#EF4444',
  },
  qrActionBtnText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#000000',
  },
  qrUploadTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 12,
    paddingVertical: 12,
    borderRadius: 14,
    borderWidth: 2,
    borderColor: '#000000',
  },
  qrUploadIconCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1.5,
    borderColor: '#000000',
    backgroundColor: '#00E599',
    alignItems: 'center',
    justifyContent: 'center',
  },
  qrUploadTitle: {
    fontSize: 13,
    fontWeight: '900',
    color: '#000000',
  },
  qrUploadSubtitle: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 2,
  },
  bankSelectBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FFFFFF',
    borderWidth: 2,
    borderColor: '#000000',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    marginTop: 4,
  },
  bankSelectName: {
    fontSize: 13,
    fontWeight: '800',
    color: '#000000',
  },
  bankSelectFull: {
    fontSize: 10.5,
    color: '#6B7280',
    marginTop: 1,
  },
  bankPickerOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(0,0,0,0.65)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
    zIndex: 100,
  },
  bankPickerModal: {
    width: '100%',
    maxHeight: '85%',
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 2.5,
    borderColor: '#000000',
    padding: 16,
    shadowColor: '#000000',
    shadowOffset: { width: 4, height: 4 },
    shadowOpacity: 1,
    shadowRadius: 0,
    elevation: 6,
  },
  bankPickerHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  bankPickerTitle: {
    fontSize: 13,
    fontWeight: '900',
    color: '#000000',
    letterSpacing: 0.5,
  },
  bankPickerCloseBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#F3F4F6',
    borderWidth: 1,
    borderColor: '#000000',
    alignItems: 'center',
    justifyContent: 'center',
  },
  bankSearchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F9FAFB',
    borderWidth: 1.5,
    borderColor: '#D1D5DB',
    borderRadius: 10,
    paddingHorizontal: 10,
    marginBottom: 10,
  },
  bankSearchInput: {
    flex: 1,
    height: 38,
    fontSize: 12.5,
    color: '#000000',
    marginLeft: 6,
  },
  bankListScroll: {
    maxHeight: 340,
  },
  bankListItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 9,
    paddingHorizontal: 10,
    borderRadius: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#F3F4F6',
  },
  bankListItemSelected: {
    backgroundColor: '#ECFDF5',
  },
  bankListCodeBadge: {
    paddingHorizontal: 6,
    paddingVertical: 3,
    backgroundColor: '#F3F4F6',
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    marginRight: 10,
    minWidth: 50,
    alignItems: 'center',
  },
  bankSelectedLogo: {
    width: 36,
    height: 24,
    marginRight: 10,
    borderRadius: 4,
  },
  bankListLogoImg: {
    width: 44,
    height: 22,
  },
  bankListCodeText: {
    fontSize: 10.5,
    fontWeight: '800',
    color: '#111827',
  },
  bankListTextCol: {
    flex: 1,
  },
  bankListShortName: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#111827',
  },
  bankListFullName: {
    fontSize: 10.5,
    color: '#6B7280',
    marginTop: 1,
  },
  autoDetectedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 8,
    paddingVertical: 5,
    paddingHorizontal: 10,
    backgroundColor: '#ECFDF5',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#A7F3D0',
    alignSelf: 'flex-start',
  },
  autoDetectedText: {
    fontSize: 12,
    color: '#065F46',
    fontWeight: '600',
  },
});
