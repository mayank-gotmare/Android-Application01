import axios, { type AxiosRequestConfig } from 'axios';

const apiBaseUrl =
  import.meta.env.VITE_API_URL || 'https://tastifyy-test-backend.onrender.com/api';

type UnauthorizedHandler = () => void;
let onUnauthorized: UnauthorizedHandler | null = null;
let refreshPromise: Promise<string | null> | null = null;

export function setUnauthorizedHandler(handler: UnauthorizedHandler | null) {
  onUnauthorized = handler;
}

export function getOrCreateWebDeviceId(): string {
  try {
    const existing = localStorage.getItem('tastifyy_device_id');
    if (existing) return existing;
    const generated =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `web-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem('tastifyy_device_id', generated);
    return generated;
  } catch {
    return 'web-default';
  }
}

const AUTH_EXEMPT_PATHS = [
  '/auth/login',
  '/auth/register',
  '/auth/google',
  '/auth/send-otp',
  '/auth/verify-otp',
  '/auth/otp/send',
  '/auth/otp/verify',
  '/auth/refresh',
  '/auth/logout',
];

function isAuthRequest(url?: string): boolean {
  if (!url) return false;
  return AUTH_EXEMPT_PATHS.some((path) => url.includes(path));
}

export const refreshClient = axios.create({
  timeout: 15000,
});

async function performSingleFlightRefresh(): Promise<string | null> {
  if (refreshPromise) return refreshPromise;

  refreshPromise = (async () => {
    const refreshToken = localStorage.getItem('refresh_token');
    if (!refreshToken) return null;

    const deviceId = getOrCreateWebDeviceId();
    const res = await refreshClient.post(
      `${apiBaseUrl}/auth/refresh`,
      {
        refresh_token: refreshToken,
        device_id: deviceId,
      },
      {
        headers: { 'X-Device-Id': deviceId },
      }
    );

    const newToken = res.data?.session?.access_token;
    const newRefreshToken = res.data?.session?.refresh_token;
    if (!newToken) return null;

    localStorage.setItem('token', newToken);
    if (newRefreshToken) {
      localStorage.setItem('refresh_token', newRefreshToken);
    }
    return newToken;
  })()
    .catch(() => null)
    .finally(() => {
      refreshPromise = null;
    });

  return refreshPromise;
}

const api = axios.create({
  baseURL: apiBaseUrl,
  timeout: 45000, // 45s allows Render free-tier cold starts to complete
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('token');
  if (config.headers) {
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    config.headers['X-Device-Id'] = getOrCreateWebDeviceId();
  }
  return config;
});

// Auto-retry idempotent GET requests on cold start timeout or 502/503/504,
// perform single-flight refresh rotation on 401 when refresh_token is available,
// and clear expired session tokens if refresh is absent or fails.
const MAX_RETRIES = 2;

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    if (!axios.isAxiosError(error) || !error.config) {
      return Promise.reject(error);
    }

    const config = error.config as AxiosRequestConfig & {
      __retryCount?: number;
      __isRetryAfterRefresh?: boolean;
    };
    const status = error.response?.status;

    if (status === 401 && !isAuthRequest(config.url)) {
      if (!config.__isRetryAfterRefresh && localStorage.getItem('refresh_token')) {
        const refreshedToken = await performSingleFlightRefresh();
        if (refreshedToken) {
          config.__isRetryAfterRefresh = true;
          config.headers = {
            ...(config.headers || {}),
            Authorization: `Bearer ${refreshedToken}`,
          };
          return api(config);
        }
      }

      const hadToken = Boolean(localStorage.getItem('token') || localStorage.getItem('refresh_token'));
      if (hadToken) {
        localStorage.removeItem('token');
        localStorage.removeItem('refresh_token');
        onUnauthorized?.();
      }
      return Promise.reject(error);
    }

    const isGet = (config.method || 'get').toLowerCase() === 'get';
    const isTimeout =
      error.code === 'ECONNABORTED' ||
      error.message.toLowerCase().includes('timeout');
    const isServerError = Boolean(status && [502, 503, 504].includes(status));

    config.__retryCount = config.__retryCount || 0;

    if (isGet && (isTimeout || isServerError) && config.__retryCount < MAX_RETRIES) {
      config.__retryCount += 1;
      const delayMs = config.__retryCount * 2000;
      await new Promise((resolve) => setTimeout(resolve, delayMs));
      return api(config);
    }

    return Promise.reject(error);
  }
);

export default api;
