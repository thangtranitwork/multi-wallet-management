import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

function getEncryptionKey(): Buffer {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 16) {
    throw new Error('Thiếu JWT_SECRET (>= 16 ký tự).');
  }
  return createHash('sha256').update(secret).digest();
}

export function validateMongoUri(raw: string): { valid: true; uri: string } | { valid: false; error: string } {
  const uri = raw.trim();
  if (!uri) {
    return { valid: false, error: 'Vui lòng nhập chuỗi kết nối MongoDB.' };
  }

  const isSrv = uri.startsWith('mongodb+srv://');
  const isStd = uri.startsWith('mongodb://');

  if (!isSrv && !isStd) {
    return { valid: false, error: 'Chuỗi kết nối phải bắt đầu bằng mongodb+srv:// hoặc mongodb://.' };
  }

  if (process.env.NODE_ENV === 'production' && !isSrv) {
    return {
      valid: false,
      error: 'Trên môi trường production chỉ hỗ trợ MongoDB Atlas (mongodb+srv://).',
    };
  }

  // Chặn metadata / loopback trên production
  const lower = uri.toLowerCase();
  if (lower.includes('169.254.169.254') || lower.includes('metadata.google.internal')) {
    return { valid: false, error: 'Địa chỉ kết nối không được phép.' };
  }

  if (process.env.NODE_ENV === 'production') {
    if (lower.includes('localhost') || lower.includes('127.0.0.1') || lower.includes('0.0.0.0')) {
      return { valid: false, error: 'Không thể kết nối tới địa chỉ nội bộ từ máy chủ.' };
    }
  }

  return { valid: true, uri };
}

export function extractDbNameFromUri(uri: string, fallback = 'multi_wallet_web'): string {
  try {
    const withoutQuery = uri.split('?')[0];
    const parts = withoutQuery.replace(/^mongodb(\+srv)?:\/\//, '').split('/');
    const dbPart = parts[1]?.trim();
    if (dbPart) return dbPart;
  } catch {
    // ignore
  }
  return fallback;
}

export function encryptByokUri(uri: string): string {
  const key = getEncryptionKey();
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(uri, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, encrypted]).toString('base64url');
}

export function decryptByokUri(token: string): string | null {
  try {
    const buf = Buffer.from(token, 'base64url');
    if (buf.length < 29) return null;
    const iv = buf.subarray(0, 12);
    const tag = buf.subarray(12, 28);
    const data = buf.subarray(28);
    const key = getEncryptionKey();
    const decipher = createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
    const check = validateMongoUri(decrypted);
    return check.valid ? check.uri : null;
  } catch {
    return null;
  }
}
