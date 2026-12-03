import { ApiError } from '../utils/apiError.js';
import { logger } from '../config/logger.js';
import { env } from '../config/env.js';

export function notFoundHandler(req, _res, next) {
  next(ApiError.notFound(`Route ${req.method} ${req.originalUrl} was not found.`));
}

export function errorHandler(error, req, res, _next) {
  let statusCode = error.statusCode ?? 500;
  let code = error.code ?? 'INTERNAL_ERROR';
  let message = error.message ?? 'An unexpected error occurred.';
  let details = error.details;

  if (error.name === 'ZodError') {
    statusCode = 422;
    code = 'VALIDATION_ERROR';
    message = 'The request contains invalid data.';
    details = error.issues?.map((issue) => ({
      path: issue.path.join('.'),
      message: issue.message,
    }));
  } else if (error.name === 'ValidationError' && error.errors) {
    statusCode = 422;
    code = 'VALIDATION_ERROR';
    message = 'The submitted data is invalid.';
    details = Object.values(error.errors).map((item) => ({
      path: item.path,
      message: item.message,
    }));
  } else if (error.name === 'CastError') {
    statusCode = 400;
    code = 'INVALID_IDENTIFIER';
    message = 'The provided identifier is invalid.';
  } else if (error.code === 11000) {
    statusCode = 409;
    code = 'DUPLICATE';
    message = 'A record with those details already exists.';
    details = error.keyValue;
  } else if (error.type === 'entity.too.large') {
    statusCode = 413;
    code = 'PAYLOAD_TOO_LARGE';
    message = 'The request body is too large.';
  } else if (error.type === 'entity.parse.failed') {
    statusCode = 400;
    code = 'INVALID_JSON';
    message = 'The request body is not valid JSON.';
  }

  if (statusCode >= 500) {
    logger.error(
      {
        err: error,
        requestId: req.id,
        method: req.method,
        path: req.originalUrl,
        userId: req.user?.id,
      },
      'Unhandled request error'
    );
    if (env.isProduction && !error.isOperational) message = 'An unexpected error occurred.';
  } else {
    logger.warn(
      { requestId: req.id, method: req.method, path: req.originalUrl, code, statusCode },
      'Request rejected'
    );
  }

  if (res.headersSent) return;
  res.status(statusCode).json({
    error: {
      code,
      message,
      ...(details ? { details } : {}),
      requestId: req.id,
    },
  });
}
