import { describe, it, expect, jest } from '@jest/globals';

jest.mock('expo-speech', () => ({
  speak: jest.fn(),
  stop: jest.fn(),
  isSpeakingAsync: jest.fn(async () => false),
}));
jest.mock('expo-file-system/legacy', () => ({}));
jest.mock('expo-image-manipulator', () => ({}));
jest.mock('expo-sqlite', () => ({}));

import {
  cleanMarkdownForSpeech,
  getInAppMicEnabled,
  getCopilotTtsEnabled,
} from '../aiCopilotService';

describe('cleanMarkdownForSpeech (TTS Vietnamese currency normalization)', () => {
  it('converts đ, Đ, ₫, VNĐ, VND and k suffixes to spoken đồng', () => {
    expect(cleanMarkdownForSpeech('Đã ghi 1.000đ rồi nhé!')).toBe('Đã ghi 1.000 đồng rồi nhé!');
    expect(cleanMarkdownForSpeech('Đã ghi 1.000 đ rồi nhé!')).toBe('Đã ghi 1.000 đồng rồi nhé!');
    expect(cleanMarkdownForSpeech('Chỉ 1 nghìn đ thôi!')).toBe('Chỉ 1 nghìn đồng thôi!');
    expect(cleanMarkdownForSpeech('Tổng cộng 50.000Đ.')).toBe('Tổng cộng 50.000 đồng.');
    expect(cleanMarkdownForSpeech('Hết 250.000 ₫ ví MoMo')).toBe('Hết 250.000 đồng ví MoMo');
    expect(cleanMarkdownForSpeech('Chi 120.000 VNĐ và 30.000 VND')).toBe(
      'Chi 120.000 đồng và 30.000 đồng'
    );
    expect(cleanMarkdownForSpeech('Trà sữa 55k ngon quá!')).toBe('Trà sữa 55 nghìn đồng ngon quá!');
  });

  it('does not corrupt normal Vietnamese words starting with đ or k after numbers', () => {
    expect(cleanMarkdownForSpeech('Được 10 điểm và 2 đơn hàng')).toBe('Được 10 điểm và 2 đơn hàng');
    expect(cleanMarkdownForSpeech('Đi bộ 5km trên 1 đường thẳng')).toBe(
      'Đi bộ 5km trên 1 đường thẳng'
    );
    expect(cleanMarkdownForSpeech('Đã chi 50.000 đồng rồi')).toBe('Đã chi 50.000 đồng rồi');
  });
});

describe('Copilot default settings when unset in SQLite', () => {
  it('defaults in-app mic and TTS to true when getAppSetting returns empty string', async () => {
    const emptyDb = {
      getFirstAsync: async () => null,
    } as any;

    expect(await getInAppMicEnabled(emptyDb)).toBe(true);
    expect(await getCopilotTtsEnabled(emptyDb)).toBe(true);
  });

  it('respects explicit false/0 values stored in SQLite', async () => {
    const disabledDb = {
      getFirstAsync: async () => ({ value: '0' }),
    } as any;

    expect(await getInAppMicEnabled(disabledDb)).toBe(false);
    expect(await getCopilotTtsEnabled(disabledDb)).toBe(false);
  });
});
