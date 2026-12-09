import { useState, useEffect, useRef } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Plus, Trash2, PackageSearch, ClipboardCheck, Camera, LoaderCircle } from 'lucide-react';
import { photoUrl, uploadPhoto, removePhoto, type PersonRole } from '../../lib/photo';
import api from '../../api/index';
import { deptLabel } from '../../lib/dept';
import { useToast } from '../../components/Toast';
import { useAuth } from '../../context/AuthContext';
import { NO_ACCESS } from '../../lib/permissions';
import { Page, PageHeader, EmptyState, Avatar } from '../../components/ui';

interface Picker { id: string; name: string; photo_at?: string | number | null; }
interface Checker { id: string; name: string; photo_at?: string | number | null; }

export default function AdminDashboard() {
  const { department } = useParams<{ department: string }>();
  const navigate = useNavigate();
  const toast = useToast();
  const { can } = useAuth();
  const canEdit = () => { if (can('team.edit')) return true; toast(NO_ACCESS, { type: 'error' }); return false; };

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

  // ── Profile photos ──
  const fileInput = useRef<HTMLInputElement>(null);
  const target = useRef<{ role: PersonRole; id: string; name: string } | null>(null);
  const [photoBusy, setPhotoBusy] = useState<string | null>(null);
  const setPhotoAt = (role: PersonRole, id: string, v: number | null) => {
    const upd = <T extends { id: string; photo_at?: string | number | null }>(l: T[]) => l.map(p => (p.id === id ? { ...p, photo_at: v } : p));
    if (role === 'picker') setPickers(upd); else setCheckers(upd);
  };
  const choosePhoto = (role: PersonRole, p: { id: string; name: string }) => {
    if (!canEdit()) return;
    target.current = { role, id: p.id, name: p.name };
    fileInput.current?.click();
  };
  const onFile = async (file?: File) => {
    const t = target.current;
    if (fileInput.current) fileInput.current.value = '';
    if (!file || !t) return;
    setPhotoBusy(t.id);
    try {
      const v = await uploadPhoto(t.role, t.id, file);
      setPhotoAt(t.role, t.id, v);
      toast(`Photo saved for ${t.name}`);
    } catch (err: any) {
      toast(`❌ ${err.response?.data?.error || err.message || 'Could not save the photo'}`);
    } finally { setPhotoBusy(null); }
  };
  const dropPhoto = async (role: PersonRole, p: { id: string; name: string }) => {
    if (!canEdit()) return;
    setPhotoBusy(p.id);
    try {
      await removePhoto(role, p.id);
      setPhotoAt(role, p.id, null);
      toast(`Photo removed for ${p.name}`);
    } catch { toast('❌ Could not remove the photo'); }
    finally { setPhotoBusy(null); }
  };

  const addPicker = async () => {
    if (!canEdit()) return;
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
    if (!canEdit()) return;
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
    if (!canEdit()) return;
    if (!confirm('Remove this picker?')) return;
    try {
      await api.delete(`/pickers/${id}`);
      showMessage('Picker removed');
      fetchData();
    } catch { showMessage('❌ Failed to remove picker'); }
  };

  const deleteChecker = async (id: string) => {
    if (!canEdit()) return;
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
          <h2 className="panel-title flex items-center gap-2"><span className={`w-7 h-7 rounded-md inline-flex items-center justify-center text-white ${isPicker ? 'bg-sky-600' : 'bg-violet-600'}`}><Icon size={15} /></span>{title}</h2>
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
          <ul className="divide-y divide-ink-100 max-h-[32rem] overflow-y-auto">
            {list.map(p => (
              <li key={p.id} className="flex items-center gap-3 px-4 py-2.5">
                <button onClick={() => choosePhoto(kind, p)} disabled={photoBusy === p.id}
                  title={p.photo_at ? 'Change photo' : 'Add photo'} aria-label={`${p.photo_at ? 'Change' : 'Add'} photo for ${p.name}`}
                  className="relative shrink-0 rounded-full group/ph">
                  <Avatar name={p.name} src={photoUrl(kind, p.id, p.photo_at)} className="w-11 h-11 text-sm" />
                  <span className={`absolute inset-0 rounded-full inline-flex items-center justify-center bg-ink-950/45 text-white transition-opacity
                    ${photoBusy === p.id ? 'opacity-100' : 'opacity-0 group-hover/ph:opacity-100'}`}>
                    {photoBusy === p.id ? <LoaderCircle size={16} className="animate-spin" /> : <Camera size={16} />}
                  </span>
                  {!p.photo_at && photoBusy !== p.id && (
                    <span className="absolute -right-0.5 -bottom-0.5 w-5 h-5 rounded-full bg-brand-600 text-white ring-2 ring-white inline-flex items-center justify-center">
                      <Camera size={11} />
                    </span>
                  )}
                </button>
                <span className="flex-1 min-w-0">
                  <span className="block text-sm font-medium text-ink-900 truncate">{p.name}</span>
                  <span className="block text-xs text-ink-500">
                    {p.photo_at ? (
                      <>Photo added · <button onClick={() => dropPhoto(kind, p)} disabled={photoBusy === p.id} className="text-ink-500 hover:text-red-700 underline underline-offset-2">remove</button></>
                    ) : (
                      <button onClick={() => choosePhoto(kind, p)} className="text-brand-700 hover:underline">Add photo</button>
                    )}
                  </span>
                </span>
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
        subtitle={`${deptLabel(dept)} department · tap a picture to add or change a photo`}
        actions={<button onClick={() => navigate(`/admin/${dept}/orders`)} className="btn btn-secondary">Go to orders</button>}
      />
      <input ref={fileInput} type="file" accept="image/*" className="hidden" onChange={e => onFile(e.target.files?.[0])} />
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {section('picker')}
        {section('checker')}
      </div>
    </Page>
  );
}
