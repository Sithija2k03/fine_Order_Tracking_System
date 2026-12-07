import { useEffect, useState, type ReactNode } from 'react';
import { Zap, X } from 'lucide-react';

// Shared building blocks for the warehouse UI: status tags, delivery tags,
// page headers, empty states and dialogs. One place to keep the look consistent.

export const STATUS: Record<string, { label: string; cls: string; dot: string }> = {
  UNASSIGNED: { label: 'Unassigned', cls: 'bg-ink-100 text-ink-700',       dot: 'bg-ink-400' },
  ASSIGNED:   { label: 'Assigned',   cls: 'bg-sky-100 text-sky-800',         dot: 'bg-sky-500' },
  PICKING:    { label: 'Picking',    cls: 'bg-amber-100 text-amber-900',     dot: 'bg-amber-500' },
  PICKED:     { label: 'Picked',     cls: 'bg-violet-100 text-violet-800',   dot: 'bg-violet-500' },
  CHECKING:   { label: 'Checking',   cls: 'bg-indigo-100 text-indigo-800',   dot: 'bg-indigo-500' },
  DONE:       { label: 'Done',       cls: 'bg-emerald-100 text-emerald-800',     dot: 'bg-emerald-600' },
  CANCELLED:  { label: 'Cancelled',  cls: 'bg-rose-100 text-rose-800',         dot: 'bg-red-600' },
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

// Colour per person (stable: same name → same colour) for avatars without a photo
const AVATAR_TONES = [
  'bg-sky-100 text-sky-800', 'bg-violet-100 text-violet-800', 'bg-amber-100 text-amber-900',
  'bg-emerald-100 text-emerald-800', 'bg-rose-100 text-rose-800', 'bg-indigo-100 text-indigo-800',
  'bg-teal-100 text-teal-800', 'bg-orange-100 text-orange-800',
];
const toneFor = (name: string) => {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return AVATAR_TONES[h % AVATAR_TONES.length];
};
const initialsOf = (name?: string | null) => {
  const parts = (name || '?').trim().split(/\s+/);
  return (parts[0]?.[0] || '?') + (parts.length > 1 ? parts[parts.length - 1][0] : '');
};

export function Initials({ name, className = '' }: { name?: string | null; className?: string }) {
  return (
    <span className={`inline-flex items-center justify-center rounded-md font-semibold uppercase ${toneFor(name || '')} ${className}`}>
      {initialsOf(name)}
    </span>
  );
}

// Photo if there is one, otherwise coloured initials
export function Avatar({ name, src, className = '', round = true }: {
  name?: string | null; src?: string | null; className?: string; round?: boolean;
}) {
  const shape = round ? 'rounded-full' : 'rounded-md';
  if (src) {
    return <img src={src} alt={name || ''} loading="lazy" draggable={false}
      className={`object-cover bg-ink-100 ring-1 ring-black/5 ${shape} ${className}`} />;
  }
  return (
    <span aria-hidden className={`inline-flex items-center justify-center font-semibold uppercase select-none ${shape} ${toneFor(name || '')} ${className}`}>
      {initialsOf(name)}
    </span>
  );
}

// Coloured KPI card. Used on Orders, picker/checker screens and sign-off.
export type Tone = 'ink' | 'slate' | 'sky' | 'amber' | 'violet' | 'green' | 'red' | 'brand';
const TONES: Record<Tone, { card: string; icon: string; num: string; ring: string; bar: string }> = {
  ink:    { card: 'bg-ink-900 border-ink-900 text-white', icon: 'bg-white/10 text-white', num: 'text-white', ring: 'ring-ink-900', bar: 'bg-safety-400' },
  slate:  { card: 'bg-white border-ink-200', icon: 'bg-ink-100 text-ink-600', num: 'text-ink-900', ring: 'ring-ink-500', bar: 'bg-ink-400' },
  sky:    { card: 'bg-sky-50 border-sky-200', icon: 'bg-sky-600 text-white', num: 'text-sky-900', ring: 'ring-sky-500', bar: 'bg-sky-500' },
  amber:  { card: 'bg-amber-50 border-amber-200', icon: 'bg-amber-500 text-white', num: 'text-amber-900', ring: 'ring-amber-500', bar: 'bg-amber-500' },
  violet: { card: 'bg-violet-50 border-violet-200', icon: 'bg-violet-600 text-white', num: 'text-violet-900', ring: 'ring-violet-500', bar: 'bg-violet-500' },
  green:  { card: 'bg-emerald-50 border-emerald-200', icon: 'bg-emerald-600 text-white', num: 'text-emerald-900', ring: 'ring-emerald-500', bar: 'bg-emerald-500' },
  red:    { card: 'bg-rose-50 border-rose-200', icon: 'bg-rose-600 text-white', num: 'text-rose-900', ring: 'ring-rose-500', bar: 'bg-rose-500' },
  brand:  { card: 'bg-brand-50 border-brand-200', icon: 'bg-brand-600 text-white', num: 'text-brand-900', ring: 'ring-brand-500', bar: 'bg-brand-500' },
};

export function StatCard({ label, value, tone, icon, sub, share, active, onClick, compact }: {
  label: string; value: ReactNode; tone: Tone; icon?: ReactNode; sub?: ReactNode;
  share?: number; active?: boolean; onClick?: () => void; compact?: boolean;
}) {
  const t = TONES[tone];
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag onClick={onClick} {...(onClick ? { 'aria-pressed': !!active } : {})}
      className={`relative text-left border rounded-lg shadow-panel overflow-hidden transition
        ${compact ? 'p-3' : 'p-3 lg:p-4'} ${t.card}
        ${onClick ? 'hover:-translate-y-px hover:shadow-md' : ''}
        ${active ? `ring-2 ring-offset-2 ring-offset-canvas ${t.ring}` : ''}`}>
      <div className="flex items-start justify-between gap-2">
        <span className={`text-xs sm:text-[13px] font-medium leading-tight ${tone === 'ink' ? 'text-ink-300' : 'text-ink-600'}`}>{label}</span>
        {icon && <span className={`shrink-0 max-[420px]:hidden inline-flex items-center justify-center rounded-md ${compact ? 'w-7 h-7' : 'w-8 h-8'} ${t.icon}`}>{icon}</span>}
      </div>
      <div className={`font-bold tabular-nums leading-none ${compact ? 'text-3xl mt-1' : 'text-3xl lg:text-4xl mt-1.5'} ${t.num}`}>{value}</div>
      {sub && <div className={`text-xs mt-1.5 ${tone === 'ink' ? 'text-ink-300' : 'text-ink-500'}`}>{sub}</div>}
      {share !== undefined && (
        <div className={`h-1 rounded-full mt-2.5 ${tone === 'ink' ? 'bg-white/15' : 'bg-black/5'}`}>
          <div className={`h-full rounded-full ${t.bar}`} style={{ width: `${Math.min(100, Math.max(0, share))}%` }} />
        </div>
      )}
    </Tag>
  );
}

// Avatar that opens the photo full size when tapped (only if there is a photo)
export function ZoomAvatar({ name, src, className = '', caption }: {
  name?: string | null; src?: string | null; className?: string; caption?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  if (!src) return <Avatar name={name} src={null} className={className} />;
  return (
    <>
      <button onClick={() => setOpen(true)} aria-label={`View photo of ${name || 'this person'}`}
        className="shrink-0 rounded-full hover:ring-4 hover:ring-brand-200 transition-shadow">
        <Avatar name={name} src={src} className={className} />
      </button>
      {open && (
        <div role="dialog" aria-modal="true" aria-label={`Photo of ${name || ''}`}
          className="fixed inset-0 z-[90] bg-ink-950/90 backdrop-blur-sm flex flex-col items-center justify-center p-6 animate-[toastIn_.15s_ease-out]"
          onClick={() => setOpen(false)}>
          <button onClick={() => setOpen(false)} aria-label="Close"
            className="absolute top-4 right-4 w-10 h-10 rounded-full bg-white/10 text-white hover:bg-white/20 inline-flex items-center justify-center mt-[env(safe-area-inset-top)]">
            <X size={20} />
          </button>
          <img src={src} alt={name || ''} onClick={e => e.stopPropagation()}
            className="w-[min(80vw,26rem)] aspect-square object-cover rounded-2xl shadow-pop ring-4 ring-white/90 bg-ink-100" />
          <div className="mt-4 text-center text-white" onClick={e => e.stopPropagation()}>
            <div className="text-lg font-semibold">{name}</div>
            {caption && <div className="text-sm text-ink-300 mt-0.5">{caption}</div>}
          </div>
        </div>
      )}
    </>
  );
}
