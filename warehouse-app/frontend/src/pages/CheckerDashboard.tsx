import type React from 'react';
import { useState } from 'react';
import { useParams, useSearchParams, Link } from 'react-router-dom';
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

function Modal({ orderId, soNumber, onYes, onNo, onClose }: {
  orderId: string; soNumber: string; onYes: (id: string) => void; onNo: (id: string) => void; onClose: () => void;
}) {
  return (
    <Dialog title={`Start checking ${soNumber}`} onClose={onClose}
      footer={<>
        <button onClick={() => onNo(orderId)} className="btn btn-secondary h-11 flex-1 sm:flex-none">Check alone</button>
        <button onClick={() => onYes(orderId)} className="btn btn-primary h-11 flex-1 sm:flex-none">Request 2nd checker</button>
      </>}>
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
  const [modalOrder, setModalOrder] = useState<{ id: string; so_number: string } | null>(null);

  // Move an order between lists instantly, then save; on failure reload the truth
  const act = async (orderId: string, from: ListKey, to: ListKey, patch: Partial<Order>,
                     path: string, label: string) => {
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
    } catch (err: any) {
      toast(`❌ ${err.response?.data?.error || 'Failed — please try again'}`);
    } finally {
      setBusy(b => { const n = new Set(b); n.delete(orderId); return n; });
      live.refresh();
    }
  };

  // Checker clicks Start Checking → show modal
  const handleStartChecking = (order: Order) => {
    setModalOrder({ id: order.id, so_number: order.so_number });
  };

  // Modal: No — just start normally
  const handleModalNo = (orderId: string) => {
    setModalOrder(null);
    act(orderId, 'availableOrders', 'myOrders', { status: 'CHECKING', needs_second_checker: false },
        'start-checking', 'Checking started');
  };

  // Modal: Yes — flag order as needing second checker, then start
  const handleModalYes = (orderId: string) => {
    setModalOrder(null);
    act(orderId, 'availableOrders', 'myOrders', { status: 'CHECKING', needs_second_checker: true },
        'start-checking-with-second', 'Checking started, waiting for a 2nd checker');
  };

  const endChecking = (orderId: string) =>
    act(orderId, 'myOrders', 'doneOrders', { status: 'DONE' }, 'end-checking', 'Order completed');

  const startCheckingAsChecker2 = (orderId: string) =>
    act(orderId, 'needSecondChecker', 'myOrdersAsChecker2', {}, 'start-checking-2', 'Joined as 2nd checker');

  const endCheckingAsChecker2 = (orderId: string) =>
    act(orderId, 'myOrdersAsChecker2', 'doneOrders', { status: 'DONE' }, 'end-checking-2', 'Order completed');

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
        <Modal orderId={modalOrder.id} soNumber={modalOrder.so_number}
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
        <StatCard compact label="Ready to check" value={availableOrders.length} tone="sky" icon={<PackageCheck size={16} />} />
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
              <button onClick={() => endChecking(o.id)} disabled={busy.has(o.id)} className="btn btn-success btn-lg w-full">
                <CircleCheck size={18} /> Finish checking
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
              <button onClick={() => endCheckingAsChecker2(o.id)} disabled={busy.has(o.id)} className="btn btn-success btn-lg w-full">
                <CircleCheck size={18} /> Finish 2nd check
              </button>
            ),
          }))}
        </div>
      )}

      {section('Ready to check', availableOrders.length,
        availableOrders.length === 0 ? (
          <div className="panel">
            <EmptyState icon={<Inbox size={28} />} title="Nothing ready to check" hint="Orders appear here as soon as a picker finishes." />
          </div>
        ) : (
          <div className="space-y-2.5">
            {availableOrders.map(o => card(o, {
              badge: 'PICKED',
              action: (
                <button onClick={() => handleStartChecking(o)} disabled={busy.has(o.id)} className="btn btn-primary btn-lg w-full">
                  <Search size={18} /> Start checking
                </button>
              ),
            }))}
          </div>
        )
      )}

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
