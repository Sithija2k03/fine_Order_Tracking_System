import { useState, useEffect } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import api from '../../api/index';
import { ArrowLeft, Download, CircleCheck } from 'lucide-react';
import { deptLabel as labelFor } from '../../lib/dept';
import { useToast } from '../../components/Toast';
import { Page, PageHeader, DeliveryTag, EmptyState } from '../../components/ui';

interface ApprovedOrder {
  'SO Number': string;
  'Status': string;
  'Order Size': string;
  'Delivery Type': string;
  'Department': string;
  'Picker Name': string;
  'Pick Start': string;
  'Pick End': string;
  'Picking Duration': string;
  'Idle Start': string;
  'Idle End': string;
  'Idle Time': string;
  'Checker Name': string;
  'Checker 2 Name': string;
  'Check Start': string;
  'Check End': string;
  'Checking Duration': string;
  'Total Duration': string;
  'Approved At': string;
  'Approved By': string;
  'Date': string;
}

export default function ApprovedOrdersPage() {
  const { department } = useParams<{ department: string }>();
  const navigate = useNavigate();
  const dept = department || 'machinery';
  const deptLabel = labelFor(dept);
  const toast = useToast();

  const [orders, setOrders] = useState<ApprovedOrder[]>([]);
  const [date, setDate] = useState(new Date().toISOString().split('T')[0]);

  useEffect(() => { fetchApproved(); }, [dept, date]);

  const fetchApproved = async () => {
    try {
      const res = await api.get(`/orders/approved?department=${dept}&date=${date}`);
      setOrders(res.data);
    } catch (err) { console.error(err); }
  };

  const showMsg = (msg: string) => toast(msg);

  const exportApproved = () => {
    if (!orders.length) { showMsg('❌ No approved orders to export'); return; }
    const headers = Object.keys(orders[0]);
    const csv = [
      headers.join(','),
      ...orders.map(o =>
        headers.map(h => `"${o[h as keyof ApprovedOrder] ?? ''}"`).join(',')
      )
    ].join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Approved_Orders_${dept}_${date}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showMsg('Export downloaded');
  };

  const empty = (
    <EmptyState icon={<CircleCheck size={30} />} title="No approved orders for this date"
      hint="Orders appear here after you approve them from the Orders list." />
  );

  return (
    <Page wide>
      <PageHeader
        back={<button onClick={() => navigate(`/admin/${dept}/orders`)} aria-label="Back to orders" className="btn btn-ghost btn-icon -ml-2"><ArrowLeft size={18} /></button>}
        title="Approved orders"
        subtitle={<>{deptLabel} · <span className="tabular-nums">{orders.length}</span> approved</>}
        actions={<>
          <input type="date" value={date} onChange={e => setDate(e.target.value)} aria-label="Date" className="input w-[9.5rem]" />
          <button onClick={exportApproved} className="btn btn-secondary"><Download size={16} />Export CSV</button>
        </>}
      />

      <section className="panel hidden md:block overflow-x-auto">
        {orders.length === 0 ? empty : (
          <table className="tbl">
            <thead>
              <tr>
                <th className="!pl-4">SO number</th><th>Size</th><th>Delivery</th><th>Picker</th>
                <th className="!text-right">Pick</th><th className="!text-right">Idle</th><th>Checker</th>
                <th className="!text-right">Check</th><th className="!text-right">Total</th><th>Approved at</th><th>Approved by</th>
              </tr>
            </thead>
            <tbody>
              {orders.map((o, i) => (
                <tr key={i}>
                  <td className="!pl-4 font-semibold text-ink-900 tabular-nums whitespace-nowrap">{o['SO Number']}</td>
                  <td className="text-ink-700">{o['Order Size'] || '—'}</td>
                  <td><DeliveryTag type={o['Delivery Type']} /></td>
                  <td className="text-ink-800 whitespace-nowrap">{o['Picker Name'] || '—'}</td>
                  <td className="text-right tabular-nums text-ink-700">{o['Picking Duration'] || '—'}</td>
                  <td className="text-right tabular-nums text-amber-700">{o['Idle Time'] || '—'}</td>
                  <td className="text-ink-800 whitespace-nowrap">{o['Checker Name'] || '—'}</td>
                  <td className="text-right tabular-nums text-ink-700">{o['Checking Duration'] || '—'}</td>
                  <td className="text-right tabular-nums font-semibold text-ink-900">{o['Total Duration'] || '—'}</td>
                  <td className="tabular-nums text-ink-700 whitespace-nowrap">{o['Approved At'] || '—'}</td>
                  <td className="whitespace-nowrap">
                    {o['Approved By']
                      ? <span className="inline-flex items-center gap-1 text-ink-800"><CircleCheck size={14} className="text-green-600" />{o['Approved By']}</span>
                      : <span className="text-ink-300">—</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="md:hidden panel">
        {orders.length === 0 ? empty : (
          <ul className="divide-y divide-ink-200">
            {orders.map((o, i) => (
              <li key={i} className="p-3">
                <div className="flex justify-between items-center gap-2">
                  <span className="text-[15px] font-semibold text-ink-900 tabular-nums">{o['SO Number']}</span>
                  <DeliveryTag type={o['Delivery Type']} />
                </div>
                <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs mt-2">
                  {[
                    ['Picker', o['Picker Name']], ['Checker', o['Checker Name']],
                    ['Pick', o['Picking Duration']], ['Idle', o['Idle Time']],
                    ['Check', o['Checking Duration']], ['Total', o['Total Duration']],
                    ['Approved at', o['Approved At']], ['Approved by', o['Approved By']],
                  ].map(([k, v]) => (
                    <div key={k}><dt className="text-ink-500">{k}</dt><dd className={`text-ink-800 tabular-nums ${k === 'Total' ? 'font-semibold' : ''}`}>{v || '—'}</dd></div>
                  ))}
                </dl>
              </li>
            ))}
          </ul>
        )}
      </section>
    </Page>
  );
}
