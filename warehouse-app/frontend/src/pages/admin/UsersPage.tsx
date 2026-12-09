import { useEffect, useState } from 'react';
import { UserPlus, Trash2, KeyRound, ShieldCheck, Shield, ClipboardCheck, PackageSearch, Eye, EyeOff } from 'lucide-react';
import api from '../../api/index';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../components/Toast';
import { Page, PageHeader, Dialog, Skeleton, Avatar } from '../../components/ui';
import { ROLE_LABEL, type Role } from '../../lib/permissions';

// User accounts — super admin only. Grouped by role; create, change role,
// reset password or delete any account.

interface User { id: string; username: string; role: Role; created_at: string | null; }

const GROUPS: { role: Role; title: string; desc: string; icon: typeof Shield; tone: string }[] = [
  { role: 'superadmin', title: 'Super admins', desc: 'Everything, including user accounts', icon: ShieldCheck, tone: 'bg-ink-900 text-white' },
  { role: 'admin', title: 'Admins', desc: 'Upload reports and item master, manage orders and the team', icon: Shield, tone: 'bg-brand-600 text-white' },
  { role: 'checker', title: 'Checkers', desc: 'View and assign orders, pickers, checkers, completed orders', icon: ClipboardCheck, tone: 'bg-violet-600 text-white' },
  { role: 'picker', title: 'Pickers', desc: 'Start and finish picking, sign-off', icon: PackageSearch, tone: 'bg-sky-600 text-white' },
];

export default function UsersPage() {
  const toast = useToast();
  const { username: me } = useAuth();
  const [users, setUsers] = useState<User[] | null>(null);
  const [form, setForm] = useState({ username: '', password: '', role: 'picker' as Role });
  const [showPw, setShowPw] = useState(false);
  const [saving, setSaving] = useState(false);
  const [pwFor, setPwFor] = useState<User | null>(null);
  const [newPw, setNewPw] = useState('');
  const [delFor, setDelFor] = useState<User | null>(null);

  const load = async () => {
    try { setUsers((await api.get('/auth/users')).data); }
    catch (err: any) { toast(`❌ ${err.response?.data?.error || 'Could not load users'}`); setUsers([]); }
  };
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const create = async () => {
    setSaving(true);
    try {
      const r = await api.post('/auth/users', form);
      setUsers(u => [...(u || []), r.data]);
      toast(`${ROLE_LABEL[r.data.role as Role]} account "${r.data.username}" created`);
      setForm(f => ({ ...f, username: '', password: '' }));
    } catch (err: any) {
      toast(`❌ ${err.response?.data?.error || 'Could not create the user'}`);
    } finally { setSaving(false); }
  };

  const changeRole = async (u: User, role: Role) => {
    try {
      const r = await api.patch(`/auth/users/${u.id}`, { role });
      setUsers(list => (list || []).map(x => (x.id === u.id ? r.data : x)));
      toast(`${u.username} is now ${ROLE_LABEL[role].toLowerCase()}`);
    } catch (err: any) { toast(`❌ ${err.response?.data?.error || 'Could not change the role'}`); }
  };

  const resetPw = async () => {
    if (!pwFor) return;
    try {
      await api.patch(`/auth/users/${pwFor.id}`, { password: newPw });
      toast(`Password changed for ${pwFor.username}`);
      setPwFor(null); setNewPw('');
    } catch (err: any) { toast(`❌ ${err.response?.data?.error || 'Could not change the password'}`); }
  };

  const remove = async () => {
    if (!delFor) return;
    try {
      await api.delete(`/auth/users/${delFor.id}`);
      setUsers(list => (list || []).filter(x => x.id !== delFor.id));
      toast(`Account "${delFor.username}" deleted`);
    } catch (err: any) { toast(`❌ ${err.response?.data?.error || 'Could not delete the user'}`); }
    setDelFor(null);
  };

  return (
    <Page>
      <PageHeader title="Users" subtitle="Login accounts and what each role can do" />

      {/* New account */}
      <section className="panel mb-5">
        <div className="panel-head"><h2 className="panel-title flex items-center gap-2"><UserPlus size={16} className="text-brand-600" />Create a user</h2></div>
        <form className="p-4 grid grid-cols-1 sm:grid-cols-[1fr_1fr_11rem_auto] gap-3 items-end"
          onSubmit={e => { e.preventDefault(); create(); }}>
          <div>
            <label className="field-label" htmlFor="nu">Username</label>
            <input id="nu" value={form.username} onChange={e => setForm({ ...form, username: e.target.value })} autoComplete="off" className="input" />
          </div>
          <div>
            <label className="field-label" htmlFor="np">Password</label>
            <div className="relative">
              <input id="np" type={showPw ? 'text' : 'password'} value={form.password} autoComplete="new-password"
                onChange={e => setForm({ ...form, password: e.target.value })} className="input pr-9" />
              <button type="button" onClick={() => setShowPw(v => !v)} aria-label={showPw ? 'Hide password' : 'Show password'}
                className="absolute right-1 top-1/2 -translate-y-1/2 w-7 h-7 inline-flex items-center justify-center text-ink-400 hover:text-ink-700">
                {showPw ? <EyeOff size={15} /> : <Eye size={15} />}
              </button>
            </div>
          </div>
          <div>
            <label className="field-label" htmlFor="nr">Role</label>
            <select id="nr" value={form.role} onChange={e => setForm({ ...form, role: e.target.value as Role })} className="select">
              {GROUPS.map(g => <option key={g.role} value={g.role}>{ROLE_LABEL[g.role]}</option>)}
            </select>
          </div>
          <button type="submit" disabled={saving || !form.username.trim() || form.password.length < 6} className="btn btn-primary">
            <UserPlus size={16} />{saving ? 'Creating…' : 'Create'}
          </button>
        </form>
        <p className="px-4 pb-3 -mt-1 text-xs text-ink-500">Passwords need at least 6 characters. Usernames are not case-sensitive at sign-in.</p>
      </section>

      {users === null && <div className="space-y-3">{[0, 1, 2].map(i => <Skeleton key={i} className="h-28" />)}</div>}

      {users && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {GROUPS.map(g => {
            const list = users.filter(u => u.role === g.role);
            return (
              <section key={g.role} className="panel">
                <div className="panel-head h-auto py-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className={`w-8 h-8 rounded-md inline-flex items-center justify-center shrink-0 ${g.tone}`}><g.icon size={16} /></span>
                    <div className="min-w-0">
                      <h2 className="panel-title">{g.title}</h2>
                      <p className="text-xs text-ink-500 truncate">{g.desc}</p>
                    </div>
                  </div>
                  <span className="tag bg-ink-100 text-ink-700 tabular-nums">{list.length}</span>
                </div>
                {list.length === 0 ? (
                  <p className="px-4 py-5 text-sm text-ink-400">No {g.title.toLowerCase()} yet.</p>
                ) : (
                  <ul className="divide-y divide-ink-100">
                    {list.map(u => {
                      const self = u.username === me;
                      return (
                        <li key={u.id} className="flex items-center gap-3 px-4 py-2.5">
                          <Avatar name={u.username} className="w-9 h-9 text-xs" />
                          <div className="flex-1 min-w-0">
                            <div className="text-sm font-medium text-ink-900 truncate">{u.username}{self && <span className="text-ink-400 font-normal"> (you)</span>}</div>
                            {u.created_at && <div className="text-xs text-ink-500">Created {new Date(u.created_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}</div>}
                          </div>
                          <select value={u.role} disabled={self} onChange={e => changeRole(u, e.target.value as Role)}
                            aria-label={`Role for ${u.username}`} className="select h-8 w-36 text-[13px]">
                            {GROUPS.map(x => <option key={x.role} value={x.role}>{ROLE_LABEL[x.role]}</option>)}
                          </select>
                          <button onClick={() => { setPwFor(u); setNewPw(''); }} title="Change password" aria-label={`Change password for ${u.username}`}
                            className="w-8 h-8 inline-flex items-center justify-center rounded-md text-ink-500 hover:text-brand-700 hover:bg-brand-50"><KeyRound size={15} /></button>
                          <button onClick={() => setDelFor(u)} disabled={self} title={self ? 'You cannot delete your own account' : 'Delete user'}
                            aria-label={`Delete ${u.username}`}
                            className="w-8 h-8 inline-flex items-center justify-center rounded-md text-ink-400 hover:text-red-700 hover:bg-red-50 disabled:opacity-30 disabled:pointer-events-none"><Trash2 size={15} /></button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            );
          })}
        </div>
      )}

      {pwFor && (
        <Dialog title={`Change password for ${pwFor.username}`} onClose={() => setPwFor(null)}
          footer={<>
            <button onClick={() => setPwFor(null)} className="btn btn-secondary">Cancel</button>
            <button onClick={resetPw} disabled={newPw.length < 6} className="btn btn-primary">Save password</button>
          </>}>
          <label className="field-label mt-2" htmlFor="rp">New password</label>
          <input id="rp" type="text" autoFocus value={newPw} onChange={e => setNewPw(e.target.value)} autoComplete="new-password" className="input" />
          <p className="text-xs text-ink-500 mt-1.5">At least 6 characters. They use it from their next sign-in.</p>
        </Dialog>
      )}

      {delFor && (
        <Dialog title={`Delete ${delFor.username}?`} tone="danger" onClose={() => setDelFor(null)}
          footer={<>
            <button onClick={() => setDelFor(null)} className="btn btn-secondary">Cancel</button>
            <button onClick={remove} className="btn btn-danger">Delete user</button>
          </>}>
          <p className="mt-1">This {ROLE_LABEL[delFor.role].toLowerCase()} account will no longer be able to sign in.</p>
        </Dialog>
      )}
    </Page>
  );
}
