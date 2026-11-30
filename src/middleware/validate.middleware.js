import { AppError } from '../utils/AppError.js';
import { sanitizeNoSqlPayload } from '../utils/sanitize.js';

export function validate({ body, query, params } = {}) {
  return (req, _res, next) => {
    const errors = [];

    if (params) {
      const sanitizedParams = sanitizeNoSqlPayload(req.params);
      const result = params.safeParse(sanitizedParams);
      if (!result.success) {
        for (const issue of result.error.issues) {
          errors.push({
            location: 'params',
            field: issue.path.join('.') || 'params',
            message: issue.message,
          });
        }
      } else {
        req.params = result.data;
      }
    }

    if (query) {
      const sanitizedQuery = sanitizeNoSqlPayload(req.query);
      const result = query.safeParse(sanitizedQuery);
      if (!result.success) {
        for (const issue of result.error.issues) {
          errors.push({
            location: 'query',
            field: issue.path.join('.') || 'query',
            message: issue.message,
          });
        }
      } else {
        req.validatedQuery = result.data;
      }
    }

    if (body) {
      const sanitizedBody = sanitizeNoSqlPayload(req.body ?? {});
      const result = body.safeParse(sanitizedBody);
      if (!result.success) {
        for (const issue of result.error.issues) {
          errors.push({
            location: 'body',
            field: issue.path.join('.') || 'body',
            message: issue.message,
          });
        }
      } else {
        req.body = result.data;
      }
    }

    if (errors.length > 0) {
      return next(new AppError('Validation failed', 400, errors, 'VALIDATION_ERROR'));
    }

    return next();
  };
}
