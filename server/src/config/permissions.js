export const PERMISSIONS = Object.freeze({
  DASHBOARD_VIEW: 'dashboard:view',
  DEVICES_READ: 'devices:read',
  DEVICES_WRITE: 'devices:write',
  DEVICES_ARCHIVE: 'devices:archive',
  TELEMETRY_READ: 'telemetry:read',
  SIMULATOR_MANAGE: 'simulator:manage',
  RULES_READ: 'rules:read',
  RULES_WRITE: 'rules:write',
  RULES_ARCHIVE: 'rules:archive',
  ALERTS_READ: 'alerts:read',
  ALERTS_ACT: 'alerts:act',
  NOTIFICATIONS_READ: 'notifications:read',
  ANALYTICS_READ: 'analytics:read',
  REPORTS_EXPORT: 'reports:export',
  REPORTS_AUDIT: 'reports:audit',
  LOGS_READ: 'logs:read',
  LOGS_AUDIT: 'logs:audit',
  USERS_READ: 'users:read',
  USERS_WRITE: 'users:write',
  USERS_ROLES: 'users:roles',
  SETTINGS_READ: 'settings:read',
  SETTINGS_WRITE: 'settings:write',
  DIAGNOSTICS_READ: 'diagnostics:read',
});

export const ALL_PERMISSIONS = Object.freeze(Object.values(PERMISSIONS));

export const ROLES = Object.freeze(['super_admin', 'admin', 'operator', 'viewer']);

export const ROLE_LABELS = Object.freeze({
  super_admin: 'Super Admin',
  admin: 'Administrator',
  operator: 'Operator',
  viewer: 'Viewer',
});

const operatorPermissions = [
  PERMISSIONS.DASHBOARD_VIEW,
  PERMISSIONS.DEVICES_READ,
  PERMISSIONS.DEVICES_WRITE,
  PERMISSIONS.TELEMETRY_READ,
  PERMISSIONS.SIMULATOR_MANAGE,
  PERMISSIONS.RULES_READ,
  PERMISSIONS.RULES_WRITE,
  PERMISSIONS.ALERTS_READ,
  PERMISSIONS.ALERTS_ACT,
  PERMISSIONS.NOTIFICATIONS_READ,
  PERMISSIONS.ANALYTICS_READ,
  PERMISSIONS.REPORTS_EXPORT,
  PERMISSIONS.LOGS_READ,
  PERMISSIONS.SETTINGS_READ,
];

const viewerPermissions = [
  PERMISSIONS.DASHBOARD_VIEW,
  PERMISSIONS.DEVICES_READ,
  PERMISSIONS.TELEMETRY_READ,
  PERMISSIONS.RULES_READ,
  PERMISSIONS.ALERTS_READ,
  PERMISSIONS.NOTIFICATIONS_READ,
  PERMISSIONS.ANALYTICS_READ,
  PERMISSIONS.REPORTS_EXPORT,
  PERMISSIONS.SETTINGS_READ,
];

const adminPermissions = ALL_PERMISSIONS.filter(
  (permission) => permission !== PERMISSIONS.REPORTS_AUDIT
).concat(PERMISSIONS.REPORTS_AUDIT);

export const ROLE_PERMISSIONS = Object.freeze({
  super_admin: ALL_PERMISSIONS,
  admin: adminPermissions,
  operator: operatorPermissions,
  viewer: viewerPermissions,
});

export const permissionsForRole = (role) => ROLE_PERMISSIONS[role] ?? [];

export const hasPermission = (role, permission) => permissionsForRole(role).includes(permission);

export const ROLE_MATRIX = ROLES.map((role) => ({
  role,
  label: ROLE_LABELS[role],
  permissions: permissionsForRole(role),
}));
