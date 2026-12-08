import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Search, Printer, FileText, StickyNote, Package, Inbox } from 'lucide-react';
import api from '../../api/index';
import { deptLabel } from '../../lib/dept';
import { Page, PageHeader, DeliveryTag, EmptyState, Skeleton } from '../../components/ui';

// Completed (checked) sales orders — search any date and print the digital copy.

interface Row {
  id: string; so_number: string; customer_name: string | null; delivery_type: string; cartons: number | null;
  order_date: string; checker_end: string | null; picker_name: string | null; checker_name: string | null;
  checker2_name: string | null; checking_time: string | null; has_notes: boolean;
  line_count: number; lines_cut: number; lines_extra: number;
}

const iso = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const when = (d: string) => new Date(d).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });

export default function CompletedOrdersPage() {
  const { department } = useParams<{ department: string }>();
  const dept = department || 'machinery';
  const today = iso(new Date());
  const [q, setQ] = useState('');
  const [from, setFrom] = useState(iso(new Date(Date.now() - 6 * 86400000)));
  const [to, setTo] = useState(today);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    setRows(null);
    const t = setTimeout(async () => {
      try {
        // A search term looks across every date; otherwise use the date range
        const params = q.trim().length >= 2 ? { q: q.trim(), department: dept } : { from, to, department: dept };
        setRows((await api.get('/orders/completed', { params })).data);
        setError('');
      } catch (err: any) { setError(err.response?.data?.error || err.message); setRows([]); }
    }, q ? 300 : 0);
    return () => clearTimeout(t);
  }, [q, from, to, dept]);

  const open = (id: string, print = false) => window.open(`/sheet/${id}${print ? '?print=1' : ''}`, '_blank', 'noopener');
  const searching = q.trim().length >= 2;

  return (
    <Page wide>
      <PageHeader title="Completed orders" subtitle={`${deptLabel(dept)} · find a checked sales order and print it`} />

      <section className="panel">
        <div className="flex flex-wrap items-end gap-3 p-3 border-b border-ink-200">
          <div className="relative flex-1 min-w-[14rem]">
            <label className="field-label" htmlFor="cq">SO number or customer</label>
            <Search size={15} className="absolute left-2.5 bottom-2.5 text-ink-400 pointer-events-none" />
            <input id="cq" type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="e.g. 1290 or Lanka Hardware" className="input pl-8" />
          </div>
          <div className={searching ? 'opacity-40 pointer-events-none' : ''}>
            <label className="field-label" htmlFor="cf">Checked from</label>
            <input id="cf" type="date" value={from} max={to} onChange={e => setFrom(e.target.value)} className="input w-[9.5rem]" />
          </div>
          <div className={searching ? 'opacity-40 pointer-events-none' : ''}>
            <label className="field-label" htmlFor="ct">to</label>
            <input id="ct" type="date" value={to} min={from} max={today} onChange={e => setTo(e.target.value)} className="input w-[9.5rem]" />
          </div>
          {searching && <p className="basis-full text-xs text-ink-500 -mt-1">Searching all dates.</p>}
        </div>

        {error && <p className="px-4 py-3 text-sm text-red-800 bg-red-50 border-b border-red-200">Could not load: {error}</p>}
        {rows === null && <div className="p-3 space-y-2">{[0, 1, 2, 3].map(i => <Skeleton key={i} className="h-11" />)}</div>}
        {rows?.length === 0 && !error && (
          <EmptyState icon={<Inbox size={30} />} title="No completed orders found" hint={searching ? 'Check the SO number or customer name.' : 'Try a wider date range.'} />
        )}

        {rows && rows.length > 0 && (
          <>
            <div className="hidden md:block overflow-x-auto">
              <table className="tbl">
                <thead>
                  <tr>
                    <th className="!pl-4">SO number</th><th>Customer</th><th>Delivery</th><th>Picker</th><th>Checked by</th>
                    <th>Checked at</th><th className="!text-right">Items</th><th className="!text-right">Cartons</th>
                    <th className="!text-right !pr-4"><span className="sr-only">Actions</span></th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map(r => (
                    <tr key={r.id}>
                      <td className="!pl-4 font-semibold text-ink-900 tabular-nums whitespace-nowrap">{r.so_number}</td>
                      <td className="max-w-[9rem] 2xl:max-w-[16rem] truncate text-ink-800" title={r.customer_name || ''}>{r.customer_name || '—'}</td>
                      <td><DeliveryTag type={r.delivery_type} /></td>
                      <td className="whitespace-nowrap text-ink-800">{r.picker_name || '—'}</td>
                      <td className="whitespace-nowrap text-ink-800" title={r.checker2_name ? `${r.checker_name} + ${r.checker2_name}` : undefined}>{r.checker_name || '—'}{r.checker2_name && <span className="text-ink-500"> +1</span>}</td>
                      <td className="whitespace-nowrap tabular-nums text-ink-700">{r.checker_end ? when(r.checker_end) : '—'}</td>
                      <td className="text-right whitespace-nowrap tabular-nums">
                        {r.line_count}
                        {r.lines_cut > 0 && <span className="tag bg-rose-100 text-rose-800 ml-1.5">{r.lines_cut} cut</span>}
                        {r.lines_extra > 0 && <span className="tag bg-sky-100 text-sky-800 ml-1.5">+{r.lines_extra}</span>}
                        {r.has_notes && <StickyNote size={13} className="inline ml-1.5 text-amber-600" aria-label="Has notes" />}
                      </td>
                      <td className="text-right tabular-nums font-semibold">{r.cartons ?? '—'}</td>
                      <td className="!pr-4 whitespace-nowrap text-right">
                        <button onClick={() => open(r.id)} title="View the sales order" aria-label={`View ${r.so_number}`} className="btn btn-sm btn-ghost w-8 px-0"><FileText size={15} /></button>
                        <button onClick={() => open(r.id, true)} className="btn btn-sm btn-secondary ml-1"><Printer size={14} />Print</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <ul className="md:hidden divide-y divide-ink-200">
              {rows.map(r => (
                <li key={r.id} className="p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-ink-900 tabular-nums">{r.so_number}</span>
                    <DeliveryTag type={r.delivery_type} />
                  </div>
                  <div className="text-xs text-ink-500 mt-0.5 truncate">{r.customer_name || '—'}</div>
                  <div className="text-xs text-ink-600 mt-1 flex flex-wrap gap-x-3">
                    <span>Checked {r.checker_end ? when(r.checker_end) : '—'}</span>
                    <span className="inline-flex items-center gap-1"><Package size={12} />{r.cartons ?? '—'} cartons</span>
                    {r.lines_cut > 0 && <span className="text-rose-700">{r.lines_cut} cut</span>}
                  </div>
                  <div className="flex gap-2 mt-2">
                    <button onClick={() => open(r.id)} className="btn btn-secondary flex-1"><FileText size={15} />View</button>
                    <button onClick={() => open(r.id, true)} className="btn btn-primary flex-1"><Printer size={15} />Print</button>
                  </div>
                </li>
              ))}
            </ul>
            {rows.length === 200 && <p className="px-4 py-2 text-xs text-ink-500 border-t border-ink-200">Showing the latest 200. Narrow the dates or search.</p>}
          </>
        )}
      </section>
    </Page>
  );
}
