import { useState, useEffect } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Plus, Trash2, PackageSearch, ClipboardCheck } from 'lucide-react';
import api from '../../api/index';
import { deptLabel } from '../../lib/dept';
import { useToast } from '../../components/Toast';
import { Page, PageHeader, EmptyState, Initials } from '../../components/ui';

interface Picker { id: string; name: string; }
interface Checker { id: string; name: string; }

export default function AdminDashboard() {
  const { department } = useParams<{ department: string }>();
  const navigate = useNavigate();
  const toast = useToast();

  const [pickers, setPickers] = useState<Picker[]>([]);
  const [checkers, setCheckers] = useState<Checker[]>([]);
  const [newPicker, setNewPicker] = useState('');
  const [newChecker, setNewChecker] = useState('');
  const [loading, setLoading] = useState(false);
  const dept = department || 'machinery';

  useEffect(() => { fetchData(); }, [department]);

  const fetchData = async () => {
    try {
      const [p, c] = await Promise.all([
        api.get(`/pickers?department=${dept}`),
        api.get(`/checkers?department=${dept}`)
      ]);
      setPickers(p.data);
      setCheckers(c.data);
    } catch (err) { console.error(err); }
  };

  const showMessage = (msg: string) => toast(msg);

  const addPicker = async () => {
    if (!newPicker.trim()) return;
    setLoading(true);
    try {
      await api.post('/pickers', { name: newPicker.trim(), department: dept });
      setNewPicker('');
      showMessage('Picker added successfully');
      fetchData();
    } catch { showMessage('❌ Failed to add picker'); }
    finally { setLoading(false); }
  };

  const addChecker = async () => {
    if (!newChecker.trim()) return;
    setLoading(true);
    try {
      await api.post('/checkers', { name: newChecker.trim(), department: dept });
      setNewChecker('');
      showMessage('Checker added successfully');
      fetchData();
    } catch { showMessage('❌ Failed to add checker'); }
    finally { setLoading(false); }
  };

  const deletePicker = async (id: string) => {
    if (!confirm('Remove this picker?')) return;
    try {
      await api.delete(`/pickers/${id}`);
      showMessage('Picker removed');
      fetchData();
    } catch { showMessage('❌ Failed to remove picker'); }
  };

  const deleteChecker = async (id: string) => {
    if (!confirm('Remove this checker?')) return;
    try {
      await api.delete(`/checkers/${id}`);
      showMessage('Checker removed');
      fetchData();
    } catch { showMessage('❌ Failed to remove checker'); }
  };

  const section = (kind: 'picker' | 'checker') => {
    const isPicker = kind === 'picker';
    const list = isPicker ? pickers : checkers;
    const value = isPicker ? newPicker : newChecker;
    const setValue = isPicker ? setNewPicker : setNewChecker;
    const add = isPicker ? addPicker : addChecker;
    const remove = isPicker ? deletePicker : deleteChecker;
    const Icon = isPicker ? PackageSearch : ClipboardCheck;
    const title = isPicker ? 'Pickers' : 'Checkers';
    return (
      <section className="panel flex flex-col">
        <div className="panel-head">
          <h2 className="panel-title flex items-center gap-2"><Icon size={16} className="text-ink-500" />{title}</h2>
          <span className="text-xs text-ink-500 tabular-nums">{list.length} people</span>
        </div>
        <form className="flex gap-2 p-3 border-b border-ink-100" onSubmit={e => { e.preventDefault(); add(); }}>
          <input type="text" value={value} onChange={e => setValue(e.target.value)}
            placeholder={`New ${kind} name`} aria-label={`New ${kind} name`} className="input flex-1" />
          <button type="submit" disabled={loading || !value.trim()} className="btn btn-primary"><Plus size={16} />Add</button>
        </form>
        {list.length === 0 ? (
          <EmptyState title={`No ${kind}s yet`} hint={`Add the first ${kind} above.`} />
        ) : (
          <ul className="divide-y divide-ink-100 max-h-[26rem] overflow-y-auto">
            {list.map(p => (
              <li key={p.id} className="flex items-center gap-3 px-4 h-12 group">
                <Initials name={p.name} className="w-7 h-7 text-xs" />
                <span className="flex-1 text-sm text-ink-900">{p.name}</span>
                <button onClick={() => remove(p.id)} title={`Remove ${p.name}`} aria-label={`Remove ${p.name}`}
                  className="w-8 h-8 inline-flex items-center justify-center rounded-md text-ink-400 hover:text-red-700 hover:bg-red-50">
                  <Trash2 size={15} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    );
  };

  return (
    <Page>
      <PageHeader
        title="Team"
        subtitle={`${deptLabel(dept)} department · pickers and checkers`}
        actions={<button onClick={() => navigate(`/admin/${dept}/orders`)} className="btn btn-secondary">Go to orders</button>}
      />
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {section('picker')}
        {section('checker')}
      </div>
    </Page>
  );
}
