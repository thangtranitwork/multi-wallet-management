'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Wallet, ArrowRight, Loader2, Database } from 'lucide-react';

export default function LoginPage() {
  const router = useRouter();
  const [mode, setMode] = useState<'login' | 'register' | 'byok'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  const [mongoUri, setMongoUri] = useState('');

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

      router.push('/dashboard');
      router.refresh();
    } catch {
      setError('Không thể kết nối máy chủ.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-4">
      <div className="w-full max-w-md neo-card rounded-[32px] p-6 sm:p-8">
        <div className="flex items-center gap-3.5 mb-6">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-[#351C6A] to-[#6D28D9] shadow-[0_8px_20px_-4px_rgba(53,28,106,0.4)] flex items-center justify-center">
            <Wallet className="w-6 h-6 text-white" strokeWidth={2.25} />
          </div>
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight text-[#161822]">Ví Của Tôi</h1>
            <p className="text-xs font-medium text-slate-500">
              Quản lý tài chính cá nhân
            </p>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-1.5 mb-6 p-1.5 bg-[#F1F4F8] rounded-2xl">
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setError(null);
            }}
            className={`py-2 text-xs font-bold rounded-xl transition cursor-pointer ${
              mode === 'login'
                ? 'bg-white text-[#351C6A] shadow-sm'
                : 'text-slate-500 hover:text-slate-800'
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
            className={`py-2 text-xs font-bold rounded-xl transition cursor-pointer ${
              mode === 'register'
                ? 'bg-white text-[#351C6A] shadow-sm'
                : 'text-slate-500 hover:text-slate-800'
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
            className={`py-2 text-xs font-bold rounded-xl transition cursor-pointer ${
              mode === 'byok'
                ? 'bg-white text-[#351C6A] shadow-sm'
                : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            Cá nhân
          </button>
        </div>

        {mode === 'byok' ? (
          <form onSubmit={handleByokSubmit} className="space-y-4">
            <div>
              <label className="block text-sm font-bold mb-1">
                Chuỗi kết nối cơ sở dữ liệu (MongoDB)
              </label>
              <input
                type="password"
                required
                value={mongoUri}
                onChange={(e) => setMongoUri(e.target.value)}
                placeholder="mongodb+srv://..."
                className="w-full neo-input rounded-2xl px-3.5 py-2.5 text-sm font-medium"
              />
              <p className="text-xs font-medium text-slate-400 mt-2">
                Gemini AI &amp; Cloudinary cá nhân có thể thiết lập sau trong mục Cài đặt.
              </p>
            </div>

            {error && (
              <div className="p-3 rounded-2xl bg-[#FFE4EA] text-sm font-semibold text-[#BE123C]">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full neo-btn bg-gradient-to-r from-[#351C6A] to-[#6D28D9] text-white font-bold py-3 rounded-full flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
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
              <div className="p-3 rounded-2xl bg-[#FFE4EA] text-sm font-semibold text-[#BE123C]">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full neo-btn bg-gradient-to-r from-[#351C6A] to-[#6D28D9] text-white font-bold py-3 rounded-full flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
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
