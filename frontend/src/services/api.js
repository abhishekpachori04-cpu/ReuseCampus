import axios from 'axios';

const API = axios.create({
  baseURL: import.meta.env.VITE_API_URL || 'http://localhost:5000/api',
  headers: {
    'Content-Type': 'application/json',
  },
  timeout: 65000,
});

API.interceptors.request.use(
  (config) => {
    const rawToken = localStorage.getItem('reusecampus_token');
    const token =
      rawToken && rawToken !== 'null' && rawToken !== 'undefined' && rawToken.trim() !== ''
        ? rawToken.trim()
        : null;

    // Public listings endpoints should NEVER send Authorization header
    const isPublicListingsGet =
      config.method?.toLowerCase() === 'get' &&
      !config.url?.includes('/my') &&
      !config.url?.includes('/user') &&
      !config.url?.includes('/saved') &&
      !config.url?.includes('/wishlist') &&
      (config.url === '/listings' ||
        config.url === '/listings/' ||
        config.url?.startsWith('/listings?') ||
        config.url?.startsWith('/listings/?') ||
        config.url?.startsWith('/listings/'));

    if (token && !isPublicListingsGet && !config.skipAuth) {
      config.headers.Authorization = `Bearer ${token}`;
    } else {
      delete config.headers.Authorization;
    }

    // Allow browser/axios to set proper multipart/form-data boundary for FormData
    if (config.data instanceof FormData) {
      delete config.headers['Content-Type'];
    }
    return config;
  },
  (error) => Promise.reject(error)
);

// Response interceptor to handle transient cold-start retries and guarded 401 session cleanup
API.interceptors.response.use(
  (response) => response,
  async (error) => {
    const status = error.response?.status;
    const config = error.config;
    const url = config?.url || '';

    const isTimeout =
      error.code === 'ECONNABORTED' ||
      error.message?.toLowerCase().includes('timeout');
    const isCanceled = axios.isCancel?.(error) || error.code === 'ERR_CANCELED';
    const isNetworkError = !error.response && !isTimeout && !isCanceled;
    const isServerWakeup = [502, 503, 504].includes(status);
    const isIdempotentGet = config?.method?.toLowerCase() === 'get';
    const retryCount = config?._retryCount || 0;

    // Retry ONLY idempotent GET requests on 502/503/504 or transient network errors (not after 65s timeout)
    if (
      config &&
      isIdempotentGet &&
      (isServerWakeup || isNetworkError) &&
      !isTimeout &&
      retryCount < 2
    ) {
      config._retryCount = retryCount + 1;
      const delay = config._retryCount === 1 ? 1500 : 3000;
      await new Promise((resolve) => setTimeout(resolve, delay));
      return API(config);
    }

    // Ignore 401s on public auth endpoints and public listings
    const isAuthExempt =
      url.includes('/auth/login') ||
      url.includes('/auth/register') ||
      url.includes('/auth/forgot-password') ||
      url.includes('/auth/reset-password') ||
      url.includes('/auth/verify-otp') ||
      (url.includes('/listings') &&
        !url.includes('/listings/my') &&
        !url.includes('/listings/user') &&
        !url.includes('/listings/saved') &&
        !url.includes('/listings/wishlist'));

    // ONLY clear tokens and dispatch auth expiration on explicit 401 matching the active stored token
    if (status === 401 && !isAuthExempt) {
      const rawAuthHeader =
        typeof config?.headers?.get === 'function'
          ? config.headers.get('Authorization') || config.headers.get('authorization')
          : config?.headers?.Authorization || config?.headers?.authorization;
      const requestToken =
        typeof rawAuthHeader === 'string' && rawAuthHeader.startsWith('Bearer ')
          ? rawAuthHeader.slice(7).trim()
          : null;

      const rawCurrentToken = localStorage.getItem('reusecampus_token');
      const currentToken =
        rawCurrentToken &&
        rawCurrentToken !== 'null' &&
        rawCurrentToken !== 'undefined' &&
        rawCurrentToken.trim() !== ''
          ? rawCurrentToken.trim()
          : null;

      if (requestToken && currentToken && requestToken === currentToken) {
        localStorage.removeItem('reusecampus_token');
        localStorage.removeItem('reusecampus_user');
        window.dispatchEvent(new Event('reusecampus-auth-expired'));
      }
    }

    return Promise.reject(error);
  }
);

/* ==========================================================================
   AUTHENTICATION & USER APIS
   ========================================================================== */

/**
 * Authenticate existing user with email and password
 * @param {Object|string} dataOrEmail - Credentials object { email, password } or email string
 * @param {string} [maybePassword] - Password string if first argument is email
 */
export const loginUser = async (dataOrEmail, maybePassword) => {
  const payload =
    typeof dataOrEmail === 'string'
      ? { email: dataOrEmail, password: maybePassword }
      : dataOrEmail;
  return API.post('/auth/login', payload);
};
export const loginUserApi = loginUser;

/**
 * Register a new RJIT campus user
 * @param {Object} userData - Registration payload
 */
export const registerUser = async (userData) => {
  return API.post('/auth/register', userData);
};
export const registerUserApi = registerUser;

/**
 * Retrieve currently authenticated user profile
 */
export const getMe = async () => {
  return API.get('/auth/me');
};
export const getMeApi = getMe;

/**
 * Request 6-digit OTP for password recovery
 * @param {string|Object} identifierOrPayload - Registered email or phone number
 */
export const forgotPassword = async (identifierOrPayload) => {
  const raw =
    typeof identifierOrPayload === 'string'
      ? identifierOrPayload
      : identifierOrPayload?.email ?? identifierOrPayload?.identifier ?? '';
  const trimmed = String(raw).trim();
  const normalized = trimmed.includes('@') ? trimmed.toLowerCase() : trimmed;
  const payload = normalized.includes('@')
    ? { identifier: normalized, email: normalized }
    : { identifier: normalized };
  return API.post('/auth/forgot-password', payload);
};
export const forgotPasswordApi = forgotPassword;

/**
 * Verify 6-digit recovery OTP and retrieve short-lived reset token
 * @param {string} identifier - Registered email or phone
 * @param {string} otp - 6-digit OTP code
 */
export const verifyOtp = async (identifier, otp) => {
  const trimmed = String(identifier ?? '').trim();
  const normalized = trimmed.includes('@') ? trimmed.toLowerCase() : trimmed;
  const payload = normalized.includes('@')
    ? { identifier: normalized, email: normalized, otp }
    : { identifier: normalized, otp };
  return API.post('/auth/verify-otp', payload);
};
export const verifyOtpApi = verifyOtp;

/**
 * Reset user password with verified reset token
 * @param {string} resetToken - Verified JWT token with password_reset purpose
 * @param {string} newPassword - New password (min 6 characters)
 */
export const resetPassword = async (resetToken, newPassword) => {
  return API.post('/auth/reset-password', { resetToken, newPassword });
};
export const resetPasswordApi = resetPassword;

/**
 * Update authenticated user's profile details
 * @param {Object} profileData - Profile updates { name, college, phone, avatar }
 */
export const updateProfile = async (profileData) => {
  return API.put('/users/me', profileData);
};
export const updateProfileApi = updateProfile;

/**
 * Retrieve saved listings (wishlist) for authenticated student with dead-reference cleanup
 */
export const getSavedItems = async () => {
  return API.get('/users/saved');
};
export const getSavedItemsApi = getSavedItems;
export const getWishlist = getSavedItems;
export const getWishlistApi = getSavedItems;

/**
 * Toggle saving/unsaving a listing for authenticated user
 * @param {string} id - Listing MongoDB ID
 */
export const toggleSaveItem = async (id) => {
  return API.post(`/users/saved/${id}`);
};
export const toggleSaveItemApi = toggleSaveItem;
export const toggleWishlistApi = toggleSaveItem;

/* ==========================================================================
   LISTINGS APIS
   ========================================================================== */

/**
 * Retrieve listings with search, filter, and pagination options (PUBLIC endpoint, no JWT)
 * @param {Object} [params] - Query parameters
 * @param {Object} [config] - Optional axios request config
 */
export const getListings = async (params, config = {}) => {
  return API.get('/listings', {
    params,
    skipAuth: true,
    ...config,
  });
};
export const getListingsApi = getListings;

/**
 * Retrieve single listing by ID and increment views counter (PUBLIC endpoint, no JWT)
 * @param {string} id - Listing MongoDB ID
 * @param {Object} [config] - Optional axios request config
 */
export const getListingById = async (id, config = {}) => {
  return API.get(`/listings/${id}`, {
    skipAuth: true,
    ...config,
  });
};
export const getListingByIdApi = getListingById;

/**
 * Create a new campus listing (supports JSON or FormData with image file)
 * @param {FormData|Object} listingData
 */
export const createListing = async (listingData) => {
  return API.post('/listings', listingData);
};
export const createListingApi = createListing;

/**
 * Retrieve all listings created by authenticated user
 */
export const getMyListings = async () => {
  return API.get('/listings/my');
};
export const getMyListingsApi = getMyListings;

/**
 * Mark a listing as Sold
 * @param {string} id - Listing MongoDB ID
 */
export const markListingSold = async (id) => {
  return API.patch(`/listings/${id}/sell`);
};
export const markListingSoldApi = markListingSold;
export const markListingAsSold = markListingSold;

/**
 * Update listing status (Available / Sold)
 * @param {string} id - Listing MongoDB ID
 * @param {string} status - New status string
 */
export const updateListingStatus = async (id, status) => {
  return API.patch(`/listings/${id}/status`, { status });
};
export const updateListingStatusApi = updateListingStatus;

/**
 * Update existing listing details
 * @param {string} id - Listing MongoDB ID
 * @param {Object} listingData - Fields to update
 */
export const updateListing = async (id, listingData) => {
  return API.put(`/listings/${id}`, listingData);
};
export const updateListingApi = updateListing;

/**
 * Delete a listing permanently
 * @param {string} id - Listing MongoDB ID
 */
export const deleteListing = async (id) => {
  return API.delete(`/listings/${id}`);
};
export const deleteListingApi = deleteListing;

export { API };
export default API;
