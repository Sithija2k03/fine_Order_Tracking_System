import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import api from '../../api/index';
import UploadOrdersModal from './UploadOrdersModal';
import { useLive } from '../../lib/useLive';
import { deptLabel as labelFor } from '../../lib/dept';
import { useToast } from '../../components/Toast';
import { downloadSignoffReport } from '../../lib/exportReport';
import { useAuth } from '../../context/AuthContext';
import { NO_ACCESS } from '../../lib/permissions';
import { Page, StatusBadge, DeliveryTag, Dialog, EmptyState, Skeleton, StatCard, PRIORITY_TYPES } from '../../components/ui';
import {
  Upload, PenLine, Download, Plus, Search, ArrowUpDown, ArrowUp, ArrowDown, Trash2, Undo2, Ban, X, Zap,
  ChevronRight, FileText, TriangleAlert, Sparkles, CircleCheck, Hourglass, Inbox,
  ClipboardList, PackageSearch, PackageCheck, Printer,
} from 'lucide-react';

interface Order {
  id: string;
  so_number: string;
  status: string;
  size: string;
  delivery_type: string;
  picker_id: string | null;
  picker_name: string;
  checker_name: string;
  checker2_name: string;
  needs_second_checker: boolean;
  picker_start: string;
  picker_end: string;
  checker_start: string;
  checker_end: string;
  picking_time: string;
  idle_time: string;
  checking_time: string;
  total_time: string;
  created_at: string;
  approved: boolean;
  approved_by_name: string;
  approved_at: string;
  cancelled_at?: string | null;
  line_count?: number;
  lines_done?: number;
  lines_short?: number;
  cancelled_by?: string | null;
  customer_name?: string | null;
  lines_cut?: number;
  lines_extra?: number;
}

interface Picker { id: string; name: string; }

const ASSIGNABLE = ['UNASSIGNED', 'ASSIGNED'];
const UNASSIGNABLE = ['ASSIGNED', 'PICKING'];   // can be taken back from the picker
const UNASSIGN = '__unassign';
const NO_ORDERS: Order[] = [];
const NO_PICKERS: Picker[] = [];

// KPI cards double as filters — tap a card to show only those orders
const FILTERS = [
  { key: 'all',        label: 'Total orders', tone: 'ink',    icon: ClipboardList, test: () => true },
  { key: 'unassigned', label: 'Unassigned',   tone: 'slate',  icon: Inbox,         test: (o: Order) => o.status === 'UNASSIGNED' },
  { key: 'progress',   label: 'In progress',  tone: 'amber',  icon: PackageSearch, test: (o: Order) => ['ASSIGNED', 'PICKING'].includes(o.status) },
  { key: 'picked',     label: 'Picked',       tone: 'violet', icon: PackageCheck,  test: (o: Order) => ['PICKED', 'CHECKING'].includes(o.status) },
  { key: 'done',       label: 'Done',         tone: 'green',  icon: CircleCheck,   test: (o: Order) => o.status === 'DONE' },
  { key: 'cancelled',  label: 'Cancelled',    tone: 'red',    icon: Ban,           test: (o: Order) => o.status === 'CANCELLED' },
] as const;
type FilterKey = typeof FILTERS[number]['key'];

// Delivery types — high priority first. Pronto + Transport = "Priority".
const DELIVERY_ORDER = ['Pronto', 'Transport', 'Guard-Room', 'Giving'];
const PRIORITY = PRIORITY_TYPES;
const DELIVERY_KEY = 'deliveryFilter';
const NO_PICKER = '__none';

interface SearchHit {
  id: string; so_number: string; status: string; size: string; delivery_type: string;
  customer_name: string | null; picker_name: string | null; order_date: string; approved: boolean;
}
const prettyDate = (d: string) =>
  new Date(d + 'T00:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });

// SO number sort: 'default' = latest upload first; 'asc' / 'desc' by SO number.
// Natural order, so SO/26/10/999 < SO/26/10/1000 and each prefix (SO, TO, FEO) stays together.
type SortMode = 'default' | 'asc' | 'desc';
const SORT_KEY = 'orderSort';
const SORT_NEXT: Record<SortMode, SortMode> = { default: 'asc', asc: 'desc', desc: 'default' };
const SORT_LABEL: Record<SortMode, string> = { default: 'Latest first', asc: 'SO number, ascending', desc: 'SO number, descending' };
const soCollator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const loadSort = (): SortMode => {
  try { const v = localStorage.getItem(SORT_KEY); return v === 'asc' || v === 'desc' ? v : 'default'; } catch { return 'default'; }
};
const loadDeliveryFilter = (): string[] => {
  try { return JSON.parse(localStorage.getItem(DELIVERY_KEY) || '[]'); } catch { return []; }
};

export default function OrdersPage() {
  const { department } = useParams<{ department: string }>();
  const navigate = useNavigate();
  const toast = useToast();
  const { can } = useAuth();
  // Upload / add / cancel / approve / delete are admin-only; checkers can view and assign
  const allowed = (perm: 'orders.manage' | 'export') => { if (can(perm)) return true; toast(NO_ACCESS, { type: 'error' }); return false; };
  const openUpload = () => { if (allowed('orders.manage')) setShowUpload(true); };
  const dept = department || 'machinery';
  const deptLabel = labelFor(dept);

  const today = new Date().toISOString().split('T')[0];

  const [search, setSearch]           = useState('');
  // Picker filter: '' = everyone, NO_PICKER = not assigned yet, otherwise a picker id
  const [pickerFilter, setPickerFilter] = useState('');
  // SO search across every date (server side), shown when the number isn't on this day's list
  const [allDates, setAllDates]       = useState<{ q: string; rows: SearchHit[]; loading: boolean }>({ q: '', rows: [], loading: false });
  const [filter, setFilter]           = useState<FilterKey>('all');
  // Delivery types to show (empty = all). Remembered on this device.
  const [delivery, setDeliveryState]  = useState<string[]>(loadDeliveryFilter);
  const [sort, setSortState]          = useState<SortMode>(loadSort);
  const cycleSort = () => {
    const next = SORT_NEXT[sort];
    setSortState(next);
    try { localStorage.setItem(SORT_KEY, next); } catch { /* ignore */ }
  };
  const setDelivery = (v: string[]) => {
    setDeliveryState(v);
    try { localStorage.setItem(DELIVERY_KEY, JSON.stringify(v)); } catch { /* ignore */ }
  };
  const [loading, setLoading]         = useState(false);
  const [showAddForm, setShowAddForm] = useState(false);
  const [showUpload, setShowUpload]   = useState(false);
  const [date, setDate]               = useState(today);
  const [selected, setSelected]       = useState<Set<string>>(new Set());
  // In-app confirmation (browser confirm() pop-ups can be blocked on phones)
  const [confirmBox, setConfirmBox]   = useState<null | {
    title: string; body: ReactNode; confirmLabel: string; danger?: boolean; onConfirm: () => void;
  }>(null);
  const [deleting, setDeleting]       = useState(false);
  const [bulkPicker, setBulkPicker]   = useState('');

  // Orders added by the latest upload — kept on top with a NEW badge until assigned.
  // Remembered per department + day, so it survives a page refresh.
  const newKey = `newOrders:${dept}:${date}`;
  const [newIds, setNewIds] = useState<Set<string>>(new Set());
  useEffect(() => {
    try { setNewIds(new Set(JSON.parse(localStorage.getItem(newKey) || '[]'))); }
    catch { setNewIds(new Set()); }
  }, [newKey]);
  const markNew = (ids: string[]) => {
    setNewIds(new Set(ids));
    try { localStorage.setItem(newKey, JSON.stringify(ids)); } catch { /* storage unavailable */ }
  };

  const [soNumber, setSoNumber]         = useState('');
  const [size, setSize]                 = useState('');
  const [deliveryType, setDeliveryType] = useState('');
  const [pickerId, setPickerId]         = useState('');

  // Orders refresh every 15 s while the screen is open; pickers come from cache
  const ordersLive  = useLive<Order[]>(`/orders?department=${dept}&date=${date}`, 15000);
  const pickersLive = useLive<Picker[]>(`/pickers?department=${dept}`);
  const orders  = ordersLive.data  ?? NO_ORDERS;
  const pickers = pickersLive.data ?? NO_PICKERS;
  const pickerName = (id: string) => pickers.find(p => p.id === id)?.name || '';

  const patchOrders = (ids: string[], patch: Partial<Order>) =>
    ordersLive.mutate(list => list.map(o => (ids.includes(o.id) ? { ...o, ...patch } : o)));

  // ── Add one order manually ──
  const addOrder = async () => {
    if (!allowed('orders.manage')) return;
    if (!soNumber.trim() || !size || !deliveryType) {
      toast('❌ Please fill SO Number, Size and Delivery Type');
      return;
    }
    setLoading(true);
    try {
      const res = await api.post('/orders', {
        so_number: soNumber.trim().toUpperCase(),
        size, delivery_type: deliveryType, department: dept
      });
      if (pickerId) await api.patch(`/orders/${res.data.id}/assign`, { picker_id: pickerId });
      setSoNumber(''); setSize(''); setDeliveryType(''); setPickerId('');
      setShowAddForm(false);
      toast('Order added');
      ordersLive.refresh();
    } catch (err: any) {
      toast(`❌ ${err.response?.data?.error || 'Failed to add order'}`);
    } finally {
      setLoading(false);
    }
  };

  // ── Assign one order — updates the screen instantly, saves in the background ──
  const assignPicker = async (order: Order, pid: string) => {
    if (pid === UNASSIGN) { unassignOrders([order]); return; }
    if (!pid || pid === order.picker_id) return;
    const before = { picker_id: order.picker_id, picker_name: order.picker_name, status: order.status };
    patchOrders([order.id], { picker_id: pid, picker_name: pickerName(pid), status: 'ASSIGNED' });
    try {
      await api.patch(`/orders/${order.id}/assign`, { picker_id: pid });
    } catch (err: any) {
      patchOrders([order.id], before);
      toast(`❌ ${order.so_number}: ${err.response?.data?.error || 'Failed to assign'}`);
    }
  };

  // ── Unassign (take orders back from the picker) ──
  const doUnassign = async (list: Order[]) => {
    const ids = list.map(o => o.id);
    const snapshot = orders;
    setConfirmBox(null);
    setSelected(new Set());
    patchOrders(ids, { picker_id: null, picker_name: '', status: 'UNASSIGNED' });
    try {
      const res = await api.patch('/orders/unassign', { order_ids: ids });
      const n = res.data.unassigned;
      toast(`${n} order${n === 1 ? '' : 's'} unassigned` + (res.data.skipped ? ` · ${res.data.skipped} skipped` : ''));
    } catch (err: any) {
      ordersLive.mutate(() => snapshot);
      toast(`❌ ${err.response?.data?.error || 'Failed to unassign'}`);
    } finally {
      ordersLive.refresh();
    }
  };

  const unassignOrders = (candidates: Order[]) => {
    const list = candidates.filter(o => UNASSIGNABLE.includes(o.status));
    if (!list.length) {
      toast('❌ Only assigned or in-picking orders can be unassigned');
      return;
    }
    const picking = list.filter(o => o.status === 'PICKING');
    const notPossible = candidates.length - list.length;
    // Plain ASSIGNED orders: no questions asked
    if (!picking.length && !notPossible) { doUnassign(list); return; }
    setConfirmBox({
      title: `Unassign ${list.length} order${list.length === 1 ? '' : 's'}?`,
      body: (
        <>
          {picking.length > 0 && (
            <p className="bg-amber-50 border border-amber-200 text-amber-900 rounded-md px-3 py-2">
              {picking.length === 1 ? `${picking[0].so_number} is` : `${picking.length} orders are`} being picked right now
              {picking[0].picker_name ? ` by ${picking[0].picker_name}` : ''}. The picking time will be reset.
            </p>
          )}
          {notPossible > 0 && (
            <p className="mt-2 text-ink-500">{notPossible} selected order{notPossible === 1 ? ' is' : 's are'} already picked or not assigned and will be left as {notPossible === 1 ? 'it is' : 'they are'}.</p>
          )}
          <p className="mt-2">They'll go back to <b>Unassigned</b> so you can give them to another picker.</p>
        </>
      ),
      confirmLabel: 'Unassign',
      onConfirm: () => doUnassign(list),
    });
  };

  // ── Assign many orders at once ──
  const assignSelected = async () => {
    if (bulkPicker === UNASSIGN) { unassignOrders(orders.filter(o => selected.has(o.id))); return; }
    const ids = orders.filter(o => selected.has(o.id) && ASSIGNABLE.includes(o.status)).map(o => o.id);
    if (!bulkPicker) return;
    if (!ids.length) { toast('❌ None of the selected orders can be assigned (already started)'); return; }
    const pid = bulkPicker;
    const name = pickerName(pid);
    const snapshot = orders.filter(o => ids.includes(o.id));
    patchOrders(ids, { picker_id: pid, picker_name: name, status: 'ASSIGNED' });
    setSelected(new Set());
    try {
      const res = await api.patch('/orders/assign-bulk', { order_ids: ids, picker_id: pid });
      toast(`${res.data.updated} order${res.data.updated === 1 ? '' : 's'} assigned to ${name}`, {
        action: { label: 'Get signature', onClick: () => navigate(`/admin/${dept}/signoff?picker=${pid}&date=${date}`) },
      });
      if (res.data.skipped) ordersLive.refresh();
    } catch (err: any) {
      ordersLive.mutate(list => list.map(o => snapshot.find(s => s.id === o.id) || o));
      toast(`❌ ${err.response?.data?.error || 'Failed to assign'}`);
    }
  };

  // ── Delete (one or many) ──
  const removeOrders = async (ids: string[], includeStarted: boolean) => {
    const snapshot = orders;
    setDeleting(true);
    ordersLive.mutate(list => list.filter(o => !ids.includes(o.id)));
    setSelected(new Set());
    try {
      const res = await api.post('/orders/bulk-delete', { order_ids: ids, include_started: includeStarted });
      const { deleted, skipped } = res.data;
      toast(`${deleted} order${deleted === 1 ? '' : 's'} deleted` + (skipped ? ` · ${skipped} skipped` : ''));
    } catch (err: any) {
      ordersLive.mutate(() => snapshot);
      toast(`❌ Delete failed: ${err.response?.data?.error || err.message || 'please try again'}`, { ms: 7000 });
    } finally {
      setDeleting(false);
      setConfirmBox(null);
      ordersLive.refresh();
    }
  };

  const deleteOrder = (order: Order) => {
    if (!allowed('orders.manage')) return;
    setConfirmBox({
      title: `Delete ${order.so_number}?`,
      body: 'This order will be removed from the list.',
      confirmLabel: 'Delete',
      danger: true,
      onConfirm: () => removeOrders([order.id], !ASSIGNABLE.includes(order.status)),
    });
  };

  const deleteSelected = () => {
    if (!allowed('orders.manage')) return;
    const chosen = orders.filter(o => selected.has(o.id));
    if (!chosen.length) return;
    const started = chosen.filter(o => !ASSIGNABLE.includes(o.status)).length;
    const everything = chosen.length === orders.length;
    setConfirmBox({
      title: everything ? `Delete ALL ${chosen.length} orders?` : `Delete ${chosen.length} order${chosen.length === 1 ? '' : 's'}?`,
      body: (
        <>
          {everything && <p>Every order for {date === today ? 'today' : date} in this department will be removed.</p>}
          {started > 0 && (
            <p className="mt-2 bg-red-50 border border-red-200 text-red-800 rounded-md px-3 py-2">
              {started} of these {started === 1 ? 'has' : 'have'} already started picking/checking — their timing records will be lost.
            </p>
          )}
          <p className="mt-2">This can't be undone.</p>
        </>
      ),
      confirmLabel: `Delete ${chosen.length}`,
      danger: true,
      onConfirm: () => removeOrders(chosen.map(o => o.id), true),
    });
  };

  // ── Cancel / restore ──
  const setCancelled = async (ids: string[], cancel: boolean) => {
    const snapshot = orders;
    patchOrders(ids, cancel ? { status: 'CANCELLED', cancelled_by: 'you' } : {});
    setSelected(new Set());
    setConfirmBox(null);
    try {
      const res = await api.patch(cancel ? '/orders/cancel' : '/orders/restore', { order_ids: ids });
      const n = cancel ? res.data.cancelled : res.data.restored;
      toast(cancel ? `${n} order${n === 1 ? '' : 's'} marked cancelled` : `${n} order${n === 1 ? '' : 's'} restored`);
    } catch (err: any) {
      ordersLive.mutate(() => snapshot);
      toast(`❌ ${err.response?.data?.error || 'Failed — please try again'}`);
    } finally {
      ordersLive.refresh();
    }
  };

  const cancelSelected = () => {
    if (!allowed('orders.manage')) return;
    const chosen = orders.filter(o => selected.has(o.id) && o.status !== 'CANCELLED');
    if (!chosen.length) return;
    const started = chosen.filter(o => !ASSIGNABLE.includes(o.status)).length;
    setConfirmBox({
      title: `Mark ${chosen.length} order${chosen.length === 1 ? '' : 's'} as cancelled?`,
      body: (
        <>
          <p>{chosen.length === 1 ? chosen[0].so_number : 'They'} will stay in the list as <b>Cancelled</b> and disappear from pickers' and checkers' screens.</p>
          {started > 0 && <p className="mt-2 text-amber-800">{started} of these {started === 1 ? 'has' : 'have'} already started.</p>}
          <p className="mt-2 text-ink-500">You can restore them later if needed.</p>
        </>
      ),
      confirmLabel: 'Mark cancelled',
      danger: true,
      onConfirm: () => setCancelled(chosen.map(o => o.id), true),
    });
  };

  const restoreOrders = (ids: string[]) => { if (allowed('orders.manage')) setCancelled(ids, false); };

  const approveOrder = (order: Order) => {
    if (!allowed('orders.manage')) return;
    if (order.approved) return;
    setConfirmBox({
      title: `Approve ${order.so_number}?`,
      body: 'Mark this order as approved.',
      confirmLabel: 'Approve',
      onConfirm: async () => {
        setConfirmBox(null);
        patchOrders([order.id], { approved: true });
        try {
          await api.patch(`/orders/${order.id}/approve`, {});
          ordersLive.refresh();
        } catch (err: any) {
          patchOrders([order.id], { approved: false });
          toast(`❌ ${err.response?.data?.error || 'Failed to approve'}`);
        }
      },
    });
  };

  const [exporting, setExporting] = useState(false);
  const exportOrders = async () => {
    if (!allowed('export')) return;
    if (exporting) return;
    setExporting(true);
    toast('Preparing report…', { type: 'info', ms: 1500 });
    try {
      await downloadSignoffReport(dept, date);
    } catch (err: any) {
      toast(`❌ ${err.message}`);
    } finally {
      setExporting(false);
    }
  };

  // Delivery + picker filters (status cards, chips and the list all follow them)
  const byDelivery = useMemo(() => orders.filter(o =>
      (!delivery.length || delivery.includes(o.delivery_type)) &&
      (!pickerFilter || (pickerFilter === NO_PICKER ? !o.picker_id : o.picker_id === pickerFilter))),
    [orders, delivery, pickerFilter]);

  // Pickers that have orders on this day (with counts) for the picker filter
  const pickerCounts = useMemo(() => {
    const m = new Map<string, number>();
    let none = 0;
    orders.forEach(o => { if (o.status === 'CANCELLED') return; if (o.picker_id) m.set(o.picker_id, (m.get(o.picker_id) || 0) + 1); else none++; });
    return { m, none };
  }, [orders]);

  // Debounced all-dates search
  useEffect(() => {
    const q = search.trim();
    if (q.length < 2) { setAllDates({ q: '', rows: [], loading: false }); return; }
    setAllDates(prev => ({ ...prev, q, loading: true }));
    const t = window.setTimeout(async () => {
      try {
        const res = await api.get(`/orders/search?q=${encodeURIComponent(q)}&department=${dept}`);
        setAllDates(prev => (prev.q === q ? { q, rows: res.data, loading: false } : prev));
      } catch {
        setAllDates(prev => (prev.q === q ? { q, rows: [], loading: false } : prev));
      }
    }, 300);
    return () => window.clearTimeout(t);
  }, [search, dept]);
  // Matches that are NOT on the day currently shown
  const otherDayHits = allDates.rows.filter(h => !orders.some(o => o.id === h.id));

  // Chip counts follow the status card that is selected (e.g. Unassigned)
  const deliveryCounts = useMemo(() => {
    const f = FILTERS.find(x => x.key === filter)!;
    const counts = new Map<string, number>();
    orders.filter(f.test).forEach(o => counts.set(o.delivery_type, (counts.get(o.delivery_type) || 0) + 1));
    const types = [...new Set([...DELIVERY_ORDER.filter(t => counts.has(t)), ...counts.keys()])].filter(Boolean);
    return { types, counts };
  }, [orders, filter]);
  const isPriority = delivery.length === PRIORITY.length && PRIORITY.every(t => delivery.includes(t));
  const toggleDelivery = (t: string) =>
    setDelivery(delivery.includes(t) ? delivery.filter(x => x !== t) : [...delivery, t]);

  const filtered = useMemo(() => {
    const f = FILTERS.find(x => x.key === filter)!;
    const q = search.trim().toLowerCase();
    const list = byDelivery.filter(o => f.test(o) && (!q || o.so_number.toLowerCase().includes(q)));
    const cancelled = (o: Order) => o.status === 'CANCELLED';
    if (sort !== 'default') {
      // Strict SO number order (cancelled still at the bottom)
      const dir = sort === 'asc' ? 1 : -1;
      const sorted = [...list].sort((a, b) => dir * soCollator.compare(a.so_number, b.so_number));
      return [...sorted.filter(o => !cancelled(o)), ...sorted.filter(cancelled)];
    }
    // Default: unassigned orders from the latest upload first, newest first
    const isFresh = (o: Order) => newIds.has(String(o.id)) && o.status === 'UNASSIGNED';
    return [...list.filter(isFresh), ...list.filter(o => !isFresh(o) && !cancelled(o)), ...list.filter(cancelled)];
  }, [byDelivery, filter, search, newIds, sort]);
  const isNew = (o: Order) => newIds.has(String(o.id)) && o.status === 'UNASSIGNED';
  const freshCount = orders.filter(isNew).length;
  const missingItems = orders.filter(o => ['UNASSIGNED', 'ASSIGNED', 'PICKING'].includes(o.status) && !(o.line_count || 0)).length;

  const selectableVisible = filtered;
  const allVisibleSelected = selectableVisible.length > 0 && selectableVisible.every(o => selected.has(o.id));

  const selectedOrders = orders.filter(o => selected.has(o.id));
  const allSelectedCancelled = selectedOrders.length > 0 && selectedOrders.every(o => o.status === 'CANCELLED');

  const toggle = (id: string) => setSelected(prev => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  const toggleAllVisible = () => setSelected(prev => {
    const next = new Set(prev);
    selectableVisible.forEach(o => (allVisibleSelected ? next.delete(o.id) : next.add(o.id)));
    return next;
  });

  // Plain render helper (not a component) so a background refresh never closes an open dropdown
  const pickerSelect = (order: Order, className: string) => (
    <select value={order.picker_id || ''} onChange={e => assignPicker(order, e.target.value)} className={className}>
      <option value="" disabled>Assign…</option>
      {pickers.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
      {order.picker_id && <option value={UNASSIGN}>Unassign (remove picker)</option>}
    </select>
  );

  const counts = Object.fromEntries(FILTERS.map(f => [f.key, byDelivery.filter(f.test).length])) as Record<FilterKey, number>;
  const dayLabel = new Date(date + 'T00:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  const SortIcon = sort === 'asc' ? ArrowUp : sort === 'desc' ? ArrowDown : ArrowUpDown;
  const priorityEdge = (o: Order) => (PRIORITY.includes(o.delivery_type) ? 'shadow-[inset_3px_0_0_#FACC15]' : '');
  const itemsLink = (o: Order, short = false) => (o.line_count || 0) > 0 && (
    <button onClick={e => { e.stopPropagation(); navigate(`/sheet/${o.id}`); }} title={`Open the item list (${o.line_count} items)`}
      className="inline-flex items-center gap-1 text-xs font-medium text-brand-700 hover:underline tabular-nums">
      <FileText size={13} />{o.status === 'PICKING' || o.lines_done ? `${o.lines_done}/${o.line_count}` : short ? o.line_count : `${o.line_count} items`}
    </button>
  );
  const shortTag = (o: Order) => (
    <>
      {(o.lines_cut || 0) > 0 ? (
        <span className="tag bg-rose-100 text-rose-800" title="Items cut off at checking">{o.lines_cut} cut</span>
      ) : (o.lines_short || 0) > 0 && (
        <span className="tag bg-amber-50 text-amber-800 border border-amber-200" title="Items picked short">
          <TriangleAlert size={11} />{o.lines_short} short
        </span>
      )}
      {(o.lines_extra || 0) > 0 && <span className="tag bg-sky-100 text-sky-800" title="Items added at checking">+{o.lines_extra}</span>}
    </>
  );
  const newTag = <span className="tag bg-brand-600 text-white">New</span>;
  const approval = (o: Order, full = false) => (
    <>
      {['PICKED', 'DONE'].includes(o.status) && !o.approved && (
        <button onClick={() => approveOrder(o)}
          className={`btn btn-sm btn-secondary text-amber-800 border-amber-300 hover:bg-amber-50 ${full ? 'w-full h-10' : ''}`}>
          <Hourglass size={13} /> Approve
        </button>
      )}
      {o.approved && (
        <span className={`inline-flex items-center gap-1 text-xs text-green-800 ${full ? 'justify-center w-full py-1' : ''}`}
          title={o.approved_by_name ? `Approved by ${o.approved_by_name}` : 'Approved'}>
          <CircleCheck size={15} className="text-green-600" />
          {full ? (o.approved_by_name ? `Approved · ${o.approved_by_name}` : 'Approved') : <span className="sr-only">Approved</span>}
        </span>
      )}
    </>
  );

  return (
    <Page wide>
      {/* Title row */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between mb-4">
        <div>
          <h1 className="text-lg lg:text-xl font-semibold text-ink-900">Orders</h1>
          <p className="text-sm text-ink-500 mt-0.5">
            {deptLabel} · {date === today ? `Today, ${dayLabel}` : dayLabel} · <span className="tabular-nums">{orders.length}</span> orders
            {ordersLive.error && <span className="text-red-700"> · Could not refresh: {ordersLive.error}</span>}
          </p>
        </div>
        <div className="flex gap-2 items-center flex-wrap">
          <div className="flex items-center shrink-0">
            <input type="date" value={date} aria-label="Order date"
              onChange={e => { setDate(e.target.value); setSelected(new Set()); }}
              className={`input w-[8.5rem] sm:w-[9.5rem] px-2 cursor-pointer ${date !== today ? 'rounded-r-none' : ''}`} />
            {date !== today && (
              <button onClick={() => setDate(today)} className="btn btn-secondary rounded-l-none -ml-px">Today</button>
            )}
          </div>
          <button onClick={openUpload} className="btn btn-primary shrink-0"><Upload size={16} />Upload<span className="hidden sm:inline -ml-1"> report</span></button>
          <button onClick={() => navigate(`/admin/${dept}/signoff?date=${date}`)} className="btn btn-secondary shrink-0 max-sm:w-9 max-sm:px-0" title="Picker sign-off"><PenLine size={16} /><span className="max-sm:hidden">Sign-off</span></button>
          <button onClick={() => navigate(`/admin/${dept}/completed`)} className="btn btn-secondary shrink-0 max-sm:w-9 max-sm:px-0" title="Find and print completed orders"><Printer size={16} /><span className="max-sm:hidden">Print</span></button>
          <button onClick={exportOrders} disabled={exporting} className="btn btn-secondary shrink-0 max-sm:w-9 max-sm:px-0" title="Export to Excel"><Download size={16} /><span className="max-sm:hidden">Export</span></button>
          <button onClick={() => allowed('orders.manage') && setShowAddForm(!showAddForm)} className="btn btn-ghost shrink-0 max-sm:hidden" title="Add a single order manually">
            <Plus size={16} />Add order
          </button>
        </div>
      </div>

      {/* KPI cards — each one is also a filter */}
      <div className="grid grid-cols-3 lg:grid-cols-6 gap-2 sm:gap-3 mb-4" aria-label="Filter by stage">
        {FILTERS.map(f => {
          const n = counts[f.key];
          const live = counts.all - counts.cancelled;
          const pct = f.key === 'all'
            ? (live ? Math.round((counts.done / live) * 100) : 0)
            : (counts.all ? Math.round((n / counts.all) * 100) : 0);
          return (
            <StatCard key={f.key} label={f.label} value={n} tone={f.tone}
              icon={<f.icon size={17} strokeWidth={2} />}
              sub={f.key === 'all' ? `${pct}% completed` : <span className="max-sm:hidden">{pct}% of orders</span>}
              share={pct}
              active={filter === f.key && f.key !== 'all'}
              onClick={() => setFilter(filter === f.key && f.key !== 'all' ? 'all' : f.key)} />
          );
        })}
      </div>

      {showUpload && (
        <UploadOrdersModal
          department={dept}
          pickers={pickers}
          onClose={() => setShowUpload(false)}
          onImported={(msg, createdIds) => {
            setShowUpload(false);
            // Only flag NEW when this upload adds to orders already there (e.g. the 12 pm
            // report on top of the 8 am one) — the first upload of the day is all new anyway.
            const hadOrdersToday = date === today && orders.length > 0;
            if (createdIds.length && (hadOrdersToday || /already existed/.test(msg))) {
              const key = `newOrders:${dept}:${today}`;
              try { localStorage.setItem(key, JSON.stringify(createdIds)); } catch { /* ignore */ }
              if (date === today) markNew(createdIds);
              setFilter('all'); setSearch('');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }
            if (date !== today) setDate(today);   // imported orders are created today
            else ordersLive.refresh();
            toast(msg);
          }}
        />
      )}

      {/* Add a single order */}
      {showAddForm && (
        <section className="panel mb-4">
          <div className="panel-head">
            <h2 className="panel-title">Add an order manually</h2>
            <button onClick={() => setShowAddForm(false)} className="btn btn-ghost btn-icon btn-sm" aria-label="Close"><X size={16} /></button>
          </div>
          <form className="p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end" onSubmit={e => { e.preventDefault(); addOrder(); }}>
            <div>
              <label className="field-label" htmlFor="so">SO number</label>
              <input id="so" type="text" value={soNumber} onChange={e => setSoNumber(e.target.value)} placeholder="SO/26/12/1001" className="input" />
            </div>
            <div>
              <label className="field-label" htmlFor="sz">Size</label>
              <select id="sz" value={size} onChange={e => setSize(e.target.value)} className="select">
                <option value="">Select size</option>
                <option value="S">S · Small</option>
                <option value="M">M · Medium</option>
                <option value="L">L · Large</option>
              </select>
            </div>
            <div>
              <label className="field-label" htmlFor="dt">Delivery type</label>
              <select id="dt" value={deliveryType} onChange={e => setDeliveryType(e.target.value)} className="select">
                <option value="">Select type</option>
                <option value="Giving">Giving</option>
                <option value="Transport">Transport</option>
                <option value="Pronto">Pronto</option>
                <option value="Guard-Room">Guard Room</option>
              </select>
            </div>
            <div>
              <label className="field-label" htmlFor="pk">Picker (optional)</label>
              <select id="pk" value={pickerId} onChange={e => setPickerId(e.target.value)} className="select">
                <option value="">Assign later</option>
                {pickers.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </div>
            <div className="flex gap-2">
              <button type="submit" disabled={loading} className="btn btn-primary flex-1">{loading ? 'Adding…' : 'Add order'}</button>
              <button type="button" onClick={() => setShowAddForm(false)} className="btn btn-secondary">Cancel</button>
            </div>
          </form>
        </section>
      )}

      {/* Notices */}
      {missingItems > 0 && date === today && (
        <div className="flex items-center gap-3 border border-amber-300 bg-amber-50 text-amber-900 rounded-md px-3 py-2.5 mb-3 text-sm">
          <TriangleAlert size={17} className="shrink-0 text-amber-600" />
          <span className="flex-1">
            <b className="font-semibold tabular-nums">{missingItems}</b> open order{missingItems === 1 ? ' has' : 's have'} no item list, so pickers will see an empty sales order. Re-upload today's report to add the items.
          </span>
          <button onClick={openUpload} className="btn btn-sm btn-secondary shrink-0"><Upload size={14} />Upload</button>
        </div>
      )}
      {freshCount > 0 && (
        <div className="flex items-center gap-3 border border-brand-200 bg-brand-50 text-brand-900 rounded-md px-3 py-2.5 mb-3 text-sm">
          <Sparkles size={17} className="shrink-0 text-brand-600" />
          <span className="flex-1"><b className="font-semibold tabular-nums">{freshCount}</b> new order{freshCount === 1 ? '' : 's'} from the latest upload, shown at the top.</span>
          <button onClick={() => setSelected(new Set(orders.filter(isNew).map(o => o.id)))} className="btn btn-sm btn-secondary shrink-0">Select new</button>
          <button onClick={() => markNew([])} aria-label="Dismiss" className="btn btn-sm btn-ghost btn-icon w-8 shrink-0"><X size={15} /></button>
        </div>
      )}

      {/* Work list */}
      <section className="panel">
        {/* Toolbar */}
        <div className="flex flex-wrap items-center gap-2 p-3 border-b border-ink-200">
          <div className="relative basis-full sm:basis-auto sm:flex-1 sm:min-w-[12rem] md:flex-none md:w-64">
            <Search size={15} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-400 pointer-events-none" />
            <input type="search" value={search} onChange={e => setSearch(e.target.value)}
              placeholder="Search SO number" aria-label="Search SO number" className="input pl-8" />
          </div>
          <select value={pickerFilter} onChange={e => { setPickerFilter(e.target.value); setSelected(new Set()); }}
            aria-label="Filter by picker"
            className={`select flex-1 md:flex-none md:w-auto md:max-w-[12rem] ${pickerFilter ? 'border-brand-400 bg-brand-50 text-brand-900 font-medium' : ''}`}>
            <option value="">All pickers</option>
            {pickerCounts.none > 0 && <option value={NO_PICKER}>Not assigned ({pickerCounts.none})</option>}
            {pickers.filter(p => pickerCounts.m.has(p.id)).map(p => (
              <option key={p.id} value={p.id}>{p.name} ({pickerCounts.m.get(p.id)})</option>
            ))}
            {pickers.filter(p => !pickerCounts.m.has(p.id)).length > 0 && <option disabled>──────────</option>}
            {pickers.filter(p => !pickerCounts.m.has(p.id)).map(p => <option key={p.id} value={p.id}>{p.name} (0)</option>)}
          </select>
          {pickerFilter && (
            <button onClick={() => setPickerFilter('')} className="btn btn-sm btn-ghost"><X size={14} />Clear picker</button>
          )}
          <button onClick={cycleSort} title="Change sort order"
            className={`btn btn-secondary ${sort !== 'default' ? 'border-brand-400 bg-brand-50 text-brand-900' : ''}`}>
            <SortIcon size={15} /><span className="hidden sm:inline">{SORT_LABEL[sort]}</span>
          </button>

          {deliveryCounts.types.length > 0 && (
            <div className="basis-full lg:basis-auto lg:ml-auto -mx-3 px-3 lg:mx-0 lg:px-0 overflow-x-auto no-scrollbar">
              <div className="flex items-center gap-1.5 w-max">
                <span className="text-xs text-ink-500 mr-1">Delivery</span>
                <Chip active={!delivery.length} onClick={() => setDelivery([])}>All</Chip>
                <Chip active={isPriority} onClick={() => setDelivery(isPriority ? [] : PRIORITY)} priority>
                  <Zap size={12} className={isPriority ? 'fill-safety-400 text-safety-400' : 'fill-safety-400 text-safety-600'} />Priority
                  <Count n={PRIORITY.reduce((n, t) => n + (deliveryCounts.counts.get(t) || 0), 0)} active={isPriority} />
                </Chip>
                {deliveryCounts.types.map(t => (
                  <Chip key={t} active={delivery.includes(t)} onClick={() => toggleDelivery(t)}>
                    {t}<Count n={deliveryCounts.counts.get(t) || 0} active={delivery.includes(t)} />
                  </Chip>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* SO search: matches on other dates */}
        {search.trim().length >= 2 && (allDates.loading || otherDayHits.length > 0) && (
          <div className="border-b border-ink-200 bg-ink-50/60">
            <div className="px-4 pt-3 pb-1.5 text-xs font-medium text-ink-600">
              {allDates.loading ? 'Searching all dates…' : `Found on other dates (${otherDayHits.length})`}
            </div>
            <ul className="px-2 pb-2">
              {otherDayHits.map(h => (
                <li key={h.id}>
                  <button onClick={() => { setDate(h.order_date); setSelected(new Set()); }}
                    className="w-full text-left flex items-center gap-3 rounded-md px-2 py-2 hover:bg-white">
                    <div className="flex-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-ink-900 tabular-nums">{h.so_number}</span>
                        <StatusBadge status={h.status} />
                        {h.delivery_type && <DeliveryTag type={h.delivery_type} />}
                      </div>
                      <div className="text-xs text-ink-500 mt-0.5 truncate">
                        {prettyDate(h.order_date)}{h.picker_name && ` · ${h.picker_name}`}{h.customer_name && ` · ${h.customer_name}`}
                      </div>
                    </div>
                    <span className="shrink-0 inline-flex items-center text-xs font-medium text-brand-700">Open day<ChevronRight size={14} /></span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        {ordersLive.loading && (
          <div className="p-3 space-y-2">{[0, 1, 2, 3, 4].map(i => <Skeleton key={i} className="h-10" />)}</div>
        )}

        {!ordersLive.loading && filtered.length === 0 && (
          <EmptyState icon={<Inbox size={30} />}
            title={orders.length ? 'No orders match these filters' : `No orders for ${date === today ? 'today' : dayLabel}`}
            hint={orders.length ? 'Clear the search, stage or delivery filters to see more.' : 'Upload the sales order report to create today\'s orders.'}
            action={!orders.length && <button onClick={openUpload} className="btn btn-primary"><Upload size={16} />Upload report</button>} />
        )}

        {/* Desktop table */}
        {!ordersLive.loading && filtered.length > 0 && (
          <div className="hidden md:block overflow-x-auto">
            <table className="tbl">
              <thead>
                <tr>
                  <th className="w-10 !pl-4">
                    <input type="checkbox" checked={allVisibleSelected} onChange={toggleAllVisible}
                      disabled={!selectableVisible.length} className="w-4 h-4 align-middle" aria-label="Select all visible orders" />
                  </th>
                  <th>
                    <button onClick={cycleSort} title="Change sort order" className="inline-flex items-center gap-1 hover:text-ink-900">
                      SO number <SortIcon size={12} />
                    </button>
                  </th>
                  <th>Status</th>
                  <th>Delivery</th>
                  <th>Picker</th>
                  <th className="!text-right">Pick · idle</th>
                  <th className="!text-right">Check</th>
                  <th className="!text-right">Total</th>
                  <th>Checked by</th>
                  <th className="!text-right !pr-4"><span className="sr-only">Approval and actions</span></th>
                </tr>
              </thead>
              <tbody>
                {filtered.map(o => {
                  const assignable = ASSIGNABLE.includes(o.status);
                  const isSel = selected.has(o.id);
                  const isCancelled = o.status === 'CANCELLED';
                  return (
                    <tr key={o.id} className={`${isSel ? '[&>td]:!bg-brand-50' : ''} ${isCancelled ? 'text-ink-400' : ''}`}>
                      <td className={`!pl-4 ${priorityEdge(o)}`}>
                        <input type="checkbox" checked={isSel} onChange={() => toggle(o.id)} className="w-4 h-4 align-middle" aria-label={`Select ${o.so_number}`} />
                      </td>
                      <td className="whitespace-nowrap py-1.5">
                        <div className="flex items-center gap-2">
                          <span className={`font-semibold tabular-nums ${isCancelled ? 'line-through text-ink-400' : 'text-ink-900'}`}>{o.so_number}</span>
                          {isNew(o) && newTag}
                        </div>
                        <div className="text-xs text-ink-500 max-w-[10rem] 2xl:max-w-[15rem] truncate" title={o.customer_name || undefined}>
                          {[o.size && `Size ${o.size}`, o.customer_name].filter(Boolean).join(' · ') || '—'}
                        </div>
                      </td>
                      <td>
                        <div className="flex items-center gap-2 whitespace-nowrap">
                          <StatusBadge status={o.status} />{itemsLink(o, true)}{shortTag(o)}
                        </div>
                      </td>
                      <td><DeliveryTag type={o.delivery_type} /></td>
                      <td className="whitespace-nowrap">
                        {assignable ? (
                          pickerSelect(o, `select h-8 text-[13px] w-32 2xl:w-40 ${o.picker_id ? '' : 'border-dashed border-ink-300 text-ink-500'}`)
                        ) : (
                          <span className="inline-flex items-center gap-1">
                            <span className="text-ink-800">{o.picker_name || '—'}</span>
                            {o.status === 'PICKING' && (
                              <button onClick={() => unassignOrders([o])} title="Unassign — take this order back"
                                className="w-7 h-7 inline-flex items-center justify-center rounded text-ink-400 hover:text-amber-700 hover:bg-amber-50">
                                <Undo2 size={14} />
                              </button>
                            )}
                          </span>
                        )}
                      </td>
                      <td className="text-right tabular-nums leading-tight">
                        <div className={o.picking_time ? 'text-ink-700' : 'text-ink-300'}>{o.picking_time || '—'}</div>
                        {o.idle_time && <div className="text-xs text-amber-700" title="Idle time between picking and checking">{o.idle_time}</div>}
                      </td>
                      <td className="text-right tabular-nums text-ink-700">{o.checking_time || <span className="text-ink-300">—</span>}</td>
                      <td className="text-right tabular-nums font-semibold text-ink-900">{o.total_time || <span className="text-ink-300 font-normal">—</span>}</td>
                      <td className="whitespace-nowrap">
                        {o.checker_name ? (
                          <div className="leading-tight max-w-[8.5rem] 2xl:max-w-none">
                            <div className="text-ink-800 truncate" title={o.checker_name}>{o.checker_name}</div>
                            {o.status === 'DONE' && o.checker_end && !o.needs_second_checker && (
                              <div className="text-xs text-ink-500 tabular-nums">at {new Date(o.checker_end).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</div>
                            )}
                            {o.needs_second_checker && (
                              <div className="text-xs text-ink-500 truncate">{o.checker2_name ? `+ ${o.checker2_name}` : 'Waiting for 2nd'}</div>
                            )}
                          </div>
                        ) : <span className="text-ink-300">—</span>}
                      </td>
                      <td className="whitespace-nowrap !pr-3">
                        <div className="flex items-center justify-end gap-1">
                          {approval(o)}
                          {isCancelled && (
                            <button onClick={() => restoreOrders([o.id])} title={o.cancelled_by ? `Cancelled by ${o.cancelled_by}` : 'Cancelled'}
                              className="btn btn-sm btn-secondary"><Undo2 size={13} />Restore</button>
                          )}
                          {assignable && (
                            <button onClick={() => deleteOrder(o)} title="Delete order" aria-label={`Delete ${o.so_number}`}
                              className="w-8 h-8 inline-flex items-center justify-center rounded-md text-ink-400 hover:text-red-700 hover:bg-red-50">
                              <Trash2 size={15} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Phone list */}
        {!ordersLive.loading && filtered.length > 0 && (
          <label className="md:hidden flex items-center gap-3 px-3 h-11 border-b border-ink-200 bg-ink-50 text-sm text-ink-600">
            <input type="checkbox" checked={allVisibleSelected} onChange={toggleAllVisible} className="w-5 h-5" />
            Select all <span className="tabular-nums">({selectableVisible.length})</span>
          </label>
        )}
        {!ordersLive.loading && filtered.length > 0 && (
          <ul className="md:hidden divide-y divide-ink-200">
            {filtered.map(o => {
              const assignable = ASSIGNABLE.includes(o.status);
              const isSel = selected.has(o.id);
              const isCancelled = o.status === 'CANCELLED';
              return (
                <li key={o.id} className={`px-3 py-3 ${priorityEdge(o)} ${isSel ? 'bg-brand-50' : ''}`}>
                  <div className="flex items-start gap-3">
                    <input type="checkbox" checked={isSel} onChange={() => toggle(o.id)}
                      className="w-5 h-5 mt-0.5 shrink-0" aria-label={`Select ${o.so_number}`} />
                    <div className="flex-1 min-w-0" onClick={() => toggle(o.id)}>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className={`text-[15px] font-semibold tabular-nums ${isCancelled ? 'line-through text-ink-400' : 'text-ink-900'}`}>{o.so_number}</span>
                        {isNew(o) && newTag}
                      </div>
                      <div className="flex items-center gap-1.5 flex-wrap mt-1.5">
                        <StatusBadge status={o.status} />
                        <DeliveryTag type={o.delivery_type} />
                        {o.size && <span className="tag bg-ink-100 text-ink-700">Size {o.size}</span>}
                        {shortTag(o)}
                        {itemsLink(o)}
                      </div>
                      {!assignable && !isCancelled && o.picker_name && (
                        <div className="text-xs text-ink-500 mt-1.5">Picker: <span className="text-ink-800">{o.picker_name}</span></div>
                      )}
                    </div>
                    {assignable && (
                      <button onClick={() => deleteOrder(o)} aria-label={`Delete ${o.so_number}`}
                        className="w-9 h-9 -mr-1 inline-flex items-center justify-center rounded-md text-ink-400 active:bg-red-50 active:text-red-700 shrink-0">
                        <Trash2 size={17} />
                      </button>
                    )}
                  </div>

                  <div className="pl-8">
                    {assignable && pickerSelect(o, `select h-10 mt-2.5 ${o.picker_id ? 'text-ink-900 font-medium' : 'border-dashed border-amber-400 bg-amber-50/50 text-amber-900'}`)}

                    {o.status === 'PICKING' && (
                      <div className="mt-2.5 flex items-center gap-2 border border-amber-200 bg-amber-50 rounded-md pl-3 pr-1.5 py-1.5">
                        <span className="flex-1 text-xs text-amber-900">
                          Being picked by <b className="font-semibold">{o.picker_name || '—'}</b>
                          {(o.line_count || 0) > 0 && <> · <span className="tabular-nums">{o.lines_done}/{o.line_count}</span> items</>}
                        </span>
                        <button onClick={() => unassignOrders([o])} className="btn btn-sm btn-secondary"><Undo2 size={13} />Unassign</button>
                      </div>
                    )}

                    {isCancelled && (
                      <div className="mt-2 flex items-center gap-2">
                        <span className="flex-1 text-xs text-red-800">
                          Cancelled{o.cancelled_by ? ` by ${o.cancelled_by}` : ''}
                          {o.cancelled_at && ` at ${new Date(o.cancelled_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`}
                        </span>
                        <button onClick={() => restoreOrders([o.id])} className="btn btn-sm btn-secondary"><Undo2 size={13} />Restore</button>
                      </div>
                    )}

                    {!assignable && !isCancelled && (
                      <dl className="grid grid-cols-4 gap-x-2 gap-y-1.5 text-xs mt-2.5 border-t border-ink-100 pt-2">
                        {[['Pick', o.picking_time], ['Idle', o.idle_time], ['Check', o.checking_time], ['Total', o.total_time]].map(([k, v]) => (
                          <div key={k}><dt className="text-ink-500">{k}</dt><dd className={`tabular-nums ${k === 'Total' ? 'font-semibold text-ink-900' : k === 'Idle' && v ? 'text-amber-700' : 'text-ink-700'}`}>{v || '—'}</dd></div>
                        ))}
                        <div className="col-span-2"><dt className="text-ink-500">Checker 1</dt><dd className="text-ink-800 truncate">{o.checker_name || '—'}</dd></div>
                        {o.needs_second_checker && (
                          <div className="col-span-2"><dt className="text-ink-500">Checker 2</dt><dd className="text-ink-800 truncate">{o.checker2_name || 'Waiting'}</dd></div>
                        )}
                      </dl>
                    )}

                    {(['PICKED', 'DONE'].includes(o.status) && !o.approved || o.approved) && <div className="mt-2.5">{approval(o, true)}</div>}
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        {!ordersLive.loading && filtered.length > 0 && (
          <div className="px-4 h-10 flex items-center text-xs text-ink-500 border-t border-ink-200 tabular-nums">
            Showing {filtered.length} of {orders.length} orders
          </div>
        )}
      </section>

      {/* Selection toolbar: assign, cancel or delete the selected orders */}
      {selected.size > 0 && (
        <div className="fixed inset-x-0 lg:left-56 bottom-[calc(4rem+env(safe-area-inset-bottom))] lg:bottom-4 z-40 px-3 pb-2 lg:pb-0 print:hidden">
          <div className="max-w-3xl mx-auto bg-ink-900 text-white rounded-lg shadow-pop p-2 flex flex-wrap items-center gap-2">
            <button onClick={() => setSelected(new Set())} aria-label="Clear selection"
              className="w-9 h-9 shrink-0 inline-flex items-center justify-center rounded-md text-ink-300 hover:bg-white/10"><X size={17} /></button>
            <span className="text-sm mr-auto sm:mr-1"><b className="font-semibold tabular-nums">{selected.size}</b> selected</span>
            {!allSelectedCancelled && (
              <div className="basis-full sm:basis-auto sm:flex-1 flex gap-2 min-w-0 order-last sm:order-none">
                <select value={bulkPicker} onChange={e => setBulkPicker(e.target.value)} aria-label="Picker for selected orders"
                  className="select flex-1 min-w-0 bg-white/10 border-white/15 text-white [&>option]:text-ink-900">
                  <option value="">Choose picker…</option>
                  {pickers.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                  {selectedOrders.some(o => UNASSIGNABLE.includes(o.status)) && (
                    <option value={UNASSIGN}>Unassign (remove picker)</option>
                  )}
                </select>
                <button onClick={assignSelected} disabled={!bulkPicker}
                  className={`btn shrink-0 ${bulkPicker === UNASSIGN ? 'bg-amber-500 text-ink-950 hover:bg-amber-400' : 'bg-white text-ink-900 hover:bg-ink-100'}`}>
                  {bulkPicker === UNASSIGN ? 'Unassign' : 'Assign'}
                </button>
              </div>
            )}
            {allSelectedCancelled ? (
              <button onClick={() => restoreOrders([...selected])} className="btn shrink-0 text-white hover:bg-white/10"><Undo2 size={15} />Restore</button>
            ) : (
              <button onClick={cancelSelected} className="btn shrink-0 text-white hover:bg-white/10" title="Mark as cancelled">
                <Ban size={15} /><span className="hidden sm:inline">Cancel orders</span>
              </button>
            )}
            <button onClick={deleteSelected} disabled={deleting} aria-label="Delete selected" title="Delete selected"
              className="btn btn-icon shrink-0 text-red-300 hover:bg-red-500/20 hover:text-red-200"><Trash2 size={16} /></button>
          </div>
        </div>
      )}

      {confirmBox && (
        <Dialog title={confirmBox.title} tone={confirmBox.danger ? 'danger' : 'default'}
          onClose={() => !deleting && setConfirmBox(null)}
          footer={<>
            <button onClick={() => setConfirmBox(null)} disabled={deleting} className="btn btn-secondary">Cancel</button>
            <button onClick={confirmBox.onConfirm} disabled={deleting} className={`btn ${confirmBox.danger ? 'btn-danger' : 'btn-primary'}`}>
              {deleting ? 'Deleting…' : confirmBox.confirmLabel}
            </button>
          </>}>
          <div className="mt-1">{confirmBox.body}</div>
        </Dialog>
      )}
    </Page>
  );
}

function Chip({ active, onClick, priority, children }: {
  active: boolean; onClick: () => void; priority?: boolean; children: ReactNode;
}) {
  return (
    <button onClick={onClick} aria-pressed={active}
      className={`shrink-0 inline-flex items-center gap-1.5 h-8 px-2.5 rounded-md border text-[13px] font-medium transition-colors
        ${active ? 'bg-ink-900 text-white border-ink-900'
          : priority ? 'bg-white text-ink-800 border-safety-400 hover:bg-safety-100/60'
          : 'bg-white text-ink-700 border-ink-200 hover:bg-ink-50'}`}>
      {children}
    </button>
  );
}

function Count({ n, active }: { n: number; active: boolean }) {
  return (
    <span className={`min-w-[1.25rem] h-5 px-1 inline-flex items-center justify-center rounded text-[11px] font-semibold tabular-nums
      ${active ? 'bg-white/15 text-white' : 'bg-ink-100 text-ink-600'}`}>{n}</span>
  );
}
