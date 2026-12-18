import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft, Check, X, CircleCheck, TriangleAlert, Minus, Plus, PackagePlus, Search, StickyNote, Package, ListChecks, LoaderCircle, Pencil, Scale,
} from 'lucide-react';
import api from '../api/index';
import { useLive } from '../lib/useLive';
import { useToast } from '../components/Toast';
import { DeliveryTag, Skeleton } from '../components/ui';
import {
  type Line, type Sheet, fmtQty, fmtDate, fmtDateTime, effQty, Row, Sign, Tab, Dialog, ExtraTable,
} from './PickSheet';

// ─────────────────────────────────────────────────────────────────────
// Check sheet — opens when the checker starts checking an order.
// Same layout as the printed sales order. For every item the checker marks
//   ✓ correct (picked and available)   or   ✕ cut off (not supplied).
// Then records extra items, the number of cartons and notes, and finishes
// checking. Everything is saved as it is entered.
// ─────────────────────────────────────────────────────────────────────

interface MasterItem { item_code: string; item_name: string; unit: string | null; }

export default function CheckSheet() {
  const { id: checkerId, orderId } = useParams<{ id: string; orderId: string }>();
  const [params] = useSearchParams();
  const dept = params.get('dept') || 'machinery';
  const navigate = useNavigate();
  const toast = useToast();

  const live = useLive<Sheet>(`/orders/${orderId}/sheet`);
  const order = live.data?.order;
  const lines = useMemo(() => live.data?.lines ?? [], [live.data]);
  const items = lines.filter(l => !l.is_extra);
  const extras = lines.filter(l => l.is_extra);

  const [view, setView] = useState<'all' | 'todo'>('all');
  const [cartons, setCartons] = useState('');
  const [notes, setNotes] = useState('');
  const [weight, setWeight] = useState('');
  const [weightUnit, setWeightUnit] = useState<'kg' | 'g'>('kg');
  const [adding, setAdding] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [qtyLine, setQtyLine] = useState<Line | null>(null);
  const [qtyValue, setQtyValue] = useState('');
  const loadedInfo = useRef(false);

  // Cartons / notes saved earlier (draft, or by the other checker)
  useEffect(() => {
    if (order && !loadedInfo.current) {
      loadedInfo.current = true;
      setCartons(order.cartons != null ? String(order.cartons) : '');
      setNotes(order.check_notes || '');
      setWeight(order.carton_weight != null ? String(order.carton_weight) : '');
      setWeightUnit(order.carton_weight_unit === 'g' ? 'g' : 'kg');
    }
  }, [order]);

  const back = () => navigate(`/checker/${checkerId}?dept=${dept}`, { replace: true });
  const isMine = !!order && (order.checker_id === checkerId || order.checker2_id === checkerId);
  const canEdit = isMine && order?.status === 'CHECKING';

  const ok = items.filter(l => l.check_status === 'ok').length;
  const cut = items.filter(l => l.check_status === 'cut').length;
  const todo = items.length - ok - cut;
  const shown = view === 'todo' ? items.filter(l => !l.check_status) : items;
  const totalQty = items.reduce((n, l) => n + l.qty, 0);
  const suppliedQty = lines.reduce((n, l) => n + effQty(l), 0);
  const changed = items.filter(l => l.checked_qty != null && l.check_status !== 'cut').length;

  const patchLine = (id: number, change: Partial<Line>) =>
    live.mutate(s => ({ ...s, lines: s.lines.map(l => (l.id === id ? { ...l, ...change } : l)) }));

  // qty: undefined = leave as is, null = back to the ordered qty, number = approved qty
  const mark = async (l: Line, status: 'ok' | 'cut' | null, qty?: number | null) => {
    if (!canEdit) { toast('❌ This order is not being checked by you'); return; }
    const before = { check_status: l.check_status ?? null, checked_qty: l.checked_qty ?? null };
    const nextQty = status === 'cut' ? null : qty === undefined ? before.checked_qty : (qty === l.qty ? null : qty);
    patchLine(l.id, { check_status: status, checked_qty: nextQty });
    try {
      await api.patch(`/orders/${orderId}/check-lines/${l.id}`,
        { checker_id: checkerId, status, ...(qty !== undefined ? { qty } : {}) });
    } catch (err: any) {
      patchLine(l.id, before);
      toast(`❌ ${err.response?.data?.error || 'Not saved — check connection'}`);
    }
  };

  const markRestOk = async () => {
    const rest = items.filter(l => !l.check_status);
    rest.forEach(l => patchLine(l.id, { check_status: 'ok' }));
    const results = await Promise.allSettled(rest.map(l =>
      api.patch(`/orders/${orderId}/check-lines/${l.id}`, { checker_id: checkerId, status: 'ok' })));
    if (results.some(r => r.status === 'rejected')) { toast('❌ Some items were not saved'); live.refresh(); }
  };

  const saveInfo = async () => {
    if (!canEdit) return;
    try { await api.patch(`/orders/${orderId}/check-info`, { checker_id: checkerId, cartons, notes, carton_weight: weight, carton_weight_unit: weightUnit }); }
    catch { /* saved again on finish */ }
  };

  const openQty = (l: Line) => {
    setQtyLine(l);
    const pickerShort = l.picked_qty !== null && l.picked_qty < l.qty ? l.picked_qty : null;
    setQtyValue(fmtQty(l.checked_qty ?? pickerShort ?? l.qty));
  };
  const saveQty = () => {
    if (!qtyLine) return;
    const n = Number(qtyValue);
    if (qtyValue === '' || !Number.isFinite(n) || n < 0) { toast('❌ Enter the approved quantity'); return; }
    if (n === 0) { mark(qtyLine, 'cut'); toast('Quantity 0, item marked as cut'); }
    else mark(qtyLine, 'ok', n);
    setQtyLine(null);
  };

  const removeExtra = async (l: Line) => {
    live.mutate(s => ({ ...s, lines: s.lines.filter(x => x.id !== l.id) }));
    try { await api.delete(`/orders/${orderId}/extra-lines/${l.id}`, { data: { checker_id: checkerId } }); }
    catch (err: any) { toast(`❌ ${err.response?.data?.error || 'Could not remove'}`); live.refresh(); }
  };

  const askFinish = () => {
    if (cartons.trim() === '') { toast('❌ Enter the number of cartons first', { type: 'error' }); document.getElementById('cartons')?.focus(); return; }
    if (todo > 0) setConfirm(true); else finish();
  };
  const finish = async () => {
    setConfirm(false);
    setBusy(true);
    try {
      await api.patch(`/orders/${orderId}/finish-checking`, { checker_id: checkerId, cartons, notes, carton_weight: weight, carton_weight_unit: weightUnit });
      toast(`${order?.so_number} checked and completed`);
      back();
    } catch (err: any) {
      toast(`❌ ${err.response?.data?.error || 'Could not finish'}`);
      setBusy(false);
    }
  };

  if (live.loading) return <div className="p-3"><Skeleton className="max-w-3xl mx-auto h-[70vh]" /></div>;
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
    <div className="min-h-[calc(100vh-7rem)] bg-ink-200/60 pb-36 lg:pb-28">
      {/* Top bar */}
      <div className="sticky top-[calc(3rem+env(safe-area-inset-top))] lg:top-0 z-30 bg-white border-b border-ink-200">
        <div className="max-w-3xl mx-auto flex items-center gap-2 px-2 sm:px-3 h-14">
          <button onClick={back} aria-label="Back" className="btn btn-ghost btn-icon shrink-0"><ArrowLeft size={18} /></button>
          <div className="flex-1 min-w-0">
            <div className="text-xs text-ink-500 truncate">Checking · tick correct items, cut missing ones</div>
            <div className="font-semibold text-base text-ink-900 leading-tight truncate tabular-nums">{order.so_number}</div>
          </div>
          {items.length > 0 && (
            <div className="text-right shrink-0 pr-1">
              <div className="text-lg font-semibold leading-none tabular-nums text-ink-900">{ok + cut}<span className="text-ink-400 text-sm font-normal">/{items.length}</span></div>
              <div className="text-[11px] text-ink-500">checked</div>
            </div>
          )}
        </div>
        {items.length > 0 && (
          <div className="h-1 bg-ink-100 flex">
            <div className="h-full bg-green-600 transition-all" style={{ width: `${items.length ? (ok / items.length) * 100 : 0}%` }} />
            <div className="h-full bg-red-500 transition-all" style={{ width: `${items.length ? (cut / items.length) * 100 : 0}%` }} />
          </div>
        )}
      </div>

      <div className="max-w-3xl mx-auto px-2 sm:px-3 pt-3 space-y-3">
        {!canEdit && (
          <div className="flex items-center gap-2 bg-amber-50 border border-amber-200 text-amber-900 rounded-md px-3 py-2.5 text-sm">
            <TriangleAlert size={16} className="shrink-0" />
            {order.status === 'DONE' ? 'Checking is finished. This copy is read-only.' : 'You are not checking this order, so it is read-only.'}
          </div>
        )}

        {items.some(l => !l.description) && (
          <div className="flex items-start gap-2 bg-amber-50 border border-amber-200 text-amber-900 rounded-md px-3 py-2.5 text-sm">
            <TriangleAlert size={16} className="shrink-0 mt-0.5" />
            <span>
              {items.filter(l => !l.description).length} item{items.filter(l => !l.description).length === 1 ? ' has' : 's have'} no name because the code is not in the item master.
              Ask the admin to upload the latest item master (Admin → Item master).
            </span>
          </div>
        )}

        {/* ── The "paper" ── */}
        <div className="bg-white shadow-panel rounded-sm border border-ink-300 px-3 sm:px-6 py-4 text-[13px] text-ink-900">
          <div className="text-right text-[11px] italic text-slate-500 -mt-1 mb-1">Digital Copy · checking</div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3">
            <div className="min-w-0">
              <div className="text-slate-600">Customer Details :</div>
              <div className="font-bold text-[15px] leading-snug uppercase">{order.customer_name || '—'}</div>
              {order.customer_address && <div className="whitespace-pre-line leading-snug text-slate-700 uppercase">{order.customer_address}</div>}
              {order.customer_phone && <div className="text-slate-700 mt-0.5">{order.customer_phone}</div>}
            </div>
            <dl className="grid grid-cols-[auto_auto_1fr] gap-x-2 gap-y-0.5 self-start">
              <Row label="Fine.Order No." value={<b>{order.so_number}</b>} />
              <Row label="Dated" value={fmtDate(order.report_date || order.created_at)} />
              <Row label="Sales Rep" value={order.sales_rep || '—'} />
              <Row label="Delivery Type" value={<DeliveryTag type={order.delivery_type} />} />
              <Row label="Picked By" value={order.picker_name || '—'} />
            </dl>
          </div>

          {items.length > 0 && (
            <div className="flex items-center gap-2 mt-4 overflow-x-auto no-scrollbar">
              <Tab active={view === 'all'} onClick={() => setView('all')}>All {items.length}</Tab>
              <Tab active={view === 'todo'} onClick={() => setView('todo')}>To check {todo}</Tab>
              {canEdit && todo > 0 && (
                <button onClick={markRestOk} className="shrink-0 inline-flex items-center gap-1 h-8 px-2.5 rounded-md text-xs font-medium border border-green-300 text-green-800 bg-green-50 hover:bg-green-100">
                  <ListChecks size={13} />Mark rest correct
                </button>
              )}
              <span className="ml-auto shrink-0 text-xs tabular-nums">
                {ok > 0 && <span className="text-green-700 font-semibold">{ok} correct</span>}
                {cut > 0 && <span className="text-red-700 font-semibold ml-2">{cut} cut</span>}
              </span>
            </div>
          )}

          <table className="w-full mt-2 border-collapse">
            <thead>
              <tr className="border-y-2 border-slate-800 text-[11px] font-bold text-left">
                <th className={`${cell} w-8`}>S.N.</th>
                <th className={cell}>Code</th>
                <th className={cell}>Description of Goods</th>
                <th className={`${cell} text-right whitespace-nowrap`}>Qty. Unit</th>
                <th className={`${cell} text-center w-[6.5rem]`}>Correct / Cut</th>
              </tr>
            </thead>
            <tbody>
              {items.length === 0 && (
                <tr><td colSpan={6} className="py-6 text-center text-slate-500">
                  <b>Item list not loaded for this order.</b>
                  <div className="text-xs mt-1">Check from the printed copy, then record cartons and finish below.</div>
                </td></tr>
              )}
              {items.length > 0 && shown.length === 0 && (
                <tr><td colSpan={6} className="py-6 text-center text-green-700 font-semibold">Every item has been checked</td></tr>
              )}
              {shown.map(l => {
                const st = l.check_status ?? null;
                const pickedShort = l.picked_qty !== null && l.picked_qty < l.qty;
                return (
                  <tr key={l.id} className={`border-b border-slate-200 ${st === 'ok' ? 'bg-green-50' : st === 'cut' ? 'bg-red-50' : ''}`}>
                    <td className={`${cell} font-bold`}>{l.line_no}.</td>
                    <td className={`${cell} font-bold text-[11px] sm:text-[13px] tabular-nums whitespace-nowrap`}>{l.item_code || <span className="text-slate-300">—</span>}</td>
                    <td className={cell} onClick={() => canEdit && mark(l, st === 'ok' ? null : 'ok')}>
                      <div className={`font-bold uppercase leading-snug ${st === 'cut' ? 'line-through decoration-2 decoration-red-600 text-red-700' : ''}`}>
                        {l.description || <span className="normal-case font-normal text-slate-400">Item name not in item master</span>}
                      </div>
                      {st === 'cut' && <div className="text-xs text-red-700 font-semibold mt-0.5">Cut off · not supplied</div>}
                      {st !== 'cut' && pickedShort && (
                        <div className="text-xs text-amber-800 font-semibold mt-0.5">Picker collected {fmtQty(l.picked_qty!)} of {fmtQty(l.qty)}</div>
                      )}
                      {st !== 'cut' && l.picked_qty === null && order.picker_end && (
                        <div className="text-xs text-slate-500 mt-0.5">Not ticked by the picker</div>
                      )}
                      {st !== 'cut' && l.checked_qty != null && (
                        <div className="text-xs text-brand-700 font-semibold mt-0.5">Qty changed: {fmtQty(l.checked_qty)} of {fmtQty(l.qty)} approved</div>
                      )}
                      {canEdit && st !== 'cut' && (
                        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1.5">
                          {pickedShort && l.picked_qty! > 0 && l.checked_qty !== l.picked_qty && (
                            <button onClick={e => { e.stopPropagation(); mark(l, 'ok', l.picked_qty); }}
                              className="inline-flex items-center gap-1 h-7 px-2 rounded-md text-xs font-semibold bg-amber-100 text-amber-900 border border-amber-300 hover:bg-amber-200">
                              <Check size={13} strokeWidth={3} />Approve {fmtQty(l.picked_qty!)}
                            </button>
                          )}
                          <button onClick={e => { e.stopPropagation(); openQty(l); }}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-brand-700 underline underline-offset-2">
                            <Pencil size={12} />{l.checked_qty != null ? 'Edit qty' : 'Change qty'}
                          </button>
                        </div>
                      )}
                    </td>
                    <td className={`${cell} text-right whitespace-nowrap`}>
                      {st !== 'cut' && l.checked_qty != null && <s className="text-xs text-slate-400 mr-1">{fmtQty(l.qty)}</s>}
                      <span className={`text-lg font-bold ${st === 'cut' ? 'line-through text-red-700' : l.checked_qty != null ? 'text-brand-700' : st === 'ok' ? 'text-green-700' : ''}`}>
                        {fmtQty(st !== 'cut' && l.checked_qty != null ? l.checked_qty : l.qty)}
                      </span>
                      <span className="text-xs font-semibold ml-1">{l.unit || 'Pcs'}</span>
                    </td>
                    <td className={`${cell} text-center`}>
                      <div className="inline-flex gap-1.5">
                        <button onClick={() => mark(l, st === 'ok' ? null : 'ok')} disabled={!canEdit}
                          aria-label={`${l.description || l.item_code} correct`} aria-pressed={st === 'ok'}
                          className={`w-10 h-10 rounded-md border-2 inline-flex items-center justify-center transition-colors
                            ${st === 'ok' ? 'bg-green-600 border-green-600 text-white' : 'border-slate-300 text-slate-300 hover:border-green-500 hover:text-green-600'}`}>
                          <Check size={20} strokeWidth={3} />
                        </button>
                        <button onClick={() => mark(l, st === 'cut' ? null : 'cut')} disabled={!canEdit}
                          aria-label={`${l.description || l.item_code} cut off`} aria-pressed={st === 'cut'}
                          className={`w-10 h-10 rounded-md border-2 inline-flex items-center justify-center transition-colors
                            ${st === 'cut' ? 'bg-red-600 border-red-600 text-white' : 'border-slate-300 text-slate-300 hover:border-red-500 hover:text-red-600'}`}>
                          <X size={20} strokeWidth={3} />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
            {items.length > 0 && (
              <tfoot>
                <tr className="border-t-2 border-slate-800 font-bold">
                  <td colSpan={3} className={`${cell} text-right`}>Total Qty</td>
                  <td className={`${cell} text-right`}>{fmtQty(totalQty)}</td>
                  <td />
                </tr>
                {(cut > 0 || extras.length > 0 || changed > 0) && (
                  <tr className="font-bold text-ink-700">
                    <td colSpan={3} className={`${cell} pt-0 text-right`}>Supplied Qty</td>
                    <td className={`${cell} pt-0 text-right`}>{fmtQty(suppliedQty)}</td>
                    <td />
                  </tr>
                )}
              </tfoot>
            )}
          </table>

          {/* Additional items */}
          <div className="mt-5">
            <div className="flex items-center justify-between gap-2 mb-1">
              <div className="text-[11px] font-bold flex items-center gap-1.5"><PackagePlus size={13} />Additional items</div>
              {canEdit && (
                <button onClick={() => setAdding(true)} className="btn btn-sm btn-secondary"><Plus size={14} />Add item</button>
              )}
            </div>
            {extras.length > 0
              ? <ExtraTable lines={extras} hasCode onRemove={canEdit ? removeExtra : undefined} />
              : <p className="text-xs text-slate-400 border-y border-slate-200 py-2">None. Use Add item for anything packed that is not on the sales order.</p>}
          </div>

          {/* Footer */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-6 text-center text-xs">
            <Sign label="Taken By">
              <b>{order.picker_name || '—'}</b>
              {order.picker_end && <div className="text-[10px] text-slate-500">{fmtDateTime(order.picker_end)}</div>}
            </Sign>
            <Sign label="Checked By/Date">
              <b>{order.checker_name || '—'}{order.checker2_name && ` & ${order.checker2_name}`}</b>
              {order.checker_start && <div className="text-[10px] text-slate-500">started {fmtDateTime(order.checker_start)}</div>}
            </Sign>
            <Sign label="Authorized By"><span className="text-slate-300">—</span></Sign>
            <Sign label="No of Carton">
              <b className="text-base">{cartons || '—'}</b>
              {weight && <div className="text-[10px] text-slate-500">{weight} {weightUnit}</div>}
            </Sign>
          </div>
        </div>

        {/* Packing details */}
        {canEdit && (
          <section className="panel p-4 space-y-4">
            <div>
              <label htmlFor="cartons" className="text-sm font-semibold text-ink-900 flex items-center gap-1.5"><Package size={16} className="text-brand-600" />Number of cartons</label>
              <div className="flex items-center gap-2 mt-2 max-w-xs">
                <button onClick={() => { setCartons(c => String(Math.max(0, (Number(c) || 0) - 1))); }} onBlur={saveInfo}
                  aria-label="One less carton" className="btn btn-secondary w-12 h-12 px-0"><Minus size={20} /></button>
                <input id="cartons" type="number" inputMode="numeric" min={0} value={cartons} placeholder="0"
                  onChange={e => setCartons(e.target.value.replace(/[^0-9]/g, ''))} onBlur={saveInfo}
                  className="input h-12 flex-1 min-w-0 text-center text-2xl font-semibold tabular-nums" />
                <button onClick={() => { setCartons(c => String((Number(c) || 0) + 1)); }} onBlur={saveInfo}
                  aria-label="One more carton" className="btn btn-secondary w-12 h-12 px-0"><Plus size={20} /></button>
              </div>
            </div>
            <div>
              <label htmlFor="weight" className="text-sm font-semibold text-ink-900 flex items-center gap-1.5"><Scale size={16} className="text-brand-600" />Weight of the packed cartons <span className="font-normal text-ink-400">(total)</span></label>
              <div className="flex items-center gap-2 mt-2 max-w-xs">
                <input id="weight" type="number" inputMode="decimal" min={0} step="any" value={weight} placeholder="0.0"
                  onChange={e => setWeight(e.target.value)} onBlur={saveInfo}
                  className="input h-12 flex-1 min-w-0 text-center text-2xl font-semibold tabular-nums" />
                <div className="flex rounded-md border border-ink-200 p-0.5 bg-ink-50 h-12" role="group" aria-label="Weight unit">
                  {(['kg', 'g'] as const).map(u => (
                    <button key={u} type="button" aria-pressed={weightUnit === u}
                      onClick={() => setWeightUnit(u)} onBlur={saveInfo}
                      className={`w-12 rounded-[5px] text-sm font-semibold ${weightUnit === u ? 'bg-white text-ink-900 shadow-sm' : 'text-ink-500'}`}>{u}</button>
                  ))}
                </div>
              </div>
            </div>
            <div>
              <label htmlFor="notes" className="text-sm font-semibold text-ink-900 flex items-center gap-1.5"><StickyNote size={16} className="text-brand-600" />Notes <span className="font-normal text-ink-400">(optional)</span></label>
              <textarea id="notes" rows={3} value={notes} onChange={e => setNotes(e.target.value)} onBlur={saveInfo}
                placeholder="Anything the office or the customer should know"
                className="input h-auto py-2 mt-2 resize-y" />
            </div>
          </section>
        )}
      </div>

      {/* Finish bar */}
      {canEdit && (
        <div className="fixed inset-x-0 lg:left-56 bottom-[calc(4rem+env(safe-area-inset-bottom))] lg:bottom-4 z-40 px-3 pb-2 lg:pb-0">
          <div className="max-w-3xl mx-auto bg-white rounded-lg shadow-pop border border-ink-200 p-2.5 pl-4 flex items-center gap-3">
            <div className="flex-1 min-w-0 text-sm">
              <div className="font-semibold text-ink-900 tabular-nums">
                {items.length ? `${ok + cut} of ${items.length} checked` : 'No item list'}
              </div>
              <div className="text-xs text-ink-500 tabular-nums truncate">
                {[todo && `${todo} to check`, cut && `${cut} cut`, changed && `${changed} qty changed`, extras.length && `${extras.length} added`, cartons && `${cartons} carton${cartons === '1' ? '' : 's'}`, weight && `${weight} ${weightUnit}`].filter(Boolean).join(' · ') || 'All checked'}
              </div>
            </div>
            <button onClick={askFinish} disabled={busy}
              className={`btn btn-lg shrink-0 ${todo === 0 && cartons ? 'btn-success' : 'btn-primary'}`}>
              {busy ? <LoaderCircle size={18} className="animate-spin" /> : <CircleCheck size={18} />} Finish checking
            </button>
          </div>
        </div>
      )}

      {qtyLine && (
        <Dialog onClose={() => setQtyLine(null)}>
          <h3 className="text-base font-semibold text-ink-900">Change approved quantity</h3>
          <p className="text-sm text-ink-700 mt-1">{qtyLine.item_code && <b className="mr-1">{qtyLine.item_code}</b>}{qtyLine.description}</p>
          <p className="text-xs text-ink-500 mt-0.5 tabular-nums">Ordered: {fmtQty(qtyLine.qty)} {qtyLine.unit || 'Pcs'}</p>
          <div className="flex items-center gap-2 mt-4">
            <button onClick={() => setQtyValue(q => String(Math.max(0, (Number(q) || 0) - 1)))}
              aria-label="One less" className="btn btn-secondary w-14 h-14 px-0"><Minus size={20} /></button>
            <input type="number" inputMode="decimal" min={0} autoFocus value={qtyValue}
              onChange={e => setQtyValue(e.target.value)} onKeyDown={e => e.key === 'Enter' && saveQty()}
              className="input flex-1 min-w-0 h-14 text-center text-2xl font-semibold tabular-nums" />
            <button onClick={() => setQtyValue(q => String((Number(q) || 0) + 1))}
              aria-label="One more" className="btn btn-secondary w-14 h-14 px-0"><Plus size={20} /></button>
          </div>
          <p className="text-xs text-ink-500 mt-2">Only change this when a different quantity is approved, for example because of stock. The item is marked correct with this quantity.</p>
          <div className="flex gap-2 mt-4">
            {qtyLine.checked_qty != null && (
              <button onClick={() => { mark(qtyLine, 'ok', null); setQtyLine(null); }} className="btn btn-secondary h-11">Reset</button>
            )}
            <button onClick={() => setQtyLine(null)} className="btn btn-secondary h-11 flex-1">Cancel</button>
            <button onClick={saveQty} className="btn btn-primary h-11 flex-1">Save qty</button>
          </div>
        </Dialog>
      )}

      {adding && <AddItemDialog orderId={orderId!} checkerId={checkerId!} onClose={() => setAdding(false)}
        onAdded={l => { live.mutate(s => ({ ...s, lines: [...s.lines, l] })); setAdding(false); toast('Item added'); }} />}

      {confirm && (
        <Dialog onClose={() => setConfirm(false)}>
          <h3 className="text-base font-semibold text-ink-900">Finish checking {order.so_number}?</h3>
          <div className="text-sm text-ink-600 mt-2 space-y-1">
            <p className="text-red-800 font-medium">{todo} item{todo === 1 ? ' is' : 's are'} not marked correct or cut.</p>
            <p>They will be saved as unchecked.</p>
          </div>
          <div className="flex gap-2 mt-5">
            <button onClick={() => setConfirm(false)} className="btn btn-secondary h-11 flex-1">Keep checking</button>
            <button onClick={finish} className="btn btn-primary h-11 flex-1">Finish anyway</button>
          </div>
        </Dialog>
      )}
    </div>
  );
}

// ── Add an item that is not on the sales order ──────────────────────
function AddItemDialog({ orderId, checkerId, onClose, onAdded }: {
  orderId: string; checkerId: string; onClose: () => void; onAdded: (l: Line) => void;
}) {
  const toast = useToast();
  const [q, setQ] = useState('');
  const [results, setResults] = useState<MasterItem[]>([]);
  const [searching, setSearching] = useState(false);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [unit, setUnit] = useState('');
  const [qty, setQty] = useState('1');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) { setResults([]); return; }
    setSearching(true);
    const t = setTimeout(async () => {
      try { setResults((await api.get('/items/search', { params: { q: term, limit: 8 } })).data); }
      catch { setResults([]); }
      finally { setSearching(false); }
    }, 250);
    return () => clearTimeout(t);
  }, [q]);

  const pick = (m: MasterItem) => { setCode(m.item_code); setName(m.item_name); setUnit(m.unit || ''); setQ(''); setResults([]); };

  const save = async () => {
    if (!code.trim() && !name.trim()) { toast('❌ Enter the item code or the item name'); return; }
    if (!(Number(qty) > 0)) { toast('❌ Enter a quantity above 0'); return; }
    setSaving(true);
    try {
      const r = await api.post(`/orders/${orderId}/extra-lines`, { checker_id: checkerId, item_code: code, description: name, qty: Number(qty), unit });
      onAdded(r.data);
    } catch (err: any) {
      toast(`❌ ${err.response?.data?.error || 'Could not add the item'}`);
      setSaving(false);
    }
  };

  return (
    <Dialog onClose={onClose}>
      <h3 className="text-base font-semibold text-ink-900">Add an item</h3>
      <p className="text-sm text-ink-500 mt-0.5">For anything packed that is not on the sales order.</p>

      <div className="relative mt-4">
        <Search size={15} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-400 pointer-events-none" />
        <input type="search" value={q} onChange={e => setQ(e.target.value)} autoFocus
          placeholder="Search item master by code or name" aria-label="Search item master" className="input h-11 pl-8" />
        {(results.length > 0 || searching) && (
          <ul className="absolute z-10 left-0 right-0 mt-1 bg-white border border-ink-200 rounded-md shadow-pop max-h-56 overflow-y-auto">
            {searching && !results.length && <li className="px-3 py-2 text-sm text-ink-500">Searching…</li>}
            {results.map(m => (
              <li key={m.item_code}>
                <button onClick={() => pick(m)} className="w-full text-left px-3 py-2 hover:bg-brand-50">
                  <div className="text-xs font-semibold text-ink-500 tabular-nums">{m.item_code}</div>
                  <div className="text-sm text-ink-900">{m.item_name}</div>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="grid grid-cols-3 gap-2 mt-3">
        <div className="col-span-1">
          <label className="field-label" htmlFor="x-code">Item code</label>
          <input id="x-code" value={code} onChange={e => setCode(e.target.value)} className="input h-10" />
        </div>
        <div className="col-span-2">
          <label className="field-label" htmlFor="x-name">Item name</label>
          <input id="x-name" value={name} onChange={e => setName(e.target.value)} className="input h-10" />
        </div>
        <div>
          <label className="field-label" htmlFor="x-qty">Quantity</label>
          <input id="x-qty" type="number" inputMode="decimal" min={0} value={qty} onChange={e => setQty(e.target.value)} className="input h-10 text-center font-semibold tabular-nums" />
        </div>
        <div>
          <label className="field-label" htmlFor="x-unit">Unit</label>
          <input id="x-unit" value={unit} onChange={e => setUnit(e.target.value)} placeholder="Pcs" className="input h-10" />
        </div>
      </div>
      <p className="text-xs text-ink-500 mt-2">Enter just the code or just the name and the other is filled from the item master.</p>

      <div className="flex gap-2 mt-4">
        <button onClick={onClose} className="btn btn-secondary h-11 flex-1">Cancel</button>
        <button onClick={save} disabled={saving} className="btn btn-primary h-11 flex-1"><PackagePlus size={16} />{saving ? 'Adding…' : 'Add item'}</button>
      </div>
    </Dialog>
  );
}
