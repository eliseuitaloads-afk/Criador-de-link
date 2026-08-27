import type { ReactNode } from "react";

export function SkeletonGrid({ count = 8 }: { count?: number }) {
  return (
    <div
      className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4"
      aria-hidden="true"
    >
      {Array.from({ length: count }).map((_, i) => (
        <div
          key={i}
          className="overflow-hidden rounded-(--radius-card) border border-line bg-surface"
        >
          <div className="skeleton aspect-4/3" />
          <div className="flex flex-col gap-2 p-4">
            <div className="skeleton h-2.5 w-16 rounded" />
            <div className="skeleton h-3 w-full rounded" />
            <div className="skeleton h-3 w-4/5 rounded" />
            <div className="skeleton mt-2 h-5 w-24 rounded" />
          </div>
        </div>
      ))}
    </div>
  );
}

type PanelProps = {
  title: string;
  children?: ReactNode;
  action?: ReactNode;
  tone?: "neutral" | "alert";
};

export function StatePanel({ title, children, action, tone = "neutral" }: PanelProps) {
  const border = tone === "alert" ? "border-sale/30 bg-sale-soft" : "border-line bg-surface";
  return (
    <div className={`rounded-(--radius-card) border ${border} p-6 sm:p-8`}>
      <h2 className="text-base font-semibold text-ink">{title}</h2>
      {children && (
        <div className="mt-2 max-w-prose text-sm leading-relaxed text-muted">{children}</div>
      )}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function RetryButton({ onClick, label = "Tentar de novo" }: { onClick: () => void; label?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="rounded-md border border-brand bg-surface px-3 py-2 text-sm font-medium text-brand hover:bg-brand-soft"
    >
      {label}
    </button>
  );
}
