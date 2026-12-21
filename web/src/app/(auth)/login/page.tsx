'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Wallet, ArrowRight, Loader2, Database, Cloud, ChevronDown } from 'lucide-react';
import { USER_GEMINI_KEY_STORAGE } from '@/components/AiKeyBridge';
import { saveUserCloudinaryConfig } from '@/lib/cloudinaryClient';

export default function LoginPage() {
  const router = useRouter();
  const [mode, setMode] = useState<'login' | 'register' | 'byok'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  const [mongoUri, setMongoUri] = useState('');
  const [geminiKey, setGeminiKey] = useState('');
  const [showCloudinary, setShowCloudinary] = useState(false);
  const [cloudName, setCloudName] = useState('');
  const [uploadPreset, setUploadPreset] = useState('');
  const [cloudFolder, setCloudFolder] = useState('multi_wallet_receipts');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleAuthSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const endpoint = mode === 'login' ? '/api/auth/login' : '/api/auth/register';
      const payload = mode === 'login' ? { email, password } : { name, email, password };
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Đã có lỗi xảy ra');
        return;
      }
      router.push('/dashboard');
      router.refresh();
    } catch {
      setError('Không thể kết nối máy chủ.');
    } finally {
      setLoading(false);
    }
  }

  async function handleByokSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const res = await fetch('/api/auth/byok', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mongodb_uri: mongoUri.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Không thể kết nối MongoDB.');
        return;
      }

      if (geminiKey.trim()) {
        window.localStorage.setItem(USER_GEMINI_KEY_STORAGE, geminiKey.trim());
      }

      if (cloudName.trim() && uploadPreset.trim()) {
        saveUserCloudinaryConfig({
          enabled: true,
          cloudName: cloudName.trim(),
          uploadPreset: uploadPreset.trim(),
          folder: cloudFolder.trim() || 'multi_wallet_receipts',
        });
      }

      router.push('/dashboard');
      router.refresh();
    } catch {
      setError('Không thể kết nối máy chủ.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-[#FAF8F5]">
      <div className="w-full max-w-md neo-card rounded-2xl p-6 sm:p-8">
        <div className="flex items-center gap-3 mb-6">
          <div className="w-12 h-12 rounded-xl bg-[#FACC15] border-2 border-black shadow-[3px_3px_0_#000] flex items-center justify-center">
            <Wallet className="w-6 h-6 text-black" strokeWidth={2.5} />
          </div>
          <div>
            <h1 className="text-2xl font-black tracking-tight">Ví Của Tôi</h1>
            <p className="text-xs font-semibold text-gray-600">
              Quản lý tài chính cá nhân
            </p>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-1.5 mb-6 p-1 bg-[#F3F4F6] border-2 border-black rounded-xl">
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setError(null);
            }}
            className={`py-2 text-xs font-black rounded-lg transition cursor-pointer ${
              mode === 'login'
                ? 'bg-[#22C55E] border-2 border-black shadow-[2px_2px_0_#000]'
                : 'text-gray-700 hover:bg-white/60'
            }`}
          >
            Đăng nhập
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('register');
              setError(null);
            }}
            className={`py-2 text-xs font-black rounded-lg transition cursor-pointer ${
              mode === 'register'
                ? 'bg-[#FACC15] border-2 border-black shadow-[2px_2px_0_#000]'
                : 'text-gray-700 hover:bg-white/60'
            }`}
          >
            Đăng ký
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('byok');
              setError(null);
            }}
            className={`py-2 text-xs font-black rounded-lg transition cursor-pointer ${
              mode === 'byok'
                ? 'bg-[#38BDF8] border-2 border-black shadow-[2px_2px_0_#000]'
                : 'text-gray-700 hover:bg-white/60'
            }`}
          >
            Cá nhân
          </button>
        </div>

        {mode === 'byok' ? (
          <form onSubmit={handleByokSubmit} className="space-y-4">
            <div>
              <label className="block text-sm font-bold mb-1">
                Chuỗi kết nối cơ sở dữ liệu
              </label>
              <input
                type="password"
                required
                value={mongoUri}
                onChange={(e) => setMongoUri(e.target.value)}
                placeholder="mongodb+srv://..."
                className="w-full neo-input rounded-xl px-3 py-2.5 text-sm font-medium"
              />
            </div>

            <div>
              <label className="block text-sm font-bold mb-1">
                Gemini API Key
              </label>
              <input
                type="password"
                value={geminiKey}
                onChange={(e) => setGeminiKey(e.target.value)}
                placeholder="AIza..."
                className="w-full neo-input rounded-xl px-3 py-2.5 text-sm font-medium"
              />
            </div>

            <div className="rounded-xl border-2 border-black bg-[#F0F9FF] p-3 space-y-2.5">
              <button
                type="button"
                onClick={() => setShowCloudinary((v) => !v)}
                className="w-full flex items-center justify-between text-xs font-black cursor-pointer"
              >
                <span className="flex items-center gap-1.5">
                  <Cloud className="w-4 h-4" />
                  Cloudinary cá nhân (tuỳ chọn)
                </span>
                <ChevronDown
                  className={`w-4 h-4 transition-transform ${showCloudinary ? 'rotate-180' : ''}`}
                />
              </button>

              {showCloudinary && (
                <div className="space-y-2.5 pt-2 border-t border-black/15">
                  <div>
                    <label className="block text-xs font-bold mb-1">Cloud Name</label>
                    <input
                      type="text"
                      value={cloudName}
                      onChange={(e) => setCloudName(e.target.value)}
                      placeholder="vd: dxyz123abc"
                      className="w-full neo-input rounded-xl px-3 py-2 text-xs font-medium bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold mb-1">
                      Upload Preset (Unsigned)
                    </label>
                    <input
                      type="text"
                      value={uploadPreset}
                      onChange={(e) => setUploadPreset(e.target.value)}
                      placeholder="vd: multi_wallet_unsigned"
                      className="w-full neo-input rounded-xl px-3 py-2 text-xs font-medium bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold mb-1">Thư mục lưu trữ</label>
                    <input
                      type="text"
                      value={cloudFolder}
                      onChange={(e) => setCloudFolder(e.target.value)}
                      placeholder="multi_wallet_receipts"
                      className="w-full neo-input rounded-xl px-3 py-2 text-xs font-medium bg-white"
                    />
                  </div>
                </div>
              )}
            </div>

            {error && (
              <div className="p-3 rounded-xl bg-[#FFE4E6] border-2 border-black text-sm font-bold text-[#B91C1C]">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full neo-btn bg-[#38BDF8] text-black font-black py-3 rounded-xl flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
            >
              {loading ? (
                <Loader2 className="w-5 h-5 animate-spin" />
              ) : (
                <>
                  <Database className="w-4 h-4" strokeWidth={2.5} />
                  Kết nối & Bắt đầu
                </>
              )}
            </button>
          </form>
        ) : (
          <form onSubmit={handleAuthSubmit} className="space-y-4">
            {mode === 'register' && (
              <div>
                <label className="block text-sm font-bold mb-1">Tên hiển thị</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Nguyễn Văn A"
                  className="w-full neo-input rounded-xl px-3 py-2.5 text-sm font-medium"
                />
              </div>
            )}

            <div>
              <label className="block text-sm font-bold mb-1">Email</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@example.com"
                className="w-full neo-input rounded-xl px-3 py-2.5 text-sm font-medium"
              />
            </div>

            <div>
              <label className="block text-sm font-bold mb-1">Mật khẩu</label>
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Tối thiểu 6 ký tự"
                className="w-full neo-input rounded-xl px-3 py-2.5 text-sm font-medium"
              />
            </div>

            {error && (
              <div className="p-3 rounded-xl bg-[#FFE4E6] border-2 border-black text-sm font-bold text-[#B91C1C]">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full neo-btn bg-[#22C55E] text-black font-black py-3 rounded-xl flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
            >
              {loading ? (
                <Loader2 className="w-5 h-5 animate-spin" />
              ) : (
                <>
                  {mode === 'login' ? 'Đăng nhập' : 'Tạo tài khoản'}
                  <ArrowRight className="w-4 h-4" strokeWidth={3} />
                </>
              )}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
