'use client';

import React, { useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

interface IpPanelPasswordGateProps {
  mode?: 'page' | 'embedded';
  onUnlocked?: () => void;
}

export default function IpPanelPasswordGate({
  mode = 'page',
  onUnlocked,
}: IpPanelPasswordGateProps) {
  const router = useRouter();
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password.trim() || isSubmitting) return;
    setError(null);
    setIsSubmitting(true);

    try {
      const res = await fetch('/api/admin/security/unlock', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ password }),
      });

      const data = (await res.json()) as {
        success?: boolean;
        unlocked?: boolean;
        error?: string;
      };

      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Mật khẩu mở Quản lý IP không đúng');
      }

      setPassword('');
      if (onUnlocked) {
        onUnlocked();
        return;
      }

      router.refresh();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Đã có lỗi xảy ra');
    } finally {
      setIsSubmitting(false);
    }
  };

  const toggleButton = (
    <button
      type="button"
      onClick={() => setShowPassword((prev) => !prev)}
      aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
      className={`absolute inset-y-0 right-0 flex items-center px-3 cursor-pointer ${
        mode === 'page'
          ? 'text-slate-400 hover:text-white'
          : 'text-slate-400 hover:text-slate-700'
      }`}
    >
      {showPassword ? (
        <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l3.59 3.59m0 0A9.953 9.953 0 0112 5c4.478 0 8.268 2.943 9.543 7a10.025 10.025 0 01-4.132 5.411m0 0L21 21"
          />
        </svg>
      ) : (
        <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"
          />
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z"
          />
        </svg>
      )}
    </button>
  );

  if (mode === 'embedded') {
    return (
      <section className="rounded-3xl border border-indigo-200 bg-gradient-to-br from-white via-slate-50/70 to-indigo-50/50 p-6 shadow-xs">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3.5 max-w-xl">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-indigo-100 text-2xl ring-1 ring-indigo-200">
              🔐
            </span>
            <div>
              <h2 className="text-lg font-black text-slate-900 tracking-tight">
                Mục Quản Lý IP Đang Khóa
              </h2>
              <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                Khu vực theo dõi IP máy truy cập, đặt tên chủ máy, chặn IP và thu hồi phiên được bảo vệ bằng mật khẩu riêng. Nhập mật khẩu để mở khóa xem danh sách.
              </p>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="w-full sm:w-auto sm:min-w-[330px] space-y-2.5">
            {error && (
              <div className="rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
                ⚠️ {error}
              </div>
            )}
            <label
              htmlFor="ip-panel-embedded-password"
              className="block text-[11px] font-extrabold uppercase tracking-wider text-indigo-800"
            >
              Mật khẩu mở Quản lý IP
            </label>
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              <div className="relative flex-1">
                <input
                  id="ip-panel-embedded-password"
                  name="ipPanelPassword"
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Nhập mật khẩu mở trang IP..."
                  required
                  className="w-full rounded-xl border border-slate-300 bg-white pl-3.5 pr-10 py-2.5 text-sm max-sm:text-base font-bold text-slate-900 shadow-2xs focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                />
                {toggleButton}
              </div>
              <button
                type="submit"
                disabled={isSubmitting}
                className="shrink-0 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-black text-white shadow-sm hover:bg-indigo-700 disabled:opacity-50 cursor-pointer transition"
              >
                {isSubmitting ? '⏳ Đang mở...' : '🔓 Mở khóa IP'}
              </button>
            </div>
          </form>
        </div>
      </section>
    );
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-900 px-4 py-12 relative overflow-hidden">
      <div className="absolute -top-32 -left-32 w-96 h-96 bg-indigo-600/20 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute -bottom-32 -right-32 w-96 h-96 bg-emerald-600/20 rounded-full blur-3xl pointer-events-none" />

      <div className="w-full max-w-md space-y-8 rounded-3xl border border-white/10 bg-slate-800/90 p-8 shadow-2xl backdrop-blur-xl sm:p-10 relative z-10 text-white">
        <div className="text-center">
          <div className="mx-auto flex h-20 w-20 items-center justify-center rounded-2xl bg-white p-2 shadow-lg shadow-indigo-500/20 ring-1 ring-white/20">
            <Image
              src="/logo.png"
              alt="Logo XNK Chơn Chính"
              width={80}
              height={80}
              className="h-full w-full object-contain"
              priority
            />
          </div>
          <h1 className="mt-5 text-xl font-black tracking-tight text-white sm:text-2xl">
            Quản Lý &amp; Theo Dõi IP
          </h1>
          <p className="mt-1 text-xs text-indigo-200">
            Hệ thống bảo mật &bull;{' '}
            <span className="font-bold text-emerald-400">CÔNG TY TNHH XNK</span>{' '}
            <span className="font-black text-rose-300">CHƠN CHÍNH</span>
          </p>
        </div>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          {error && (
            <div className="rounded-2xl border border-rose-500/50 bg-rose-950/80 p-3.5 text-xs font-semibold text-rose-200 shadow-2xs">
              ⚠️ {error}
            </div>
          )}

          <div>
            <label
              htmlFor="ip-panel-page-password"
              className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-indigo-200"
            >
              Mật khẩu xem Quản lý IP
            </label>
            <div className="relative">
              <input
                id="ip-panel-page-password"
                name="ipPanelPassword"
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Nhập mật khẩu để vào trang IP..."
                required
                autoFocus
                className="w-full rounded-xl border border-slate-700 bg-slate-900/90 pl-4 pr-11 py-3 text-sm max-sm:text-base text-white shadow-2xs transition-all focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/30 placeholder:text-slate-500"
              />
              {toggleButton}
            </div>
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-indigo-600 to-emerald-600 px-4 py-3 text-sm font-black text-white shadow-lg shadow-indigo-600/25 transition-all hover:from-indigo-500 hover:to-emerald-500 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
          >
            {isSubmitting ? '⏳ Đang kiểm tra...' : '🛡️ Mở Trang Quản Lý IP'}
          </button>

          <div className="pt-2 text-center">
            <Link
              href="/login"
              className="text-xs font-semibold text-slate-400 hover:text-white transition"
            >
              &larr; Quay lại trang Đăng nhập
            </Link>
          </div>
        </form>
      </div>
    </div>
  );
}
