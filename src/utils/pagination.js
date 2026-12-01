export function escapeRegExp(value = '') {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function parsePagination(query = {}, allowedSortFields = ['createdAt'], defaultSortBy = 'createdAt') {
  const page = Math.max(1, Number.parseInt(query.page, 10) || 1);
  const rawLimit = Number.parseInt(query.limit, 10) || 20;
  const limit = Math.min(100, Math.max(1, rawLimit));
  const skip = (page - 1) * limit;

  const sortBy = allowedSortFields.includes(query.sortBy) ? query.sortBy : defaultSortBy;
  const sortOrder = query.sortOrder === 'asc' ? 1 : -1;

  return {
    page,
    limit,
    skip,
    sort: { [sortBy]: sortOrder },
  };
}

export function buildPaginationMeta({ page, limit, total }) {
  return {
    page,
    limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  };
}

export function buildSearchRegex(search) {
  const trimmed = typeof search === 'string' ? search.trim() : '';
  if (!trimmed) return null;
  return new RegExp(escapeRegExp(trimmed), 'i');
}
