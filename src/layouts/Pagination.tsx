import { useTranslation } from "react-i18next";

type PaginationProps = {
  page: number;
  pageSize: number;
  total: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
};

// 页数较多时保留首尾页，并显示当前页附近的页码。
function getPages(page: number, count: number): (number | string)[] {
  if (count <= 7) return Array.from({ length: count }, (_, i) => i + 1);
  if (page <= 4) return [1, 2, 3, 4, 5, "end-gap", count];
  if (page >= count - 3)
    return [1, "start-gap", count - 4, count - 3, count - 2, count - 1, count];
  return [1, "start-gap", page - 1, page, page + 1, "end-gap", count];
}

export default function Pagination({
  page,
  pageSize,
  total,
  onPageChange,
  onPageSizeChange,
}: PaginationProps) {
  const { t } = useTranslation();
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const current = Math.max(1, Math.min(page, pageCount));
  const start = total ? (current - 1) * pageSize + 1 : 0;
  const end = Math.min(current * pageSize, total);

  return (
    <div className="acs-pagination">
      <div className="acs-pagination-row">
        <label className="acs-page-size-label">
          {t("pagination.display")}
          <select
            aria-label={t("pagination.pageSize")}
            className="acs-control acs-page-size"
            value={pageSize}
            onChange={(e) => onPageSizeChange(Number(e.target.value))}
          >
            {[10, 20, 50, 100].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
          {t("pagination.perPage")}
        </label>
        <span className="acs-page-summary">
          {t("pagination.summary", { start, end, total })}
        </span>
        <nav className="acs-page-nav" aria-label={t("pagination.label")}>
          <button
            type="button"
            className="acs-page-btn"
            disabled={current <= 1}
            onClick={() => onPageChange(current - 1)}
          >
            {t("pagination.previous")}
          </button>
          {getPages(current, pageCount).map((item) =>
            typeof item === "number" ? (
              <button
                key={item}
                type="button"
                className="acs-page-btn"
                aria-label={t("pagination.page", { page: item })}
                aria-current={item === current ? "page" : undefined}
                disabled={total === 0}
                onClick={() => {
                  if (item !== current) onPageChange(item);
                }}
              >
                {item}
              </button>
            ) : (
              <span key={item} className="acs-page-gap" aria-hidden="true">
                ...
              </span>
            ),
          )}
          <button
            type="button"
            className="acs-page-btn"
            disabled={current >= pageCount}
            onClick={() => onPageChange(current + 1)}
          >
            {t("pagination.next")}
          </button>
        </nav>
      </div>
    </div>
  );
}
