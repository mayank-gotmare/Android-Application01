import axios, { type AxiosRequestConfig } from 'axios';

const apiBaseUrl =
  import.meta.env.VITE_API_URL || 'https://tastifyy-test-backend.onrender.com/api';

type UnauthorizedHandler = () => void;
let onUnauthorized: UnauthorizedHandler | null = null;

export function setUnauthorizedHandler(handler: UnauthorizedHandler | null) {
  onUnauthorized = handler;
}

const AUTH_EXEMPT_PATHS = [
  '/auth/login',
  '/auth/register',
  '/auth/google',
  '/auth/send-otp',
  '/auth/verify-otp',
  '/auth/logout',
];

function isAuthRequest(url?: string): boolean {
  if (!url) return false;
  return AUTH_EXEMPT_PATHS.some((path) => url.includes(path));
}

const api = axios.create({
  baseURL: apiBaseUrl,
  timeout: 45000, // 45s allows Render free-tier cold starts to complete
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('token');
  if (token && config.headers) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// Auto-retry idempotent GET requests on cold start timeout or 502/503/504,
// and clear expired session tokens on 401 responses for authenticated calls.
const MAX_RETRIES = 2;

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    if (!axios.isAxiosError(error) || !error.config) {
      return Promise.reject(error);
    }

    const config = error.config as AxiosRequestConfig & { __retryCount?: number };
    const status = error.response?.status;

    if (status === 401 && !isAuthRequest(config.url)) {
      const hadToken = Boolean(localStorage.getItem('token'));
      if (hadToken) {
        localStorage.removeItem('token');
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

