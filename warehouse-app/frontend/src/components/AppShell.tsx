import { useEffect, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  ClipboardList, PenLine, PackageSearch, ClipboardCheck, Users, LogIn, LogOut, CheckCheck, Printer, Boxes, Lock, UserCog, ChartColumn,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { ROLE_LABEL, type Perm } from '../lib/permissions';
import { DEPARTMENTS, getRememberedDept, isDept, rememberDept } from '../lib/dept';

// App frame. Desktop: graphite sidebar with department switch and navigation.
// Phone/tablet: slim top bar with department switch + bottom tab bar.

export function useCurrentDept(): string {
  const { pathname, search } = useLocation();
  const fromPath = pathname.match(/^\/admin\/([^/]+)/)?.[1];
  const fromQuery = new URLSearchParams(search).get('dept');
  const d = [fromPath, fromQuery, getRememberedDept()].find(isDept);
  return d || 'machinery';
}

function Mark({ className = '' }: { className?: string }) {
  // Safety-yellow badge with the company initial — reads like a rack label
  return (
    <span className={`inline-flex items-center justify-center rounded-[5px] bg-safety-400 text-ink-950 font-bold leading-none ${className}`}>
      F
    </span>
  );
}

export default function AppShell({ children }: { children: ReactNode }) {
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const { isAdmin, username, role, logout, can } = useAuth();
  const dept = useCurrentDept();

  useEffect(() => { rememberDept(dept); }, [dept]);

  if (pathname === '/login') return <>{children}</>;

  const goDept = (d: string) => {
    if (d === dept) return;
    rememberDept(d);
    if (pathname === '/admin/items') return;   // item master is shared by both departments
    if (pathname.startsWith('/admin/')) navigate(pathname.replace(/^\/admin\/[^/]+/, `/admin/${d}`) + search);
    else if (pathname.startsWith('/picker')) navigate(`/pickers?dept=${d}`);
    else if (pathname.startsWith('/checker')) navigate(`/checkers?dept=${d}`);
    else navigate(`${pathname}?dept=${d}`);
  };

  // Signed in: every tab is shown; tabs the role cannot use show a lock and a no-access page.
  type Item = { icon: typeof Users; label: string; to: string; active: boolean; perm: Perm; desktopOnly?: boolean };
  const items: Item[] = isAdmin ? [
    { icon: ClipboardList,  label: 'Orders',      to: `/admin/${dept}/orders`,    active: pathname.endsWith('/orders'), perm: 'orders' },
    { icon: PenLine,        label: 'Sign-off',    to: `/admin/${dept}/signoff`,   active: pathname.endsWith('/signoff'), perm: 'signoff' },
    { icon: PackageSearch,  label: 'Pickers',     to: `/pickers?dept=${dept}`,    active: pathname.startsWith('/picker'), perm: 'pickers' },
    { icon: ClipboardCheck, label: 'Checkers',    to: `/checkers?dept=${dept}`,   active: pathname.startsWith('/checker'), perm: 'checkers' },
    { icon: ChartColumn,    label: 'Analysis',    to: `/admin/${dept}/analytics`, active: pathname.endsWith('/analytics'), perm: 'analytics', desktopOnly: true },
    { icon: Printer,        label: 'Completed',   to: `/admin/${dept}/completed`, active: pathname.endsWith('/completed'), perm: 'completed', desktopOnly: true },
    { icon: CheckCheck,     label: 'Approved',    to: `/admin/${dept}/approved`,  active: pathname.endsWith('/approved'), perm: 'approved', desktopOnly: true },
    { icon: Boxes,          label: 'Item master', to: '/admin/items',             active: pathname === '/admin/items', perm: 'items', desktopOnly: true },
    { icon: Users,          label: 'Team',        to: `/admin/${dept}`,           active: /^\/admin\/[^/]+$/.test(pathname) && !['/admin/items', '/admin/users'].includes(pathname), perm: 'team' },
    { icon: UserCog,        label: 'Users',       to: '/admin/users',             active: pathname === '/admin/users', perm: 'users', desktopOnly: true },
  ] : [
    { icon: PackageSearch,  label: 'Pickers',  to: `/pickers?dept=${dept}`,  active: pathname.startsWith('/picker'), perm: 'pickers' },
    { icon: ClipboardCheck, label: 'Checkers', to: `/checkers?dept=${dept}`, active: pathname.startsWith('/checker'), perm: 'checkers' },
    { icon: LogIn,          label: 'Sign in',  to: '/login',                 active: false, perm: 'pickers' },
  ];

  const deptSwitch = (compact: boolean) => (
    <div className={`flex rounded-md p-0.5 ${compact ? 'bg-white/10' : 'bg-ink-950/60 border border-white/5'}`} role="group" aria-label="Department">
      {DEPARTMENTS.map(d => {
        const on = d.value === dept;
        return (
          <button key={d.value} onClick={() => goDept(d.value)} aria-pressed={on}
            className={`flex-1 rounded-[5px] font-medium transition-colors
              ${compact ? 'px-2.5 h-7 text-xs' : 'h-8 text-[13px]'}
              ${on ? 'bg-white text-ink-900 shadow-sm' : 'text-ink-300 hover:text-white'}`}>
            {compact ? d.short.replace('.', '') : d.label}
          </button>
        );
      })}
    </div>
  );

  return (
    <div className="min-h-screen">
      {/* Desktop sidebar */}
      <aside className="hidden lg:flex fixed inset-y-0 left-0 w-56 flex-col bg-ink-900 text-ink-200 print:hidden z-40">
        <button onClick={() => navigate('/')} className="flex items-center gap-2.5 px-4 h-14 border-b border-white/5 text-left">
          <Mark className="w-8 h-8 text-base" />
          <span className="leading-tight">
            <span className="block text-sm font-semibold text-white">FINE Enterprises</span>
            <span className="block text-xs text-ink-400">Warehouse order tracking</span>
          </span>
        </button>

        <div className="px-3 pt-4">
          <p className="px-1 mb-1.5 text-xs text-ink-400">Department</p>
          {deptSwitch(false)}
        </div>

        <nav className="px-3 pt-5 flex-1 space-y-0.5">
          {items.map(it => (
            <button key={it.label} onClick={() => navigate(it.to)}
              className={`relative w-full flex items-center gap-3 h-9 px-3 rounded-md text-sm transition-colors
                ${it.active ? 'bg-white/10 text-white font-medium' : 'text-ink-300 hover:bg-white/5 hover:text-white'}`}>
              {it.active && <span className="absolute -left-3 top-1.5 bottom-1.5 w-[3px] rounded-r bg-safety-400" />}
              <it.icon size={17} strokeWidth={it.active ? 2.2 : 1.8} />
              <span className="flex-1 text-left">{it.label}</span>
              {!can(it.perm) && <Lock size={13} className="text-ink-500" aria-label="No access" />}
            </button>
          ))}
        </nav>

        <div className="border-t border-white/5 p-3">
          {isAdmin ? (
            <div className="flex items-center gap-2.5">
              <span className="w-8 h-8 rounded-md bg-white/10 text-white text-sm font-semibold inline-flex items-center justify-center uppercase">
                {(username || 'A')[0]}
              </span>
              <span className="flex-1 min-w-0 leading-tight">
                <span className="block text-sm text-white truncate">{username || 'Admin'}</span>
                <span className="block text-xs text-ink-400">{role ? ROLE_LABEL[role] : 'Administrator'}</span>
              </span>
              <button onClick={logout} title="Sign out" aria-label="Sign out"
                className="w-8 h-8 inline-flex items-center justify-center rounded-md text-ink-400 hover:text-white hover:bg-white/10">
                <LogOut size={16} />
              </button>
            </div>
          ) : (
            <button onClick={() => navigate('/login')} className="w-full flex items-center gap-2 h-9 px-3 rounded-md text-sm text-ink-300 hover:bg-white/5 hover:text-white">
              <LogIn size={16} /> Sign in
            </button>
          )}
        </div>
      </aside>

      {/* Phone / tablet top bar */}
      <header className="lg:hidden sticky top-0 z-40 bg-ink-900 text-white print:hidden pt-[env(safe-area-inset-top)]">
        <div className="h-12 px-3 flex items-center gap-2.5">
          <button onClick={() => navigate('/')} className="flex items-center gap-2 min-w-0" aria-label="Home">
            <Mark className="w-7 h-7 text-sm" />
            <span className="text-sm font-semibold truncate">FINE Warehouse</span>
          </button>
          <div className="ml-auto">{deptSwitch(true)}</div>
          {isAdmin && (
            <button onClick={logout} aria-label="Sign out" className="w-8 h-8 -mr-1 inline-flex items-center justify-center rounded-md text-ink-300 active:bg-white/10">
              <LogOut size={16} />
            </button>
          )}
        </div>
      </header>

      <main className="lg:pl-56 pb-[calc(4rem+env(safe-area-inset-bottom))] lg:pb-0 print:p-0">{children}</main>

      {/* Phone / tablet tab bar */}
      <nav className="lg:hidden fixed bottom-0 inset-x-0 z-50 bg-white border-t border-ink-200 print:hidden pb-[env(safe-area-inset-bottom)]">
        <div className="max-w-2xl mx-auto flex h-16">
          {items.filter(it => !it.desktopOnly).map(it => (
            <button key={it.label} onClick={() => navigate(it.to)}
              className={`relative flex-1 flex flex-col items-center justify-center gap-1 transition-colors
                ${it.active ? 'text-brand-700' : 'text-ink-500 active:text-ink-800'}`}>
              {it.active && <span className="absolute top-0 inset-x-4 h-0.5 bg-brand-600" />}
              <span className="relative">
                <it.icon size={21} strokeWidth={it.active ? 2.2 : 1.8} />
                {!can(it.perm) && <Lock size={10} strokeWidth={2.5} className="absolute -right-1.5 -bottom-1 text-ink-400 bg-white rounded-full" />}
              </span>
              <span className={`text-[11px] ${it.active ? 'font-semibold' : 'font-medium'}`}>{it.label}</span>
            </button>
          ))}
        </div>
      </nav>
    </div>
  );
}
