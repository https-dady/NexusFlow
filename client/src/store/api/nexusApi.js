import { createApi } from '@reduxjs/toolkit/query/react';
import { api } from '../../lib/api.js';

const axiosBaseQuery = async ({ url, method = 'GET', body, params, responseType }) => {
  try {
    const result = await api.request({ url, method, data: body, params, responseType });
    return { data: result.data, meta: { headers: result.headers } };
  } catch (error) {
    return {
      error: {
        status: error.response?.status ?? 0,
        data: error.response?.data ?? { error: { message: error.message } },
        message: error.message,
      },
    };
  }
};

export const nexusApi = createApi({
  reducerPath: 'nexusApi',
  baseQuery: axiosBaseQuery,
  tagTypes: [
    'Device',
    'DeviceOptions',
    'Telemetry',
    'Rule',
    'RuleOptions',
    'Alert',
    'AlertSummary',
    'Notification',
    'Dashboard',
    'Analytics',
    'AnalyticsDevices',
    'Simulation',
    'SimulationSummary',
    'Scenario',
    'User',
    'RoleMatrix',
    'Settings',
    'Reference',
    'Log',
    'Report',
    'System',
  ],
  endpoints: (builder) => ({
    // Devices
    getDevices: builder.query({
      query: (params) => ({ url: '/devices', params }),
      providesTags: (result) =>
        result
          ? [
              ...result.data.map((device) => ({ type: 'Device', id: device.deviceId })),
              { type: 'Device', id: 'LIST' },
            ]
          : [{ type: 'Device', id: 'LIST' }],
    }),
    getDevice: builder.query({
      query: (deviceId) => ({ url: `/devices/${deviceId}` }),
      providesTags: (_result, _error, deviceId) => [{ type: 'Device', id: deviceId }],
    }),
    getDeviceOptions: builder.query({
      query: (search) => ({ url: '/devices/options', params: { search } }),
      providesTags: ['DeviceOptions'],
    }),
    getDeviceTemplates: builder.query({
      query: () => ({ url: '/devices/templates' }),
      providesTags: ['Reference'],
    }),
    createDevice: builder.mutation({
      query: (body) => ({ url: '/devices', method: 'POST', body }),
      invalidatesTags: ['Device', 'DeviceOptions', 'Dashboard', 'Analytics'],
    }),
    updateDevice: builder.mutation({
      query: ({ deviceId, ...body }) => ({ url: `/devices/${deviceId}`, method: 'PATCH', body }),
      invalidatesTags: (_result, _error, { deviceId }) => [
        { type: 'Device', id: deviceId },
        'Device',
        'DeviceOptions',
        'RuleOptions',
      ],
    }),
    archiveDevice: builder.mutation({
      query: ({ deviceId, confirmation }) => ({
        url: `/devices/${deviceId}/archive`,
        method: 'POST',
        body: { confirmation },
      }),
      invalidatesTags: ['Device', 'DeviceOptions', 'Alert', 'AlertSummary', 'Dashboard'],
    }),
    restoreDevice: builder.mutation({
      query: (deviceId) => ({ url: `/devices/${deviceId}/restore`, method: 'POST' }),
      invalidatesTags: ['Device', 'DeviceOptions', 'Dashboard'],
    }),
    getDeviceActivity: builder.query({
      query: ({ deviceId, ...params }) => ({ url: `/devices/${deviceId}/activity`, params }),
      providesTags: (_result, _error, { deviceId }) => [
        { type: 'Device', id: `${deviceId}-activity` },
      ],
    }),
    getDeviceHealth: builder.query({
      query: (deviceId) => ({ url: `/devices/${deviceId}/health` }),
      providesTags: (_result, _error, deviceId) => [{ type: 'Device', id: `${deviceId}-health` }],
    }),

    // Telemetry
    getTelemetry: builder.query({
      query: (params) => ({ url: '/telemetry', params }),
      providesTags: ['Telemetry'],
    }),
    getLatestTelemetry: builder.query({
      query: (deviceIds) => ({ url: '/telemetry/latest', params: { deviceIds } }),
      providesTags: ['Telemetry'],
    }),
    getDeviceTelemetry: builder.query({
      query: ({ deviceId, ...params }) => ({ url: `/telemetry/device/${deviceId}`, params }),
      providesTags: ['Telemetry'],
    }),

    // Rules
    getRules: builder.query({
      query: (params) => ({ url: '/rules', params }),
      providesTags: (result) =>
        result ? [...result.data.map((rule) => ({ type: 'Rule', id: rule.id })), 'Rule'] : ['Rule'],
    }),
    getRule: builder.query({
      query: (id) => ({ url: `/rules/${id}` }),
      providesTags: (_result, _error, id) => [{ type: 'Rule', id }],
    }),
    getRuleOptions: builder.query({
      query: () => ({ url: '/rules/options' }),
      providesTags: ['RuleOptions'],
    }),
    createRule: builder.mutation({
      query: (body) => ({ url: '/rules', method: 'POST', body }),
      invalidatesTags: ['Rule', 'Dashboard', 'Analytics'],
    }),
    updateRule: builder.mutation({
      query: ({ id, ...body }) => ({ url: `/rules/${id}`, method: 'PATCH', body }),
      invalidatesTags: (_result, _error, { id }) => [{ type: 'Rule', id }, 'Rule'],
    }),
    toggleRule: builder.mutation({
      query: ({ id, enabled }) => ({
        url: `/rules/${id}/toggle`,
        method: 'PATCH',
        body: { enabled },
      }),
      invalidatesTags: (_result, _error, { id }) => [{ type: 'Rule', id }, 'Rule', 'Dashboard'],
    }),
    duplicateRule: builder.mutation({
      query: (id) => ({ url: `/rules/${id}/duplicate`, method: 'POST' }),
      invalidatesTags: ['Rule'],
    }),
    archiveRule: builder.mutation({
      query: (id) => ({ url: `/rules/${id}`, method: 'DELETE' }),
      invalidatesTags: ['Rule', 'Dashboard'],
    }),
    testRule: builder.mutation({
      query: (id) => ({ url: `/rules/${id}/test` }),
    }),

    // Alerts
    getAlerts: builder.query({
      query: (params) => ({ url: '/alerts', params }),
      providesTags: (result) =>
        result
          ? [...result.data.map((alert) => ({ type: 'Alert', id: alert.id })), 'Alert']
          : ['Alert'],
    }),
    getAlertSummary: builder.query({
      query: () => ({ url: '/alerts/summary' }),
      providesTags: ['AlertSummary'],
    }),
    getAlert: builder.query({
      query: (id) => ({ url: `/alerts/${id}` }),
      providesTags: (_result, _error, id) => [{ type: 'Alert', id }],
    }),
    acknowledgeAlert: builder.mutation({
      query: (id) => ({ url: `/alerts/${id}/acknowledge`, method: 'POST' }),
      invalidatesTags: ['Alert', 'AlertSummary', 'Dashboard', 'Notification'],
    }),
    resolveAlert: builder.mutation({
      query: ({ id, note }) => ({ url: `/alerts/${id}/resolve`, method: 'POST', body: { note } }),
      invalidatesTags: ['Alert', 'AlertSummary', 'Dashboard', 'Notification', 'Analytics'],
    }),
    bulkAcknowledgeAlerts: builder.mutation({
      query: (alertIds) => ({
        url: '/alerts/bulk-acknowledge',
        method: 'POST',
        body: { alertIds },
      }),
      invalidatesTags: ['Alert', 'AlertSummary', 'Dashboard'],
    }),

    // Notifications
    getNotifications: builder.query({
      query: (params) => ({ url: '/notifications', params }),
      providesTags: (result) =>
        result
          ? [
              ...result.data.map((notification) => ({ type: 'Notification', id: notification.id })),
              'Notification',
            ]
          : ['Notification'],
    }),
    getUnreadCount: builder.query({
      query: () => ({ url: '/notifications/unread-count' }),
      providesTags: ['Notification'],
    }),
    markNotificationRead: builder.mutation({
      query: (id) => ({ url: `/notifications/${id}/read`, method: 'PATCH' }),
      invalidatesTags: ['Notification'],
    }),
    markAllNotificationsRead: builder.mutation({
      query: () => ({ url: '/notifications/read-all', method: 'POST' }),
      invalidatesTags: ['Notification'],
    }),
    clearReadNotifications: builder.mutation({
      query: () => ({ url: '/notifications/read', method: 'DELETE' }),
      invalidatesTags: ['Notification'],
    }),

    // Dashboard
    getDashboard: builder.query({
      query: () => ({ url: '/dashboard/overview' }),
      providesTags: ['Dashboard'],
    }),

    // Analytics
    getAnalytics: builder.query({
      query: (params) => ({ url: '/analytics/overview', params }),
      providesTags: ['Analytics'],
    }),
    getAnalyticsDevices: builder.query({
      query: (params) => ({ url: '/analytics/devices', params }),
      providesTags: ['AnalyticsDevices'],
    }),

    // Simulator
    getScenarios: builder.query({
      query: (params) => ({ url: '/simulator/scenarios', params }),
      providesTags: ['Scenario'],
    }),
    createScenario: builder.mutation({
      query: (body) => ({ url: '/simulator/scenarios', method: 'POST', body }),
      invalidatesTags: ['Scenario'],
    }),
    updateScenario: builder.mutation({
      query: ({ id, ...body }) => ({ url: `/simulator/scenarios/${id}`, method: 'PATCH', body }),
      invalidatesTags: ['Scenario'],
    }),
    duplicateScenario: builder.mutation({
      query: (id) => ({ url: `/simulator/scenarios/${id}/duplicate`, method: 'POST' }),
      invalidatesTags: ['Scenario'],
    }),
    archiveScenario: builder.mutation({
      query: (id) => ({ url: `/simulator/scenarios/${id}`, method: 'DELETE' }),
      invalidatesTags: ['Scenario'],
    }),
    getSimulationRuns: builder.query({
      query: (params) => ({ url: '/simulator/runs', params }),
      providesTags: ['Simulation'],
    }),
    startSimulation: builder.mutation({
      query: (body) => ({ url: '/simulator/runs/start', method: 'POST', body }),
      invalidatesTags: ['Simulation', 'SimulationSummary', 'Telemetry', 'Dashboard'],
    }),
    pauseSimulation: builder.mutation({
      query: (id) => ({ url: `/simulator/runs/${id}/pause`, method: 'POST' }),
      invalidatesTags: ['Simulation', 'SimulationSummary'],
    }),
    resumeSimulation: builder.mutation({
      query: (id) => ({ url: `/simulator/runs/${id}/resume`, method: 'POST' }),
      invalidatesTags: ['Simulation', 'SimulationSummary'],
    }),
    stopSimulation: builder.mutation({
      query: (id) => ({ url: `/simulator/runs/${id}/stop`, method: 'POST' }),
      invalidatesTags: ['Simulation', 'SimulationSummary', 'Telemetry', 'Dashboard'],
    }),
    updateSimulationControls: builder.mutation({
      query: ({ id, ...body }) => ({
        url: `/simulator/runs/${id}/controls`,
        method: 'PATCH',
        body,
      }),
      invalidatesTags: ['Simulation'],
    }),
    runBackfill: builder.mutation({
      query: (body) => ({ url: '/simulator/backfill', method: 'POST', body }),
      invalidatesTags: ['Telemetry', 'Dashboard', 'Analytics', 'Simulation'],
    }),
    getSimulationSummary: builder.query({
      query: () => ({ url: '/simulator/summary' }),
      providesTags: ['SimulationSummary'],
    }),

    // Settings
    getSettings: builder.query({
      query: () => ({ url: '/settings' }),
      providesTags: ['Settings'],
    }),
    updateSettings: builder.mutation({
      query: (body) => ({ url: '/settings', method: 'PATCH', body }),
      invalidatesTags: ['Settings', 'Dashboard'],
    }),
    getSettingsReference: builder.query({
      query: () => ({ url: '/settings/reference' }),
      providesTags: ['Reference'],
    }),

    // Users
    getUsers: builder.query({
      query: (params) => ({ url: '/users', params }),
      providesTags: (result) =>
        result ? [...result.data.map((user) => ({ type: 'User', id: user.id })), 'User'] : ['User'],
    }),
    getRoleMatrix: builder.query({
      query: () => ({ url: '/users/roles/matrix' }),
      providesTags: ['RoleMatrix'],
    }),
    inviteUser: builder.mutation({
      query: (body) => ({ url: '/users/invite', method: 'POST', body }),
      invalidatesTags: ['User', 'RoleMatrix'],
    }),
    updateUser: builder.mutation({
      query: ({ id, ...body }) => ({ url: `/users/${id}`, method: 'PATCH', body }),
      invalidatesTags: ['User', 'RoleMatrix'],
    }),
    resendInvite: builder.mutation({
      query: (id) => ({ url: `/users/${id}/resend-invite`, method: 'POST' }),
      invalidatesTags: ['User'],
    }),
    revokeUserSessions: builder.mutation({
      query: (id) => ({ url: `/users/${id}/revoke-sessions`, method: 'POST' }),
    }),
    forcePasswordReset: builder.mutation({
      query: (id) => ({ url: `/users/${id}/force-password-reset`, method: 'POST' }),
    }),

    // Logs
    getLogSummary: builder.query({
      query: () => ({ url: '/logs/summary' }),
      providesTags: ['Log'],
    }),
    getAuditLogs: builder.query({
      query: (params) => ({ url: '/logs/audit', params }),
      providesTags: ['Log'],
    }),
    getRuleExecutions: builder.query({
      query: (params) => ({ url: '/logs/executions', params }),
      providesTags: ['Log'],
    }),
    getDeviceActivityLog: builder.query({
      query: (params) => ({ url: '/logs/activity', params }),
      providesTags: ['Log'],
    }),

    // Reports
    getReportCatalog: builder.query({
      query: () => ({ url: '/reports/catalog' }),
      providesTags: ['Report'],
    }),
    previewReport: builder.query({
      query: ({ type, ...params }) => ({ url: `/reports/preview/${type}`, params }),
      providesTags: ['Report'],
    }),

    // System
    getSystemHealth: builder.query({
      query: () => ({ url: '/system/health' }),
      providesTags: ['System'],
    }),
    getMqttStatus: builder.query({
      query: () => ({ url: '/system/mqtt' }),
      providesTags: ['System'],
    }),

    // Account
    updateProfile: builder.mutation({
      query: (body) => ({ url: '/auth/me', method: 'PATCH', body }),
      invalidatesTags: ['User'],
    }),
    updatePreferences: builder.mutation({
      query: (body) => ({ url: '/auth/me/preferences', method: 'PATCH', body }),
    }),
    changePassword: builder.mutation({
      query: (body) => ({ url: '/auth/change-password', method: 'POST', body }),
    }),
    getSessions: builder.query({
      query: () => ({ url: '/auth/sessions' }),
      providesTags: ['User'],
    }),
    revokeSession: builder.mutation({
      query: (id) => ({ url: `/auth/sessions/${id}`, method: 'DELETE' }),
      invalidatesTags: ['User'],
    }),
    logoutAllSessions: builder.mutation({
      query: () => ({ url: '/auth/logout-all', method: 'POST' }),
      invalidatesTags: ['User'],
    }),
  }),
});

export const {
  useGetDevicesQuery,
  useGetDeviceQuery,
  useGetDeviceOptionsQuery,
  useGetDeviceTemplatesQuery,
  useCreateDeviceMutation,
  useUpdateDeviceMutation,
  useArchiveDeviceMutation,
  useRestoreDeviceMutation,
  useGetDeviceActivityQuery,
  useGetDeviceHealthQuery,
  useGetTelemetryQuery,
  useGetLatestTelemetryQuery,
  useGetDeviceTelemetryQuery,
  useGetRulesQuery,
  useGetRuleQuery,
  useGetRuleOptionsQuery,
  useCreateRuleMutation,
  useUpdateRuleMutation,
  useToggleRuleMutation,
  useDuplicateRuleMutation,
  useArchiveRuleMutation,
  useTestRuleMutation,
  useGetAlertsQuery,
  useGetAlertSummaryQuery,
  useGetAlertQuery,
  useAcknowledgeAlertMutation,
  useResolveAlertMutation,
  useBulkAcknowledgeAlertsMutation,
  useGetNotificationsQuery,
  useGetUnreadCountQuery,
  useMarkNotificationReadMutation,
  useMarkAllNotificationsReadMutation,
  useClearReadNotificationsMutation,
  useGetDashboardQuery,
  useGetAnalyticsQuery,
  useGetAnalyticsDevicesQuery,
  useGetScenariosQuery,
  useCreateScenarioMutation,
  useUpdateScenarioMutation,
  useDuplicateScenarioMutation,
  useArchiveScenarioMutation,
  useGetSimulationRunsQuery,
  useStartSimulationMutation,
  usePauseSimulationMutation,
  useResumeSimulationMutation,
  useStopSimulationMutation,
  useUpdateSimulationControlsMutation,
  useRunBackfillMutation,
  useGetSimulationSummaryQuery,
  useGetSettingsQuery,
  useUpdateSettingsMutation,
  useGetSettingsReferenceQuery,
  useGetUsersQuery,
  useGetRoleMatrixQuery,
  useInviteUserMutation,
  useUpdateUserMutation,
  useResendInviteMutation,
  useRevokeUserSessionsMutation,
  useForcePasswordResetMutation,
  useGetLogSummaryQuery,
  useGetAuditLogsQuery,
  useGetRuleExecutionsQuery,
  useGetDeviceActivityLogQuery,
  useGetReportCatalogQuery,
  usePreviewReportQuery,
  useGetSystemHealthQuery,
  useGetMqttStatusQuery,
  useUpdateProfileMutation,
  useUpdatePreferencesMutation,
  useChangePasswordMutation,
  useGetSessionsQuery,
  useRevokeSessionMutation,
  useLogoutAllSessionsMutation,
} = nexusApi;
