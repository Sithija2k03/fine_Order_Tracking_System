import { Navigate, useNavigate } from 'react-router-dom';
import { ChevronRight, PackageSearch, ClipboardCheck, LayoutDashboard, LogIn } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { getRememberedDept, isDept } from '../lib/dept';
import { Page } from '../components/ui';

const adminHome = () => { const d = getRememberedDept(); return isDept(d) ? `/admin/${d}/orders` : '/admin'; };

export default function RoleSelectPage() {
  const navigate = useNavigate();
  const { isAdmin, role } = useAuth();
  if (role === 'picker') return <Navigate to="/pickers" replace />;

  const roles = [
    { tone: 'bg-sky-600', icon: PackageSearch,  title: 'Picker',  desc: 'See your assigned orders and pick items off the sales order', to: '/pickers' },
    { tone: 'bg-violet-600', icon: ClipboardCheck, title: 'Checker', desc: 'Check picked orders and close them', to: '/checkers' },
    isAdmin
      ? { tone: 'bg-brand-600', icon: LayoutDashboard, title: 'Office', desc: 'Orders, assignments, sign-offs and reports', to: adminHome() }
      : { tone: 'bg-ink-700', icon: LogIn, title: 'Sign in', desc: 'Admin, checker or picker account', to: '/login' },
  ];

  return (
    <Page>
      <div className="max-w-lg mx-auto lg:mt-10">
        <h1 className="text-xl font-semibold text-ink-900">Who is using this device?</h1>
        <p className="text-sm text-ink-500 mt-1">Choose your role to open your work list.</p>
        <div className="panel mt-5 divide-y divide-ink-200">
          {roles.map(r => (
            <button key={r.title} onClick={() => navigate(r.to)}
              className="w-full flex items-center gap-4 px-4 py-4 text-left hover:bg-ink-50 active:bg-ink-100 first:rounded-t-lg last:rounded-b-lg">
              <span className={`w-11 h-11 rounded-md ${r.tone} text-white inline-flex items-center justify-center shrink-0`}>
                <r.icon size={22} strokeWidth={1.8} />
              </span>
              <span className="flex-1 min-w-0">
                <span className="block text-base font-semibold text-ink-900">{r.title}</span>
                <span className="block text-sm text-ink-500">{r.desc}</span>
              </span>
              <ChevronRight size={18} className="text-ink-400 shrink-0" />
            </button>
          ))}
        </div>
      </div>
    </Page>
  );
}
