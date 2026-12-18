import { useEffect, useState, type ReactNode } from 'react';
import { useParams } from 'react-router-dom';
import {
  ResponsiveContainer, AreaChart, Area, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, LabelList, Cell,
} from 'recharts';
import {
  ClipboardList, CircleCheck, Timer, Search as SearchIcon, Hourglass, Package, RefreshCw, Trophy,
} from 'lucide-react';
import api from '../../api/index';
import { deptLabel } from '../../lib/dept';
import { Page, PageHeader, StatCard, Skeleton, EmptyState, Avatar } from '../../components/ui';
import { photoUrl } from '../../lib/photo';
import { useLive } from '../../lib/useLive';

// ─────────────────────────────────────────────────────────────────────
// Analysis — sales orders (size, delivery type, customer, daily trend)
// and picker / checker performance. Admin and super admin only.
// Colours: one validated categorical order (blue, orange, aqua, yellow …)
// assigned by fixed slot; single-series bars use the brand petrol.
// ─────────────────────────────────────────────────────────────────────

const SERIES = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'];
const BRAND = '#155E75';
const INK = { text: '#343F4E', muted: '#5D6979', grid: '#ECEFF2', axis: '#B9C1CB' };
const SIZE_COLOR: Record<string, string> = { S: SERIES[0], M: SERIES[1], L: SERIES[2], '—': '#8A95A3' };
const STATUS_META: Record<string, { label: string; color: string }> = {
  DONE: { label: 'Done', color: '#059669' }, CHECKING: { label: 'Checking', color: '#6366F1' },
  PICKED: { label: 'Picked', color: '#8B5CF6' }, PICKING: { label: 'Picking', color: '#F59E0B' },
  ASSIGNED: { label: 'Assigned', color: '#0EA5E9' }, UNASSIGNED: { label: 'Unassigned', color: '#94A3B8' },
  CANCELLED: { label: 'Cancelled', color: '#E11D48' },
};

interface Summary {
  orders: number; done: number; cancelled: number; open: number;
  avg_pick_s: number | null; avg_check_s: number | null; avg_total_s: number | null;
  lines: number; qty: number; cut: number; short: number; extra: number; cartons: number; weight_kg: number; customers: number;
}
interface SizeRow { size: string; orders: number; done: number; avg_pick_s: number | null; avg_check_s: number | null; avg_lines: number; }
interface Person { id: string; name: string; by_size: Record<string, { n: number; avg_s: number | null }>; }
interface PickerRow extends Person { assigned: number; picked: number; avg_pick_s: number | null; lines: number; short: number; cut: number; lines_per_hour: number | null; }
interface CheckerRow extends Person { checked: number; second_checks: number; avg_check_s: number | null; lines: number; cut: number; extra: number; cartons: number; }
interface Data {
  range: { from: string; to: string; department: string };
  summary: Summary;
  status: { status: string; n: number }[];
  daily: { day: string; orders: number; done: number; cancelled: number }[];
  by_size: SizeRow[];
  by_delivery: { delivery_type: string; orders: number; done: number; avg_total_s: number | null; avg_pick_s: number | null }[];
  by_customer: { customer: string; orders: number; lines: number; qty: number; cartons: number; cut: number; usual_delivery: string }[];
  by_hour: { hour: number; picked: number }[];
  pickers: PickerRow[];
  checkers: CheckerRow[];
}

const iso = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'Asia/Colombo' });
const addDays = (s: string, n: number) => { const d = new Date(s + 'T00:00:00'); d.setDate(d.getDate() + n); return iso(d); };
export const fmtDur = (s: number | null | undefined) => {
  if (s == null) return '—';
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60), sec = s % 60;
  if (m < 60) return sec ? `${m}m ${sec}s` : `${m}m`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
};
const toMin = (s: number | null | undefined) => (s == null ? null : Math.round((s / 60) * 10) / 10);
const dayLabel = (d: string) => new Date(d + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);

type Preset = 'today' | '7d' | '30d' | 'month' | 'custom';

export default function AnalyticsPage() {
  const { department } = useParams<{ department: string }>();
  const dept = department || 'machinery';
  const today = iso(new Date());
  const [preset, setPreset] = useState<Preset>('30d');
  const [from, setFrom] = useState(addDays(today, -29));
  const [to, setTo] = useState(today);
  const [scope, setScope] = useState<'dept' | 'all'>('dept');
  const [tab, setTab] = useState<'orders' | 'people'>('orders');
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const pickersLive = useLive<{ id: string; photo_at?: string | null }[]>(`/pickers?department=${dept}`);
  const checkersLive = useLive<{ id: string; photo_at?: string | null }[]>(`/checkers?department=${dept}`);

  const choose = (p: Preset) => {
    setPreset(p);
    if (p === 'today') { setFrom(today); setTo(today); }
    if (p === '7d') { setFrom(addDays(today, -6)); setTo(today); }
    if (p === '30d') { setFrom(addDays(today, -29)); setTo(today); }
    if (p === 'month') { setFrom(today.slice(0, 8) + '01'); setTo(today); }
  };

  const load = async () => {
    setLoading(true);
    try {
      const r = await api.get('/analytics', { params: { from, to, department: scope === 'all' ? 'all' : dept } });
      setData(r.data); setError('');
    } catch (err: any) { setError(err.response?.data?.error || err.message); }
    finally { setLoading(false); }
  };
  useEffect(() => { load(); }, [from, to, scope, dept]); // eslint-disable-line react-hooks/exhaustive-deps

  const s = data?.summary;
  const rangeText = from === to ? dayLabel(from) : `${dayLabel(from)} – ${dayLabel(to)}`;

  return (
    <Page wide>
      <PageHeader
        title="Analysis"
        subtitle={`${scope === 'all' ? 'Both departments' : deptLabel(dept)} · ${rangeText}`}
        actions={<button onClick={load} className="btn btn-secondary"><RefreshCw size={15} className={loading ? 'animate-spin' : ''} />Refresh</button>}
      />

      {/* Filters — one row above the charts */}
      <div className="panel p-2.5 mb-4 flex flex-wrap items-center gap-2">
        <div className="flex rounded-md bg-ink-100 p-0.5 max-w-full overflow-x-auto no-scrollbar" role="group" aria-label="Date range">
          {([['today', 'Today'], ['7d', '7 days'], ['30d', '30 days'], ['month', 'This month'], ['custom', 'Custom']] as [Preset, string][]).map(([k, l]) => (
            <button key={k} onClick={() => choose(k)} aria-pressed={preset === k}
              className={`h-8 px-2.5 sm:px-3 whitespace-nowrap rounded-[5px] text-[13px] font-medium ${preset === k ? 'bg-white text-ink-900 shadow-sm' : 'text-ink-600 hover:text-ink-900'}`}>{l}</button>
          ))}
        </div>
        {preset === 'custom' && (
          <div className="flex items-center gap-1.5">
            <input type="date" value={from} max={to} onChange={e => setFrom(e.target.value)} aria-label="From" className="input h-9 w-[9.5rem]" />
            <span className="text-ink-400">–</span>
            <input type="date" value={to} min={from} max={today} onChange={e => setTo(e.target.value)} aria-label="To" className="input h-9 w-[9.5rem]" />
          </div>
        )}
        <div className="flex rounded-md bg-ink-100 p-0.5 sm:ml-auto" role="group" aria-label="Departments">
          {([['dept', deptLabel(dept)], ['all', 'Both departments']] as ['dept' | 'all', string][]).map(([k, l]) => (
            <button key={k} onClick={() => setScope(k)} aria-pressed={scope === k}
              className={`h-8 px-2.5 sm:px-3 whitespace-nowrap rounded-[5px] text-[13px] font-medium ${scope === k ? 'bg-white text-ink-900 shadow-sm' : 'text-ink-600 hover:text-ink-900'}`}>{l}</button>
          ))}
        </div>
      </div>

      {/* Section tabs */}
      <div className="flex gap-1 border-b border-ink-200 mb-4" role="tablist">
        {([['orders', 'Sales orders'], ['people', 'Picker & checker performance']] as ['orders' | 'people', string][]).map(([k, l]) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
            className={`relative h-10 px-3 text-sm ${tab === k ? 'text-ink-900 font-semibold' : 'text-ink-500 hover:text-ink-800'}`}>
            {l}{tab === k && <span className="absolute left-2 right-2 -bottom-px h-0.5 bg-brand-600" />}
          </button>
        ))}
      </div>

      {error && <div className="panel border-red-200 bg-red-50 text-red-800 px-4 py-3 mb-4 text-sm">Could not load the analysis: {error}</div>}
      {!data && loading && (
        <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">{[0, 1, 2, 3, 4, 5].map(i => <Skeleton key={i} className="h-28" />)}<Skeleton className="h-72 col-span-full" /></div>
      )}

      {data && s && s.orders === 0 && (
        <div className="panel"><EmptyState icon={<ClipboardList size={30} />} title="No orders in this period" hint="Choose a wider date range." /></div>
      )}

      {data && s && s.orders > 0 && (
        <div className={loading ? 'opacity-60 transition-opacity' : ''}>
          {tab === 'orders'
            ? <OrdersTab d={data} />
            : <PeopleTab d={data}
                pickerPhoto={id => photoUrl('picker', id, pickersLive.data?.find(p => p.id === id)?.photo_at)}
                checkerPhoto={id => photoUrl('checker', id, checkersLive.data?.find(p => p.id === id)?.photo_at)} />}
        </div>
      )}
    </Page>
  );
}

// ── Sales orders ─────────────────────────────────────────────────────
function OrdersTab({ d }: { d: Data }) {
  const s = d.summary;
  const daily = d.daily.map(x => ({ ...x, label: dayLabel(x.day) }));
  const status = Object.keys(STATUS_META)
    .map(k => ({ key: k, ...STATUS_META[k], n: d.status.find(x => x.status === k)?.n || 0 }))
    .filter(x => x.n > 0);
  const sizes = d.by_size.map(x => ({ ...x, pick_min: toMin(x.avg_pick_s), check_min: toMin(x.avg_check_s) }));
  const delivery = d.by_delivery.map(x => ({ ...x, total_min: toMin(x.avg_total_s) }));
  const hours = Array.from({ length: 13 }, (_, i) => i + 7).map(h => ({ hour: h, label: `${h > 12 ? h - 12 : h}${h >= 12 ? 'pm' : 'am'}`, picked: d.by_hour.find(x => x.hour === h)?.picked || 0 }));
  const customers = d.by_customer.slice(0, 10);

  return (
    <>
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3 mb-4">
        <StatCard label="Sales orders" value={s.orders.toLocaleString()} tone="ink" icon={<ClipboardList size={17} />}
          sub={`${s.customers} customers · ${s.lines.toLocaleString()} lines`} />
        <StatCard label="Completed" value={s.done.toLocaleString()} tone="green" icon={<CircleCheck size={17} />}
          sub={`${pct(s.done, s.orders - s.cancelled)}% of active orders`} share={pct(s.done, s.orders - s.cancelled)} />
        <StatCard label="Avg picking time" value={fmtDur(s.avg_pick_s)} tone="amber" icon={<Timer size={17} />} sub="Start → finish picking" />
        <StatCard label="Avg checking time" value={fmtDur(s.avg_check_s)} tone="violet" icon={<SearchIcon size={17} />} sub="Start → finish checking" />
        <StatCard label="Avg order lead time" value={fmtDur(s.avg_total_s)} tone="sky" icon={<Hourglass size={17} />} sub="Picking start → checked" />
        <StatCard label="Cartons packed" value={s.cartons.toLocaleString()} tone="brand" icon={<Package size={17} />}
          sub={s.weight_kg ? `${s.weight_kg.toLocaleString()} kg packed` : 'No weights recorded'} />
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4 mb-4">
        <ChartPanel title="Orders per day" note="Received and completed" className="xl:col-span-2">
          <ResponsiveContainer width="100%" height={330}>
            <AreaChart data={daily} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
              <defs>
                <linearGradient id="gOrders" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={SERIES[0]} stopOpacity={0.25} /><stop offset="100%" stopColor={SERIES[0]} stopOpacity={0.02} /></linearGradient>
                <linearGradient id="gDone" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={SERIES[2]} stopOpacity={0.25} /><stop offset="100%" stopColor={SERIES[2]} stopOpacity={0.02} /></linearGradient>
              </defs>
              <CartesianGrid stroke={INK.grid} vertical={false} />
              <XAxis dataKey="label" tick={axisTick} tickLine={false} axisLine={{ stroke: INK.axis }} minTickGap={16} />
              <YAxis tick={axisTick} tickLine={false} axisLine={false} allowDecimals={false} />
              <Tooltip content={<Tip />} cursor={{ stroke: INK.axis, strokeDasharray: '3 3' }} />
              <Area type="monotone" dataKey="orders" name="Received" stroke={SERIES[0]} strokeWidth={2} fill="url(#gOrders)" dot={false} activeDot={{ r: 4, strokeWidth: 2, stroke: '#fff' }} />
              <Area type="monotone" dataKey="done" name="Completed" stroke={SERIES[2]} strokeWidth={2} fill="url(#gDone)" dot={false} activeDot={{ r: 4, strokeWidth: 2, stroke: '#fff' }} />
            </AreaChart>
          </ResponsiveContainer>
          <Key items={[['Received', SERIES[0]], ['Completed', SERIES[2]]]} />
        </ChartPanel>

        <ChartPanel title="Order status" note={`${s.orders} orders`}>
          <ul className="space-y-3 pt-1">
            {status.map(x => (
              <li key={x.key}>
                <div className="flex items-center justify-between text-sm">
                  <span className="flex items-center gap-2 text-ink-700"><span className="w-2.5 h-2.5 rounded-full" style={{ background: x.color }} />{x.label}</span>
                  <span className="tabular-nums text-ink-900 font-semibold">{x.n} <span className="text-ink-400 font-normal">· {pct(x.n, s.orders)}%</span></span>
                </div>
                <div className="h-2 rounded-full bg-ink-100 mt-1.5 overflow-hidden">
                  <div className="h-full rounded-full" style={{ width: `${pct(x.n, s.orders)}%`, background: x.color }} />
                </div>
              </li>
            ))}
          </ul>
          <div className="grid grid-cols-3 gap-2 mt-5 pt-4 border-t border-ink-100 text-center">
            <MiniFigure value={s.short} label="Items picked short" />
            <MiniFigure value={s.cut} label="Items cut at checking" />
            <MiniFigure value={s.extra} label="Items added" />
          </div>
        </ChartPanel>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mb-4">
        <ChartPanel title="Orders by size" note="S · M · L">
          <ResponsiveContainer width="100%" height={240}>
            <BarChart data={sizes} margin={{ top: 22, right: 8, left: -16, bottom: 0 }} barCategoryGap="28%">
              <CartesianGrid stroke={INK.grid} vertical={false} />
              <XAxis dataKey="size" tick={axisTick} tickLine={false} axisLine={{ stroke: INK.axis }} tickFormatter={v => (v === '—' ? 'Not set' : `Size ${v}`)} />
              <YAxis tick={axisTick} tickLine={false} axisLine={false} allowDecimals={false} />
              <Tooltip content={<Tip extra={(p: any) => `Avg ${p.avg_lines} lines per order`} />} cursor={{ fill: 'rgba(27,36,48,.04)' }} />
              <Bar dataKey="orders" name="Orders" radius={[4, 4, 0, 0]}>
                {sizes.map(x => <Cell key={x.size} fill={SIZE_COLOR[x.size] || SERIES[3]} />)}
                <LabelList dataKey="orders" position="top" style={valueLabel} />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </ChartPanel>

        <ChartPanel title="Average time by size" note="Minutes per order">
          <ResponsiveContainer width="100%" height={240}>
            <BarChart data={sizes} margin={{ top: 22, right: 8, left: -16, bottom: 0 }} barGap={2} barCategoryGap="26%">
              <CartesianGrid stroke={INK.grid} vertical={false} />
              <XAxis dataKey="size" tick={axisTick} tickLine={false} axisLine={{ stroke: INK.axis }} tickFormatter={v => (v === '—' ? 'Not set' : `Size ${v}`)} />
              <YAxis tick={axisTick} tickLine={false} axisLine={false} unit="m" />
              <Tooltip content={<Tip unit=" min" />} cursor={{ fill: 'rgba(27,36,48,.04)' }} />
              <Bar dataKey="pick_min" name="Picking" fill={SERIES[1]} radius={[4, 4, 0, 0]}><LabelList dataKey="pick_min" position="top" style={valueLabel} /></Bar>
              <Bar dataKey="check_min" name="Checking" fill={SERIES[6]} radius={[4, 4, 0, 0]}><LabelList dataKey="check_min" position="top" style={valueLabel} /></Bar>
            </BarChart>
          </ResponsiveContainer>
          <Key items={[['Picking', SERIES[1]], ['Checking', SERIES[6]]]} />
        </ChartPanel>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mb-4">
        <ChartPanel title="Orders by delivery type" note="Bar label: average lead time">
          <ResponsiveContainer width="100%" height={Math.max(180, delivery.length * 46)}>
            <BarChart data={delivery} layout="vertical" margin={{ top: 0, right: 86, left: 8, bottom: 0 }} barCategoryGap="24%">
              <CartesianGrid stroke={INK.grid} horizontal={false} />
              <XAxis type="number" tick={axisTick} tickLine={false} axisLine={false} allowDecimals={false} />
              <YAxis type="category" dataKey="delivery_type" tick={{ ...axisTick, fill: INK.text }} tickLine={false} axisLine={false} width={84} />
              <Tooltip content={<Tip extra={(p: any) => `Avg lead time ${fmtDur(p.avg_total_s)}`} />} cursor={{ fill: 'rgba(27,36,48,.04)' }} />
              <Bar dataKey="orders" name="Orders" radius={[0, 4, 4, 0]}>
                {delivery.map(x => <Cell key={x.delivery_type} fill={['Pronto', 'Transport'].includes(x.delivery_type) ? '#E0A800' : BRAND} />)}
                <LabelList dataKey="orders" position="right" content={(props: any) => {
                  const row = delivery[props.index];
                  return <text x={props.x + props.width + 6} y={props.y + props.height / 2 + 4} fontSize={12} fill={INK.text}>
                    <tspan fontWeight={600}>{props.value}</tspan><tspan fill={INK.muted}>{row?.avg_total_s ? `  · ${fmtDur(row.avg_total_s)}` : ''}</tspan>
                  </text>;
                }} />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
          <p className="text-xs text-ink-500 mt-1 flex items-center gap-3">
            <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-[#E0A800]" />Priority (Pronto, Transport)</span>
            <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm" style={{ background: BRAND }} />Other</span>
          </p>
        </ChartPanel>

        <ChartPanel title="Picking finished by hour" note="When orders leave the shelves">
          <ResponsiveContainer width="100%" height={240}>
            <BarChart data={hours} margin={{ top: 22, right: 8, left: -16, bottom: 0 }} barCategoryGap="18%">
              <CartesianGrid stroke={INK.grid} vertical={false} />
              <XAxis dataKey="label" tick={axisTick} tickLine={false} axisLine={{ stroke: INK.axis }} interval="preserveStartEnd" minTickGap={8} />
              <YAxis tick={axisTick} tickLine={false} axisLine={false} allowDecimals={false} />
              <Tooltip content={<Tip />} cursor={{ fill: 'rgba(27,36,48,.04)' }} />
              <Bar dataKey="picked" name="Orders picked" fill={BRAND} radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </ChartPanel>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-5 gap-4">
        <ChartPanel title="Top customers" note="By number of orders" className="xl:col-span-2">
          <ResponsiveContainer width="100%" height={Math.max(220, customers.length * 34)}>
            <BarChart data={customers} layout="vertical" margin={{ top: 0, right: 32, left: 4, bottom: 0 }} barCategoryGap="22%">
              <XAxis type="number" hide allowDecimals={false} />
              <YAxis type="category" dataKey="customer" tickLine={false} axisLine={false} width={170} tick={<OneLineTick max={24} />} />
              <Tooltip content={<Tip extra={(p: any) => `${p.lines} lines · ${p.cartons} cartons`} />} cursor={{ fill: 'rgba(27,36,48,.04)' }} />
              <Bar dataKey="orders" name="Orders" fill={SERIES[0]} radius={[0, 4, 4, 0]}><LabelList dataKey="orders" position="right" style={valueLabel} /></Bar>
            </BarChart>
          </ResponsiveContainer>
        </ChartPanel>

        <ChartPanel title="Customer details" note={`Top ${d.by_customer.length}`} className="xl:col-span-3" flush>
          <div className="overflow-x-auto">
            <table className="tbl">
              <thead><tr>
                <th className="!pl-4">Customer</th><th className="!text-right">Orders</th><th className="!text-right">Lines</th>
                <th className="!text-right">Qty</th><th className="!text-right">Cartons</th><th className="!text-right">Cut</th><th>Usual delivery</th>
              </tr></thead>
              <tbody>
                {d.by_customer.map(c => (
                  <tr key={c.customer}>
                    <td className="!pl-4 font-medium text-ink-900 max-w-[16rem] truncate" title={c.customer}>{c.customer}</td>
                    <td className="text-right tabular-nums font-semibold">{c.orders}</td>
                    <td className="text-right tabular-nums">{c.lines}</td>
                    <td className="text-right tabular-nums">{Math.round(c.qty).toLocaleString()}</td>
                    <td className="text-right tabular-nums">{c.cartons}</td>
                    <td className={`text-right tabular-nums ${c.cut ? 'text-rose-700 font-semibold' : 'text-ink-400'}`}>{c.cut}</td>
                    <td className="text-ink-700">{c.usual_delivery}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </ChartPanel>
      </div>
    </>
  );
}

// ── Picker & checker performance ─────────────────────────────────────
function PeopleTab({ d, pickerPhoto, checkerPhoto }: { d: Data; pickerPhoto: (id: string) => string | null; checkerPhoto: (id: string) => string | null }) {
  const pickers = d.pickers.filter(p => p.picked > 0 || p.assigned > 0);
  const checkers = d.checkers.filter(c => c.checked > 0 || c.second_checks > 0);
  const short = (n: string) => n.split(' ')[0];
  const pickBySize = pickers.filter(p => p.picked > 0).map(p => ({
    name: short(p.name), full: p.name,
    S: toMin(p.by_size.S?.avg_s), M: toMin(p.by_size.M?.avg_s), L: toMin(p.by_size.L?.avg_s),
  }));
  const checkBySize = checkers.filter(c => c.checked > 0).map(c => ({
    name: short(c.name), full: c.name,
    S: toMin(c.by_size.S?.avg_s), M: toMin(c.by_size.M?.avg_s), L: toMin(c.by_size.L?.avg_s),
  }));
  // Fair comparison: same order size (M, or the size most pickers have done), 3+ orders
  const fairSize = (['M', 'S', 'L'] as const).find(z => pickers.filter(p => (p.by_size[z]?.n || 0) >= 3).length >= 2) || 'M';
  const fastest = [...pickers].filter(p => (p.by_size[fairSize]?.n || 0) >= 3 && p.by_size[fairSize]?.avg_s != null)
    .sort((a, b) => a.by_size[fairSize].avg_s! - b.by_size[fairSize].avg_s!)[0];
  const most = [...pickers].sort((a, b) => b.picked - a.picked)[0];
  const topChecker = [...checkers].sort((a, b) => b.checked - a.checked)[0];

  return (
    <>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mb-4">
        <Highlight icon={<Trophy size={13} />} tone="bg-amber-500" label="Most orders picked" person={most?.name} photo={most ? pickerPhoto(most.id) : null}
          value={most ? `${most.picked} orders` : '—'} />
        <Highlight icon={<Timer size={13} />} tone="bg-emerald-600" label={`Fastest on size ${fairSize} orders (3+)`} person={fastest?.name} photo={fastest ? pickerPhoto(fastest.id) : null}
          value={fastest ? `${fmtDur(fastest.by_size[fairSize].avg_s)} per order` : '—'} />
        <Highlight icon={<CircleCheck size={13} />} tone="bg-violet-600" label="Most orders checked" person={topChecker?.name} photo={topChecker ? checkerPhoto(topChecker.id) : null}
          value={topChecker ? `${topChecker.checked} orders` : '—'} />
      </div>

      {/* Pickers */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 mb-4">
        <ChartPanel title="Orders picked per picker" note="Bar label: average picking time">
          <ResponsiveContainer width="100%" height={Math.max(200, pickers.length * 38)}>
            <BarChart data={pickers} layout="vertical" margin={{ top: 0, right: 92, left: 4, bottom: 0 }} barCategoryGap="22%">
              <XAxis type="number" hide allowDecimals={false} />
              <YAxis type="category" dataKey="name" tickLine={false} axisLine={false} width={140} tick={<OneLineTick max={20} />} />
              <Tooltip content={<Tip extra={(p: any) => `Avg ${fmtDur(p.avg_pick_s)} · ${p.lines} lines`} />} cursor={{ fill: 'rgba(27,36,48,.04)' }} />
              <Bar dataKey="picked" name="Orders picked" fill={SERIES[1]} radius={[0, 4, 4, 0]}>
                <LabelList dataKey="picked" content={(props: any) => {
                  const row = pickers[props.index];
                  return <text x={props.x + props.width + 6} y={props.y + props.height / 2 + 4} fontSize={12} fill={INK.text}>
                    <tspan fontWeight={600}>{props.value}</tspan><tspan fill={INK.muted}>{row?.avg_pick_s != null ? `  · ${fmtDur(row.avg_pick_s)}` : ''}</tspan>
                  </text>;
                }} />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </ChartPanel>

        <ChartPanel title="Average picking time by order size" note="Minutes per order">
          <SizeBars data={pickBySize} height={Math.max(220, pickBySize.length * 34 + 60)} />
        </ChartPanel>
      </div>

      <ChartPanel title="Picker performance" note="Lines per hour = item lines picked ÷ time spent picking" className="mb-6" flush>
        <div className="overflow-x-auto">
          <table className="tbl">
            <thead><tr>
              <th className="!pl-4">Picker</th><th className="!text-right">Assigned</th><th className="!text-right">Picked</th>
              <th className="!text-right">Avg pick</th><th className="!text-right">Size S</th><th className="!text-right">Size M</th><th className="!text-right">Size L</th>
              <th className="!text-right">Lines</th><th className="!text-right">Lines / hour</th><th className="!text-right">Short</th><th className="!text-right !pr-4">Cut at check</th>
            </tr></thead>
            <tbody>
              {pickers.map(p => (
                <tr key={p.id}>
                  <td className="!pl-4"><span className="flex items-center gap-2.5"><Avatar name={p.name} src={pickerPhoto(p.id)} className="w-7 h-7 text-[10px]" /><span className="font-medium text-ink-900 whitespace-nowrap">{p.name}</span></span></td>
                  <td className="text-right tabular-nums">{p.assigned}</td>
                  <td className="text-right tabular-nums font-semibold">{p.picked}</td>
                  <td className="text-right tabular-nums font-semibold text-ink-900">{fmtDur(p.avg_pick_s)}</td>
                  {(['S', 'M', 'L'] as const).map(z => (
                    <td key={z} className="text-right tabular-nums text-ink-700" title={p.by_size[z] ? `${p.by_size[z].n} orders` : undefined}>{fmtDur(p.by_size[z]?.avg_s)}</td>
                  ))}
                  <td className="text-right tabular-nums">{p.lines}</td>
                  <td className="text-right tabular-nums">{p.lines_per_hour ?? '—'}</td>
                  <td className={`text-right tabular-nums ${p.short ? 'text-amber-700 font-semibold' : 'text-ink-400'}`}>{p.short}</td>
                  <td className={`text-right tabular-nums !pr-4 ${p.cut ? 'text-rose-700 font-semibold' : 'text-ink-400'}`}>{p.cut}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </ChartPanel>

      {/* Checkers */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 mb-4">
        <ChartPanel title="Orders checked per checker" note="Bar label: average checking time">
          <ResponsiveContainer width="100%" height={Math.max(160, checkers.length * 40)}>
            <BarChart data={checkers} layout="vertical" margin={{ top: 0, right: 92, left: 4, bottom: 0 }} barCategoryGap="22%">
              <XAxis type="number" hide allowDecimals={false} />
              <YAxis type="category" dataKey="name" tickLine={false} axisLine={false} width={140} tick={<OneLineTick max={20} />} />
              <Tooltip content={<Tip extra={(p: any) => `Avg ${fmtDur(p.avg_check_s)} · ${p.cartons} cartons`} />} cursor={{ fill: 'rgba(27,36,48,.04)' }} />
              <Bar dataKey="checked" name="Orders checked" fill={SERIES[6]} radius={[0, 4, 4, 0]}>
                <LabelList dataKey="checked" content={(props: any) => {
                  const row = checkers[props.index];
                  return <text x={props.x + props.width + 6} y={props.y + props.height / 2 + 4} fontSize={12} fill={INK.text}>
                    <tspan fontWeight={600}>{props.value}</tspan><tspan fill={INK.muted}>{row?.avg_check_s != null ? `  · ${fmtDur(row.avg_check_s)}` : ''}</tspan>
                  </text>;
                }} />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </ChartPanel>

        <ChartPanel title="Average checking time by order size" note="Minutes per order">
          <SizeBars data={checkBySize} height={Math.max(200, checkBySize.length * 34 + 60)} />
        </ChartPanel>
      </div>

      <ChartPanel title="Checker performance" flush>
        <div className="overflow-x-auto">
          <table className="tbl">
            <thead><tr>
              <th className="!pl-4">Checker</th><th className="!text-right">Checked</th><th className="!text-right">As 2nd checker</th>
              <th className="!text-right">Avg check</th><th className="!text-right">Size S</th><th className="!text-right">Size M</th><th className="!text-right">Size L</th>
              <th className="!text-right">Lines</th><th className="!text-right">Cut</th><th className="!text-right">Added</th><th className="!text-right !pr-4">Cartons</th>
            </tr></thead>
            <tbody>
              {checkers.map(c => (
                <tr key={c.id}>
                  <td className="!pl-4"><span className="flex items-center gap-2.5"><Avatar name={c.name} src={checkerPhoto(c.id)} className="w-7 h-7 text-[10px]" /><span className="font-medium text-ink-900 whitespace-nowrap">{c.name}</span></span></td>
                  <td className="text-right tabular-nums font-semibold">{c.checked}</td>
                  <td className="text-right tabular-nums">{c.second_checks}</td>
                  <td className="text-right tabular-nums font-semibold text-ink-900">{fmtDur(c.avg_check_s)}</td>
                  {(['S', 'M', 'L'] as const).map(z => (
                    <td key={z} className="text-right tabular-nums text-ink-700" title={c.by_size[z] ? `${c.by_size[z].n} orders` : undefined}>{fmtDur(c.by_size[z]?.avg_s)}</td>
                  ))}
                  <td className="text-right tabular-nums">{c.lines}</td>
                  <td className={`text-right tabular-nums ${c.cut ? 'text-rose-700 font-semibold' : 'text-ink-400'}`}>{c.cut}</td>
                  <td className="text-right tabular-nums">{c.extra}</td>
                  <td className="text-right tabular-nums !pr-4">{c.cartons}</td>
                </tr>
              ))}
              {!checkers.length && <tr><td colSpan={11} className="!pl-4 text-ink-500">No orders were checked in this period.</td></tr>}
            </tbody>
          </table>
        </div>
      </ChartPanel>
    </>
  );
}

// ── Pieces ───────────────────────────────────────────────────────────
// Category label on one line (recharts wraps long labels otherwise)
function OneLineTick({ x, y, payload, max = 22 }: any) {
  const v = String(payload?.value ?? '');
  return (
    <text x={x} y={y} dy={4} textAnchor="end" fontSize={12} fill={INK.text}>
      <title>{v}</title>{v.length > max ? v.slice(0, max - 1) + '…' : v}
    </text>
  );
}

const axisTick = { fontSize: 12, fill: INK.muted };
const valueLabel = { fontSize: 12, fill: INK.text, fontWeight: 600 };

function SizeBars({ data, height }: { data: { name: string; full: string; S: number | null; M: number | null; L: number | null }[]; height: number }) {
  if (!data.length) return <p className="text-sm text-ink-500 py-8 text-center">No timed orders in this period.</p>;
  return (
    <>
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} layout="vertical" margin={{ top: 0, right: 16, left: 4, bottom: 0 }} barGap={2} barCategoryGap="20%">
        <CartesianGrid stroke={INK.grid} horizontal={false} />
        <XAxis type="number" tick={axisTick} tickLine={false} axisLine={false} unit="m" />
        <YAxis type="category" dataKey="name" tick={{ ...axisTick, fill: INK.text }} tickLine={false} axisLine={false} width={90} />
        <Tooltip content={<Tip unit=" min" titleKey="full" />} cursor={{ fill: 'rgba(27,36,48,.04)' }} />
        <Bar dataKey="S" name="Size S" fill={SIZE_COLOR.S} radius={[0, 3, 3, 0]} />
        <Bar dataKey="M" name="Size M" fill={SIZE_COLOR.M} radius={[0, 3, 3, 0]} />
        <Bar dataKey="L" name="Size L" fill={SIZE_COLOR.L} radius={[0, 3, 3, 0]} />
      </BarChart>
    </ResponsiveContainer>
    <Key items={[['Size S', SIZE_COLOR.S], ['Size M', SIZE_COLOR.M], ['Size L', SIZE_COLOR.L]]} />
    </>
  );
}

// Legend in a fixed order, text in ink (the colour swatch carries the identity)
function Key({ items }: { items: [string, string][] }) {
  return (
    <div className="flex flex-wrap justify-center gap-x-4 gap-y-1 pt-2 text-xs text-ink-700">
      {items.map(([l, c]) => <span key={l} className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full" style={{ background: c }} />{l}</span>)}
    </div>
  );
}

function ChartPanel({ title, note, children, className = '', flush }: { title: string; note?: string; children: ReactNode; className?: string; flush?: boolean }) {
  return (
    <section className={`panel ${className}`}>
      <div className="flex items-baseline justify-between gap-3 px-4 pt-3.5 pb-2">
        <h2 className="text-sm font-semibold text-ink-900">{title}</h2>
        {note && <span className="text-xs text-ink-500 text-right">{note}</span>}
      </div>
      <div className={flush ? '' : 'px-3 pb-3'}>{children}</div>
    </section>
  );
}

function Tip({ active, payload, label, unit = '', extra, titleKey }: any) {
  if (!active || !payload?.length) return null;
  const row = payload[0].payload;
  return (
    <div className="bg-white border border-ink-200 rounded-md shadow-pop px-3 py-2 text-xs min-w-[8rem]">
      <div className="font-semibold text-ink-900 mb-1">{titleKey ? row[titleKey] : (row.customer || row.delivery_type || (row.size ? (row.size === '—' ? 'Size not set' : `Size ${row.size}`) : label))}</div>
      {payload.map((p: any) => (
        <div key={p.dataKey} className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5 text-ink-600"><span className="w-2 h-2 rounded-full" style={{ background: p.color || p.fill || p.payload?.fill }} />{p.name}</span>
          <span className="tabular-nums font-semibold text-ink-900">{p.value ?? '—'}{p.value != null ? unit : ''}</span>
        </div>
      ))}
      {extra && <div className="text-ink-500 mt-1">{extra(row)}</div>}
    </div>
  );
}

function MiniFigure({ value, label }: { value: number; label: string }) {
  return (
    <div>
      <div className="text-xl font-bold tabular-nums text-ink-900">{value}</div>
      <div className="text-[11px] text-ink-500 leading-tight">{label}</div>
    </div>
  );
}

function Highlight({ icon, tone, label, person, photo, value }: { icon: ReactNode; tone: string; label: string; person?: string; photo: string | null; value: string }) {
  return (
    <div className="panel p-4 flex items-center gap-3">
      <span className="relative shrink-0">
        <Avatar name={person || '?'} src={photo} className="w-12 h-12 text-sm" />
        <span className={`absolute -right-1 -bottom-1 w-6 h-6 rounded-full ring-2 ring-white text-white inline-flex items-center justify-center ${tone}`}>{icon}</span>
      </span>
      <div className="min-w-0">
        <div className="text-xs text-ink-500">{label}</div>
        <div className="text-base font-semibold text-ink-900 truncate">{person || 'No data yet'}</div>
        <div className="text-sm font-semibold tabular-nums text-ink-700">{value}</div>
      </div>
    </div>
  );
}
