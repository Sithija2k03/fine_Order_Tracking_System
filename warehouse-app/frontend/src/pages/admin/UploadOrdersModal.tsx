import { useMemo, useRef, useState } from 'react';
import api from '../../api/index';
import { X, FileSpreadsheet, LoaderCircle, CircleAlert, TriangleAlert, Sparkles, Info, ChevronDown, ChevronUp } from 'lucide-react';
import { StatusBadge } from '../../components/ui';

// One sales order as returned by POST /orders/upload/preview
interface ParsedOrder {
  so_number: string;
  date: string | null;
  delivery_type_raw: string;
  delivery_type: string;
  salesman: string;
  customer: string;
  order_type: string;
  line_count: number;
  total_qty: number;
  total_amount: number;
  size: string;
  already_exists: boolean;
  existing_status: string | null;
  existing_picker: string | null;
  existing_line_count: number | null;
  items_changed: boolean;
  items_locked: boolean;
  items: { item: string; qty: number; unit?: string; code?: string; location?: string }[];
  address?: string;
  phone?: string;
}

interface Row extends ParsedOrder {
  include: boolean;
  picker_id: string;
}

interface Picker { id: string; name: string; }

interface Props {
  department: string;
  pickers: Picker[];
  onClose: () => void;
  onImported: (message: string, createdIds: string[]) => void;
}

const STANDARD_TYPES = ['Giving', 'Transport', 'Pronto', 'Guard-Room'];

export default function UploadOrdersModal({ department, pickers, onClose, onImported }: Props) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState('');
  const [rows, setRows]         = useState<Row[] | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [lineItems, setLineItems] = useState(0);
  const [error, setError]       = useState('');
  const [busy, setBusy]         = useState<'' | 'reading' | 'importing'>('');
  const [dragging, setDragging] = useState(false);
  const [showExisting, setShowExisting] = useState(false);

  // ── Step 1: send the report as-is; the server fills down and cleans it ──
  const readFile = async (file: File) => {
    setError('');
    if (!/\.xlsx$/i.test(file.name)) {
      setError('Please choose the Sales Order report Excel file (.xlsx).');
      return;
    }
    setFileName(file.name);
    setBusy('reading');
    try {
      const form = new FormData();
      form.append('file', file);
      // The shared api instance defaults to JSON, which would make axios turn the
      // FormData into JSON — override it so the file is sent as multipart.
      const res = await api.post(`/orders/upload/preview?department=${department}`, form, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      setRows(res.data.orders.map((o: ParsedOrder) => ({
        ...o,
        include: !o.already_exists && !!o.delivery_type,
        picker_id: '',
      })));
      setWarnings(res.data.warnings || []);
      setLineItems(res.data.totals?.line_items || 0);
    } catch (err: any) {
      setRows(null);
      setError(err.response?.data?.error || 'Could not read the report. Please try again.');
    } finally {
      setBusy('');
      if (fileInput.current) fileInput.current.value = '';
    }
  };

  const update = (so: string, patch: Partial<Row>) =>
    setRows(prev => prev && prev.map(r => (r.so_number === so ? { ...r, ...patch } : r)));

  const selectable = rows?.filter(r => !r.already_exists) ?? [];
  const selected   = rows?.filter(r => r.include && !r.already_exists) ?? [];
  const existing   = rows?.filter(r => r.already_exists).length ?? 0;
  // New orders first (in report order); orders already in the system go below
  const newRows      = rows?.filter(r => !r.already_exists) ?? [];
  const existingRows = rows?.filter(r => r.already_exists) ?? [];
  const allChecked = selectable.length > 0 && selected.length === selectable.length;

  const toggleAll = () =>
    setRows(prev => prev && prev.map(r => (r.already_exists ? r : { ...r, include: !allChecked })));

  // Any non-standard delivery values in the report (e.g. "No Delivery") stay selectable
  const typeOptions = useMemo(() => {
    const extra = new Set((rows ?? []).map(r => r.delivery_type).filter(t => t && !STANDARD_TYPES.includes(t)));
    return [...STANDARD_TYPES, ...extra];
  }, [rows]);

  // ── Step 2: create the selected orders ──
  // Orders already in the system with no item list yet — their items get filled in on import
  // (or whose list differs from the report and hasn't been ticked yet) get it added / refreshed
  const backfillRows = (rows ?? []).filter(r => r.already_exists && r.items_changed && !r.items_locked && r.items?.length);
  const newLists = backfillRows.filter(r => !r.existing_line_count).length;
  const refreshedLists = backfillRows.length - newLists;
  // Safety net: quantities that came out as 0 usually mean the Qty column wasn't recognised
  const zeroQtyLines = (rows ?? []).reduce((n, r) => n + (r.items || []).filter(it => !Number(it.qty)).length, 0);
  const allLines = (rows ?? []).reduce((n, r) => n + (r.items || []).length, 0);
  const canImport = selected.length > 0 || backfillRows.length > 0;

  const importOrders = async () => {
    if (!canImport) return;
    const missing = selected.filter(r => !r.delivery_type || !r.size);
    if (missing.length) {
      setError(`Choose a delivery type and size for: ${missing.map(r => r.so_number).join(', ')}`);
      return;
    }
    setError('');
    setBusy('importing');
    try {
      const res = await api.post('/orders/bulk', {
        department,
        orders: selected.map(r => ({
          so_number: r.so_number,
          size: r.size,
          delivery_type: r.delivery_type,
          picker_id: r.picker_id || undefined,
          customer: r.customer,
          salesman: r.salesman,
          address: r.address,
          phone: r.phone,
          order_type: r.order_type,
          date: r.date,
          items: r.items,          // item lines → the picker's digital sales order
        })),
        backfill: backfillRows.map(r => ({
          so_number: r.so_number, items: r.items, customer: r.customer, salesman: r.salesman,
          address: r.address, phone: r.phone, order_type: r.order_type, date: r.date,
        })),
      });
      const { created, skipped, orders, backfilled } = res.data;
      const parts = [];
      if (created) parts.push(`${created} new order${created === 1 ? '' : 's'} added`);
      if (backfilled) parts.push(`item lists added to ${backfilled} existing order${backfilled === 1 ? '' : 's'}`);
      if (!created && !backfilled) parts.push('nothing new to import');
      onImported(`${parts.join(' · ')}` + (skipped?.length ? ` · ${skipped.length} skipped` : ''),
        (orders || []).map((o: { id: string }) => String(o.id)));
    } catch (err: any) {
      setError(err.response?.data?.error || 'Import failed. Please try again.');
    } finally {
      setBusy('');
    }
  };

  const select = 'select h-8 text-[13px]';
  const note = 'flex items-start gap-2 rounded-md border px-3 py-2.5 mt-3 text-sm';

  return (
    <div className="fixed inset-0 z-[60] bg-ink-950/50 flex items-start md:items-center justify-center p-2 md:p-6 overflow-y-auto">
      <div role="dialog" aria-modal="true" aria-labelledby="upload-title" className="bg-white rounded-lg border border-ink-200 w-full max-w-6xl max-h-[95vh] flex flex-col shadow-pop">

        {/* Header */}
        <div className="flex items-start justify-between gap-3 px-4 md:px-5 py-3.5 border-b border-ink-200">
          <div>
            <h2 id="upload-title" className="text-base font-semibold text-ink-900">Upload sales order report</h2>
            <p className="text-ink-500 text-sm mt-0.5">Use the report exactly as it comes from BusyWin. There is no need to fill down or edit it.</p>
          </div>
          <button onClick={onClose} disabled={busy === 'importing'} aria-label="Close" className="btn btn-ghost btn-icon shrink-0"><X size={18} /></button>
        </div>

        <div className="p-4 md:p-5 overflow-y-auto flex-1">
          {/* Drop zone */}
          <div
            onDragOver={e => { e.preventDefault(); setDragging(true); }}
            onDragLeave={() => setDragging(false)}
            onDrop={e => { e.preventDefault(); setDragging(false); const f = e.dataTransfer.files[0]; if (f) readFile(f); }}
            onClick={() => busy || fileInput.current?.click()}
            className={`border border-dashed rounded-md cursor-pointer transition-colors
              ${rows ? 'px-3 py-2.5 text-left' : 'p-8 md:p-10 text-center'}
              ${dragging ? 'border-brand-500 bg-brand-50' : 'border-ink-300 hover:border-brand-400 hover:bg-ink-50'}`}
          >
            <input ref={fileInput} type="file" accept=".xlsx" className="hidden"
              onChange={e => { const f = e.target.files?.[0]; if (f) readFile(f); }} />
            {busy === 'reading' ? (
              <p className="text-ink-700 text-sm inline-flex items-center gap-2"><LoaderCircle size={16} className="animate-spin text-brand-600" />Reading {fileName}…</p>
            ) : rows ? (
              <p className="text-sm text-ink-700 flex items-center gap-2 flex-wrap">
                <FileSpreadsheet size={16} className="text-green-700 shrink-0" />
                <span className="font-medium text-ink-900">{fileName}</span>
                <span className="text-ink-500 tabular-nums">{lineItems} lines</span>
                <span className="text-brand-700 sm:ml-auto">Choose a different file</span>
              </p>
            ) : (
              <>
                <FileSpreadsheet size={32} strokeWidth={1.5} className="mx-auto text-ink-400 mb-3" />
                <p className="text-ink-900 font-medium">Choose the sales order report</p>
                <p className="text-ink-500 text-sm mt-1">or drag the .xlsx file here</p>
              </>
            )}
          </div>

          {error && (
            <div role="alert" className={`${note} border-red-200 bg-red-50 text-red-800`}><CircleAlert size={16} className="shrink-0 mt-0.5" />{error}</div>
          )}

          {rows && (
            <>
              {/* Summary */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-px bg-ink-200 border border-ink-200 rounded-md overflow-hidden mt-4">
                <Stat label="Orders in report" value={rows.length} />
                <Stat label="New orders" value={newRows.length} tone="strong" />
                <Stat label="Already in system" value={existing} tone="muted" />
                <Stat label="Selected to import" value={selected.length} tone="strong" />
              </div>

              {existing > 0 && newRows.length > 0 && (
                <div className={`${note} border-brand-200 bg-brand-50 text-brand-900`}><Sparkles size={16} className="shrink-0 mt-0.5 text-brand-600" /><span>
                  <b className="font-semibold">{newRows.length} new order{newRows.length === 1 ? '' : 's'}</b> since the last upload.
                  The {existing} order{existing === 1 ? '' : 's'} already in the system stay exactly as they are: pickers, progress and signatures are unchanged.
                </span></div>
              )}
              {existing > 0 && newRows.length === 0 && (
                <div className={`${note} border-ink-200 bg-ink-50 text-ink-700`}><Info size={16} className="shrink-0 mt-0.5" />No new orders. All {existing} orders in this report are already in the system.</div>
              )}

              {backfillRows.length > 0 && (
                <div className={`${note} border-ink-200 bg-ink-50 text-ink-700`}><Info size={16} className="shrink-0 mt-0.5" /><span>
                  Item lists will be {newLists > 0 && <><b>added to {newLists}</b> order{newLists === 1 ? '' : 's'}</>}
                  {newLists > 0 && refreshedLists > 0 && ' and '}
                  {refreshedLists > 0 && <><b>updated for {refreshedLists}</b> order{refreshedLists === 1 ? '' : 's'}</>} already in the system,
                  so pickers get the right digital sales order. Assignments and progress stay as they are; orders a picker has started ticking are left alone.
                </span></div>
              )}

              {zeroQtyLines > 0 && (
                <div className={`${note} border-red-200 bg-red-50 text-red-800`}><TriangleAlert size={16} className="shrink-0 mt-0.5" /><span>
                  <b className="font-semibold">{zeroQtyLines} of {allLines} item lines have quantity 0.</b> The report's Qty column may not have been read correctly —
                  check the file before importing.
                </span></div>
              )}

              {warnings.length > 0 && (
                <div className="rounded-md border border-amber-200 bg-amber-50 text-amber-900 px-3 py-2.5 mt-3 text-xs space-y-1">
                  {warnings.map((w, i) => <div key={i} className="flex gap-2"><TriangleAlert size={13} className="shrink-0 mt-px text-amber-600" />{w}</div>)}
                </div>
              )}

              {newRows.length > 0 && (
                <div className="flex items-center justify-between gap-3 mt-4 mb-2">
                  <p className="text-ink-500 text-xs">
                    Size is suggested from the number of lines (1–3 S, 4–10 M, 11+ L). Untick orders that
                    don't belong to this department.
                  </p>
                  <button onClick={toggleAll}
                    className="md:hidden btn btn-sm btn-secondary shrink-0">
                    {allChecked ? 'Untick all' : 'Tick all'}
                  </button>
                </div>
              )}

              {/* New orders — phone cards */}
              <div className="md:hidden border border-ink-200 rounded-md divide-y divide-ink-200">
                {newRows.map(r => (
                  <div key={r.so_number}
                    className={`p-3 ${r.include ? 'bg-white' : 'bg-ink-50 opacity-60'}`}>
                    <label className="flex items-start gap-3">
                      <input type="checkbox" checked={r.include}
                        onChange={e => update(r.so_number, { include: e.target.checked })}
                        className="w-5 h-5 mt-0.5 shrink-0" />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-ink-900 tabular-nums">{r.so_number}</span>
                          {existing > 0 && <NewBadge />}
                        </div>
                        <div className="text-xs text-ink-700 truncate">{r.customer || '—'}</div>
                        <div className="text-xs text-ink-500 tabular-nums">{r.salesman || '—'} · {r.line_count} lines · qty {r.total_qty}</div>
                      </div>
                    </label>
                    <div className="grid grid-cols-3 gap-2 mt-2">
                      <select value={r.delivery_type} onChange={e => update(r.so_number, { delivery_type: e.target.value })}
                        className={`${select} h-10 ${!r.delivery_type ? 'border-red-400' : ''}`}>
                        <option value="">Delivery</option>
                        {typeOptions.map(t => <option key={t} value={t}>{t}</option>)}
                      </select>
                      <select value={r.size} onChange={e => update(r.so_number, { size: e.target.value })} className={`${select} h-10`}>
                        <option value="S">Size S</option>
                        <option value="M">Size M</option>
                        <option value="L">Size L</option>
                      </select>
                      <select value={r.picker_id} onChange={e => update(r.so_number, { picker_id: e.target.value })} className={`${select} h-10`}>
                        <option value="">Picker later</option>
                        {pickers.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                      </select>
                    </div>
                  </div>
                ))}
              </div>

              {/* New orders — desktop table */}
              {newRows.length > 0 && (
              <div className="hidden md:block border border-ink-200 rounded-md overflow-x-auto">
                <table className="tbl">
                  <thead>
                    <tr>
                      <th className="w-10">
                        <input type="checkbox" checked={allChecked} onChange={toggleAll}
                          className="w-4 h-4 align-middle" aria-label="Select all new orders" />
                      </th>
                      <th>SO number</th>
                      <th>Customer</th>
                      <th>Sales rep</th>
                      <th className="!text-right">Lines</th>
                      <th className="!text-right">Qty</th>
                      <th>Delivery</th>
                      <th>Size</th>
                      <th>Picker (optional)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {newRows.map(r => (
                        <tr key={r.so_number} className={!r.include ? 'opacity-50' : ''}>
                          <td>
                            <input type="checkbox" checked={r.include}
                              onChange={e => update(r.so_number, { include: e.target.checked })}
                              className="w-4 h-4 align-middle" aria-label={`Import ${r.so_number}`} />
                          </td>
                          <td className="font-semibold whitespace-nowrap text-ink-900 tabular-nums">
                            {r.so_number}
                            {existing > 0 && <span className="ml-2"><NewBadge /></span>}
                          </td>
                          <td className="max-w-[12rem] truncate text-ink-800" title={r.customer}>{r.customer || '—'}</td>
                          <td className="whitespace-nowrap text-ink-700">{r.salesman || '—'}</td>
                          <td className="text-right tabular-nums">{r.line_count}</td>
                          <td className="text-right tabular-nums">{r.total_qty}</td>
                          <td className="py-1.5">
                            <select value={r.delivery_type}
                              onChange={e => update(r.so_number, { delivery_type: e.target.value })}
                              className={`${select} ${!r.delivery_type ? 'border-red-400' : ''}`}>
                              <option value="">Select</option>
                              {typeOptions.map(t => <option key={t} value={t}>{t}</option>)}
                            </select>
                            {r.delivery_type_raw && r.delivery_type_raw !== r.delivery_type && (
                              <div className="text-[11px] text-ink-500 mt-0.5">from “{r.delivery_type_raw}”</div>
                            )}
                          </td>
                          <td>
                            <select value={r.size}
                              onChange={e => update(r.so_number, { size: e.target.value })}
                              className={`${select} w-16`}>
                              <option value="S">S</option>
                              <option value="M">M</option>
                              <option value="L">L</option>
                            </select>
                          </td>
                          <td>
                            <select value={r.picker_id}
                              onChange={e => update(r.so_number, { picker_id: e.target.value })}
                              className={select}>
                              <option value="">Assign later</option>
                              {pickers.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                            </select>
                          </td>
                        </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              )}

              {/* Orders already in the system — read-only, collapsed by default */}
              {existingRows.length > 0 && (
                <div className="mt-4 border border-ink-200 rounded-md overflow-hidden">
                  <button onClick={() => setShowExisting(v => !v)} aria-expanded={showExisting}
                    className="w-full flex items-center justify-between gap-3 px-4 h-11 bg-ink-50 hover:bg-ink-100 text-left">
                    <span className="text-sm text-ink-700">
                      <b className="font-semibold tabular-nums">{existingRows.length}</b> already in the system, kept as they are
                    </span>
                    <span className="text-ink-500 text-xs inline-flex items-center gap-1 shrink-0">{showExisting ? <>Hide<ChevronUp size={14} /></> : <>Show<ChevronDown size={14} /></>}</span>
                  </button>
                  {showExisting && (
                    <div className="divide-y divide-ink-100 max-h-72 overflow-y-auto">
                      {existingRows.map(r => (
                        <div key={r.so_number} className="flex items-center gap-3 px-4 py-2 text-sm">
                          <span className="font-medium text-ink-600 whitespace-nowrap tabular-nums">{r.so_number}</span>
                          <span className="flex-1 min-w-0 truncate text-ink-400 text-xs">{r.customer}</span>
                          {r.existing_status && <StatusBadge status={r.existing_status} />}
                          <span className="shrink-0 w-28 text-right text-xs text-ink-500 truncate">{r.existing_picker || '—'}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 px-4 md:px-5 py-3 border-t border-ink-200 bg-ink-50 rounded-b-lg">
          <button onClick={onClose} disabled={busy === 'importing'} className="btn btn-secondary h-10">Cancel</button>
          {rows && (
            <button onClick={importOrders} disabled={!canImport || !!busy} className="btn btn-primary h-10">
              {busy === 'importing' ? 'Importing…'
                : selected.length && backfillRows.length ? `Import ${selected.length} and update items for ${backfillRows.length}`
                : selected.length ? `Import ${selected.length} order${selected.length === 1 ? '' : 's'}`
                : `Update item lists (${backfillRows.length} order${backfillRows.length === 1 ? '' : 's'})`}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function NewBadge() {
  return <span className="tag bg-brand-600 text-white">New</span>;
}

function Stat({ label, value, tone }: { label: string; value: number; tone?: 'muted' | 'strong' }) {
  const color = tone === 'strong' ? 'text-brand-700' : tone === 'muted' ? 'text-ink-400' : 'text-ink-900';
  return (
    <div className="bg-white px-3 py-2.5">
      <div className="text-xs text-ink-500">{label}</div>
      <div className={`text-xl font-semibold tabular-nums mt-0.5 ${color}`}>{value}</div>
    </div>
  );
}
