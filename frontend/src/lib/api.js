/**
 * API client. Shapes below are copied from frontend/API_NOTES.md and checked against
 * backend/src/controllers/authController.js and middlewares/errorHandler.js.
 *
 * Success body:  { success: true, message, payload }   (the client returns `payload`)
 * Error body:    { success: false, code, message, errors: [{ field, message }] }   (no payload)
 *
 * Login, Google login and refresh payload:
 *   { access_token, token_type: 'Bearer', expires_in: 900,
 *     user: { id, email, full_name, role, account_status, preferred_language } }
 *   No permissions and no profiles: call GET /users/me after every login and refresh.
 *
 * Paged list payload:  { items, pagination: { page, limit, total, total_pages } }
 * Cursor list payload: { items, next_cursor }   (id of the last item as a string, or null; send it back as `cursor`)
 */
import axios from 'axios';
import { ApiError, NETWORK_ERROR } from '@/lib/errors';
import { endSession } from '@/lib/session';
import { useAuthStore } from '@/stores/authStore';

const BASE_URL = import.meta.env.VITE_API_URL || '/api/v1';
const TIMEOUT_MS = 20_000;
const UPLOAD_TIMEOUT_MS = 120_000;

export const api = axios.create({ baseURL: BASE_URL, withCredentials: true, timeout: TIMEOUT_MS });

api.interceptors.request.use((config) => {
  const token = useAuthStore.getState().accessToken;
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

async function readBody(error) {
  const data = error.response?.data;
  if (data instanceof Blob) {
    try {
      return JSON.parse(await data.text());
    } catch {
      return {};
    }
  }
  return data && typeof data === 'object' ? data : {};
}

async function toApiError(error) {
  if (!error.response) {
    return new ApiError({ status: 0, code: NETWORK_ERROR, message: error.message });
  }
  const body = await readBody(error);
  return new ApiError({
    status: error.response.status,
    code: body.code ?? 'ERROR',
    message: body.message ?? '',
    errors: body.errors,
  });
}

const isAuthUrl = (url = '') => /(^|\/)auth\//.test(url.replace(/^https?:\/\/[^/]+/, '').replace(BASE_URL, ''));

function shouldRefresh(apiError, config) {
  return (
    apiError.status === 401 &&
    apiError.code === 'UNAUTHENTICATED' &&
    config &&
    !config._retried &&
    !isAuthUrl(config.url) &&
    // After the session has ended there is nothing to refresh: no loop.
    useAuthStore.getState().status !== 'anonymous'
  );
}

let refreshPromise = null;

async function requestRefresh() {
  try {
    // A bare axios call: it must not pass through the interceptors above.
    const res = await axios.post(`${BASE_URL}/auth/refresh`, null, {
      withCredentials: true,
      timeout: TIMEOUT_MS,
    });
    const payload = res.data?.payload;
    useAuthStore.getState().setSession({ accessToken: payload.access_token, user: payload.user });
    return payload;
  } catch (error) {
    const apiError = error instanceof ApiError ? error : await toApiError(error);
    if (apiError.status === 401) {
      if (useAuthStore.getState().status === 'loading') {
        // At app start: anonymous, quietly (no redirect).
        useAuthStore.getState().clear();
      } else {
        endSession();
      }
    }
    // Network error or 5xx: the session is kept.
    throw apiError;
  }
}

/** One shared refresh for every caller (requests, socket, app start). Resolves with the refresh payload. */
export function refreshSession() {
  refreshPromise ??= requestRefresh().finally(() => {
    refreshPromise = null;
  });
  return refreshPromise;
}

api.interceptors.response.use(
  (response) => (response.config.responseType === 'blob' ? response.data : response.data?.payload),
  async (error) => {
    if (axios.isCancel(error)) throw error;
    const apiError = await toApiError(error);
    if (!shouldRefresh(apiError, error.config)) throw apiError;

    await refreshSession(); // rejects with the refresh error; the original request is not retried
    error.config._retried = true;
    return api(error.config);
  },
);

/** POST a FormData with upload progress. `onProgress` gets 0..100. */
export function uploadFile(url, formData, { onProgress, signal } = {}) {
  return api.post(url, formData, {
    timeout: UPLOAD_TIMEOUT_MS,
    signal,
    onUploadProgress: (event) => {
      if (onProgress && event.total) onProgress(Math.round((event.loaded * 100) / event.total));
    },
  });
}

/** GET a file. Resolves with a Blob. */
export function downloadBlob(url, params) {
  return api.get(url, { params, responseType: 'blob', timeout: UPLOAD_TIMEOUT_MS });
}
