import { createAsyncThunk, createSlice } from '@reduxjs/toolkit';
import { api, refreshSession, setAccessToken } from '../lib/api.js';

const clearAuth = () => {
  setAccessToken(null);
};

export const bootstrapAuth = createAsyncThunk('auth/bootstrap', async (_, { rejectWithValue }) => {
  try {
    const data = await refreshSession();
    return data;
  } catch (error) {
    clearAuth();
    return rejectWithValue(error?.response?.data?.error?.message ?? 'No active session');
  }
});

export const loginUser = createAsyncThunk(
  'auth/login',
  async (credentials, { rejectWithValue }) => {
    try {
      const { data } = await api.post('/auth/login', credentials);
      setAccessToken(data.accessToken);
      return data;
    } catch (error) {
      return rejectWithValue(
        error?.response?.data?.error ?? { message: 'Unable to sign in. Please try again.' }
      );
    }
  }
);

export const registerUser = createAsyncThunk(
  'auth/register',
  async (payload, { rejectWithValue }) => {
    try {
      const { data } = await api.post('/auth/register', payload);
      setAccessToken(data.accessToken);
      return data;
    } catch (error) {
      return rejectWithValue(
        error?.response?.data?.error ?? { message: 'Unable to create your account.' }
      );
    }
  }
);

export const acceptInvite = createAsyncThunk(
  'auth/acceptInvite',
  async (payload, { rejectWithValue }) => {
    try {
      const { data } = await api.post('/auth/accept-invite', payload);
      setAccessToken(data.accessToken);
      return data;
    } catch (error) {
      return rejectWithValue(
        error?.response?.data?.error ?? { message: 'This invitation is invalid or expired.' }
      );
    }
  }
);

export const resetPassword = createAsyncThunk(
  'auth/resetPassword',
  async (payload, { rejectWithValue }) => {
    try {
      const { data } = await api.post('/auth/reset-password', payload);
      setAccessToken(data.accessToken);
      return data;
    } catch (error) {
      return rejectWithValue(
        error?.response?.data?.error ?? { message: 'Unable to reset this password.' }
      );
    }
  }
);

export const logoutUser = createAsyncThunk('auth/logout', async () => {
  try {
    await api.post('/auth/logout');
  } finally {
    clearAuth();
  }
  return true;
});

export const fetchCurrentUser = createAsyncThunk(
  'auth/fetchCurrentUser',
  async (_, { rejectWithValue }) => {
    try {
      const { data } = await api.get('/auth/me');
      return data.user;
    } catch (error) {
      return rejectWithValue(
        error?.response?.data?.error ?? { message: 'Unable to load profile.' }
      );
    }
  }
);

const initialState = {
  user: null,
  status: 'idle',
  error: null,
  bootstrapped: false,
};

const authSlice = createSlice({
  name: 'auth',
  initialState,
  reducers: {
    signedOut(state) {
      state.user = null;
      state.status = 'anonymous';
      clearAuth();
    },
    userPatched(state, action) {
      state.user = { ...state.user, ...action.payload };
    },
    clearAuthError(state) {
      state.error = null;
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(bootstrapAuth.pending, (state) => {
        state.status = 'loading';
        state.error = null;
      })
      .addCase(bootstrapAuth.fulfilled, (state, action) => {
        state.user = action.payload.user;
        state.status = 'authenticated';
        state.bootstrapped = true;
      })
      .addCase(bootstrapAuth.rejected, (state) => {
        state.user = null;
        state.status = 'anonymous';
        state.bootstrapped = true;
      })
      .addCase(loginUser.pending, (state) => {
        state.status = 'loading';
        state.error = null;
      })
      .addCase(loginUser.fulfilled, (state, action) => {
        state.user = action.payload.user;
        state.status = 'authenticated';
        state.bootstrapped = true;
        state.error = null;
      })
      .addCase(loginUser.rejected, (state, action) => {
        state.status = 'anonymous';
        state.error = action.payload ?? { message: 'Unable to sign in.' };
      })
      .addCase(registerUser.fulfilled, (state, action) => {
        state.user = action.payload.user;
        state.status = 'authenticated';
        state.bootstrapped = true;
        state.error = null;
      })
      .addCase(registerUser.rejected, (state, action) => {
        state.error = action.payload ?? { message: 'Unable to create your account.' };
      })
      .addCase(acceptInvite.fulfilled, (state, action) => {
        state.user = action.payload.user;
        state.status = 'authenticated';
        state.bootstrapped = true;
        state.error = null;
      })
      .addCase(acceptInvite.rejected, (state, action) => {
        state.error = action.payload ?? { message: 'Unable to accept this invitation.' };
      })
      .addCase(resetPassword.fulfilled, (state, action) => {
        state.user = action.payload.user;
        state.status = 'authenticated';
        state.bootstrapped = true;
        state.error = null;
      })
      .addCase(logoutUser.fulfilled, (state) => {
        state.user = null;
        state.status = 'anonymous';
        state.error = null;
      })
      .addCase(fetchCurrentUser.fulfilled, (state, action) => {
        state.user = action.payload;
      })
      .addCase(fetchCurrentUser.rejected, (state) => {
        state.status = 'anonymous';
        state.user = null;
        clearAuth();
      });
  },
});

export const { signedOut, userPatched, clearAuthError } = authSlice.actions;
export default authSlice.reducer;
