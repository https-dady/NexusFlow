import { configureStore } from '@reduxjs/toolkit';
import authReducer from './authSlice.js';
import uiReducer from './uiSlice.js';
import { nexusApi } from './api/nexusApi.js';

export const store = configureStore({
  reducer: {
    auth: authReducer,
    ui: uiReducer,
    [nexusApi.reducerPath]: nexusApi.reducer,
  },
  middleware: (getDefaultMiddleware) =>
    getDefaultMiddleware({ serializableCheck: { ignoredActions: [] } }).concat(nexusApi.middleware),
  devTools: import.meta.env.DEV,
});
