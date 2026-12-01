import { describe, expect, it } from 'vitest';
import { can, canAny, PERMISSIONS } from '../lib/permissions.js';

const operator = {
  role: 'operator',
  permissions: [PERMISSIONS.DASHBOARD_VIEW, PERMISSIONS.DEVICES_READ, PERMISSIONS.ALERTS_ACT],
};

describe('permission helpers', () => {
  it('grants only permissions present on the user', () => {
    expect(can(operator, PERMISSIONS.DEVICES_READ)).toBe(true);
    expect(can(operator, PERMISSIONS.SETTINGS_WRITE)).toBe(false);
  });

  it('handles missing users and permissions', () => {
    expect(can(null, PERMISSIONS.DEVICES_READ)).toBe(false);
    expect(can({}, PERMISSIONS.DEVICES_READ)).toBe(false);
  });

  it('supports any-of checks', () => {
    expect(canAny(operator, [PERMISSIONS.SETTINGS_WRITE, PERMISSIONS.ALERTS_ACT])).toBe(true);
    expect(canAny(operator, [PERMISSIONS.SETTINGS_WRITE, PERMISSIONS.USERS_WRITE])).toBe(false);
    expect(canAny(operator)).toBe(false);
  });
});
