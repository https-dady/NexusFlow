import { describe, expect, it } from 'vitest';
import { evaluateHealth } from '../../src/modules/devices/health.service.js';

const settings = {
  health: {
    offlineAfterSec: 90,
    staleAfterSec: 45,
    batteryWarn: 20,
    batteryCritical: 10,
    rssiWarn: -85,
    rssiCritical: -100,
  },
};

const device = {
  status: 'online',
  lastTelemetryAt: new Date('2026-01-01T12:00:00Z'),
  lastBattery: 90,
  lastSignal: -60,
  lastQuality: {},
  healthOverrides: {},
};

const now = new Date('2026-01-01T12:00:10Z');

describe('device health evaluation', () => {
  it('reports healthy devices as online', () => {
    const result = evaluateHealth(device, settings, now);
    expect(result.state).toBe('online');
    expect(result.score).toBe(100);
  });

  it('marks stale telemetry as warning', () => {
    const result = evaluateHealth(device, settings, new Date('2026-01-01T12:01:00Z'));
    expect(result.state).toBe('warning');
    expect(result.score).toBeLessThan(100);
  });

  it('marks devices offline after the offline threshold', () => {
    const result = evaluateHealth(device, settings, new Date('2026-01-01T12:02:00Z'));
    expect(result.state).toBe('offline');
    expect(result.score).toBe(0);
  });

  it('penalises low battery and weak signal', () => {
    const result = evaluateHealth({ ...device, lastBattery: 8, lastSignal: -105 }, settings, now);
    expect(result.state).toBe('critical');
    expect(result.reasons.join(' ')).toMatch(/Battery is critical/i);
    expect(result.reasons.join(' ')).toMatch(/Signal strength is critical/i);
  });

  it('honours device-level health overrides', () => {
    const result = evaluateHealth(
      { ...device, healthOverrides: { offlineAfterSec: 5 } },
      settings,
      new Date('2026-01-01T12:00:30Z')
    );
    expect(result.state).toBe('offline');
  });

  it('keeps devices under maintenance in maintenance', () => {
    const result = evaluateHealth({ ...device, status: 'maintenance' }, settings, now);
    expect(result.state).toBe('maintenance');
  });
});
