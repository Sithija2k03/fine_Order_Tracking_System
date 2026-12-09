import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import api from '../api/index';
import { getRememberedDept, isDept } from '../lib/dept';
import { ArrowLeft, CircleAlert } from 'lucide-react';

const adminHome = () => { const d = getRememberedDept(); return isDept(d) ? `/admin/${d}/orders` : '/admin'; };

export default function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleLogin = async () => {
  if (!username || !password) {
    setError('Please enter username and password');
    return;
  }
  setLoading(true);
  setError('');
  try {
    const res = await api.post('/auth/login', { username, password });
    
    if (!res.data.token) {
      setError('No token received from server');
      return;
    }

    // Save token manually as extra safety
    localStorage.setItem('token', res.data.token);
    
    const role = res.data.role || 'admin';
    login(res.data.token, res.data.username, role);
    // Each role lands on its own main screen
    navigate(role === 'picker' ? '/pickers' : adminHome());
  } catch (err) {
    console.error('Login failed:', err);
    setError('Invalid username or password');
  } finally {
    setLoading(false);
  }
};

  const FLOW = ['Upload the sales order report', 'Assign orders to pickers', 'Pick against the digital sales order', 'Check and close the order', 'Collect picker sign-off'];

  return (
    <div className="min-h-screen grid lg:grid-cols-[minmax(0,1fr)_480px] bg-canvas">
      {/* Context panel (desktop) */}
      <section className="hidden lg:flex flex-col justify-between bg-ink-900 text-ink-200 p-10">
        <div className="flex items-center gap-3">
          <span className="w-9 h-9 rounded-md bg-safety-400 text-ink-950 font-bold inline-flex items-center justify-center">F</span>
          <span className="leading-tight">
            <span className="block text-white font-semibold">FINE Enterprises</span>
            <span className="block text-sm text-ink-400">Warehouse order tracking</span>
          </span>
        </div>
        <div className="max-w-md">
          <h2 className="text-3xl font-semibold text-white leading-tight">Every sales order, from report to sign-off.</h2>
          <ol className="mt-8 space-y-0">
            {FLOW.map((f, i) => (
              <li key={f} className="flex items-center gap-4 py-3 border-t border-white/10 text-sm">
                <span className="w-6 text-ink-400 tabular-nums">{i + 1}</span>
                <span className="text-ink-100">{f}</span>
              </li>
            ))}
          </ol>
        </div>
        <p className="text-xs text-ink-500">Machinery and Accessories departments</p>
      </section>

      {/* Sign-in form */}
      <section className="flex items-center justify-center p-5">
        <div className="w-full max-w-sm">
          <div className="lg:hidden flex items-center gap-3 mb-8">
            <span className="w-9 h-9 rounded-md bg-safety-400 text-ink-950 font-bold inline-flex items-center justify-center">F</span>
            <span className="leading-tight">
              <span className="block text-ink-900 font-semibold">FINE Enterprises</span>
              <span className="block text-sm text-ink-500">Warehouse order tracking</span>
            </span>
          </div>

          <h1 className="text-xl font-semibold text-ink-900">Sign in</h1>
          <p className="text-sm text-ink-500 mt-1">Use your admin, checker or picker account.</p>

          <form className="mt-6 space-y-4" onSubmit={e => { e.preventDefault(); handleLogin(); }}>
            <div>
              <label htmlFor="u" className="field-label">Username</label>
              <input id="u" type="text" autoComplete="username" value={username}
                onChange={e => setUsername(e.target.value)} className="input h-11 text-base" />
            </div>
            <div>
              <label htmlFor="p" className="field-label">Password</label>
              <input id="p" type="password" autoComplete="current-password" value={password}
                onChange={e => setPassword(e.target.value)} className="input h-11 text-base" />
            </div>

            {error && (
              <div role="alert" className="flex items-center gap-2 border border-red-200 bg-red-50 text-red-800 px-3 py-2 rounded-md text-sm">
                <CircleAlert size={16} className="shrink-0" />{error}
              </div>
            )}

            <button type="submit" disabled={loading} className="btn btn-primary w-full h-11">
              {loading ? 'Signing in…' : 'Sign in'}
            </button>
          </form>

          <button onClick={() => navigate('/')} className="btn btn-ghost w-full mt-3">
            <ArrowLeft size={16} /> Back to picker and checker screens
          </button>
        </div>
      </section>
    </div>
  );
}
