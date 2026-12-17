import { CATEGORIES, STATUSES } from "@/lib/types";
import type { CategoryId, StatusId } from "@/lib/types";

export function CategoryBadge({ category }: { category: CategoryId }) {
  const cat = CATEGORIES[category];
  return (
    <span
      className="badge category-badge"
      style={{ background: cat.bg, color: cat.color, border: `1px solid ${cat.color}55` }}
      title={cat.description}
    >
      <span className="badge-dot" aria-hidden="true" />
      {cat.short}
    </span>
  );
}

export function StatusBadge({ status }: { status: StatusId }) {
  const s = STATUSES[status];
  return (
    <span
      className="badge status-badge"
      style={{ background: s.bg, color: s.color, border: `1px solid ${s.color}33` }}
    >
      {s.label}
    </span>
  );
}
