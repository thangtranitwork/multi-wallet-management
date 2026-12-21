'use client';

import { useEffect } from 'react';

export const USER_GEMINI_KEY_STORAGE = 'mw_user_gemini_api_key';

export function AiKeyBridge() {
  useEffect(() => {
    const originalFetch = window.fetch.bind(window);

    window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const urlStr =
        typeof input === 'string'
          ? input
          : input instanceof URL
          ? input.toString()
          : input.url;

      const parsedUrl = new URL(urlStr, window.location.origin);
      if (parsedUrl.origin === window.location.origin && parsedUrl.pathname.startsWith('/api/ai/')) {
        const userKey = window.localStorage.getItem(USER_GEMINI_KEY_STORAGE)?.trim();
        if (userKey) {
          const headers = new Headers(init?.headers || {});
          headers.set('x-gemini-api-key', userKey);
          return originalFetch(input, { ...init, headers });
        }
      }

      return originalFetch(input, init);
    };

    return () => {
      window.fetch = originalFetch;
    };
  }, []);

  return null;
}
