export const USER_CLOUDINARY_STORAGE = 'mw_user_cloudinary_config';

export interface UserCloudinaryConfig {
  enabled: boolean;
  cloudName: string;
  uploadPreset: string;
  folder: string;
}

const DEFAULT_CLOUDINARY_CONFIG: UserCloudinaryConfig = {
  enabled: false,
  cloudName: '',
  uploadPreset: '',
  folder: 'multi_wallet_receipts',
};

export function getUserCloudinaryConfig(): UserCloudinaryConfig {
  if (typeof window === 'undefined') return { ...DEFAULT_CLOUDINARY_CONFIG };
  try {
    const raw = window.localStorage.getItem(USER_CLOUDINARY_STORAGE);
    if (!raw) return { ...DEFAULT_CLOUDINARY_CONFIG };
    const parsed = JSON.parse(raw) as Partial<UserCloudinaryConfig>;
    return {
      enabled: Boolean(parsed.enabled),
      cloudName: typeof parsed.cloudName === 'string' ? parsed.cloudName.trim() : '',
      uploadPreset: typeof parsed.uploadPreset === 'string' ? parsed.uploadPreset.trim() : '',
      folder:
        typeof parsed.folder === 'string' && parsed.folder.trim()
          ? parsed.folder.trim()
          : 'multi_wallet_receipts',
    };
  } catch {
    return { ...DEFAULT_CLOUDINARY_CONFIG };
  }
}

export function saveUserCloudinaryConfig(config: UserCloudinaryConfig): void {
  if (typeof window === 'undefined') return;
  const normalized: UserCloudinaryConfig = {
    enabled: Boolean(config.enabled),
    cloudName: config.cloudName.trim(),
    uploadPreset: config.uploadPreset.trim(),
    folder: config.folder.trim() || 'multi_wallet_receipts',
  };
  if (!normalized.cloudName && !normalized.uploadPreset && !normalized.enabled) {
    window.localStorage.removeItem(USER_CLOUDINARY_STORAGE);
    return;
  }
  window.localStorage.setItem(USER_CLOUDINARY_STORAGE, JSON.stringify(normalized));
}

export async function testUserCloudinaryConnection(
  cloudName: string,
  uploadPreset: string,
  folder = 'multi_wallet_receipts'
): Promise<{ success: boolean; message: string }> {
  const cleanCloud = cloudName.trim();
  const cleanPreset = uploadPreset.trim();
  if (!cleanCloud || !cleanPreset) {
    return { success: false, message: 'Vui lòng nhập đầy đủ Cloud Name và Upload Preset.' };
  }

  try {
    const formData = new FormData();
    // 1x1 transparent PNG
    formData.append(
      'file',
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
    );
    formData.append('upload_preset', cleanPreset);
    if (folder.trim()) {
      formData.append('folder', folder.trim());
    }

    const res = await fetch(
      `https://api.cloudinary.com/v1_1/${encodeURIComponent(cleanCloud)}/image/upload`,
      { method: 'POST', body: formData }
    );
    const data = (await res.json().catch(() => ({}))) as {
      secure_url?: string;
      error?: { message?: string };
    };

    if (res.ok && data.secure_url) {
      return {
        success: true,
        message: 'Kết nối Cloudinary thành công! Upload Preset hoạt động tốt.',
      };
    }

    return {
      success: false,
      message: data.error?.message || `Kết nối thất bại (mã ${res.status}). Kiểm tra lại Cloud Name và Unsigned Preset.`,
    };
  } catch (err) {
    return {
      success: false,
      message: err instanceof Error ? err.message : 'Không thể kết nối tới Cloudinary.',
    };
  }
}

export async function uploadImageToCloudinary(file: File): Promise<string> {
  const userCfg = getUserCloudinaryConfig();
  if (userCfg.enabled && userCfg.cloudName && userCfg.uploadPreset) {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('upload_preset', userCfg.uploadPreset);
    if (userCfg.folder) {
      formData.append('folder', userCfg.folder);
    }

    const uploadRes = await fetch(
      `https://api.cloudinary.com/v1_1/${encodeURIComponent(userCfg.cloudName)}/image/upload`,
      { method: 'POST', body: formData }
    );
    const uploadData = (await uploadRes.json().catch(() => ({}))) as {
      secure_url?: string;
      error?: { message?: string };
    };
    if (!uploadRes.ok || !uploadData.secure_url) {
      throw new Error(uploadData.error?.message || 'Tải ảnh lên Cloudinary cá nhân thất bại.');
    }
    return uploadData.secure_url;
  }

  const signRes = await fetch('/api/upload/sign', { method: 'POST' });
  const signData = (await signRes.json().catch(() => ({}))) as {
    error?: string;
    cloudName?: string;
    apiKey?: string;
    timestamp?: number;
    signature?: string;
    folder?: string;
  };
  if (!signRes.ok || !signData.cloudName || !signData.apiKey || !signData.signature) {
    throw new Error(
      signData.error ||
        'Chưa cấu hình Cloudinary. Hãy cấu hình Cloudinary cá nhân trong Cài đặt.'
    );
  }

  const formData = new FormData();
  formData.append('file', file);
  formData.append('api_key', signData.apiKey);
  formData.append('timestamp', String(signData.timestamp));
  formData.append('signature', signData.signature);
  if (signData.folder) {
    formData.append('folder', signData.folder);
  }

  const uploadRes = await fetch(
    `https://api.cloudinary.com/v1_1/${encodeURIComponent(signData.cloudName)}/image/upload`,
    { method: 'POST', body: formData }
  );
  const uploadData = (await uploadRes.json().catch(() => ({}))) as {
    secure_url?: string;
    error?: { message?: string };
  };
  if (!uploadRes.ok || !uploadData.secure_url) {
    throw new Error(uploadData.error?.message || 'Tải ảnh lên thất bại.');
  }
  return uploadData.secure_url;
}
