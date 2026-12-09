import { useMemo, useRef, useState, type ReactNode } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import api from '../../api/index';
import { useLive } from '../../lib/useLive';
import { deptLabel } from '../../lib/dept';
import { useToast } from '../../components/Toast';
import { downloadSignoffReport } from '../../lib/exportReport';
import SignaturePad, { type SignaturePadHandle } from '../../components/SignaturePad';
import { Page, PageHeader, DeliveryTag, EmptyState, Skeleton, StatCard, Avatar } from '../../components/ui';
import { photoUrl } from '../../lib/photo';
import { useAuth } from '../../context/AuthContext';
import { NO_ACCESS } from '../../lib/permissions';
import { Download, ArrowLeft, Printer, ChevronRight, CircleCheck, PenLine, Eraser, ClipboardList, Users, Hourglass } from 'lucide-react';

interface BoardOrder { id: string; so_number: string; status: string; size: string; delivery_type: string; }
interface BoardPicker {
  picker_id: string;
  picker_name: string;
  orders: BoardOrder[];
  signoff: { id: number; signed_by: string | null; signed_at: string; order_count: number } | null;
  new_order_ids: string[];
}
interface Board { date: string; pickers: BoardPicker[]; }
interface SignoffRecord {
  id: number; picker_name: string; signed_by: string | null; signed_at: string;
  so_numbers: string[]; signature: string;
}

const todayISO = () => new Date().toISOString().split('T')[0];
const time = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const dateText = (d: string) =>
  new Date(d + 'T00:00:00').toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });

type Status = 'pending' | 'new' | 'signed';
const statusOf = (p: BoardPicker): Status =>
  !p.signoff ? 'pending' : p.new_order_ids.length ? 'new' : 'signed';

export default function SignOffPage() {
  const { department } = useParams<{ department: string }>();
  const dept = department || 'machinery';
  const navigate = useNavigate();
  const toast = useToast();
  const { can } = useAuth();
  const [params, setParams] = useSearchParams();
  const pickerId = params.get('picker');
  const [date, setDate] = useState(params.get('date') || todayISO());

  const { data: people } = useLive<{ id: string; photo_at?: string | null }[]>(`/pickers?department=${dept}`);
  const photoOf = (pid: string) => photoUrl('picker', pid, people?.find(x => x.id === pid)?.photo_at);

  const { data, loading, error, refresh, mutate } =
    useLive<Board>(`/signoffs/board?department=${dept}&date=${date}`, 20000);

  // Unsigned first, then "new orders", then signed — the next job is always on top
  const pickers = useMemo(() => {
    const rank: Record<Status, number> = { pending: 0, new: 1, signed: 2 };
    return [...(data?.pickers || [])].sort((a, b) =>
      rank[statusOf(a)] - rank[statusOf(b)] || a.picker_name.localeCompare(b.picker_name));
  }, [data]);

  const selected = pickers.find(p => p.picker_id === pickerId) || null;
  const open  = (id: string) => setParams(p => { p.set('picker', id); return p; });
  const close = () => setParams(p => { p.delete('picker'); return p; });

  const counts = {
    total:   pickers.length,
    signed:  pickers.filter(p => statusOf(p) === 'signed').length,
    pending: pickers.filter(p => statusOf(p) !== 'signed').length,
  };

  if (selected) {
    return (
      <SignSheet
        key={selected.picker_id}
        picker={selected}
        dept={dept}
        date={date}
        nextPicker={pickers.find(p => p.picker_id !== selected.picker_id && statusOf(p) !== 'signed') || null}
        onBack={close}
        onOpen={open}
        onSigned={(saved) => {
          // Update the board immediately, then confirm with the server
          mutate(b => ({
            ...b,
            pickers: b.pickers.map(p => p.picker_id !== selected.picker_id ? p : {
              ...p,
              signoff: { id: saved.id, signed_by: saved.signed_by, signed_at: saved.signed_at, order_count: saved.order_ids.length },
              new_order_ids: p.orders.filter(o => !saved.order_ids.includes(o.id)).map(o => o.id),
            }),
          }));
          toast(`Signed by ${selected.picker_name}`);
          refresh();
        }}
      />
    );
  }

  return (
    <Page>
      <PageHeader
        title="Picker sign-off"
        subtitle={`${deptLabel(dept)} · open a picker, let them review their orders and sign`}
        actions={<>
          <input type="date" value={date} onChange={e => setDate(e.target.value)} aria-label="Sign-off date" className="input w-[9.5rem]" />
          <button onClick={async () => {
              if (!can('export')) { toast(NO_ACCESS, { type: 'error' }); return; }
              toast('Preparing report…', { type: 'info', ms: 1500 });
              try { await downloadSignoffReport(dept, date); } catch (err: any) { toast(`❌ ${err.message}`); }
            }} className="btn btn-secondary"><Download size={16} />Export</button>
        </>}
      />

      <div className="grid grid-cols-3 gap-2 sm:gap-3 mb-4">
        <StatCard compact label="Pickers with orders" value={counts.total} tone="sky" icon={<Users size={16} />} />
        <StatCard compact label="Waiting to sign" value={counts.pending} tone="amber" icon={<Hourglass size={16} />}
          share={counts.total ? (counts.pending / counts.total) * 100 : 0} />
        <StatCard compact label="Signed" value={counts.signed} tone="green" icon={<CircleCheck size={16} />}
          share={counts.total ? (counts.signed / counts.total) * 100 : 0} />
      </div>

      {error && <div className="panel border-red-200 bg-red-50 text-red-800 px-4 py-3 mb-3 text-sm">Could not load sign-offs: {error}</div>}

      <section className="panel">
        {loading && <div className="p-3 space-y-2">{[0, 1, 2].map(i => <Skeleton key={i} className="h-12" />)}</div>}

        {!loading && pickers.length === 0 && (
          <EmptyState icon={<ClipboardList size={30} />}
            title={`No orders assigned to pickers ${date === todayISO() ? 'today' : 'on this day'}`}
            hint="Assign orders first, then collect each picker's signature here."
            action={<button onClick={() => navigate(`/admin/${dept}/orders`)} className="btn btn-primary">Go to orders</button>} />
        )}

        <ul className="divide-y divide-ink-100">
          {pickers.map(p => {
            const st = statusOf(p);
            return (
              <li key={p.picker_id}>
                <button onClick={() => open(p.picker_id)}
                  className="w-full text-left px-4 py-3 flex items-center gap-3 hover:bg-ink-50 active:bg-ink-100">
                  <span className="relative shrink-0">
                    <Avatar name={p.picker_name} src={photoOf(p.picker_id)} className="w-10 h-10 text-sm" />
                    {st === 'signed' && (
                      <span className="absolute -right-1 -bottom-1 w-5 h-5 rounded-full bg-emerald-600 text-white ring-2 ring-white inline-flex items-center justify-center">
                        <CircleCheck size={13} />
                      </span>
                    )}
                  </span>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-semibold text-ink-900 truncate">{p.picker_name}</div>
                    <div className="text-xs text-ink-500 tabular-nums">
                      {p.orders.length} order{p.orders.length === 1 ? '' : 's'}
                      {p.signoff && <> · signed at {time(p.signoff.signed_at)}</>}
                    </div>
                  </div>
                  {st === 'pending' && <Badge className="bg-amber-50 text-amber-800 border-amber-200">Needs signature</Badge>}
                  {st === 'new'     && <Badge className="bg-amber-50 text-amber-800 border-amber-200">{p.new_order_ids.length} new · sign again</Badge>}
                  {st === 'signed'  && <Badge className="bg-green-50 text-green-800 border-green-200">Signed</Badge>}
                  <ChevronRight size={16} className="text-ink-400 shrink-0" />
                </button>
              </li>
            );
          })}
        </ul>
      </section>
    </Page>
  );
}

// ── One picker's acknowledgement sheet ───────────────────────────────
function SignSheet({ picker, dept, date, nextPicker, onBack, onOpen, onSigned }: {
  picker: BoardPicker; dept: string; date: string; nextPicker: BoardPicker | null;
  onBack: () => void; onOpen: (id: string) => void;
  onSigned: (saved: { id: number; signed_by: string | null; signed_at: string; order_ids: string[] }) => void;
}) {
  const toast = useToast();
  const pad = useRef<SignaturePadHandle>(null);
  const [hasInk, setHasInk] = useState(false);
  const [saving, setSaving] = useState(false);
  const [justSigned, setJustSigned] = useState(false);
  const status = statusOf(picker);
  const [signing, setSigning] = useState(status !== 'signed');

  // The existing signature (image) — only loaded when viewing a signed sheet
  const { data: record } = useLive<SignoffRecord>(
    !signing && picker.signoff ? `/signoffs/${picker.signoff.id}` : null);

  const newIds = new Set(picker.new_order_ids);
  const showNew = !!picker.signoff && newIds.size > 0;

  const save = async () => {
    if (!pad.current || pad.current.isEmpty()) { toast('❌ Sign in the box first'); return; }
    setSaving(true);
    try {
      const res = await api.post('/signoffs', {
        picker_id: picker.picker_id,
        department: dept,
        order_ids: picker.orders.map(o => o.id),
        signature: pad.current.toDataURL(),
      });
      setJustSigned(true);
      onSigned(res.data);
    } catch (err: any) {
      toast(`❌ ${err.response?.data?.error || 'Could not save — try again'}`);
    } finally {
      setSaving(false);
    }
  };

  // ── Success screen — straight on to the next picker ──
  if (justSigned) {
    return (
      <Page>
        <div className="panel max-w-sm mx-auto mt-6 lg:mt-16 p-6 text-center">
          <span className="w-14 h-14 rounded-full bg-green-50 text-green-700 inline-flex items-center justify-center"><CircleCheck size={30} /></span>
          <h2 className="text-lg font-semibold text-ink-900 mt-3">Signature saved</h2>
          <p className="text-sm text-ink-500 mt-1">{picker.picker_name} · {picker.orders.length} orders</p>
          <div className="flex flex-col gap-2 mt-6">
            {nextPicker && (
              <button onClick={() => onOpen(nextPicker.picker_id)} className="btn btn-primary btn-lg">
                Next: {nextPicker.picker_name}<ChevronRight size={18} />
              </button>
            )}
            <button onClick={onBack} className="btn btn-secondary h-11">
              {nextPicker ? 'Back to list' : 'All pickers signed · back to list'}
            </button>
          </div>
        </div>
      </Page>
    );
  }

  return (
    <div className="lg:py-6 lg:px-5 print:p-0">
      <div className="max-w-3xl mx-auto bg-white lg:border lg:border-ink-200 lg:rounded-lg lg:shadow-panel min-h-[calc(100vh-7rem)] lg:min-h-0 flex flex-col print:border-0">

        <div className="flex items-center gap-3 px-3 sm:px-4 h-14 border-b border-ink-200 print:hidden">
          <button onClick={onBack} aria-label="Back to sign-off list" className="btn btn-ghost btn-icon"><ArrowLeft size={18} /></button>
          <div className="flex-1 min-w-0">
            <p className="text-xs text-ink-500">Order acknowledgement</p>
            <h1 className="text-base font-semibold text-ink-900 truncate leading-tight">{picker.picker_name}</h1>
          </div>
          {!signing && (
            <button onClick={() => window.print()} className="btn btn-secondary"><Printer size={16} />Print</button>
          )}
        </div>

        <div className="hidden print:block px-6 pt-6">
          <h1 className="text-xl font-semibold">FINE Enterprises · Order acknowledgement</h1>
          <p className="mt-1">Picker: <b>{picker.picker_name}</b></p>
        </div>

        <div className="p-3 sm:p-5 flex-1">
          <dl className="grid grid-cols-3 gap-3 text-sm mb-4">
            <div><dt className="text-xs text-ink-500">Date</dt><dd className="text-ink-900">{dateText(date)}</dd></div>
            <div><dt className="text-xs text-ink-500">Department</dt><dd className="text-ink-900">{deptLabel(dept)}</dd></div>
            <div><dt className="text-xs text-ink-500">Orders</dt><dd className="text-ink-900 font-semibold tabular-nums">{picker.orders.length}</dd></div>
          </dl>

          {showNew && signing && (
            <div className="border border-amber-200 bg-amber-50 text-amber-900 rounded-md px-3 py-2 text-sm mb-3">
              Signed earlier at {time(picker.signoff!.signed_at)}. <b className="font-semibold">{newIds.size} new order{newIds.size === 1 ? '' : 's'}</b> assigned since, so please sign again for the full list.
            </div>
          )}

          <div className="border border-ink-200 rounded-md overflow-hidden">
            <table className="tbl">
              <thead>
                <tr><th className="w-10">#</th><th>SO number</th><th>Size</th><th>Delivery</th></tr>
              </thead>
              <tbody>
                {picker.orders.map((o, i) => (
                  <tr key={o.id} className={showNew && newIds.has(o.id) ? '[&>td]:bg-amber-50' : ''}>
                    <td className="text-ink-400 tabular-nums">{i + 1}</td>
                    <td className="font-semibold text-ink-900 tabular-nums">
                      {o.so_number}
                      {showNew && newIds.has(o.id) && <span className="tag bg-amber-200 text-amber-900 ml-2">New</span>}
                    </td>
                    <td className="text-ink-700">{o.size || '—'}</td>
                    <td><DeliveryTag type={o.delivery_type} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {signing ? (
            <div className="mt-5">
              <p className="text-sm text-ink-700 mb-2">
                I, <b className="font-semibold text-ink-900">{picker.picker_name}</b>, confirm I have received the <b className="font-semibold text-ink-900">{picker.orders.length}</b> order{picker.orders.length === 1 ? '' : 's'} above for picking.
              </p>
              <SignaturePad ref={pad} onChange={setHasInk} />
            </div>
          ) : (
            <div className="mt-5">
              <p className="text-xs text-ink-500 mb-1.5">Signature</p>
              <div className="border border-ink-200 rounded-md p-3 bg-white">
                {record?.signature
                  ? <img src={record.signature} alt={`Signature of ${picker.picker_name}`} className="max-h-40 mx-auto" />
                  : <Skeleton className="h-32" />}
              </div>
              <p className="text-sm text-ink-600 mt-2 flex items-center gap-1.5">
                <CircleCheck size={15} className="text-green-600" />
                Signed at <b className="font-semibold text-ink-900">{time(picker.signoff!.signed_at)}</b>
                {picker.signoff!.signed_by && <> · collected by {picker.signoff!.signed_by}</>}
              </p>
            </div>
          )}
        </div>

        <div className="sticky bottom-[calc(4rem+env(safe-area-inset-bottom))] lg:bottom-0 bg-white border-t border-ink-200 p-3 sm:px-5 flex gap-2 print:hidden lg:rounded-b-lg">
          {signing ? (
            <>
              <button onClick={() => pad.current?.clear()} disabled={!hasInk || saving} className="btn btn-secondary h-12"><Eraser size={16} />Clear</button>
              {status === 'signed' && (
                <button onClick={() => setSigning(false)} className="btn btn-secondary h-12">Cancel</button>
              )}
              <button onClick={save} disabled={!hasInk || saving} className="btn btn-success btn-lg flex-1">
                <CircleCheck size={18} />{saving ? 'Saving…' : 'Confirm and save'}
              </button>
            </>
          ) : (
            <>
              <button onClick={() => setSigning(true)} className="btn btn-secondary h-12"><PenLine size={16} />Sign again</button>
              <button onClick={() => (nextPicker ? onOpen(nextPicker.picker_id) : onBack())} className="btn btn-primary btn-lg flex-1">
                {nextPicker ? <>Next: {nextPicker.picker_name}<ChevronRight size={18} /></> : 'Back to list'}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function Badge({ className, children }: { className: string; children: ReactNode }) {
  return <span className={`tag border shrink-0 ${className}`}>{children}</span>;
}
