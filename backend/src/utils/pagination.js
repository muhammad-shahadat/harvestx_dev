const DEFAULT_LIMIT = 20;

export const toPage = ({ page = 1, limit = DEFAULT_LIMIT }) => ({
  page,
  limit,
  offset: (page - 1) * limit,
});

export const pagedPayload = (items, total, { page, limit }) => ({
  items,
  pagination: { page, limit, total, total_pages: Math.ceil(total / limit) },
});
