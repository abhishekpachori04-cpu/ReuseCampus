import React, { useState, useEffect } from 'react';
import {
  getMeApi,
  loginUserApi,
  registerUserApi,
  updateProfileApi,
} from '../services/api';
import { AuthContext } from './authContextInstance';

const getCachedUser = () => {
  try {
    const raw = localStorage.getItem('reusecampus_user');
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
};

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(getCachedUser);
  const [loading, setLoading] = useState(true);

  // Verify initial user session on mount with resilient cold-start handling
  useEffect(() => {
    let isCancelled = false;

    const checkAuthStatus = async (retryCount = 0) => {
      const token = localStorage.getItem('reusecampus_token');
      if (!token) {
        if (!isCancelled) {
          setUser(null);
          setLoading(false);
        }
        return;
      }

      // Preserve cached user immediately so UI remains logged in during network latency or cold start
      const cached = getCachedUser();
      if (cached && !isCancelled) {
        setUser((prev) => prev || cached);
      }

      try {
        const res = await getMeApi();
        if (isCancelled) return;

        if (res.data?.success && res.data?.data) {
          setUser(res.data.data);
          try {
            localStorage.setItem('reusecampus_user', JSON.stringify(res.data.data));
          } catch {
            // ignore localStorage quota errors
          }
        }
        setLoading(false);
      } catch (error) {
        if (isCancelled) return;

        const status = error.response?.status;
        const isNetworkError = !error.response;
        const isTimeout = error.code === 'ECONNABORTED' || error.message?.includes('timeout');
        const isServerWakeup = [502, 503, 504].includes(status);

        // ONLY clear token and session on explicit 401 Unauthorized (expired/invalid token)
        if (status === 401) {
          localStorage.removeItem('reusecampus_token');
          localStorage.removeItem('reusecampus_user');
          setUser(null);
          setLoading(false);
          return;
        }

        // For network errors, timeouts, or server cold-start (502, 503, 504), KEEP session intact
        if (isNetworkError || isTimeout || isServerWakeup) {
          if (cached) {
            setUser((prev) => prev || cached);
          }

          // Retry once after a short delay (2.5s) to let server finish waking up
          if (retryCount < 1) {
            setTimeout(() => {
              if (!isCancelled) {
                checkAuthStatus(retryCount + 1);
              }
            }, 2500);
            return;
          }
        }

        // Preserve cached user and end loading state
        setLoading(false);
      }
    };

    checkAuthStatus();

    const handleAuthExpired = () => {
      localStorage.removeItem('reusecampus_token');
      localStorage.removeItem('reusecampus_user');
      setUser(null);
    };

    window.addEventListener('reusecampus-auth-expired', handleAuthExpired);
    return () => {
      isCancelled = true;
      window.removeEventListener('reusecampus-auth-expired', handleAuthExpired);
    };
  }, []);

  // Login handler accepting user data and JWT token
  const login = (userData, token) => {
    if (token) {
      localStorage.setItem('reusecampus_token', token);
    }
    if (userData) {
      try {
        localStorage.setItem('reusecampus_user', JSON.stringify(userData));
      } catch {
        // ignore
      }
    }
    setUser(userData);
  };

  // Helper to authenticate with credentials and unpack { success: true, data: { ... } }
  const loginUser = async (email, password) => {
    const res = await loginUserApi({ email, password });
    if (res.data?.success && res.data?.data) {
      const { token } = res.data.data;
      if (token) {
        localStorage.setItem('reusecampus_token', token);
      }
      try {
        localStorage.setItem('reusecampus_user', JSON.stringify(res.data.data));
      } catch {
        // ignore
      }
      setUser(res.data.data);
      return res.data.data;
    }
    throw new Error(res.data?.message || 'Failed to authenticate');
  };

  // Helper to register a new user and unpack { success: true, data: { ... } }
  const registerUser = async (userData) => {
    const res = await registerUserApi(userData);
    if (res.data?.success && res.data?.data) {
      const { token } = res.data.data;
      if (token) {
        localStorage.setItem('reusecampus_token', token);
      }
      try {
        localStorage.setItem('reusecampus_user', JSON.stringify(res.data.data));
      } catch {
        // ignore
      }
      setUser(res.data.data);
      return res.data.data;
    }
    throw new Error(res.data?.message || 'Failed to register account');
  };

  // Logout handler
  const logout = () => {
    localStorage.removeItem('reusecampus_token');
    localStorage.removeItem('reusecampus_user');
    setUser(null);
  };

  // Update user profile helper (PUT /api/users/me)
  const updateProfile = async (profileData) => {
    const res = await updateProfileApi(profileData);
    if (res.data?.success && res.data?.data) {
      setUser((prev) => {
        const updated = { ...prev, ...res.data.data };
        try {
          localStorage.setItem('reusecampus_user', JSON.stringify(updated));
        } catch {
          // ignore
        }
        return updated;
      });
      return res.data.data;
    }
    throw new Error(res.data?.message || 'Failed to update profile');
  };

  // Update saved items helper to synchronize wishlist item IDs with User state
  const updateSavedItems = (savedItemIds) => {
    const cleanedIds = Array.isArray(savedItemIds)
      ? savedItemIds
          .map((item) => (typeof item === 'object' && item !== null ? String(item._id || item.id || '') : String(item)))
          .filter(Boolean)
      : [];
    setUser((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        savedItems: cleanedIds,
      };
    });
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        setUser,
        login,
        loginUser,
        registerUser,
        logout,
        updateProfile,
        updateSavedItems,
        loading,
        isAuthenticated: !!user,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export default AuthProvider;

