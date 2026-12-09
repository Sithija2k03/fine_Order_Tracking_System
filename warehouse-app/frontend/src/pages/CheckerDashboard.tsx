import type React from 'react';
import { useState } from 'react';
import { useParams, useSearchParams, Link, useNavigate } from 'react-router-dom';
import api from '../api/index';
import { useLive } from '../lib/useLive';
import { deptLabel } from '../lib/dept';
import { useToast } from '../components/Toast';
import PersonSwitcher from '../components/PersonSwitcher';
import { Page, PageHeader, StatusBadge, DeliveryTag, EmptyState, Dialog, StatCard, ZoomAvatar, PRIORITY_TYPES } from '../components/ui';
import { photoUrl } from '../lib/photo';
import { RefreshCw, FileText, TriangleAlert, Search, CircleCheck, UserPlus, Inbox, PackageCheck, Users } from 'lucide-react';

interface Order {
  id: string;
  so_number: string;
  status: string;
  size: string;
  delivery_type: string;
  picker_name: string;
  checker1_name?: string;
  checker2_name?: string;
  needs_second_checker?: boolean;
  checker2_id?: string;
  checker_id?: string;
  lines_short?: number;
  lines_unchecked?: number;
  line_count?: number;
  customer_name?: string | null;
  order_date?: string;
}

interface CheckerData {
  checkerName: string;
  photoAt?: number | null;
  availableOrders: Order[];
  needSecondChecker: Order[];
  myOrders: Order[];
  myOrdersAsChecker2: Order[];
  doneOrders: Order[];
}
type ListKey = Exclude<keyof CheckerData, 'checkerName' | 'photoAt'>;

// Picker's notes from the digital sales order: items short or not ticked
function ShortNote({ o }: { o: Order }) {
  const link = (o.line_count || 0) > 0 && (
    <Link to={`/sheet/${o.id}`} className="inline-flex items-center gap-1.5 text-sm font-medium text-brand-700 hover:underline">
      <FileText size={14} /> View items ({o.line_count})
    </Link>
  );
  const warn = !!(o.lines_short || o.lines_unchecked);
  if (!link && !warn) return null;
  return (
    <div className="mt-2 space-y-2">
      {link}
      {warn && (
        <p className="flex items-start gap-2 bg-amber-50 border border-amber-200 text-amber-900 rounded-md px-2.5 py-2 text-xs">
          <TriangleAlert size={14} className="shrink-0 mt-px text-amber-600" />
          <span>
            {[o.lines_short ? `${o.lines_short} item${o.lines_short === 1 ? '' : 's'} picked short` : '',
              o.lines_unchecked ? `${o.lines_unchecked} not ticked by the picker` : ''].filter(Boolean).join(', ')}. Check these carefully.
          </span>
        </p>
      )}
    </div>
  );
}

function Modal({ orderId, soNumber, status, picker, onYes, onNo, onClose }: {
  orderId: string; soNumber: string; status?: string; picker?: string;
  onYes: (id: string) => void; onNo: (id: string) => void; onClose: () => void;
}) {
  return (
    <Dialog title={`Start checking ${soNumber}`} onClose={onClose}
      footer={<>
        <button onClick={() => onNo(orderId)} className="btn btn-secondary h-11 flex-1 sm:flex-none">Check alone</button>
        <button onClick={() => onYes(orderId)} className="btn btn-primary h-11 flex-1 sm:flex-none">Request 2nd checker</button>
      </>}>
      {status && status !== 'PICKED' && (
        <p className="mb-2 rounded-md border border-amber-200 bg-amber-50 text-amber-900 px-3 py-2">
          {status === 'PICKING' ? `${picker || 'The picker'} has not pressed Finish. Picking will be closed now.`
            : 'The picker has not marked this order as picked. You can still check it.'}
        </p>
      )}
      <p>Does this order need a second checker? If yes, it appears on the other checkers' screens until someone joins.</p>
    </Dialog>
  );
}

// ── Main Component ──────────────────────────────────────────────────
export default function CheckerDashboard() {
  const { id } = useParams<{ id: string }>();
  const [searchParams] = useSearchParams();
  const dept = searchParams.get('dept') || 'machinery';
  const toast = useToast();

  // Cached + refreshed every 8 s while the screen is visible
  const live = useLive<CheckerData>(`/checkers/${id}/orders`, 8000);
  const d = live.data;
  const availableOrders    = d?.availableOrders    ?? [];
  const needSecondChecker  = d?.needSecondChecker  ?? [];
  const myOrders           = d?.myOrders           ?? [];
  const myOrdersAsChecker2 = d?.myOrdersAsChecker2 ?? [];
  const doneOrders         = d?.doneOrders         ?? [];
  const checkerName        = d?.checkerName        ?? '';
  const [busy, setBusy] = useState<Set<string>>(new Set());

  // Modal state
  const [modalOrder, setModalOrder] = useState<{ id: string; so_number: string; status?: string; picker?: string } | null>(null);
  const [q, setQ] = useState('');

  // Move an order between lists instantly, then save; on failure reload the truth
  const navigate = useNavigate();
  const openSheet = (orderId: string) => navigate(`/checker/${id}/check/${orderId}?dept=${dept}`);

  const act = async (orderId: string, from: ListKey, to: ListKey, patch: Partial<Order>,
                     path: string, label: string, thenOpen = false) => {
    if (busy.has(orderId)) return;
    setBusy(b => new Set(b).add(orderId));
    live.mutate(prev => {
      const order = prev[from].find(o => o.id === orderId);
      if (!order) return prev;
      return { ...prev, [from]: prev[from].filter(o => o.id !== orderId), [to]: [{ ...order, ...patch }, ...prev[to]] };
    });
    try {
      await api.patch(`/orders/${orderId}/${path}`, { checker_id: id });
      toast(label);
      if (thenOpen) { openSheet(orderId); return; }
    } catch (err: any) {
      toast(`❌ ${err.response?.data?.error || 'Failed — please try again'}`);
    } finally {
      setBusy(b => { const n = new Set(b); n.delete(orderId); return n; });
      live.refresh();
    }
  };

  // Checker clicks Start Checking → show modal
  const handleStartChecking = (order: Order) => {
    setModalOrder({ id: order.id, so_number: order.so_number, status: order.status, picker: order.picker_name });
  };

  // Modal: No — just start normally
  const handleModalNo = (orderId: string) => {
    setModalOrder(null);
    act(orderId, 'availableOrders', 'myOrders', { status: 'CHECKING', needs_second_checker: false },
        'start-checking', 'Checking started', true);
  };

  // Modal: Yes — flag order as needing second checker, then start
  const handleModalYes = (orderId: string) => {
    setModalOrder(null);
    act(orderId, 'availableOrders', 'myOrders', { status: 'CHECKING', needs_second_checker: true },
        'start-checking-with-second', 'Checking started, waiting for a 2nd checker', true);
  };

  const startCheckingAsChecker2 = (orderId: string) =>
    act(orderId, 'needSecondChecker', 'myOrdersAsChecker2', {}, 'start-checking-2', 'Joined as 2nd checker', true);


  const card = (o: Order, opts: { tone?: string; badge: string; extra?: React.ReactNode; action: React.ReactNode }) => (
    <div key={o.id} className={`panel p-4 ${opts.tone || ''} ${PRIORITY_TYPES.includes(o.delivery_type) ? 'border-l-[3px] border-l-safety-400' : ''}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-lg font-semibold text-ink-900 tabular-nums">{o.so_number}</div>
          <div className="text-sm text-ink-500">Picked by {o.picker_name || '—'}</div>
        </div>
        <StatusBadge status={opts.badge} />
      </div>
      <div className="flex items-center gap-1.5 flex-wrap mt-2">
        {o.size && <span className="tag bg-ink-100 text-ink-700">Size {o.size}</span>}
        <DeliveryTag type={o.delivery_type} />
      </div>
      {opts.extra}
      <ShortNote o={o} />
      <div className="mt-3">{opts.action}</div>
    </div>
  );

  const section = (title: string, n: number, children: React.ReactNode) => (
    <section className="mb-6">
      <h2 className="text-sm font-semibold text-ink-700 mb-2 flex items-center gap-2">
        {title}{n > 0 && <span className="tag bg-ink-200 text-ink-700 tabular-nums">{n}</span>}
      </h2>
      {children}
    </section>
  );

  return (
    <Page>
      {modalOrder && (
        <Modal orderId={modalOrder.id} soNumber={modalOrder.so_number} status={modalOrder.status} picker={modalOrder.picker}
          onYes={handleModalYes} onNo={handleModalNo} onClose={() => setModalOrder(null)} />
      )}

      <PersonSwitcher role="checker" dept={dept} currentId={id} />

      <PageHeader
        back={<span className="mr-1"><ZoomAvatar name={checkerName} src={id ? photoUrl('checker', id, d?.photoAt) : null} caption={`Checker · ${deptLabel(dept)}`} className="w-14 h-14 text-base" /></span>}
        title={checkerName || 'Checker'}
        subtitle={`Checker · ${deptLabel(dept)}`}
        actions={
          <button onClick={live.refresh} className="btn btn-secondary" aria-label="Refresh">
            <RefreshCw size={15} className={live.loading ? 'animate-spin' : ''} /> Refresh
          </button>
        }
      />

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-3 mb-5">
        <StatCard compact label="Picked, ready" value={availableOrders.filter(o => o.status === 'PICKED').length} tone="sky" icon={<PackageCheck size={16} />} />
        <StatCard compact label="Need 2nd checker" value={needSecondChecker.length} tone="violet" icon={<Users size={16} />} />
        <StatCard compact label="Checking now" value={myOrders.length + myOrdersAsChecker2.length} tone="amber" icon={<Search size={16} />} />
        <StatCard compact label="Done today" value={doneOrders.length} tone="green" icon={<CircleCheck size={16} />} />
      </div>

      {live.error && (
        <div className="panel border-red-200 bg-red-50 text-red-800 px-4 py-3 mb-4 text-sm">Could not refresh: {live.error}</div>
      )}

      {needSecondChecker.length > 0 && section('Waiting for a 2nd checker', needSecondChecker.length,
        <div className="space-y-2.5">
          {needSecondChecker.map(o => card(o, {
            tone: 'border-violet-300', badge: 'CHECKING',
            extra: <p className="text-sm text-ink-600 mt-2">1st checker: <span className="font-medium text-ink-900">{o.checker1_name || '—'}</span></p>,
            action: (
              <button onClick={() => startCheckingAsChecker2(o.id)} disabled={busy.has(o.id)} className="btn btn-lg w-full bg-violet-700 text-white hover:bg-violet-800">
                <UserPlus size={18} /> Join as 2nd checker
              </button>
            ),
          }))}
        </div>
      )}

      {myOrders.length > 0 && section('You are checking', myOrders.length,
        <div className="space-y-2.5">
          {myOrders.map(o => card(o, {
            tone: 'border-indigo-300', badge: 'CHECKING',
            extra: o.needs_second_checker && (
              <p className="text-sm text-ink-600 mt-2">2nd checker: <span className="font-medium text-ink-900">{o.checker2_name || 'waiting for someone to join'}</span></p>
            ),
            action: (
              <button onClick={() => openSheet(o.id)} className="btn btn-primary btn-lg w-full">
                <FileText size={18} /> Open sales order to check
              </button>
            ),
          }))}
        </div>
      )}

      {myOrdersAsChecker2.length > 0 && section('You are the 2nd checker', myOrdersAsChecker2.length,
        <div className="space-y-2.5">
          {myOrdersAsChecker2.map(o => card(o, {
            tone: 'border-violet-300', badge: 'CHECKING',
            extra: <p className="text-sm text-ink-600 mt-2">1st checker: <span className="font-medium text-ink-900">{o.checker1_name || '—'}</span></p>,
            action: (
              <button onClick={() => openSheet(o.id)} className="btn btn-primary btn-lg w-full">
                <FileText size={18} /> Open sales order to check
              </button>
            ),
          }))}
        </div>
      )}

      {/* Every open order — whether or not the picker pressed start / finish */}
      <section className="mb-6">
        <h2 className="text-sm font-semibold text-ink-700 mb-2 flex items-center gap-2">
          Orders to check <span className="tag bg-ink-200 text-ink-700 tabular-nums">{availableOrders.length}</span>
        </h2>
        <div className="relative mb-2">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-400 pointer-events-none" />
          <input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Search SO number, customer or picker"
            aria-label="Search orders" className="input h-11 pl-9 text-base" />
        </div>
        {(() => {
          const t = q.trim().toLowerCase();
          const list = availableOrders.filter(o => !t || o.so_number.toLowerCase().includes(t)
            || (o.customer_name || '').toLowerCase().includes(t) || (o.picker_name || '').toLowerCase().includes(t));
          if (!list.length) return (
            <div className="panel"><EmptyState icon={<Inbox size={28} />} title={t ? 'No orders match this search' : 'No open orders'}
              hint={t ? 'Check the SO number.' : 'New orders appear here as soon as they are uploaded.'} /></div>
          );
          const today = new Date().toISOString().slice(0, 10);
          return (
            <ul className="panel divide-y divide-ink-200">
              {list.map(o => (
                <li key={o.id} className={`flex items-center gap-3 px-3 py-3 ${PRIORITY_TYPES.includes(o.delivery_type) ? 'shadow-[inset_3px_0_0_#FACC15]' : ''}`}>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-base font-semibold text-ink-900 tabular-nums">{o.so_number}</span>
                      {o.status === 'PICKED' ? <StatusBadge status="PICKED" />
                        : o.status === 'PICKING' ? <span className="tag bg-amber-100 text-amber-900">Still picking</span>
                        : <span className="tag bg-ink-100 text-ink-600">Not marked picked</span>}
                      {o.order_date && o.order_date !== today && <span className="tag bg-ink-100 text-ink-600">From {o.order_date.slice(8, 10)}/{o.order_date.slice(5, 7)}</span>}
                    </div>
                    <div className="text-sm text-ink-500 truncate mt-0.5">
                      {[o.picker_name ? `Picker: ${o.picker_name}` : 'No picker', o.customer_name].filter(Boolean).join(' · ')}
                    </div>
                    <div className="flex items-center gap-1.5 flex-wrap mt-1.5">
                      <DeliveryTag type={o.delivery_type} />
                      {(o.lines_short || 0) > 0 && <span className="tag bg-amber-50 text-amber-800 border border-amber-200">{o.lines_short} short</span>}
                    </div>
                  </div>
                  <button onClick={() => handleStartChecking(o)} disabled={busy.has(o.id)}
                    className={`btn h-11 px-3 shrink-0 ${o.status === 'PICKED' ? 'btn-primary' : 'btn-secondary'}`}>
                    <Search size={16} />Check
                  </button>
                </li>
              ))}
            </ul>
          );
        })()}
      </section>

      {doneOrders.length > 0 && section('Completed today', doneOrders.length,
        <div className="panel divide-y divide-ink-100">
          {doneOrders.map(o => (
            <div key={o.id} className="flex items-center gap-3 px-4 h-12">
              <span className="flex-1 text-sm font-medium text-ink-900 tabular-nums">{o.so_number}</span>
              <DeliveryTag type={o.delivery_type} />
              <StatusBadge status="DONE" />
            </div>
          ))}
        </div>
      )}
    </Page>
  );
}
