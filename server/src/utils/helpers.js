export const escapeRegex = (value = '') => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export const toBoolean = (value) => {
  if (value === true || value === 'true' || value === '1') return true;
  if (value === false || value === 'false' || value === '0') return false;
  return undefined;
};

export const parsePagination = (query = {}, defaults = {}) => {
  const page = Math.max(1, Number.parseInt(query.page, 10) || 1);
  const requestedLimit = Number.parseInt(query.limit, 10) || defaults.limit || 20;
  const limit = Math.min(defaults.maxLimit || 100, Math.max(1, requestedLimit));
  const sort = query.sort || defaults.sort || '-createdAt';
  const sortDirection = String(sort).startsWith('-') ? -1 : 1;
  const sortField = String(sort).replace(/^-/, '');
  const allowed = defaults.allowedSort || ['createdAt'];
  const safeSort = allowed.includes(sortField) ? sortField : 'createdAt';
  return {
    page,
    limit,
    skip: (page - 1) * limit,
    sort: { [safeSort]: sortDirection },
  };
};

export const paginated = (data, total, { page, limit }) => ({
  data,
  meta: {
    page,
    limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  },
});

export const csvEscape = (value) => {
  if (value === null || value === undefined) return '';
  let string = typeof value === 'object' ? JSON.stringify(value) : String(value);
  if (/^[=+\-@]/.test(string)) string = `'${string}`;
  if (/[",\n\r]/.test(string)) string = `"${string.replaceAll('"', '""')}"`;
  return string;
};

export const toCsv = (headers, rows) => {
  const headerLine = headers
    .map((header) => csvEscape(header.label ?? header.key ?? header))
    .join(',');
  const body = rows
    .map((row) =>
      headers
        .map((header) =>
          csvEscape(header.accessor ? header.accessor(row) : row[header.key ?? header])
        )
        .join(',')
    )
    .join('\n');
  return `${headerLine}\n${body}${body ? '\n' : ''}`;
};

export const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

export const roundTo = (value, precision = 2) => {
  const factor = 10 ** precision;
  return Math.round(value * factor) / factor;
};

export const startOfUtcDay = (date = new Date()) =>
  new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));

export const hoursAgo = (hours, from = new Date()) => new Date(from.getTime() - hours * 3600000);

export const daysAgo = (days, from = new Date()) => new Date(from.getTime() - days * 86400000);

export const parseDateRange = (query = {}, defaultHours = 24) => {
  const to = query.to ? new Date(query.to) : new Date();
  const from = query.from ? new Date(query.from) : new Date(to.getTime() - defaultHours * 3600000);
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) {
    throw new Error('Invalid date range.');
  }
  if (from > to) throw new Error('The start date must be before the end date.');
  return { from, to };
};
