import type { ReactNode } from 'react';

export default function EmptyState({
  icon,
  title,
  hint,
  action,
}: {
  icon?: ReactNode;
  title: string;
  hint?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
      {icon && <div className="mb-3 flex h-9 w-9 items-center justify-center rounded-lg bg-sunken text-ink-3">{icon}</div>}
      <p className="text-[13.5px] font-medium text-ink">{title}</p>
      {hint && <p className="mt-1 max-w-sm text-[12.5px] text-ink-3">{hint}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
