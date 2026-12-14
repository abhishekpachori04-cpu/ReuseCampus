import React, { useState, useEffect } from 'react';
import {
  getMeApi,
  loginUserApi,
  registerUserApi,
  updateProfileApi,
} from '../services/api';
import { AuthContext } from './authContextInstance';

const getValidToken = () => {
  try {
    const raw = localStorage.getItem('reusecampus_token');
    if (!raw || raw === 'null' || raw === 'undefined' || raw.trim() === '') {
      return null;
    }
    return raw.trim();
  } catch {
    return null;
  }
};

const getCachedUser = () => {
  try {
    const raw = localStorage.getItem('reusecampus_user');
    if (!raw || raw === 'null' || raw === 'undefined') {
      if (raw) {
        localStorage.removeItem('reusecampus_user');
      }
      return null;
    }
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      localStorage.removeItem('reusecampus_user');
      return null;
    }
    return parsed;
  } catch {
    try {
      localStorage.removeItem('reusecampus_user');
    } catch {
      // ignore storage errors
    }
    return null;
  }
};

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(() => (getValidToken() ? getCachedUser() : null));
  const [loading, setLoading] = useState(() => Boolean(getValidToken() && !getCachedUser()));

  // Verify initial user session on mount with resilient cold-start handling
  useEffect(() => {
    let isCancelled = false;

    const checkAuthStatus = async () => {
      const token = getValidToken();
      if (!token) {
        if (!isCancelled) {
          setUser(null);
          setLoading(false);
        }
        return;
      }

      // Preserve cached user immediately so UI remains logged in without flicker during background verification
      const cached = getCachedUser();
      if (cached && !isCancelled) {
        setUser((prev) => prev || cached);
        setLoading(false);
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

        const status = error?.response?.status;
        const isNetworkError = !error?.response;
        const isTimeout =
          error?.code === 'ECONNABORTED' ||
          error?.message?.toLowerCase().includes('timeout');
        const isServerWakeup = [502, 503, 504].includes(status);

        // ONLY clear token and session on explicit 401 Unauthorized for the active token
        if (status === 401) {
          const currentToken = getValidToken();
          if (!currentToken || currentToken === token) {
            try {
              localStorage.removeItem('reusecampus_token');
              localStorage.removeItem('reusecampus_user');
            } catch {
              // ignore
            }
            setUser(null);
          }
          setLoading(false);
          return;
        }

        // For 502/503/504, timeout, or network error, keep cached user logged in without clearing localStorage
        if (isNetworkError || isTimeout || isServerWakeup) {
          if (cached) {
            setUser((prev) => prev || cached);
          }
        }

        setLoading(false);
      }
    };

    checkAuthStatus();

    const handleAuthExpired = () => {
      try {
        localStorage.removeItem('reusecampus_token');
        localStorage.removeItem('reusecampus_user');
      } catch {
        // ignore
      }
      setUser(null);
      setLoading(false);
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

