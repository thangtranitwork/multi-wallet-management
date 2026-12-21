export function buildVietQrUrl(params: {
  bankBin: string;
  bankAccount: string;
  amount: number;
  addInfo?: string;
}): string | null {
  const bin = params.bankBin.trim();
  const account = params.bankAccount.trim();
  if (!bin || !account) return null;

  const qs = new URLSearchParams();
  if (params.amount > 0) {
    qs.set('amount', String(Math.round(params.amount)));
  }
  if (params.addInfo?.trim()) {
    qs.set('addInfo', params.addInfo.trim().slice(0, 60));
  }
  return `https://img.vietqr.io/image/${encodeURIComponent(bin)}-${encodeURIComponent(account)}-qr_only.png?${qs.toString()}`;
}

export function roundUpToStep(amount: number, step: number): number {
  if (!Number.isFinite(amount) || amount <= 0 || step <= 0) return Math.max(0, Math.round(amount));
  return Math.ceil(amount / step) * step;
}
