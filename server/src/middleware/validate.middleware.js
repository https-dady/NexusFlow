import { ApiError } from '../utils/apiError.js';

export const validate = (schemas) => (req, _res, next) => {
  try {
    for (const [key, schema] of Object.entries(schemas)) {
      if (!schema) continue;
      const source = key === 'query' ? { ...req.query } : (req[key] ?? {});
      const parsed = schema.safeParse(source);
      if (!parsed.success) {
        throw ApiError.unprocessable(
          'The request contains invalid data.',
          parsed.error.issues.map((issue) => ({
            path: issue.path.join('.'),
            message: issue.message,
          }))
        );
      }
      if (key === 'query') {
        Object.defineProperty(req, 'query', {
          value: parsed.data,
          writable: true,
          configurable: true,
          enumerable: true,
        });
      } else {
        req[key] = parsed.data;
      }
    }
    next();
  } catch (error) {
    next(error);
  }
};
