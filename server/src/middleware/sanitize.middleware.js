const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function sanitizeValue(value) {
  if (Array.isArray(value)) return value.map(sanitizeValue);
  if (!value || typeof value !== 'object' || value instanceof Date) return value;
  const result = {};
  for (const [key, entry] of Object.entries(value)) {
    if (FORBIDDEN_KEYS.has(key)) continue;
    if (key.startsWith('$') || key.includes('.')) continue;
    result[key] = sanitizeValue(entry);
  }
  return result;
}

export function sanitizeRequest(req, _res, next) {
  if (req.body && typeof req.body === 'object') {
    req.body = sanitizeValue(req.body);
  }
  try {
    const query = sanitizeValue({ ...req.query });
    Object.defineProperty(req, 'query', {
      value: query,
      writable: true,
      configurable: true,
      enumerable: true,
    });
  } catch {
    // Express 5 exposes query as a getter on some setups; validation still runs.
  }
  if (req.params && typeof req.params === 'object') {
    Object.defineProperty(req, 'params', {
      value: sanitizeValue({ ...req.params }),
      writable: true,
      configurable: true,
      enumerable: true,
    });
  }
  next();
}
