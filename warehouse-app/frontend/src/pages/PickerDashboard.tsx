import { useState } from 'react';
import { useParams, useSearchParams, useNavigate } from 'react-router-dom';
import api from '../api/index';
import { useLive } from '../lib/useLive';
import { deptLabel } from '../lib/dept';
import { useToast } from '../components/Toast';
import PersonSwitcher from '../components/PersonSwitcher';
import { Page, PageHeader, StatusBadge, DeliveryTag, EmptyState, Skeleton, StatCard, ZoomAvatar, PRIORITY_TYPES } from '../components/ui';
import { photoUrl } from '../lib/photo';
import { RefreshCw, FileText, Play, Inbox, ListTodo, PackageSearch, CircleCheck } from 'lucide-react';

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

  // Status changes show instantly; the server call runs behind it
  const act = async (orderId: string, path: string, next: string, prev: string, label: string) => {
    if (busy.has(orderId)) return;
    setBusy(b => new Set(b).add(orderId));
    live.mutate(d => ({ ...d, orders: d.orders.map(o => (o.id === orderId ? { ...o, status: next } : o)) }));
    try {
      await api.patch(`/orders/${orderId}/${path}`, { picker_id: id });
      toast(label);
      return true;
    } catch (err: any) {
      live.mutate(d => ({ ...d, orders: d.orders.map(o => (o.id === orderId ? { ...o, status: prev } : o)) }));
      toast(`❌ ${err.response?.data?.error || 'Failed — please try again'}`);
      return false;
    } finally {
      setBusy(b => { const n = new Set(b); n.delete(orderId); return n; });
      live.refresh();
    }
  };
  const openSheet = (orderId: string) => navigate(`/picker/${id}/pick/${orderId}?dept=${dept}`);
  // Start picking → straight into the digital sales order when it has an item list
  const startPicking = async (orderId: string) => {
    const ok = await act(orderId, 'start-picking', 'PICKING', 'ASSIGNED', 'Picking started');
    if (ok) openSheet(orderId);    // always pop up the digital sales order
  };

  const assigned = orders.filter(o => o.status === 'ASSIGNED');
  const picking  = orders.filter(o => o.status === 'PICKING');
  const done     = orders.filter(o => ['PICKED', 'CHECKING', 'DONE'].includes(o.status));

  const meta = (o: Order) => (
    <div className="flex items-center gap-1.5 flex-wrap">
      {o.size && <span className="tag bg-ink-100 text-ink-700">Size {o.size}</span>}
      <DeliveryTag type={o.delivery_type} />
    </div>
  );
  const edge = (o: Order) => (PRIORITY_TYPES.includes(o.delivery_type) ? 'border-l-[3px] border-l-safety-400' : '');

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

      {/* Today at a glance */}
      <div className="grid grid-cols-3 gap-2 sm:gap-3 mb-5">
        <StatCard compact label="To pick" value={assigned.length} tone="sky" icon={<ListTodo size={16} />} />
        <StatCard compact label="In progress" value={picking.length} tone="amber" icon={<PackageSearch size={16} />} />
        <StatCard compact label="Completed" value={done.length} tone="green" icon={<CircleCheck size={16} />} />
      </div>

      {live.error && (
        <div className="panel border-red-200 bg-red-50 text-red-800 px-4 py-3 mb-4 text-sm">Could not refresh: {live.error}</div>
      )}

      {picking.length > 0 && (
        <section className="mb-6">
          <h2 className="text-sm font-semibold text-ink-700 mb-2">In progress</h2>
          <div className="space-y-2.5">
            {picking.map(o => {
              const pct = Math.round(((o.lines_done || 0) / (o.line_count || 1)) * 100);
              return (
                <div key={o.id} className={`panel p-4 border-amber-300 ${edge(o)}`}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-lg font-semibold text-ink-900 tabular-nums">{o.so_number}</div>
                      {o.customer_name && <div className="text-sm text-ink-500 truncate">{o.customer_name}</div>}
                    </div>
                    <StatusBadge status="PICKING" />
                  </div>
                  <div className="mt-2">{meta(o)}</div>
                  {(o.line_count || 0) > 0 && (
                    <div className="flex items-center gap-3 mt-3 text-sm">
                      <div className="flex-1 h-1.5 bg-ink-100 rounded-full overflow-hidden">
                        <div className="h-full bg-green-600 transition-all" style={{ width: `${pct}%` }} />
                      </div>
                      <span className="text-ink-700 tabular-nums shrink-0">{o.lines_done || 0} of {o.line_count} items</span>
                    </div>
                  )}
                  <button onClick={() => openSheet(o.id)} className="btn btn-primary btn-lg w-full mt-3">
                    <FileText size={18} /> Continue picking
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {assigned.length > 0 && (
        <section className="mb-6">
          <h2 className="text-sm font-semibold text-ink-700 mb-2">Assigned to you</h2>
          <div className="space-y-2.5">
            {assigned.map(o => (
              <div key={o.id} className={`panel p-4 ${edge(o)}`}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-lg font-semibold text-ink-900 tabular-nums">{o.so_number}</div>
                    {o.customer_name && <div className="text-sm text-ink-500 truncate">{o.customer_name}</div>}
                  </div>
                  <button onClick={() => openSheet(o.id)} className="btn btn-sm btn-ghost text-brand-700 shrink-0">
                    {(o.line_count || 0) > 0 ? `${o.line_count} item${o.line_count === 1 ? '' : 's'}` : 'View order'}
                  </button>
                </div>
                <div className="mt-2">{meta(o)}</div>
                <button onClick={() => startPicking(o.id)} disabled={busy.has(o.id)} className="btn btn-primary btn-lg w-full mt-3">
                  <Play size={17} className="fill-current" /> Start picking
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {done.length > 0 && (
        <section className="mb-6">
          <h2 className="text-sm font-semibold text-ink-700 mb-2">Completed today</h2>
          <div className="panel divide-y divide-ink-100">
            {done.map(o => (
              <div key={o.id} className="flex items-center gap-3 px-4 h-12">
                <span className="flex-1 text-sm font-medium text-ink-900 tabular-nums">{o.so_number}</span>
                <DeliveryTag type={o.delivery_type} />
                <StatusBadge status={o.status} />
              </div>
            ))}
          </div>
        </section>
      )}

      {live.loading && <Skeleton className="h-32" />}

      {!live.loading && orders.length === 0 && (
        <div className="panel">
          <EmptyState icon={<Inbox size={30} />} title="No orders assigned yet"
            hint="New assignments appear here automatically." />
        </div>
      )}
    </Page>
  );
}
