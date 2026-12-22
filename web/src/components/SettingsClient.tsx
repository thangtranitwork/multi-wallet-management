'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  ChevronDown,
  ChevronRight,
  Download,
  Image as ImageIcon,
  Loader2,
  LogOut,
  PieChart,
  Plus,
  Sparkles,
  Split,
  Tag,
  Trash2,
  Upload,
  CheckCircle2,
  CalendarClock,
  CloudUpload,
  Copy,
  HelpCircle,
  Zap,
} from 'lucide-react';
import { NeoSelect } from '@/components/NeoSelect';
import { USER_GEMINI_KEY_STORAGE } from '@/components/AiKeyBridge';
import {
  getUserCloudinaryConfig,
  saveUserCloudinaryConfig,
  testUserCloudinaryConnection,
  type UserCloudinaryConfig,
} from '@/lib/cloudinaryClient';
import { COPILOT_PERSONALITIES, type CopilotPersonalityId } from '@/lib/aiPersonalities';
import { WALLET_COLORS } from '@/lib/constants';
import type { CategoryDoc, CategoryType, SessionUser } from '@/lib/types';

export function SettingsClient({ user }: { user: SessionUser }) {
  const router = useRouter();
  const [categories, setCategories] = useState<CategoryDoc[]>([]);
  const [walletCount, setWalletCount] = useState(0);
  const [txCount, setTxCount] = useState(0);
  const [debtCount, setDebtCount] = useState(0);
  const [imageTxCount, setImageTxCount] = useState(0);

  const [openSection, setOpenSection] = useState<
    'data_summary' | 'categories' | 'ai' | 'images' | 'cloudinary' | 'export' | 'import' | null
  >(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [importing, setImporting] = useState(false);
  const [purging, setPurging] = useState(false);
  const [purgeDays, setPurgeDays] = useState('90');
  const [sensitiveMaskEnabled, setSensitiveMaskEnabled] = useState(false);
  const [sensitiveMaskLabel, setSensitiveMaskLabel] = useState('Sản phẩm cá nhân');
  const [copilotPersonality, setCopilotPersonality] = useState<CopilotPersonalityId>('cheerful');
  const [userGeminiKey, setUserGeminiKey] = useState('');
  const [cloudConfig, setCloudConfig] = useState<UserCloudinaryConfig>({
    enabled: false,
    cloudName: '',
    uploadPreset: '',
    folder: 'multi_wallet_receipts',
  });
  const [testingCloud, setTestingCloud] = useState(false);
  const [cloudTestResult, setCloudTestResult] = useState<{
    success: boolean;
    message: string;
  } | null>(null);
  const [showCloudGuide, setShowCloudGuide] = useState(false);
  const [copyingJson, setCopyingJson] = useState(false);
  const [importJsonText, setImportJsonText] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [catName, setCatName] = useState('');
  const [catType, setCatType] = useState<CategoryType>('expense');
  const [catColor, setCatColor] = useState(WALLET_COLORS[0]);

  const loadSummary = useCallback(async () => {
    setLoading(true);
    try {
      const [cRes, wRes, tRes, dRes, sRes] = await Promise.all([
        fetch('/api/categories'),
        fetch('/api/wallets'),
        fetch('/api/transactions?limit=1000'),
        fetch('/api/debts'),
        fetch('/api/settings'),
      ]);
      if (cRes.ok) {
        const cData = await cRes.json();
        setCategories(cData.categories || []);
      }
      if (wRes.ok) {
        const wData = await wRes.json();
        setWalletCount((wData.wallets || []).length);
      }
      if (tRes.ok) {
        const tData = await tRes.json();
        const list = tData.transactions || [];
        setTxCount(list.length);
        setImageTxCount(
          list.filter((t: { image_uris?: string[] | null }) => t.image_uris && t.image_uris.length > 0).length
        );
      }
      if (dRes.ok) {
        const dData = await dRes.json();
        setDebtCount((dData.debts || []).length);
      }
      if (sRes.ok) {
        const sData = await sRes.json();
        setSensitiveMaskEnabled(Boolean(sData.sensitive_mask_enabled));
        setSensitiveMaskLabel(sData.sensitive_mask_label || 'Sản phẩm cá nhân');
        if (sData.copilot_personality && sData.copilot_personality in COPILOT_PERSONALITIES) {
          setCopilotPersonality(sData.copilot_personality as CopilotPersonalityId);
        }
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSummary();
    if (typeof window !== 'undefined') {
      setUserGeminiKey(window.localStorage.getItem(USER_GEMINI_KEY_STORAGE) || '');
      setCloudConfig(getUserCloudinaryConfig());
    }
  }, [loadSummary]);

  async function handleAddCategory(e: React.FormEvent) {
    e.preventDefault();
    if (!catName.trim()) return;
    setError(null);
    setMessage(null);
    setSaving(true);
    try {
      const res = await fetch('/api/categories', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: catName.trim(),
          type: catType,
          color: catColor,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Không thể thêm danh mục.');
        return;
      }
      setCatName('');
      setMessage('Đã thêm danh mục mới.');
      await loadSummary();
    } catch {
      setError('Không thể kết nối máy chủ.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteCategory(cat: CategoryDoc) {
    if (!window.confirm(`Xoá danh mục "${cat.name}"?`)) return;
    setError(null);
    const res = await fetch(`/api/categories/${cat.id}`, { method: 'DELETE' });
    if (!res.ok) {
      const data = await res.json();
      setError(data.error || 'Không thể xoá danh mục.');
      return;
    }
    await loadSummary();
  }

  async function handleImportFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setMessage(null);
    setImporting(true);
    try {
      const text = await file.text();
      const json = JSON.parse(text);
      const res = await fetch('/api/backup/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(json),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Không thể khôi phục dữ liệu.');
        return;
      }
      const total = Object.values(data.imported as Record<string, number>).reduce(
        (sum, n) => sum + n,
        0
      );
      setMessage(`Đã nhập ${total} bản ghi thành công.`);
      await loadSummary();
    } catch {
      setError('File sao lưu không đúng định dạng JSON.');
    } finally {
      setImporting(false);
      e.target.value = '';
    }
  }

  async function handlePurgeImages() {
    const days = Number(purgeDays);
    if (!Number.isFinite(days) || days < 1) {
      setError('Số ngày phải lớn hơn 0.');
      return;
    }
    if (!window.confirm(`Gỡ liên kết ảnh hóa đơn cũ hơn ${days} ngày?`)) return;
    setError(null);
    setMessage(null);
    setPurging(true);
    try {
      const res = await fetch('/api/transactions/purge-images', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ older_than_days: days }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Không thể dọn dẹp ảnh cũ.');
        return;
      }
      setMessage(`Đã dọn ảnh của ${data.cleaned_transactions} giao dịch cũ.`);
      await loadSummary();
    } catch {
      setError('Không thể kết nối máy chủ.');
    } finally {
      setPurging(false);
    }
  }

  async function handleSaveAiSettings(next: {
    sensitive_mask_enabled?: boolean;
    sensitive_mask_label?: string;
    copilot_personality?: CopilotPersonalityId;
  }) {
    setError(null);
    setMessage(null);
    const res = await fetch('/api/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(next),
    });
    if (res.ok) {
      if (next.sensitive_mask_enabled !== undefined) {
        setSensitiveMaskEnabled(next.sensitive_mask_enabled);
      }
      if (next.copilot_personality !== undefined) {
        setCopilotPersonality(next.copilot_personality);
      }
      setMessage('Đã cập nhật cấu hình Trợ lý AI.');
    }
  }

  function handleSaveGeminiKey() {
    if (typeof window === 'undefined') return;
    const trimmed = userGeminiKey.trim();
    if (trimmed) {
      window.localStorage.setItem(USER_GEMINI_KEY_STORAGE, trimmed);
      setMessage('Đã lưu Gemini API Key cá nhân trên trình duyệt.');
    } else {
      window.localStorage.removeItem(USER_GEMINI_KEY_STORAGE);
      setMessage('Đã xoá Gemini API Key cá nhân (sẽ dùng cấu hình máy chủ nếu có).');
    }
  }

  function handleSaveCloudinary(next?: Partial<UserCloudinaryConfig>) {
    setError(null);
    setMessage(null);
    const updated: UserCloudinaryConfig = {
      ...cloudConfig,
      ...next,
    };
    if (updated.enabled && (!updated.cloudName.trim() || !updated.uploadPreset.trim())) {
      setError('Vui lòng nhập đủ Cloud Name và Upload Preset trước khi bật Cloudinary.');
      return;
    }
    setCloudConfig(updated);
    saveUserCloudinaryConfig(updated);
    setMessage(
      updated.enabled
        ? 'Đã lưu & bật Cloudinary cá nhân trên trình duyệt.'
        : 'Đã lưu cấu hình Cloudinary cá nhân.'
    );
  }

  async function handleTestCloudinary() {
    setCloudTestResult(null);
    setTestingCloud(true);
    try {
      const res = await testUserCloudinaryConnection(
        cloudConfig.cloudName,
        cloudConfig.uploadPreset,
        cloudConfig.folder
      );
      setCloudTestResult(res);
    } finally {
      setTestingCloud(false);
    }
  }

  async function handleCopyBackupJson() {
    setError(null);
    setMessage(null);
    setCopyingJson(true);
    try {
      const res = await fetch('/api/backup/export');
      if (!res.ok) {
        setError('Không thể tải dữ liệu sao lưu.');
        return;
      }
      const text = await res.text();
      await navigator.clipboard.writeText(text);
      setMessage('Đã sao chép toàn bộ mã JSON sao lưu vào clipboard.');
    } catch {
      setError('Không thể sao chép mã JSON.');
    } finally {
      setCopyingJson(false);
    }
  }

  async function handleImportJsonText() {
    if (!importJsonText.trim()) {
      setError('Vui lòng dán mã JSON sao lưu.');
      return;
    }
    setError(null);
    setMessage(null);
    setImporting(true);
    try {
      const json = JSON.parse(importJsonText);
      const res = await fetch('/api/backup/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(json),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Không thể khôi phục dữ liệu.');
        return;
      }
      const total = Object.values(data.imported as Record<string, number>).reduce(
        (sum, n) => sum + n,
        0
      );
      setImportJsonText('');
      setMessage(`Đã nhập ${total} bản ghi thành công.`);
      await loadSummary();
    } catch {
      setError('Mã JSON không đúng định dạng.');
    } finally {
      setImporting(false);
    }
  }

  async function handleLogout() {
    await fetch('/api/auth/logout', { method: 'POST' });
    router.push('/login');
    router.refresh();
  }

  const expenseCats = categories.filter((c) => c.type === 'expense');
  const incomeCats = categories.filter((c) => c.type === 'income');

  return (
    <div className="space-y-4 max-w-2xl mx-auto">
      <div className="flex items-center gap-3">
        <Link
          href="/dashboard"
          className="w-10 h-10 rounded-full bg-white shadow-sm border border-slate-100 flex items-center justify-center hover:bg-slate-50 transition"
          aria-label="Quay lại"
        >
          <ArrowLeft className="w-5 h-5 text-slate-700" />
        </Link>
        <h1 className="text-2xl font-extrabold tracking-tight text-[#161822]">Cài Đặt & Dữ Liệu</h1>
      </div>

      {error && (
        <div className="p-3.5 rounded-2xl bg-[#FFE4EA] text-sm font-semibold text-[#BE123C]">
          {error}
        </div>
      )}
      {message && (
        <div className="p-3.5 rounded-2xl bg-[#D9F5EE] text-sm font-semibold text-[#0F766E] flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          {message}
        </div>
      )}

      {/* 1. Dữ liệu hiện tại */}
      <div className="space-y-2">
        <button
          type="button"
          onClick={() => setOpenSection((s) => (s === 'data_summary' ? null : 'data_summary'))}
          className="w-full neo-card rounded-[26px] p-4 bg-[#FEF3C7] flex items-center justify-between gap-3 text-left cursor-pointer"
        >
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-10 h-10 rounded-2xl bg-white shadow-sm flex items-center justify-center shrink-0 text-[#B45309]">
              <PieChart className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <p className="font-bold text-sm uppercase text-[#161822]">DỮ LIỆU HIỆN TẠI</p>
              <p className="text-xs font-medium text-slate-600 truncate">
                Ví, giao dịch, nợ & danh mục
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <span className="px-3 py-1 rounded-full bg-white shadow-sm text-xs font-bold text-[#161822]">
              {loading ? '...' : `${walletCount} ví · ${txCount} GD`}
            </span>
            <span className="w-8 h-8 rounded-full bg-white shadow-sm flex items-center justify-center">
              <ChevronDown
                className={`w-4 h-4 text-slate-600 transition-transform ${
                  openSection === 'data_summary' ? 'rotate-180' : ''
                }`}
              />
            </span>
          </div>
        </button>

        {openSection === 'data_summary' && (
          <div className="neo-card rounded-2xl p-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div className="neo-card-sm rounded-xl p-3 text-center bg-[#FEF9C3]">
                <p className="text-xl font-black">{walletCount}</p>
                <p className="text-[11px] font-bold text-black/75 uppercase">Ví tiền</p>
              </div>
              <div className="neo-card-sm rounded-xl p-3 text-center bg-[#DCFCE7]">
                <p className="text-xl font-black">{txCount}</p>
                <p className="text-[11px] font-bold text-black/75 uppercase">Giao dịch</p>
              </div>
              <div className="neo-card-sm rounded-xl p-3 text-center bg-[#FFE4E6]">
                <p className="text-xl font-black">{debtCount}</p>
                <p className="text-[11px] font-bold text-black/75 uppercase">Khoản nợ</p>
              </div>
              <div className="neo-card-sm rounded-xl p-3 text-center bg-[#E0E7FF]">
                <p className="text-xl font-black">{categories.length}</p>
                <p className="text-[11px] font-bold text-black/75 uppercase">Danh mục</p>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* 2. Quản lý danh mục */}
      <div className="space-y-2">
        <button
          type="button"
          onClick={() => setOpenSection((s) => (s === 'categories' ? null : 'categories'))}
          className="w-full neo-card rounded-3xl p-4 bg-[#FFEDD5] flex items-center justify-between gap-3 text-left cursor-pointer"
        >
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-10 h-10 rounded-2xl bg-white border border-slate-200/70 flex items-center justify-center shrink-0">
              <Tag className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <p className="font-black text-sm uppercase">QUẢN LÝ DANH MỤC</p>
              <p className="text-xs font-semibold text-black/75">Tùy chỉnh thu & chi tiêu</p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <span className="px-3 py-1 rounded-full bg-white border border-slate-200/70 text-xs font-black">
              {categories.length} danh mục
            </span>
            <span className="w-8 h-8 rounded-full bg-white border border-slate-200/70 flex items-center justify-center">
              <ChevronDown
                className={`w-4 h-4 transition-transform ${
                  openSection === 'categories' ? 'rotate-180' : ''
                }`}
              />
            </span>
          </div>
        </button>

        {openSection === 'categories' && (
          <div className="neo-card rounded-2xl p-4 space-y-4">
            <form onSubmit={handleAddCategory} className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
              <input
                type="text"
                required
                placeholder="Tên danh mục mới"
                value={catName}
                onChange={(e) => setCatName(e.target.value)}
                className="sm:col-span-2 neo-input rounded-xl px-3 py-2 text-sm font-medium"
              />
              <NeoSelect
                value={catType}
                onChange={(v) => setCatType(v as CategoryType)}
                options={[
                  { value: 'expense', label: 'Chi tiêu', color: '#FB7185' },
                  { value: 'income', label: 'Thu nhập', color: '#22C55E' },
                ]}
              />
              <button
                type="submit"
                disabled={saving}
                className="neo-btn bg-[#22C55E] px-4 py-2 rounded-xl text-sm font-black flex items-center justify-center gap-1 cursor-pointer"
              >
                <Plus className="w-4 h-4" strokeWidth={3} />
                Thêm
              </button>
            </form>

            <div className="flex flex-wrap gap-2">
              {WALLET_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setCatColor(c)}
                  className={`w-6 h-6 rounded-full border border-slate-200/70 cursor-pointer ${
                    catColor === c ? 'ring-2 ring-offset-2 ring-[#351C6A]' : ''
                  }`}
                  style={{ backgroundColor: c }}
                  aria-label={c}
                />
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <p className="text-xs font-black uppercase">Chi tiêu</p>
                {expenseCats.map((c) => (
                  <div
                    key={c.id}
                    className="neo-card-sm rounded-xl px-3 py-2 flex items-center justify-between gap-2"
                  >
                    <span className="flex items-center gap-2 text-sm font-bold truncate">
                      <span
                        className="w-3 h-3 rounded-full border border-slate-200/70 shrink-0"
                        style={{ backgroundColor: c.color }}
                      />
                      {c.name}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleDeleteCategory(c)}
                      className="p-1 rounded-md border border-slate-200/70 bg-[#FFE4E6] cursor-pointer"
                      aria-label="Xoá danh mục"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
              <div className="space-y-1.5">
                <p className="text-xs font-black uppercase">Thu nhập</p>
                {incomeCats.map((c) => (
                  <div
                    key={c.id}
                    className="neo-card-sm rounded-xl px-3 py-2 flex items-center justify-between gap-2"
                  >
                    <span className="flex items-center gap-2 text-sm font-bold truncate">
                      <span
                        className="w-3 h-3 rounded-full border border-slate-200/70 shrink-0"
                        style={{ backgroundColor: c.color }}
                      />
                      {c.name}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleDeleteCategory(c)}
                      className="p-1 rounded-md border border-slate-200/70 bg-[#FFE4E6] cursor-pointer"
                      aria-label="Xoá danh mục"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* 3. Trí tuệ nhân tạo Gemini (Accordion chuẩn mobile app) */}
      <div className="space-y-2">
        <button
          type="button"
          onClick={() => setOpenSection((s) => (s === 'ai' ? null : 'ai'))}
          className="w-full neo-card rounded-3xl p-4 bg-[#E0E7FF] flex items-center justify-between gap-3 text-left cursor-pointer"
        >
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-10 h-10 rounded-2xl bg-white border border-slate-200/70 flex items-center justify-center shrink-0">
              <Sparkles className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <p className="font-black text-sm uppercase">TRÍ TUỆ NHÂN TẠO GEMINI</p>
              <p className="text-xs font-semibold text-black/75">
                Quét hóa đơn & trợ lý Copilot
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <span className="px-3 py-1 rounded-full bg-white border border-slate-200/70 text-xs font-black">
              {userGeminiKey.trim() ? 'Đã cấu hình' : 'Sẵn sàng'}
            </span>
            <span className="w-8 h-8 rounded-full bg-white border border-slate-200/70 flex items-center justify-center">
              <ChevronDown
                className={`w-4 h-4 transition-transform ${
                  openSection === 'ai' ? 'rotate-180' : ''
                }`}
              />
            </span>
          </div>
        </button>

        {openSection === 'ai' && (
          <div className="neo-card rounded-2xl p-4 space-y-4">
            <div>
              <label className="block text-xs font-black uppercase mb-1.5">
                Gemini API Key
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="password"
                  value={userGeminiKey}
                  onChange={(e) => setUserGeminiKey(e.target.value)}
                  placeholder="AIza..."
                  className="flex-1 neo-input rounded-xl px-3 py-1.5 text-xs font-bold"
                />
                <button
                  type="button"
                  onClick={handleSaveGeminiKey}
                  className="neo-btn bg-[#22C55E] px-3 py-1.5 rounded-xl text-xs font-black cursor-pointer"
                >
                  Lưu
                </button>
              </div>
            </div>

            <div className="pt-2 border-t border-slate-100">
              <label className="block text-xs font-black uppercase mb-1.5">
                Nhân cách Trợ lý AI
              </label>
              <NeoSelect
                value={copilotPersonality}
                onChange={(v) =>
                  handleSaveAiSettings({ copilot_personality: v as CopilotPersonalityId })
                }
                options={(Object.keys(COPILOT_PERSONALITIES) as CopilotPersonalityId[]).map(
                  (pid) => ({
                    value: pid,
                    label: COPILOT_PERSONALITIES[pid].name,
                    hint: COPILOT_PERSONALITIES[pid].badge,
                    color: COPILOT_PERSONALITIES[pid].color,
                  })
                )}
              />
            </div>

            <div className="pt-2 border-t border-slate-100 space-y-2.5">
              <label className="flex items-center gap-2 text-xs font-black cursor-pointer">
                <input
                  type="checkbox"
                  checked={sensitiveMaskEnabled}
                  onChange={(e) =>
                    handleSaveAiSettings({
                      sensitive_mask_enabled: e.target.checked,
                      sensitive_mask_label: sensitiveMaskLabel,
                    })
                  }
                  className="w-4 h-4 accent-[#351C6A]"
                />
                Che tên món nhạy cảm khi quét hóa đơn & sao kê AI
              </label>
              {sensitiveMaskEnabled && (
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={sensitiveMaskLabel}
                    onChange={(e) => setSensitiveMaskLabel(e.target.value)}
                    placeholder="Nhãn thay thế"
                    className="flex-1 neo-input rounded-xl px-3 py-1.5 text-xs font-bold"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      handleSaveAiSettings({
                        sensitive_mask_enabled: true,
                        sensitive_mask_label: sensitiveMaskLabel,
                      })
                    }
                    className="neo-btn bg-[#FACC15] px-3 py-1.5 rounded-xl text-xs font-black cursor-pointer"
                  >
                    Lưu
                  </button>
                </div>
              )}
            </div>

            <Link
              href="/ai"
              className="w-full neo-btn bg-[#38BDF8] py-2.5 rounded-xl text-xs font-black flex items-center justify-center gap-1.5"
            >
              <Sparkles className="w-4 h-4" />
              Mở Trợ lý Tài chính AI
              <ChevronRight className="w-4 h-4" />
            </Link>
          </div>
        )}
      </div>

      {/* 4. Bộ nhớ ảnh hóa đơn */}
      <div className="space-y-2">
        <button
          type="button"
          onClick={() => setOpenSection((s) => (s === 'images' ? null : 'images'))}
          className="w-full neo-card rounded-3xl p-4 bg-[#FEF9C3] flex items-center justify-between gap-3 text-left cursor-pointer"
        >
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-10 h-10 rounded-2xl bg-white border border-slate-200/70 flex items-center justify-center shrink-0">
              <ImageIcon className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <p className="font-black text-sm uppercase">BỘ NHỚ ẢNH HÓA ĐƠN</p>
              <p className="text-xs font-semibold text-black/75">Dọn dẹp ảnh cũ & tối ưu hóa</p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <span className="px-3 py-1 rounded-full bg-white border border-slate-200/70 text-xs font-black">
              {imageTxCount} giao dịch
            </span>
            <span className="w-8 h-8 rounded-full bg-white border border-slate-200/70 flex items-center justify-center">
              <ChevronDown
                className={`w-4 h-4 transition-transform ${
                  openSection === 'images' ? 'rotate-180' : ''
                }`}
              />
            </span>
          </div>
        </button>

        {openSection === 'images' && (
          <div className="neo-card rounded-2xl p-4 flex flex-wrap items-center gap-3">
            <span className="text-sm font-bold">Dọn ảnh hóa đơn cũ hơn</span>
            <input
              type="number"
              min="1"
              value={purgeDays}
              onChange={(e) => setPurgeDays(e.target.value)}
              className="w-24 neo-input rounded-xl px-3 py-1.5 text-sm font-bold"
            />
            <span className="text-sm font-bold">ngày</span>
            <button
              type="button"
              disabled={purging}
              onClick={handlePurgeImages}
              className="neo-btn bg-[#FFE4E6] px-4 py-1.5 rounded-xl text-xs font-black cursor-pointer disabled:opacity-60"
            >
              {purging ? 'Đang dọn...' : 'Dọn ảnh cũ'}
            </button>
          </div>
        )}
      </div>

      {/* 5. Lưu trữ đám mây Cloudinary (chuẩn mobile app) */}
      <div className="space-y-2">
        <button
          type="button"
          onClick={() => setOpenSection((s) => (s === 'cloudinary' ? null : 'cloudinary'))}
          className="w-full neo-card rounded-3xl p-4 bg-[#38BDF8] flex items-center justify-between gap-3 text-left cursor-pointer"
        >
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-10 h-10 rounded-2xl bg-white border border-slate-200/70 flex items-center justify-center shrink-0">
              <CloudUpload className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <p className="font-black text-sm uppercase">LƯU TRỮ ĐÁM MÂY CLOUDINARY</p>
              <p className="text-xs font-semibold text-black/75">
                Đồng bộ & sao lưu ảnh hóa đơn
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <span className="px-3 py-1 rounded-full bg-white border border-slate-200/70 text-xs font-black">
              {cloudConfig.enabled ? 'Đang bật' : 'Chưa bật'}
            </span>
            <span className="w-8 h-8 rounded-full bg-white border border-slate-200/70 flex items-center justify-center">
              <ChevronDown
                className={`w-4 h-4 transition-transform ${
                  openSection === 'cloudinary' ? 'rotate-180' : ''
                }`}
              />
            </span>
          </div>
        </button>

        {openSection === 'cloudinary' && (
          <div className="neo-card rounded-2xl p-4 space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <label className="flex items-center gap-2 text-xs font-black cursor-pointer">
                <input
                  type="checkbox"
                  checked={cloudConfig.enabled}
                  onChange={(e) => handleSaveCloudinary({ enabled: e.target.checked })}
                  className="w-4 h-4 accent-[#351C6A]"
                />
                Dùng Cloudinary cá nhân (Unsigned Preset)
              </label>
              <span
                className={`px-2.5 py-0.5 rounded-full border border-slate-200/70 text-[11px] font-black ${
                  cloudConfig.enabled
                    ? 'bg-[#DCFCE7] text-[#15803D]'
                    : 'bg-[#F3F4F6] text-[#6B7280]'
                }`}
              >
                {cloudConfig.enabled ? 'Đang bật' : 'Đang tắt'}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-xs font-black uppercase mb-1">Cloud Name</label>
                <input
                  type="text"
                  value={cloudConfig.cloudName}
                  onChange={(e) =>
                    setCloudConfig((c) => ({ ...c, cloudName: e.target.value }))
                  }
                  placeholder="vd: dxyz123abc"
                  className="w-full neo-input rounded-xl px-3 py-1.5 text-xs font-bold"
                />
              </div>
              <div>
                <label className="block text-xs font-black uppercase mb-1">
                  Upload Preset (Unsigned)
                </label>
                <input
                  type="text"
                  value={cloudConfig.uploadPreset}
                  onChange={(e) =>
                    setCloudConfig((c) => ({ ...c, uploadPreset: e.target.value }))
                  }
                  placeholder="vd: multi_wallet_unsigned"
                  className="w-full neo-input rounded-xl px-3 py-1.5 text-xs font-bold"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-black uppercase mb-1">
                Thư mục Cloudinary
              </label>
              <input
                type="text"
                value={cloudConfig.folder}
                onChange={(e) => setCloudConfig((c) => ({ ...c, folder: e.target.value }))}
                placeholder="multi_wallet_receipts"
                className="w-full neo-input rounded-xl px-3 py-1.5 text-xs font-bold"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => handleSaveCloudinary()}
                className="neo-btn bg-[#22C55E] px-4 py-2 rounded-xl text-xs font-black cursor-pointer"
              >
                Lưu cấu hình
              </button>
              <button
                type="button"
                disabled={testingCloud}
                onClick={handleTestCloudinary}
                className="neo-btn bg-[#FACC15] px-4 py-2 rounded-xl text-xs font-black flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                {testingCloud ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Zap className="w-3.5 h-3.5" />
                )}
                Kiểm tra
              </button>
            </div>

            {cloudTestResult && (
              <div
                className={`p-2.5 rounded-xl border border-slate-200/70 text-xs font-bold ${
                  cloudTestResult.success
                    ? 'bg-[#DCFCE7] text-[#15803D]'
                    : 'bg-[#FFE4E6] text-[#B91C1C]'
                }`}
              >
                {cloudTestResult.message}
              </div>
            )}

            <div className="pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setShowCloudGuide((v) => !v)}
                className="flex items-center gap-1.5 text-xs font-black text-[#0284C7] cursor-pointer"
              >
                <HelpCircle className="w-4 h-4" />
                {showCloudGuide
                  ? 'Ẩn hướng dẫn tạo Preset'
                  : 'Xem cách lấy Preset miễn phí trên Cloudinary'}
              </button>
              {showCloudGuide && (
                <div className="mt-2 p-3 rounded-xl bg-[#F0F9FF] border border-slate-200/80 space-y-1 text-xs font-medium">
                  <p>
                    <strong>Bước 1:</strong> Đăng ký tài khoản miễn phí tại{' '}
                    <span className="font-bold text-[#0284C7]">cloudinary.com</span> và lấy Cloud
                    Name ở Dashboard.
                  </p>
                  <p>
                    <strong>Bước 2:</strong> Vào <strong>Settings → Upload Presets</strong> → bấm{' '}
                    <strong>Add Upload Preset</strong>.
                  </p>
                  <p>
                    <strong>Bước 3:</strong> Đổi Signing Mode thành{' '}
                    <strong className="text-[#DC2626]">Unsigned</strong>, lưu lại và dán tên
                    Preset vào ô trên.
                  </p>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* 6. Xuất dữ liệu (Accordion chuẩn mobile app) */}
      <div className="space-y-2">
        <button
          type="button"
          onClick={() => setOpenSection((s) => (s === 'export' ? null : 'export'))}
          className="w-full neo-card rounded-3xl p-4 bg-[#86EFAC] flex items-center justify-between gap-3 text-left cursor-pointer"
        >
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-10 h-10 rounded-2xl bg-white border border-slate-200/70 flex items-center justify-center shrink-0">
              <Download className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <p className="font-black text-sm uppercase">XUẤT DỮ LIỆU</p>
              <p className="text-xs font-semibold text-black/75">
                Xuất file sao lưu .json & chia sẻ
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <span className="px-3 py-1 rounded-full bg-white border border-slate-200/70 text-xs font-black">
              Xuất file
            </span>
            <span className="w-8 h-8 rounded-full bg-white border border-slate-200/70 flex items-center justify-center">
              <ChevronDown
                className={`w-4 h-4 transition-transform ${
                  openSection === 'export' ? 'rotate-180' : ''
                }`}
              />
            </span>
          </div>
        </button>

        {openSection === 'export' && (
          <div className="neo-card rounded-2xl p-4 space-y-2.5">
            <a
              href="/api/backup/export"
              className="w-full neo-btn bg-[#22C55E] py-2.5 rounded-xl text-xs font-black flex items-center justify-center gap-2"
            >
              <Download className="w-4 h-4" />
              Xuất file sao lưu (.json)
            </a>
            <button
              type="button"
              disabled={copyingJson}
              onClick={handleCopyBackupJson}
              className="w-full neo-btn bg-white py-2.5 rounded-xl text-xs font-black flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
            >
              {copyingJson ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Copy className="w-4 h-4" />
              )}
              Sao chép mã JSON
            </button>
          </div>
        )}
      </div>

      {/* 7. Nhập dữ liệu (Accordion chuẩn mobile app) */}
      <div className="space-y-2">
        <button
          type="button"
          onClick={() => setOpenSection((s) => (s === 'import' ? null : 'import'))}
          className="w-full neo-card rounded-3xl p-4 bg-[#7DD3FC] flex items-center justify-between gap-3 text-left cursor-pointer"
        >
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-10 h-10 rounded-2xl bg-white border border-slate-200/70 flex items-center justify-center shrink-0">
              {importing ? (
                <Loader2 className="w-5 h-5 animate-spin" />
              ) : (
                <Upload className="w-5 h-5" />
              )}
            </span>
            <div className="min-w-0">
              <p className="font-black text-sm uppercase">NHẬP DỮ LIỆU</p>
              <p className="text-xs font-semibold text-black/75">
                Khôi phục từ file hoặc mã JSON
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <span className="px-3 py-1 rounded-full bg-white border border-slate-200/70 text-xs font-black">
              Khôi phục
            </span>
            <span className="w-8 h-8 rounded-full bg-white border border-slate-200/70 flex items-center justify-center">
              <ChevronDown
                className={`w-4 h-4 transition-transform ${
                  openSection === 'import' ? 'rotate-180' : ''
                }`}
              />
            </span>
          </div>
        </button>

        {openSection === 'import' && (
          <div className="neo-card rounded-2xl p-4 space-y-3">
            <label className="w-full neo-btn bg-[#38BDF8] py-2.5 rounded-xl text-xs font-black flex items-center justify-center gap-2 cursor-pointer">
              <Upload className="w-4 h-4" />
              {importing ? 'Đang khôi phục...' : 'Chọn file sao lưu (.json)'}
              <input
                type="file"
                accept=".json,application/json"
                onChange={handleImportFile}
                className="hidden"
                disabled={importing}
              />
            </label>

            <div className="pt-2 border-t border-slate-100 space-y-2">
              <label className="block text-xs font-black uppercase">
                Hoặc dán mã JSON sao lưu
              </label>
              <textarea
                rows={3}
                value={importJsonText}
                onChange={(e) => setImportJsonText(e.target.value)}
                placeholder='{"wallets": [...], "transactions": [...]}'
                className="w-full neo-input rounded-xl px-3 py-2 text-xs font-mono"
              />
              <button
                type="button"
                disabled={importing}
                onClick={handleImportJsonText}
                className="w-full neo-btn bg-[#FACC15] py-2 rounded-xl text-xs font-black cursor-pointer disabled:opacity-60"
              >
                Khôi phục từ mã JSON
              </button>
            </div>
          </div>
        )}
      </div>

      {/* 7. Tiện ích nhanh (Chia tiền, Dự chi) */}
      <div className="grid grid-cols-2 gap-3">
        <Link
          href="/split-bill"
          className="neo-card rounded-3xl p-4 bg-[#ECFCCB] flex items-center gap-3"
        >
          <span className="w-9 h-9 rounded-xl bg-white border border-slate-200/70 flex items-center justify-center shrink-0">
            <Split className="w-4 h-4" />
          </span>
          <span className="font-black text-xs uppercase">Chia tiền</span>
        </Link>
        <Link
          href="/planned"
          className="neo-card rounded-3xl p-4 bg-[#FFEDD5] flex items-center gap-3"
        >
          <span className="w-9 h-9 rounded-xl bg-white border border-slate-200/70 flex items-center justify-center shrink-0">
            <CalendarClock className="w-4 h-4" />
          </span>
          <span className="font-black text-xs uppercase">Dự chi</span>
        </Link>
      </div>

      {/* 8. Tài khoản & Đăng xuất */}
      <div className="neo-card rounded-3xl p-4 bg-[#FECDD3] flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="font-black text-sm truncate">{user.name}</p>
          <p className="text-xs font-semibold text-black/75 truncate">{user.email}</p>
        </div>
        <button
          type="button"
          onClick={handleLogout}
          className="px-3.5 py-2 rounded-full bg-white border border-slate-200/70 text-xs font-black flex items-center gap-1.5 cursor-pointer shrink-0"
        >
          <LogOut className="w-3.5 h-3.5" />
          Đăng xuất
        </button>
      </div>
    </div>
  );
}
