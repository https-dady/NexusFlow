import { describe, expect, it } from 'vitest';
import {
  clamp,
  csvEscape,
  parsePagination,
  toBoolean,
  toCsv,
  roundTo,
  escapeRegex,
} from '../../src/utils/helpers.js';

describe('utility helpers', () => {
  it('escapes CSV values and neutralises spreadsheet formulas', () => {
    expect(csvEscape('plain')).toBe('plain');
    expect(csvEscape('a,b')).toBe('"a,b"');
    expect(csvEscape('say "hi"')).toBe('"say ""hi"""');
    expect(csvEscape('=SUM(A1:A2)')).toBe("'=SUM(A1:A2)");
    expect(csvEscape(null)).toBe('');
  });

  it('builds a CSV document with headers', () => {
    const csv = toCsv(
      [
        { key: 'name', label: 'Name' },
        { key: 'value', accessor: (row) => row.raw * 2 },
      ],
      [{ name: 'temperature', raw: 21 }]
    );
    expect(csv).toBe('Name,value\ntemperature,42\n');
  });

  it('clamps and rounds numbers safely', () => {
    expect(clamp(120, 0, 100)).toBe(100);
    expect(clamp(-4, 0, 100)).toBe(0);
    expect(roundTo(1.23456, 3)).toBe(1.235);
  });

  it('parses pagination with safe sorting', () => {
    const parsed = parsePagination(
      { page: '3', limit: '999', sort: '-name' },
      { limit: 20, maxLimit: 100, allowedSort: ['name', 'createdAt'] }
    );
    expect(parsed.page).toBe(3);
    expect(parsed.limit).toBe(100);
    expect(parsed.sort).toEqual({ name: -1 });
  });

  it('falls back to createdAt when sort field is not allowed', () => {
    const parsed = parsePagination({ sort: 'passwordHash' }, { allowedSort: ['createdAt'] });
    expect(parsed.sort).toEqual({ createdAt: 1 });
  });

  it('coerces booleans and escapes regex input', () => {
    expect(toBoolean('true')).toBe(true);
    expect(toBoolean('0')).toBe(false);
    expect(toBoolean('maybe')).toBeUndefined();
    expect(escapeRegex('a.b*c')).toBe('a\\.b\\*c');
  });
});
