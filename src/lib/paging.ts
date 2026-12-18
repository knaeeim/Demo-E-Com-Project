/** ?page=1&pageSize=50 → Prisma skip/take. pageSize is capped so one request can't pull a whole table. */
export function paging(params: URLSearchParams, defaultSize = 50) {
  const page = Math.max(1, Math.floor(Number(params.get("page")) || 1));
  const pageSize = Math.min(200, Math.max(1, Math.floor(Number(params.get("pageSize")) || defaultSize)));
  return { page, pageSize, skip: (page - 1) * pageSize, take: pageSize };
}

export const pageInfo = (p: { page: number; pageSize: number }, total: number) => ({
  page: p.page,
  pageSize: p.pageSize,
  total,
  pages: Math.ceil(total / p.pageSize),
});
