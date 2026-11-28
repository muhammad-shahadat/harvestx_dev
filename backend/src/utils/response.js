export const successResponse = (res, { status = 200, message = 'OK', payload = null } = {}) =>
  res.status(status).json({ success: true, message, payload });
