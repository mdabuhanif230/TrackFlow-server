export function sendSuccess(res, { statusCode = 200, message = 'Request successful', data = {}, meta } = {}) {
  const payload = {
    success: true,
    message,
    data,
  };

  if (meta !== undefined) {
    payload.meta = meta;
  }

  return res.status(statusCode).json(payload);
}

export function sendError(res, { statusCode = 500, message = 'An error occurred', errors = [] } = {}) {
  return res.status(statusCode).json({
    success: false,
    message,
    errors,
  });
}
