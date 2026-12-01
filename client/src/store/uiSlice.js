import { createSlice, nanoid } from '@reduxjs/toolkit';

const initialState = {
  sidebarOpen: false,
  notificationsOpen: false,
  toasts: [],
};

const uiSlice = createSlice({
  name: 'ui',
  initialState,
  reducers: {
    toggleSidebar(state, action) {
      state.sidebarOpen = action.payload ?? !state.sidebarOpen;
    },
    closeSidebar(state) {
      state.sidebarOpen = false;
    },
    toggleNotifications(state, action) {
      state.notificationsOpen = action.payload ?? !state.notificationsOpen;
    },
    pushToast: {
      reducer(state, action) {
        state.toasts.push(action.payload);
        if (state.toasts.length > 4) state.toasts.shift();
      },
      prepare({ title, message = '', tone = 'success', duration = 4200 }) {
        return { payload: { id: nanoid(), title, message, tone, duration } };
      },
    },
    dismissToast(state, action) {
      state.toasts = state.toasts.filter((toast) => toast.id !== action.payload);
    },
  },
});

export const { toggleSidebar, closeSidebar, toggleNotifications, pushToast, dismissToast } =
  uiSlice.actions;
export default uiSlice.reducer;
