import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import api from '../api/index';
import { useLive } from '../lib/useLive';
import { useToast } from '../components/Toast';
import { DeliveryTag, Skeleton } from '../components/ui';
import { ArrowLeft, Check, MapPin, Play, CircleCheck, FileText, TriangleAlert, Minus, Plus, Printer, X, PackagePlus, StickyNote } from 'lucide-react';

// ─────────────────────────────────────────────────────────────────────
// Digital sales order — opens when the picker taps Start Picking.
// Laid out like the printed BusyWin sales order (customer details left,
// order details right, S.N. / Code / Description / Qty / Unit / Location
// table, Taken By / Checked By / Authorized By / No of Carton footer),
// with a tick box on every line so the picker marks items as collected.
// Opened from /sheet/:orderId it is read-only (checkers, admin).
// ─────────────────────────────────────────────────────────────────────

export interface Line {
  id: number;
  line_no: number;
  item_code: string | null;
  description: string;
  qty: number;
  unit: string | null;
  location: string | null;
  picked_qty: number | null;
  picked_at: string | null;
  check_status?: 'ok' | 'cut' | null;
  checked_at?: string | null;
  is_extra?: boolean;
  added_by?: string | null;
  from_master?: boolean;
  checked_qty?: number | null;
  price?: number | null;
  amount?: number | null;
}
export interface SheetOrder {
  id: string;
  so_number: string;
  status: string;
  size: string;
  delivery_type: string;
  customer_name: string | null;
  customer_address: string | null;
  customer_phone: string | null;
  order_type: string | null;
  sales_rep: string | null;
  report_date: string | null;
  cartons: number | null;
  created_at: string;
  picker_start: string | null;
  picker_end: string | null;
  picker_id: string | null;
  picker_name: string | null;
  check_notes?: string | null;
  checker_id?: string | null;
  checker_name?: string | null;
  checker2_id?: string | null;
  checker2_name?: string | null;
  needs_second_checker?: boolean;
  checker_start?: string | null;
  checker_end?: string | null;
  checking_time?: string | null;
  picking_time?: string | null;
  total_time?: string | null;
  approved_by_name?: string | null;
  carton_weight?: number | null;
  carton_weight_unit?: string | null;
}
export interface Sheet { order: SheetOrder; lines: Line[]; }

export const fmtQty = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/\.?0+$/, ''));
export const fmtDate = (d: string) => new Date(d.length === 10 ? d + 'T00:00:00' : d)
  .toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' }).replace(/\//g, '-');
export const fmtTime = (d: string) => new Date(d).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
// Quantity actually supplied after checking (cut → 0, changed qty → the approved qty)
export const effQty = (l: Line) => (l.check_status === 'cut' ? 0 : l.checked_qty ?? l.qty);
export const fmtMoney = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const lineTotal = (l: Line): number | null => {
  if (l.amount != null && l.qty) return (l.amount / l.qty) * effQty(l);
  if (l.price != null) return l.price * effQty(l);
  return null;
};
export const fmtDateTime = (d: string) => `${fmtDate(d)} ${fmtTime(d)}`;
const stateOf = (l: Line): 'todo' | 'done' | 'short' =>
  l.picked_qty === null ? 'todo' : l.picked_qty >= l.qty ? 'done' : 'short';

export default function PickSheet() {
  const { id: pickerId, orderId } = useParams<{ id: string; orderId: string }>();
  const [params] = useSearchParams();
  const dept = params.get('dept') || 'machinery';
  const navigate = useNavigate();
  const toast = useToast();

  const live = useLive<Sheet>(`/orders/${orderId}/sheet`);
  const order = live.data?.order;
  const lines = live.data?.lines ?? [];

  const [view, setView] = useState<'all' | 'todo'>('all');
  const [sortByLoc, setSortByLoc] = useState(false);
  const [shortLine, setShortLine] = useState<Line | null>(null);
  const [shortQty, setShortQty] = useState('');
  const [cartons, setCartons] = useState('');
  const [confirmFinish, setConfirmFinish] = useState(false);
  const [busy, setBusy] = useState(false);

  const back = () => (pickerId ? navigate(`/picker/${pickerId}?dept=${dept}`, { replace: true })
    : window.history.length > 1 ? navigate(-1) : navigate('/'));
  const autoPrint = params.get('print') === '1';
  useEffect(() => {
    if (autoPrint && live.data) { const t = setTimeout(() => window.print(), 400); return () => clearTimeout(t); }
  }, [autoPrint, !!live.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const canEdit = !!pickerId && order?.status === 'PICKING' && order?.picker_id === pickerId;

  // Read-only copy of an order that has been (or is being) checked → show the check result
  const showCheck = !pickerId && !!order && (['CHECKING', 'DONE'].includes(order.status) || lines.some(l => l.check_status));
  const extras = lines.filter(l => l.is_extra);
  const cutCount = lines.filter(l => l.check_status === 'cut').length;
  const suppliedQty = lines.reduce((n, l) => n + effQty(l), 0);
  const changedCount = lines.filter(l => l.checked_qty != null && l.check_status !== 'cut').length;

  const done  = lines.filter(l => stateOf(l) === 'done').length;
  const short = lines.filter(l => stateOf(l) === 'short').length;
  const todo  = lines.length - done - short;
  const pct   = lines.length ? Math.round(((done + short) / lines.length) * 100) : 0;
  const totalQty = lines.filter(l => !l.is_extra).reduce((n, l) => n + l.qty, 0);
  const hasLocation = lines.some(l => l.location);
  const hasCode = lines.some(l => l.item_code);

  const shown = useMemo(() => {
    const base = lines.filter(l => !l.is_extra);
    let list = view === 'todo' ? base.filter(l => stateOf(l) === 'todo') : base;
    if (sortByLoc) list = [...list].sort((a, b) => (a.location || '~').localeCompare(b.location || '~', undefined, { numeric: true }));
    return list;
  }, [lines, view, sortByLoc]);

  // ── Save one line (instant on screen, saved in the background) ──
  const setPicked = async (line: Line, picked: number | null) => {
    if (!pickerId) return;                       // read-only view
    if (!canEdit) { toast(order?.status === 'ASSIGNED' ? '❌ Tap Start Picking first' : '❌ This order is no longer being picked'); return; }
    const before = line.picked_qty;
    live.mutate(s => ({ ...s, lines: s.lines.map(l => (l.id === line.id ? { ...l, picked_qty: picked } : l)) }));
    try {
      await api.patch(`/orders/${orderId}/lines/${line.id}`, { picker_id: pickerId, picked_qty: picked });
    } catch (err: any) {
      live.mutate(s => ({ ...s, lines: s.lines.map(l => (l.id === line.id ? { ...l, picked_qty: before } : l)) }));
      toast(`❌ ${err.response?.data?.error || 'Not saved — check connection'}`);
    }
  };
  const tap = (l: Line) => setPicked(l, stateOf(l) === 'todo' ? l.qty : null);

  const openShort = (l: Line) => {
    setShortLine(l);
    setShortQty(l.picked_qty !== null && l.picked_qty < l.qty ? fmtQty(l.picked_qty) : '');
  };
  const saveShort = () => {
    if (!shortLine) return;
    const n = Number(shortQty);
    if (shortQty === '' || !Number.isFinite(n) || n < 0) { toast('❌ Enter the quantity you collected'); return; }
    setPicked(shortLine, Math.min(n, shortLine.qty));
    setShortLine(null);
  };

  const start = async () => {
    setBusy(true);
    try {
      await api.patch(`/orders/${orderId}/start-picking`, { picker_id: pickerId });
      await live.refresh();
      toast('Picking started');
    } catch (err: any) {
      toast(`❌ ${err.response?.data?.error || 'Could not start'}`);
    } finally { setBusy(false); }
  };

  const finish = async () => {
    setConfirmFinish(false);
    setBusy(true);
    try {
      await api.patch(`/orders/${orderId}/end-picking`, { picker_id: pickerId, cartons: cartons ? Number(cartons) : undefined });
      toast(`${order?.so_number} picked`);
      back();
    } catch (err: any) {
      toast(`❌ ${err.response?.data?.error || 'Could not finish'}`);
      setBusy(false);
    }
  };
  const askFinish = () => (todo > 0 || short > 0 ? setConfirmFinish(true) : finish());

  if (live.loading) {
    return <div className="p-3"><Skeleton className="max-w-3xl mx-auto h-[70vh]" /></div>;
  }
  if (!order) {
    return (
      <div className="p-6 text-center">
        <p className="mt-16 text-sm text-ink-700 inline-flex items-center gap-2"><TriangleAlert size={16} className="text-amber-600" />{live.error || 'This order could not be found.'}</p>
        <div><button onClick={back} className="btn btn-secondary mt-4"><ArrowLeft size={16} />Back</button></div>
      </div>
    );
  }

  const cell = 'px-2 py-2.5 align-top';

  return (
    <div className="min-h-[calc(100vh-7rem)] bg-ink-200/60 pb-32 lg:pb-28 print:bg-white print:pb-0 print:min-h-0">
      {/* Top bar */}
      <div className="sticky top-[calc(3rem+env(safe-area-inset-top))] lg:top-0 z-30 bg-white border-b border-ink-200 print:hidden">
        <div className="max-w-3xl mx-auto flex items-center gap-2 px-2 sm:px-3 h-14">
          <button onClick={back} aria-label="Back" className="btn btn-ghost btn-icon shrink-0"><ArrowLeft size={18} /></button>
          <div className="flex-1 min-w-0">
            <div className="text-xs text-ink-500 truncate">
              Sales order · {pickerId ? 'tick items as you collect them' : order.status === 'DONE' ? 'checked and completed' : 'view only'}
            </div>
            <div className="font-semibold text-base text-ink-900 leading-tight truncate tabular-nums">{order.so_number}</div>
          </div>
          {!pickerId && (
            <button onClick={() => window.print()} className="btn btn-secondary shrink-0"><Printer size={16} /><span className="max-sm:hidden">Print</span></button>
          )}
          {pickerId && lines.length > 0 && (
            <div className="text-right shrink-0 pr-1">
              <div className="text-lg font-semibold leading-none tabular-nums text-ink-900">{done + short}<span className="text-ink-400 text-sm font-normal">/{lines.length}</span></div>
              <div className="text-[11px] text-ink-500">items</div>
            </div>
          )}
        </div>
        {pickerId && lines.length > 0 && (
          <div className="h-1 bg-ink-100">
            <div className={`h-full transition-all ${short ? 'bg-amber-500' : 'bg-green-600'}`} style={{ width: `${pct}%` }} />
          </div>
        )}
      </div>

      <div className="max-w-3xl mx-auto px-2 sm:px-3 pt-3 print:max-w-none print:p-0">
        {/* Start banner (if opened before starting) */}
        {pickerId && order.status === 'ASSIGNED' && order.picker_id === pickerId && (
          <button onClick={start} disabled={busy} className="btn btn-primary btn-lg w-full mb-3">
            <Play size={17} className="fill-current" /> Start picking
          </button>
        )}

        {/* ── The "paper" ── */}
        <PrintCopy order={order} lines={lines} />
        <div className="bg-white shadow-panel rounded-sm border border-ink-300 px-3 sm:px-6 py-4 text-[13px] text-ink-900 print:hidden">
          <div className="flex justify-between items-baseline -mt-1 mb-1">
            <span className="hidden print:block text-base font-bold">FINE ENTERPRISES · SALES ORDER</span>
            <span className="ml-auto text-[11px] italic text-slate-500">
              {pickerId ? 'Digital Copy' : order.status === 'DONE' ? 'Digital Copy · checked' : 'Digital Copy · view only'}
            </span>
          </div>

          {/* Header — customer left, order details right */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3">
            <div className="min-w-0">
              <div className="text-slate-600">Customer Details :</div>
              <div className="font-bold text-[15px] leading-snug uppercase">{order.customer_name || '—'}</div>
              {order.customer_address && (
                <div className="whitespace-pre-line leading-snug text-slate-700 uppercase">{order.customer_address}</div>
              )}
              {order.customer_phone && <div className="text-slate-700 mt-0.5">{order.customer_phone}</div>}
            </div>
            <dl className="grid grid-cols-[auto_auto_1fr] gap-x-2 gap-y-0.5 self-start">
              <Row label="Fine.Order No." value={<b>{order.so_number}</b>} />
              <Row label="Dated" value={fmtDate(order.report_date || order.created_at)} />
              <Row label="Sales Rep" value={order.sales_rep || '—'} />
              <Row label="Delivery Type" value={<DeliveryTag type={order.delivery_type} />} />
              {order.order_type && <Row label="Note" value={order.order_type} />}
            </dl>
          </div>

          {/* Toolbar */}
          {lines.length > 0 && !showCheck && (
            <div className="flex items-center gap-2 mt-4 overflow-x-auto no-scrollbar print:hidden">
              <Tab active={view === 'all'} onClick={() => setView('all')}>All {lines.length}</Tab>
              <Tab active={view === 'todo'} onClick={() => setView('todo')}>To collect {todo}</Tab>
              {hasLocation && <Tab active={sortByLoc} onClick={() => setSortByLoc(v => !v)}><MapPin size={12} />By location</Tab>}
              <span className="ml-auto shrink-0 text-xs tabular-nums">
                {done > 0 && <span className="text-green-700 font-semibold">{done} collected</span>}
                {short > 0 && <span className="text-amber-700 font-semibold ml-2">{short} short</span>}
              </span>
            </div>
          )}

          {/* Items table */}
          <table className="w-full mt-2 border-collapse">
            <thead>
              <tr className="border-y-2 border-slate-800 text-[11px] font-bold text-left">
                <th className={`${cell} w-8`}>S.N.</th>
                {hasCode && <th className={cell}>Code</th>}
                <th className={cell}>Description of Goods</th>
                <th className={`${cell} text-right whitespace-nowrap`}>Qty. Unit</th>
                {hasLocation && <th className={`${cell} hidden sm:table-cell`}>Location</th>}
                <th className={`${cell} w-12 text-center`}>{showCheck ? 'Checked' : <Check size={14} className="inline" aria-label="Collected" />}</th>
              </tr>
            </thead>
            <tbody>
              {lines.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-500">
                    <FileText size={26} strokeWidth={1.5} className="mx-auto mb-2 text-slate-400" />
                    <b>Item list not loaded for this order.</b>
                    <div className="text-xs mt-1">Admin: re-upload today's sales order report on the Orders page to add it.
                      {pickerId && ' Meanwhile pick from the printed copy.'}</div>
                  </td>
                </tr>
              )}
              {lines.length > 0 && shown.length === 0 && (
                <tr><td colSpan={6} className="py-6 text-center text-green-700 font-semibold">Everything collected</td></tr>
              )}
              {shown.map(l => {
                const st = stateOf(l);
                const cut = showCheck && l.check_status === 'cut';
                return (
                  <tr key={l.id} onClick={() => tap(l)}
                    className={`border-b border-slate-200 ${pickerId ? 'cursor-pointer active:bg-slate-100' : ''}
                      ${showCheck ? (cut ? 'bg-red-50 print:bg-white' : '') : st === 'done' ? 'bg-green-50' : st === 'short' ? 'bg-amber-50' : ''}`}>
                    <td className={`${cell} font-bold`}>{l.line_no}.</td>
                    {hasCode && <td className={`${cell} font-bold text-[11px] sm:text-[13px] tabular-nums whitespace-nowrap`}>{l.item_code || ''}</td>}
                    <td className={cell}>
                      <div className={`font-bold uppercase leading-snug
                        ${cut ? 'line-through decoration-2 decoration-red-600 text-red-700' : !showCheck && st === 'done' ? 'line-through text-slate-400' : ''}`}>
                        {l.description || <span className="normal-case font-normal text-slate-400">Item name not in item master</span>}
                      </div>
                      {cut && <div className="text-xs text-red-700 font-semibold mt-0.5">Cut off · not supplied</div>}
                      {l.location && <div className="sm:hidden mt-1 mr-3 inline-flex items-center gap-1 bg-ink-100 text-ink-700 px-1.5 h-5 rounded text-[11px] font-semibold"><MapPin size={11} />{l.location}</div>}
                      {st === 'short' && !cut && (
                        <div className="text-xs text-amber-800 font-semibold mt-1">Short: collected {fmtQty(l.picked_qty!)} of {fmtQty(l.qty)}</div>
                      )}
                      {canEdit && st !== 'done' && (
                        <button onClick={e => { e.stopPropagation(); openShort(l); }}
                          className="mt-1 text-[11px] font-semibold text-amber-700 underline underline-offset-2">
                          {st === 'short' ? 'Edit short qty' : 'Not enough stock?'}
                        </button>
                      )}
                    </td>
                    <td className={`${cell} text-right whitespace-nowrap`}>
                      {showCheck && !cut && l.checked_qty != null && <s className="text-xs text-slate-400 mr-1">{fmtQty(l.qty)}</s>}
                      <span className={`text-lg font-bold ${cut ? 'line-through text-red-700' : showCheck && l.checked_qty != null ? 'text-brand-700' : !showCheck && st === 'done' ? 'text-green-700' : ''}`}>
                        {fmtQty(showCheck && !cut && l.checked_qty != null ? l.checked_qty : l.qty)}
                      </span>
                      <span className="text-xs font-semibold ml-1">{l.unit || 'Pcs'}</span>
                    </td>
                    {hasLocation && <td className={`${cell} hidden sm:table-cell font-semibold text-xs`}>{l.location || ''}</td>}
                    <td className={`${cell} text-center`}>
                      {showCheck ? (
                        l.check_status === 'ok' ? <Check size={20} strokeWidth={3} className="inline text-green-700" aria-label="Checked" />
                        : l.check_status === 'cut' ? <X size={20} strokeWidth={3} className="inline text-red-700" aria-label="Cut" />
                        : <span className="text-slate-300">—</span>
                      ) : (
                      <span className={`inline-flex w-8 h-8 rounded-md border-2 items-center justify-center text-base font-bold
                        ${st === 'done' ? 'bg-green-600 border-green-600 text-white'
                          : st === 'short' ? 'bg-amber-400 border-amber-400 text-white' : 'border-slate-400 text-transparent'}`}>
                        {st === 'short' ? '!' : <Check size={18} strokeWidth={3} />}
                      </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            {lines.length > 0 && (
              <tfoot>
                <tr className="border-t-2 border-slate-800 font-bold">
                  <td colSpan={2 + (hasCode ? 1 : 0)} className={`${cell} text-right`}>Total Qty</td>
                  <td className={`${cell} text-right`}>{fmtQty(totalQty)}</td>
                  <td colSpan={1 + (hasLocation ? 1 : 0)} />
                </tr>
                {showCheck && (cutCount > 0 || extras.length > 0 || changedCount > 0) && (
                  <tr className="font-bold text-ink-700">
                    <td colSpan={2 + (hasCode ? 1 : 0)} className={`${cell} pt-0 text-right`}>Supplied Qty{cutCount > 0 && ` (${cutCount} cut)`}{extras.length > 0 && ' incl. additional'}</td>
                    <td className={`${cell} pt-0 text-right`}>{fmtQty(suppliedQty)}</td>
                    <td colSpan={1 + (hasLocation ? 1 : 0)} />
                  </tr>
                )}
              </tfoot>
            )}
          </table>

          {/* Items added by the checker */}
          {extras.length > 0 && (
            <div className="mt-5">
              <div className="text-[11px] font-bold mb-1 flex items-center gap-1.5"><PackagePlus size={13} />Additional items (added at checking)</div>
              <ExtraTable lines={extras} hasCode={hasCode || extras.some(l => l.item_code)} />
            </div>
          )}

          {/* Checker's notes */}
          {order.check_notes && (
            <div className="mt-4 border border-slate-300 rounded-sm px-3 py-2">
              <div className="text-[11px] font-bold flex items-center gap-1.5"><StickyNote size={13} />Notes</div>
              <p className="whitespace-pre-line mt-0.5">{order.check_notes}</p>
            </div>
          )}

          {/* Footer — like the bottom of the printed copy */}
          <div className="grid grid-cols-2 sm:grid-cols-4 print:grid-cols-4 gap-3 mt-6 text-center text-xs">
            <Sign label="Taken By">
              <b>{order.picker_name || '—'}</b>
              {order.picker_end && <div className="text-[10px] text-slate-500">{fmtDateTime(order.picker_end)}</div>}
            </Sign>
            <Sign label="Checked By/Date">
              {order.checker_name ? (
                <>
                  <b>{order.checker_name}{order.checker2_name && ` & ${order.checker2_name}`}</b>
                  {order.checker_end
                    ? <div className="text-[10px] text-slate-500">{fmtDateTime(order.checker_end)}{order.checking_time && ` · ${order.checking_time}`}</div>
                    : <div className="text-[10px] text-slate-500">checking…</div>}
                </>
              ) : <span className="text-slate-300">—</span>}
            </Sign>
            <Sign label="Authorized By">{order.approved_by_name ? <b>{order.approved_by_name}</b> : <span className="text-slate-300">—</span>}</Sign>
            <Sign label="No of Carton">
              {canEdit ? (
                <input type="number" inputMode="numeric" min={0} value={cartons} onChange={e => setCartons(e.target.value)}
                  onClick={e => e.stopPropagation()} placeholder="0"
                  className="w-16 text-center font-bold text-base border-b-2 border-slate-400 focus:border-brand-600 focus:outline-none" />
              ) : <b>{order.cartons ?? '—'}</b>}
              {order.carton_weight != null && <div className="text-[10px] text-slate-500">{order.carton_weight} {order.carton_weight_unit || 'kg'}</div>}
            </Sign>
          </div>
        </div>
      </div>

      {/* Finish bar */}
      {canEdit && (
        <div className="fixed inset-x-0 lg:left-56 bottom-[calc(4rem+env(safe-area-inset-bottom))] lg:bottom-4 z-40 px-3 pb-2 lg:pb-0 print:hidden">
          <div className="max-w-3xl mx-auto bg-white rounded-lg shadow-pop border border-ink-200 p-2.5 pl-4 flex items-center gap-3">
            <div className="flex-1 min-w-0 text-sm">
              {lines.length > 0 ? (
                <>
                  <div className="font-semibold text-ink-900 tabular-nums">{done + short} of {lines.length} items</div>
                  <div className="text-xs text-ink-500">{todo ? `${todo} still to collect` : short ? `${short} short` : 'All collected'}</div>
                </>
              ) : <div className="text-ink-500 text-xs">Finish when the order is picked</div>}
            </div>
            <button onClick={askFinish} disabled={busy}
              className={`btn btn-lg shrink-0 ${todo === 0 && lines.length ? 'btn-success' : 'btn-primary'}`}>
              <CircleCheck size={18} /> Finish picking
            </button>
          </div>
        </div>
      )}
      {pickerId && ['PICKED', 'CHECKING', 'DONE'].includes(order.status) && (
        <div className="max-w-3xl mx-auto px-3 mt-3">
          <div className="flex items-center gap-2 bg-green-50 border border-green-200 text-green-800 rounded-md px-3 py-2.5 text-sm">
            <CircleCheck size={16} className="shrink-0" /> Picking completed. This copy is now read-only.
          </div>
        </div>
      )}

      {/* Short-quantity dialog */}
      {shortLine && (
        <Dialog onClose={() => setShortLine(null)}>
          <h3 className="text-base font-semibold text-ink-900">How many did you collect?</h3>
          <p className="text-sm text-ink-700 mt-1">{shortLine.description}</p>
          <p className="text-xs text-ink-500 mt-0.5 tabular-nums">Ordered: {fmtQty(shortLine.qty)} {shortLine.unit || 'Pcs'}</p>
          <div className="flex items-center gap-2 mt-4">
            <button onClick={() => setShortQty(q => String(Math.max(0, (Number(q) || 0) - 1)))}
              aria-label="One less" className="btn btn-secondary w-14 h-14 px-0"><Minus size={20} /></button>
            <input type="number" inputMode="decimal" min={0} max={shortLine.qty} autoFocus value={shortQty}
              onChange={e => setShortQty(e.target.value)} placeholder="0"
              className="input flex-1 min-w-0 h-14 text-center text-2xl font-semibold tabular-nums" />
            <button onClick={() => setShortQty(q => String(Math.min(shortLine.qty, (Number(q) || 0) + 1)))}
              aria-label="One more" className="btn btn-secondary w-14 h-14 px-0"><Plus size={20} /></button>
          </div>
          <p className="text-xs text-ink-500 mt-2">Enter 0 if none were available.</p>
          <div className="flex gap-2 mt-4">
            {shortLine.picked_qty !== null && (
              <button onClick={() => { setPicked(shortLine, null); setShortLine(null); }}
                className="btn btn-secondary h-11">Clear</button>
            )}
            <button onClick={() => setShortLine(null)} className="btn btn-secondary h-11 flex-1">Cancel</button>
            <button onClick={saveShort} className="btn h-11 flex-1 bg-amber-500 text-ink-950 hover:bg-amber-400">Save short qty</button>
          </div>
        </Dialog>
      )}

      {/* Finish with missing items? */}
      {confirmFinish && (
        <Dialog onClose={() => setConfirmFinish(false)}>
          <h3 className="text-base font-semibold text-ink-900">Finish picking {order.so_number}?</h3>
          <div className="text-sm text-ink-600 mt-2 space-y-1">
            {todo > 0 && <p className="text-red-800 font-medium">{todo} item{todo === 1 ? '' : 's'} not ticked yet.</p>}
            {short > 0 && <p className="text-amber-800 font-medium">{short} item{short === 1 ? '' : 's'} marked short.</p>}
            <p>The checker will see this.</p>
          </div>
          <div className="flex gap-2 mt-5">
            <button onClick={() => setConfirmFinish(false)} className="btn btn-secondary h-11 flex-1">Keep picking</button>
            <button onClick={finish} className="btn btn-primary h-11 flex-1">Finish anyway</button>
          </div>
        </Dialog>
      )}
    </div>
  );
}

// ── Printed copy (A4) — laid out like the BusyWin printed sales order ──
// Only rendered when printing. The signature row sits at the bottom of the page.
function PrintCopy({ order, lines }: { order: SheetOrder; lines: Line[] }) {
  const main = lines.filter(l => !l.is_extra);
  const extras = lines.filter(l => l.is_extra);
  const all = [...main, ...extras];
  const hasCode = true;
  const hasLoc = all.some(l => l.location);
  const hasPrice = all.some(l => l.price != null || l.amount != null);
  const checked = all.some(l => l.check_status);
  const grand = all.reduce((n, l) => n + (lineTotal(l) ?? 0), 0);
  const th = 'font-bold text-left px-1.5 pb-1.5 whitespace-nowrap';
  const td = 'px-1.5 py-1.5 align-top';
  const time = (d?: string | null) => (d ? fmtDateTime(d) : '');

  return (
    <div className="hidden print:flex flex-col min-h-[268mm] text-[12.5px] leading-snug text-black">
      <div className="text-right italic text-[12px] mb-2">Digital Copy</div>

      {/* Header */}
      <div className="grid grid-cols-[1.1fr_1fr] gap-6">
        <div>
          <div>Customer Details :</div>
          <div className="uppercase">{order.customer_name || '—'}</div>
          {order.customer_address && <div className="uppercase whitespace-pre-line">{order.customer_address}</div>}
          {order.customer_phone && <div>{order.customer_phone}</div>}
        </div>
        <table className="self-start"><tbody>
          {([
            ['Fine.Order No.', order.so_number],
            ['Dated', fmtDate(order.report_date || order.created_at)],
            ['Sales Rep', order.sales_rep || ''],
            ['Delivery Type', order.delivery_type || ''],
            ['Note', order.order_type || ''],
          ] as [string, string][]).map(([k, v]) => (
            <tr key={k}><td className="pr-3 whitespace-nowrap">{k}</td><td className="pr-2">:</td><td>{v}</td></tr>
          ))}
        </tbody></table>
      </div>

      {/* Items */}
      <table className="w-full mt-5 border-collapse">
        <thead>
          <tr className="border-b border-black">
            <th className={th}>S.N.</th>
            {hasCode && <th className={th}>Code</th>}
            <th className={th}>Description of Goods</th>
            {hasPrice && <th className={`${th} text-right`}>Price</th>}
            <th className={`${th} text-right`}>Qty. Unit</th>
            {hasLoc && <th className={th}>Location</th>}
            {checked && <th className={`${th} text-center`}>Chk</th>}
            {hasPrice && <th className={`${th} text-right`}>Grand Total</th>}
          </tr>
        </thead>
        <tbody>
          {all.map((l, i) => {
            const cut = l.check_status === 'cut';
            const changed = !cut && l.checked_qty != null;
            const price = l.price ?? (l.amount != null && l.qty ? l.amount / l.qty : null);
            const total = lineTotal(l);
            return (
              <tr key={l.id} className="break-inside-avoid">
                <td className={td}>{i + 1}.</td>
                {hasCode && <td className={`${td} font-bold whitespace-nowrap`}>{l.item_code || ''}</td>}
                <td className={`${td} font-bold uppercase`}>
                  <span className={cut ? 'line-through' : ''}>{l.description}</span>
                  {cut && <span className="ml-1.5 normal-case font-semibold">(cut — not supplied)</span>}
                  {l.is_extra && <span className="ml-1.5 normal-case font-semibold">(added at checking)</span>}
                </td>
                {hasPrice && <td className={`${td} text-right whitespace-nowrap`}>{price != null ? fmtMoney(price) : ''}</td>}
                <td className={`${td} text-right whitespace-nowrap font-bold`}>
                  {changed && <s className="font-normal mr-1">{fmtQty(l.qty)}</s>}
                  <span className={cut ? 'line-through' : ''}>{fmtQty(changed ? l.checked_qty! : l.qty)}</span> {l.unit || 'Pcs'}
                </td>
                {hasLoc && <td className={`${td} whitespace-nowrap`}>{l.location || ''}</td>}
                {checked && <td className={`${td} text-center font-bold`}>{l.check_status === 'ok' ? '✓' : cut ? '✗' : ''}</td>}
                {hasPrice && <td className={`${td} text-right whitespace-nowrap font-bold`}>{total != null ? fmtMoney(total) : ''}</td>}
              </tr>
            );
          })}
        </tbody>
      </table>

      {order.check_notes && (
        <div className="mt-4"><span className="font-bold">Notes : </span><span className="whitespace-pre-line">{order.check_notes}</span></div>
      )}

      {/* Bottom of the page */}
      <div className="mt-auto pt-10 break-inside-avoid">
        {hasPrice && (
          <div className="flex justify-end gap-10 font-bold mb-6 pr-1.5">
            <span>Grand Total</span><span className="tabular-nums">{grand.toLocaleString('en-US', { maximumFractionDigits: 2 })}</span>
          </div>
        )}
        <div className="grid grid-cols-4 gap-6 items-end text-center">
          <PrintSign label="Taken By" name={order.picker_name} sub={time(order.picker_end)} />
          <PrintSign label="Checked By/Date"
            name={[order.checker_name, order.checker2_name].filter(Boolean).join(' & ')}
            sub={order.checker_end ? time(order.checker_end) : ''} />
          <PrintSign label="Authorized By" name={order.approved_by_name} sub="" />
          <PrintSign label="No of Carton" name={order.cartons != null ? String(order.cartons) : ''}
            sub={order.carton_weight != null ? `Weight ${order.carton_weight} ${order.carton_weight_unit || 'kg'}` : ''} big />
        </div>
      </div>
    </div>
  );
}

function PrintSign({ label, name, sub, big }: { label: string; name?: string | null; sub: string; big?: boolean }) {
  return (
    <div>
      <div className={`min-h-[2.6rem] flex flex-col justify-end ${big ? 'text-lg' : ''} font-bold`}>{name || ''}</div>
      <div className="text-[10px] min-h-[0.9rem]">{sub}</div>
      <div className="border-t border-black pt-1 mt-0.5">{label}</div>
    </div>
  );
}

export function ExtraTable({ lines, hasCode, onRemove }: { lines: Line[]; hasCode: boolean; onRemove?: (l: Line) => void }) {
  const c = 'px-2 py-2 align-top';
  return (
    <table className="w-full border-collapse">
      <thead>
        <tr className="border-y border-slate-500 text-[11px] font-bold text-left">
          <th className={`${c} w-8`}>#</th>
          {hasCode && <th className={c}>Code</th>}
          <th className={c}>Description</th>
          <th className={`${c} text-right whitespace-nowrap`}>Qty. Unit</th>
          {onRemove && <th className={`${c} w-10`}><span className="sr-only">Remove</span></th>}
        </tr>
      </thead>
      <tbody>
        {lines.map((l, i) => (
          <tr key={l.id} className="border-b border-slate-200">
            <td className={`${c} font-bold`}>{i + 1}.</td>
            {hasCode && <td className={`${c} text-xs font-semibold tabular-nums whitespace-nowrap`}>{l.item_code || ''}</td>}
            <td className={c}>
              <div className="font-bold uppercase leading-snug">{l.description || '—'}</div>
              {l.added_by && <div className="text-[11px] text-slate-500">Added by {l.added_by}</div>}
            </td>
            <td className={`${c} text-right whitespace-nowrap`}><b className="text-base">{fmtQty(l.qty)}</b> <span className="text-xs font-semibold">{l.unit || 'Pcs'}</span></td>
            {onRemove && (
              <td className={`${c} text-right`}>
                <button onClick={() => onRemove(l)} aria-label={`Remove ${l.description || l.item_code}`}
                  className="w-8 h-8 inline-flex items-center justify-center rounded-md text-ink-400 hover:text-red-700 hover:bg-red-50"><X size={16} /></button>
              </td>
            )}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function Row({ label, value }: { label: string; value: ReactNode }) {
  return (
    <>
      <dt className="text-slate-600 whitespace-nowrap">{label}</dt>
      <dd className="text-slate-600">:</dd>
      <dd className="min-w-0 break-words">{value}</dd>
    </>
  );
}

export function Sign({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col items-center">
      <div className="min-h-[2.5rem] flex flex-col items-center justify-end">{children}</div>
      <div className="w-full border-t border-slate-400 mt-1 pt-1 text-slate-600">{label}</div>
    </div>
  );
}

export function Tab({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button onClick={onClick}
      className={`shrink-0 inline-flex items-center gap-1 h-8 px-2.5 rounded-md text-xs font-medium border transition-colors
        ${active ? 'bg-ink-900 text-white border-ink-900' : 'bg-white text-ink-700 border-ink-300 hover:bg-ink-50'}`}>
      {children}
    </button>
  );
}

export function Dialog({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  return (
    <div className="fixed inset-0 z-[70] bg-ink-950/50 flex items-end sm:items-center justify-center p-3" onClick={onClose}>
      <div role="dialog" aria-modal="true" className="bg-white rounded-lg border border-ink-200 w-full max-w-sm p-5 shadow-pop" onClick={e => e.stopPropagation()}>{children}</div>
    </div>
  );
}
