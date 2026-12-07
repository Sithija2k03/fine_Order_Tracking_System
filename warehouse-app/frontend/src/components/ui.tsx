import { type ReactNode } from 'react';
import { Zap } from 'lucide-react';

// Shared building blocks for the warehouse UI: status tags, delivery tags,
// page headers, empty states and dialogs. One place to keep the look consistent.

export const STATUS: Record<string, { label: string; cls: string; dot: string }> = {
  UNASSIGNED: { label: 'Unassigned', cls: 'bg-ink-100 text-ink-700',       dot: 'bg-ink-400' },
  ASSIGNED:   { label: 'Assigned',   cls: 'bg-sky-50 text-sky-800',         dot: 'bg-sky-500' },
  PICKING:    { label: 'Picking',    cls: 'bg-amber-50 text-amber-800',     dot: 'bg-amber-500' },
  PICKED:     { label: 'Picked',     cls: 'bg-violet-50 text-violet-800',   dot: 'bg-violet-500' },
  CHECKING:   { label: 'Checking',   cls: 'bg-indigo-50 text-indigo-800',   dot: 'bg-indigo-500' },
  DONE:       { label: 'Done',       cls: 'bg-green-50 text-green-800',     dot: 'bg-green-600' },
  CANCELLED:  { label: 'Cancelled',  cls: 'bg-red-50 text-red-800',         dot: 'bg-red-600' },
};

export function StatusBadge({ status }: { status: string }) {
  const s = STATUS[status] || { label: status, cls: 'bg-ink-100 text-ink-700', dot: 'bg-ink-400' };
  return (
    <span className={`tag ${s.cls}`}>
      <span className={`w-1.5 h-1.5 rounded-full ${s.dot}`} />{s.label}
    </span>
  );
}

// Pronto + Transport are priority deliveries → safety yellow. Everything else stays neutral.
export const PRIORITY_TYPES = ['Pronto', 'Transport'];
export function DeliveryTag({ type }: { type?: string | null }) {
  if (!type) return <span className="text-ink-300">—</span>;
  const priority = PRIORITY_TYPES.includes(type);
  return (
    <span className={`tag border ${priority
      ? 'bg-safety-100 text-safety-800 border-safety-400/60'
      : type === 'Guard-Room' ? 'bg-white text-ink-700 border-ink-300' : 'bg-white text-ink-500 border-ink-200'}`}>
      {priority && <Zap size={11} strokeWidth={2.5} className="fill-safety-400 text-safety-600" />}
      {type}
    </span>
  );
}

export function PageHeader({ title, subtitle, actions, back }: {
  title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; back?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3 mb-4 lg:mb-5">
      <div className="flex items-start gap-2 min-w-0 flex-1 basis-56">
        {back}
        <div className="min-w-0">
          <h1 className="text-lg lg:text-xl font-semibold text-ink-900 leading-tight">{title}</h1>
          {subtitle && <div className="text-sm text-ink-500 mt-0.5">{subtitle}</div>}
        </div>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Page({ children, wide }: { children: ReactNode; wide?: boolean }) {
  return <div className={`${wide ? 'max-w-[1440px]' : 'max-w-5xl'} mx-auto px-3 sm:px-4 lg:px-5 py-4 lg:py-6`}>{children}</div>;
}

export function EmptyState({ icon, title, hint, action }: {
  icon?: ReactNode; title: string; hint?: ReactNode; action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center text-center px-6 py-12">
      {icon && <div className="text-ink-300 mb-3">{icon}</div>}
      <p className="text-sm font-medium text-ink-700">{title}</p>
      {hint && <p className="text-sm text-ink-500 mt-1 max-w-sm">{hint}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Dialog({ title, children, footer, onClose, tone = 'default', width = 'max-w-sm' }: {
  title: ReactNode; children: ReactNode; footer?: ReactNode; onClose?: () => void;
  tone?: 'default' | 'danger'; width?: string;
}) {
  return (
    <div className="fixed inset-0 z-[70] bg-ink-950/50 flex items-end sm:items-center justify-center p-3 print:hidden"
      onClick={onClose}>
      <div role="dialog" aria-modal="true"
        className={`bg-white rounded-lg w-full ${width} shadow-pop border border-ink-200 overflow-hidden`}
        onClick={e => e.stopPropagation()}>
        <div className={`px-5 pt-4 pb-1 ${tone === 'danger' ? 'text-red-800' : 'text-ink-900'}`}>
          <h3 className="text-base font-semibold">{title}</h3>
        </div>
        <div className="px-5 pb-4 text-sm text-ink-600">{children}</div>
        {footer && <div className="px-5 py-3 bg-ink-50 border-t border-ink-200 flex justify-end gap-2">{footer}</div>}
      </div>
    </div>
  );
}

export function Skeleton({ className = '' }: { className?: string }) {
  return <div className={`rounded-md bg-ink-200/70 animate-pulse ${className}`} />;
}

export function Initials({ name, className = '' }: { name?: string | null; className?: string }) {
  const parts = (name || '?').trim().split(/\s+/);
  const txt = (parts[0]?.[0] || '?') + (parts.length > 1 ? parts[parts.length - 1][0] : '');
  return (
    <span className={`inline-flex items-center justify-center rounded-md bg-ink-100 text-ink-700 font-semibold uppercase ${className}`}>
      {txt}
    </span>
  );
}
