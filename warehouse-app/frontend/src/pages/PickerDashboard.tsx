import { useEffect, useState } from 'react';
import { useParams, useSearchParams, useNavigate } from 'react-router-dom';
import api from '../api/index';
import { useLive } from '../lib/useLive';
import { deptLabel } from '../lib/dept';
import { useToast } from '../components/Toast';
import PersonSwitcher from '../components/PersonSwitcher';
import { Page, PageHeader, StatusBadge, DeliveryTag, EmptyState, Skeleton, StatCard, ZoomAvatar, PRIORITY_TYPES } from '../components/ui';
import { photoUrl } from '../lib/photo';
import { RefreshCw, FileText, Play, Inbox, ListTodo, PackageSearch, CircleCheck, Search, Timer, X } from 'lucide-react';

interface Order {
  id: string;
  so_number: string;
  status: string;
  size: string;
  delivery_type: string;
  customer_name?: string | null;
  line_count?: number;
  lines_done?: number;
  lines_short?: number;
  order_date?: string;
  picker_start?: string | null;
}

export default function PickerDashboard() {
  const { id } = useParams<{ id: string }>();
  const [searchParams] = useSearchParams();
  const dept = searchParams.get('dept') || 'machinery';
  const navigate = useNavigate();

  const toast = useToast();

  // Cached + auto-refreshing every 10 s, so new assignments appear on their own
  const live = useLive<{ pickerName: string; photoAt?: number | null; orders: Order[] }>(`/pickers/${id}/orders`, 10000);
  const orders = live.data?.orders ?? [];
  const pickerName = live.data?.pickerName ?? '';
  const [busy, setBusy] = useState<Set<string>>(new Set());

  const [q, setQ] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30000); return () => clearInterval(t); }, []);

  // Start / finish one or many orders. Status changes show instantly; the server call runs behind it.
  const run = async (ids: string[], action: 'start' | 'finish') => {
    ids = ids.filter(x => !busy.has(x));
    if (!ids.length) return;
    const next = action === 'start' ? 'PICKING' : 'PICKED';
    const before = new Map(orders.map(o => [o.id, o]));
    setBusy(b => new Set([...b, ...ids]));
    live.mutate(d => ({ ...d, orders: d.orders.map(o => (ids.includes(o.id)
      ? { ...o, status: next, picker_start: action === 'start' ? new Date().toISOString() : o.picker_start } : o)) }));
    try {
      const r = await api.post('/orders/picking-bulk', { picker_id: id, ids, action });
      const n = r.data.updated as number;
      toast(action === 'start'
        ? `Picking started${n > 1 ? ` for ${n} orders` : ''}`
        : `${n} order${n === 1 ? '' : 's'} picked`);
      setSelected(new Set());
    } catch (err: any) {
      live.mutate(d => ({ ...d, orders: d.orders.map(o => before.get(o.id) || o) }));
      toast(`❌ ${err.response?.data?.error || 'Failed — please try again'}`);
    } finally {
      setBusy(b => { const n = new Set(b); ids.forEach(x => n.delete(x)); return n; });
      live.refresh();
    }
  };
  const openSheet = (orderId: string) => navigate(`/picker/${id}/pick/${orderId}?dept=${dept}`);
  const meta = (o: Order) => (
    <span className="inline-flex items-center gap-1.5 flex-wrap">
      {o.size && <span className="tag bg-ink-100 text-ink-700">Size {o.size}</span>}
      <DeliveryTag type={o.delivery_type} />
    </span>
  );
  const edge = (o: Order) => (PRIORITY_TYPES.includes(o.delivery_type) ? 'shadow-[inset_3px_0_0_#FACC15]' : '');

  const assigned = orders.filter(o => o.status === 'ASSIGNED');
  const picking  = orders.filter(o => o.status === 'PICKING');
  const done     = orders.filter(o => ['PICKED', 'CHECKING', 'DONE'].includes(o.status));
  const term = q.trim().toLowerCase();
  const match = (o: Order) => !term || o.so_number.toLowerCase().includes(term) || (o.customer_name || '').toLowerCase().includes(term);
  const open = [...picking, ...assigned].filter(match);
  const doneShown = done.filter(match);

  const toggle = (oid: string) => setSelected(s => { const n = new Set(s); n.has(oid) ? n.delete(oid) : n.add(oid); return n; });
  const allSelected = open.length > 0 && open.every(o => selected.has(o.id));
  const selOrders = orders.filter(o => selected.has(o.id));
  const canStart = selOrders.filter(o => o.status === 'ASSIGNED').map(o => o.id);
  const canFinish = selOrders.filter(o => ['ASSIGNED', 'PICKING'].includes(o.status)).map(o => o.id);

  const elapsed = (o: Order) => {
    if (!o.picker_start) return '';
    const m = Math.max(0, Math.round((now - new Date(o.picker_start).getTime()) / 60000));
    return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
  };
  const today = new Date().toISOString().slice(0, 10);

  return (
    <Page>
      <PersonSwitcher role="picker" dept={dept} currentId={id} />

      <PageHeader
        back={<span className="mr-1"><ZoomAvatar name={pickerName} src={id ? photoUrl('picker', id, live.data?.photoAt) : null} caption={`Picker · ${deptLabel(dept)}`} className="w-14 h-14 text-base" /></span>}
        title={pickerName || 'Picker'}
        subtitle={`Picker · ${deptLabel(dept)}`}
        actions={
          <button onClick={live.refresh} className="btn btn-secondary" aria-label="Refresh">
            <RefreshCw size={15} className={live.loading ? 'animate-spin' : ''} /> Refresh
          </button>
        }
      />

      <div className="grid grid-cols-3 gap-2 sm:gap-3 mb-4">
        <StatCard compact label="To pick" value={assigned.length} tone="sky" icon={<ListTodo size={16} />} />
        <StatCard compact label="Picking now" value={picking.length} tone="amber" icon={<PackageSearch size={16} />} />
        <StatCard compact label="Completed" value={done.length} tone="green" icon={<CircleCheck size={16} />} />
      </div>

      {live.error && (
        <div className="panel border-red-200 bg-red-50 text-red-800 px-4 py-3 mb-4 text-sm">Could not refresh: {live.error}</div>
      )}

      <div className="relative mb-3">
        <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-400 pointer-events-none" />
        <input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Search SO number or customer"
          aria-label="Search orders" className="input h-11 pl-9 text-base" />
      </div>

      {/* Open orders — tick several and start / finish together */}
      <section className="panel mb-5">
        <div className="flex items-center gap-3 px-3 h-11 border-b border-ink-200 bg-ink-50 rounded-t-lg">
          <label className="flex items-center gap-3 text-sm text-ink-700 flex-1">
            <input type="checkbox" checked={allSelected} disabled={!open.length}
              onChange={() => setSelected(allSelected ? new Set() : new Set(open.map(o => o.id)))} className="w-5 h-5" />
            Open orders <span className="tabular-nums text-ink-500">({open.length})</span>
          </label>
        </div>

        {live.loading && <div className="p-3"><Skeleton className="h-24" /></div>}
        {!live.loading && open.length === 0 && (
          <EmptyState icon={<Inbox size={28} />} title={term ? 'No open orders match this search' : 'No orders to pick'}
            hint={term ? undefined : 'New assignments appear here automatically.'} />
        )}

        <ul className="divide-y divide-ink-200">
          {open.map(o => {
            const isSel = selected.has(o.id);
            const isPicking = o.status === 'PICKING';
            return (
              <li key={o.id} className={`flex items-center gap-3 px-3 py-3 ${edge(o)} ${isSel ? 'bg-brand-50' : ''}`}>
                <input type="checkbox" checked={isSel} onChange={() => toggle(o.id)} className="w-5 h-5 shrink-0" aria-label={`Select ${o.so_number}`} />
                <div className="flex-1 min-w-0" onClick={() => toggle(o.id)}>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-base font-semibold text-ink-900 tabular-nums">{o.so_number}</span>
                    {isPicking
                      ? <span className="tag bg-amber-100 text-amber-900"><Timer size={11} />Picking · {elapsed(o) || 'just now'}</span>
                      : <StatusBadge status="ASSIGNED" />}
                    {o.order_date && o.order_date !== today && <span className="tag bg-ink-100 text-ink-600">From {o.order_date.slice(8, 10)}/{o.order_date.slice(5, 7)}</span>}
                  </div>
                  {o.customer_name && <div className="text-sm text-ink-500 truncate mt-0.5">{o.customer_name}</div>}
                  <div className="flex items-center gap-2 mt-1.5 flex-wrap">
                    {meta(o)}
                    {(o.line_count || 0) > 0 && (
                      <button onClick={e => { e.stopPropagation(); openSheet(o.id); }}
                        className="inline-flex items-center gap-1 text-xs font-medium text-brand-700 hover:underline">
                        <FileText size={13} />{o.line_count} items
                      </button>
                    )}
                  </div>
                </div>
                {isPicking ? (
                  <button onClick={() => run([o.id], 'finish')} disabled={busy.has(o.id)} className="btn btn-success h-11 px-3 shrink-0">
                    <CircleCheck size={17} />Finish
                  </button>
                ) : (
                  <button onClick={() => run([o.id], 'start')} disabled={busy.has(o.id)} className="btn btn-primary h-11 px-3 shrink-0">
                    <Play size={15} className="fill-current" />Start
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      {doneShown.length > 0 && (
        <section className="mb-6">
          <h2 className="text-sm font-semibold text-ink-700 mb-2">Completed</h2>
          <div className="panel divide-y divide-ink-100">
            {doneShown.map(o => (
              <div key={o.id} className="flex items-center gap-3 px-4 h-12">
                <span className="flex-1 text-sm font-medium text-ink-900 tabular-nums">{o.so_number}</span>
                <DeliveryTag type={o.delivery_type} />
                <StatusBadge status={o.status} />
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Selection bar */}
      {selected.size > 0 && (
        <div className="fixed inset-x-0 lg:left-56 bottom-[calc(4rem+env(safe-area-inset-bottom))] lg:bottom-4 z-40 px-3 pb-2 lg:pb-0">
          <div className="max-w-2xl mx-auto bg-ink-900 text-white rounded-lg shadow-pop p-2 flex items-center gap-2">
            <button onClick={() => setSelected(new Set())} aria-label="Clear selection"
              className="w-10 h-10 shrink-0 inline-flex items-center justify-center rounded-md text-ink-300 hover:bg-white/10"><X size={18} /></button>
            <span className="text-sm mr-auto"><b className="font-semibold tabular-nums">{selected.size}</b> selected</span>
            <button onClick={() => run(canStart, 'start')} disabled={!canStart.length}
              className="btn h-11 bg-white text-ink-900 hover:bg-ink-100 disabled:opacity-40">
              <Play size={15} className="fill-current" />Start{canStart.length ? ` (${canStart.length})` : ''}
            </button>
            <button onClick={() => run(canFinish, 'finish')} disabled={!canFinish.length}
              className="btn h-11 btn-success disabled:opacity-40">
              <CircleCheck size={16} />Finish{canFinish.length ? ` (${canFinish.length})` : ''}
            </button>
          </div>
        </div>
      )}
    </Page>
  );
}
