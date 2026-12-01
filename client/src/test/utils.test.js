import { describe, expect, it } from 'vitest';
import {
  errorMessage,
  formatMetric,
  formatNumber,
  initials,
  percent,
  secondsToReadable,
  severityTone,
  statusTone,
  titleCase,
  truncate,
} from '../lib/utils.js';

describe('formatting helpers', () => {
  it('formats metric values with a bounded precision', () => {
    expect(formatMetric(21.456, 1)).toBe('21.5');
    expect(formatMetric(21.44, 2)).toBe('21.44');
    expect(formatMetric(null)).toBe('—');
  });

  it('uses compact notation for very large counts', () => {
    expect(formatNumber(1_250)).toBe('1,250');
    expect(formatNumber(250_000)).toMatch(/250K/i);
    expect(formatNumber('not-a-number')).toBe('—');
  });

  it('turns identifiers into readable labels', () => {
    expect(titleCase('temperature_humidity')).toBe('Temperature Humidity');
    expect(titleCase('super_admin')).toBe('Super Admin');
  });

  it('derives initials safely', () => {
    expect(initials('Priya Raman')).toBe('PR');
    expect(initials('  ')).toBe('NF');
    expect(initials('Madonna')).toBe('M');
  });

  it('computes percentages without dividing by zero', () => {
    expect(percent(25, 100)).toBe(25);
    expect(percent(25, 0)).toBe(0);
  });

  it('truncates long strings', () => {
    expect(truncate('abcdefghij', 5)).toHaveLength(5);
    expect(truncate('abc', 5)).toBe('abc');
  });

  it('renders human readable durations', () => {
    expect(secondsToReadable(30)).toBe('30s');
    expect(secondsToReadable(120)).toBe('2m');
    expect(secondsToReadable(7_200)).toBe('2.0h');
    expect(secondsToReadable(172_800)).toBe('2.0d');
  });
});

describe('status helpers', () => {
  it('maps device and alert statuses to tones', () => {
    expect(statusTone('online')).toBe('success');
    expect(statusTone('critical')).toBe('danger');
    expect(statusTone('open')).toBe('danger');
    expect(statusTone('acknowledged')).toBe('gold');
    expect(statusTone('unknown-value')).toBe('neutral');
    expect(severityTone('warning')).toBe('gold');
    expect(severityTone('critical')).toBe('danger');
  });
});

describe('errorMessage', () => {
  it('prefers the structured API message', () => {
    expect(errorMessage({ data: { error: { message: 'Device not found.' } } })).toBe(
      'Device not found.'
    );
  });

  it('falls back to the supplied copy', () => {
    expect(errorMessage({}, 'Try again.')).toBe('Try again.');
  });
});
