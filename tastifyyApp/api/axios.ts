import axios from 'axios';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { API_BASE_URL } from '../constants/config';
import socketService from './socket';

let refreshPromise: Promise<string | null> | null = null;
let cachedDeviceId: string | null = null;

const AUTH_EXEMPT_PATHS = [
  '/auth/login',
  '/auth/register',
  '/auth/google',
  '/auth/otp/send',
  '/auth/otp/verify',
  '/auth/refresh',
  '/auth/logout',
];

function isAuthRequest(url?: string): boolean {
  if (!url) return false;
  return AUTH_EXEMPT_PATHS.some((path) => url.includes(path));
}

export async function getOrCreateMobileDeviceId(): Promise<string> {
  if (cachedDeviceId) return cachedDeviceId;
  try {
    const existing = await AsyncStorage.getItem('tastifyy_device_id');
    if (existing) {
      cachedDeviceId = existing;
      return existing;
    }
    const generated = `mob-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    await AsyncStorage.setItem('tastifyy_device_id', generated);
    cachedDeviceId = generated;
    return generated;
  } catch {
    return 'mobile-default';
  }
}

async function performSingleFlightRefresh(): Promise<string | null> {
  if (refreshPromise) return refreshPromise;

  refreshPromise = (async () => {
    const refreshToken = await AsyncStorage.getItem('refresh_token');
    if (!refreshToken) return null;

    const deviceId = await getOrCreateMobileDeviceId();
    const res = await axios.post(
      `${API_BASE_URL}/auth/refresh`,
      { refresh_token: refreshToken, device_id: deviceId },
      { timeout: 15000, headers: { 'X-Device-Id': deviceId } }
    );

    const newToken = res.data?.session?.access_token;
    const newRefreshToken = res.data?.session?.refresh_token;
    if (!newToken) return null;

    await AsyncStorage.setItem('token', newToken);
    if (newRefreshToken) {
      await AsyncStorage.setItem('refresh_token', newRefreshToken);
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
  baseURL: API_BASE_URL,
  timeout: 45000, // 45s allows Render free-tier cold starts to complete
});

api.interceptors.request.use(async (config) => {
  try {
    const [token, deviceId] = await Promise.all([
      AsyncStorage.getItem('token'),
      getOrCreateMobileDeviceId(),
    ]);
    if (config.headers) {
      if (token) {
        config.headers.Authorization = `Bearer ${token}`;
      }
      config.headers['X-Device-Id'] = deviceId;
    }
    if (typeof FormData !== 'undefined' && config.data instanceof FormData) {
      // Remove hardcoded Content-Type so React Native XHR attaches exact multipart boundary
      if (config.headers && typeof (config.headers as any).delete === 'function') {
        (config.headers as any).delete('Content-Type');
      } else if (config.headers) {
        delete (config.headers as any)['Content-Type'];
      }
      config.transformRequest = (data) => data;
    }
  } catch (e) {
    console.error('Error reading token', e);
  }
  return config;
});

// Auto-retry idempotent GET requests on cold start timeout or 502/503/504
const MAX_RETRIES = 2;

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const config = error.config as (typeof error.config & {
      __retryCount?: number;
      __isRetryAfterRefresh?: boolean;
    }) | undefined;
    if (!config) {
      return Promise.reject(error);
    }

    const isGet = (config.method || 'get').toLowerCase() === 'get';
    const isTimeout =
      error.code === 'ECONNABORTED' ||
      error.message?.toLowerCase().includes('timeout');
    const isServerError =
      Boolean(error.response && [502, 503, 504].includes(error.response.status));

    config.__retryCount = config.__retryCount || 0;

    if (isGet && (isTimeout || isServerError) && config.__retryCount < MAX_RETRIES) {
      config.__retryCount += 1;
      const delayMs = config.__retryCount * 2000;
      await new Promise((resolve) => setTimeout(resolve, delayMs));
      return api(config);
    }

    if (error.response?.status === 429) {
      if (!error.response.data || typeof error.response.data === 'string') {
        error.response.data = {
          success: false,
          error: {
            code: 'RATE_LIMIT_EXCEEDED',
            message: 'Server rate limit exceeded. Please wait a moment before trying again.',
          },
        };
      }
    }

    if (error.response?.status === 401 && !isAuthRequest(config.url)) {
      if (!config.__isRetryAfterRefresh) {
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

      // Clear invalid/expired tokens and disconnect rejected socket session
      AsyncStorage.multiRemove(['token', 'refresh_token']).catch(() => {});
      socketService.disconnect();
    }

    return Promise.reject(error);
  }
);

/**
 * Upload React Native FormData (`{ uri, name, type }`) directly over XMLHttpRequest.
 * Bypasses Expo winter/fetch (`Unsupported FormDataPart implementation`) and Axios header quirks.
 */
export async function uploadMultipartWithXhr(
  path: string,
  method: 'POST' | 'PUT',
  formData: FormData
): Promise<any> {
  const token = await AsyncStorage.getItem('token').catch(() => null);
  const url = path.startsWith('http')
    ? path
    : `${API_BASE_URL}${path.startsWith('/') ? '' : '/'}${path}`;

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(method, url);
    xhr.timeout = 45000;
    xhr.setRequestHeader('Accept', 'application/json');
    if (token) {
      xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    }
    xhr.onload = () => {
      let parsed: any = {};
      try {
        parsed = xhr.responseText ? JSON.parse(xhr.responseText) : {};
      } catch {
        parsed = { message: xhr.responseText };
      }
      if (xhr.status >= 200 && xhr.status < 300 && parsed?.success !== false) {
        resolve(parsed);
      } else {
        reject(
          new Error(
            parsed?.error?.message ||
              (typeof parsed?.error === 'string' ? parsed.error : null) ||
              parsed?.message ||
              `Upload failed (HTTP ${xhr.status})`
          )
        );
      }
    };
    xhr.onerror = () =>
      reject(new Error('Network error while uploading image. Please check connection.'));
    xhr.ontimeout = () =>
      reject(new Error('Upload timed out while connecting to server. Please try again.'));
    xhr.send(formData);
  });
}

export default api;
