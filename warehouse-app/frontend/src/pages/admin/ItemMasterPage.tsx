import { useEffect, useRef, useState } from 'react';
import { FileSpreadsheet, LoaderCircle, Search, Boxes, CircleCheck, CircleAlert } from 'lucide-react';
import api from '../../api/index';
import { useLive } from '../../lib/useLive';
import { useToast } from '../../components/Toast';
import { Page, PageHeader, StatCard, EmptyState, Skeleton } from '../../components/ui';

// Item master — item code ↔ item name. Uploaded once (and refreshed whenever
// new items are added in the ERP). The digital sales order uses it to show both
// the code and the name when the sales order report only carries one of them.

interface Stats { count: number; updated_at: string | null; }
interface Item { item_code: string; item_name: string; unit: string | null; }
interface Result { total: number; added: number; updated: number; skipped: number; sheet: string; columns: { code: string; name: string; unit: string | null }; count: number; }

export default function ItemMasterPage() {
  const toast = useToast();
  const stats = useLive<Stats>('/items/stats');
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState('');
  const [dragging, setDragging] = useState(false);

  const [q, setQ] = useState('');
  const [items, setItems] = useState<Item[] | null>(null);
  useEffect(() => {
    const t = setTimeout(async () => {
      try { setItems((await api.get('/items/search', { params: { q: q.trim(), limit: 100 } })).data); }
      catch { setItems([]); }
    }, q ? 250 : 0);
    return () => clearTimeout(t);
  }, [q, result]);

  const upload = async (file?: File) => {
    if (!file) return;
    if (!/\.xlsx$/i.test(file.name)) { setError('Choose an Excel .xlsx file.'); return; }
    setUploading(file.name); setError(''); setResult(null);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const r = await api.post('/items/upload', fd, { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 120000 });
      setResult(r.data);
      stats.refresh();
      toast(`Item master updated · ${r.data.count.toLocaleString()} items`);
    } catch (err: any) {
      setError(err.response?.data?.error || err.message || 'Upload failed');
    } finally {
      setUploading(null);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const updated = stats.data?.updated_at
    ? new Date(stats.data.updated_at).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
    : 'Never';

  return (
    <Page>
      <PageHeader title="Item master" subtitle="Item codes and names used to complete every digital sales order" />

      <div className="grid grid-cols-2 gap-3 mb-4">
        <StatCard label="Items in master" value={stats.data ? stats.data.count.toLocaleString() : '…'} tone="brand" icon={<Boxes size={17} />} />
        <StatCard label="Last updated" value={<span className="text-lg lg:text-xl">{updated}</span>} tone="slate" icon={<CircleCheck size={17} />} />
      </div>

      <section className="panel p-4 mb-4">
        <h2 className="panel-title">Upload item master</h2>
        <p className="text-sm text-ink-500 mt-0.5">
          An Excel export of all items with an item code column (for example "Item Code" or "Alias") and an item name column.
          Existing codes are updated and new codes are added. Nothing is deleted.
        </p>
        <div
          onClick={() => !uploading && fileRef.current?.click()}
          onDragOver={e => { e.preventDefault(); setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={e => { e.preventDefault(); setDragging(false); upload(e.dataTransfer.files?.[0]); }}
          className={`mt-3 border border-dashed rounded-md p-6 text-center cursor-pointer transition-colors
            ${dragging ? 'border-brand-500 bg-brand-50' : 'border-ink-300 hover:border-brand-400 hover:bg-ink-50'}`}>
          <input ref={fileRef} type="file" accept=".xlsx" className="hidden" onChange={e => upload(e.target.files?.[0])} />
          {uploading ? (
            <p className="text-sm text-ink-700 inline-flex items-center gap-2"><LoaderCircle size={16} className="animate-spin text-brand-600" />Reading {uploading}…</p>
          ) : (
            <>
              <FileSpreadsheet size={30} strokeWidth={1.5} className="mx-auto text-ink-400 mb-2" />
              <p className="text-ink-900 font-medium">Choose the item master file</p>
              <p className="text-ink-500 text-sm mt-0.5">or drag the .xlsx file here</p>
            </>
          )}
        </div>
        {error && (
          <div role="alert" className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 text-red-800 px-3 py-2.5 mt-3 text-sm">
            <CircleAlert size={16} className="shrink-0 mt-0.5" />{error}
          </div>
        )}
        {result && (
          <div className="rounded-md border border-emerald-200 bg-emerald-50 text-emerald-900 px-3 py-2.5 mt-3 text-sm">
            <div className="flex items-center gap-2 font-medium"><CircleCheck size={16} className="text-emerald-600" />
              {result.total.toLocaleString()} items read: {result.added.toLocaleString()} new, {result.updated.toLocaleString()} updated
              {result.skipped > 0 && `, ${result.skipped} rows skipped (code or name missing)`}
            </div>
            <div className="text-xs text-emerald-800 mt-1">
              Sheet "{result.sheet}" · code from "{result.columns.code}" · name from "{result.columns.name}"{result.columns.unit && ` · unit from "${result.columns.unit}"`}
            </div>
          </div>
        )}
      </section>

      <section className="panel">
        <div className="panel-head">
          <h2 className="panel-title">Items</h2>
          <div className="relative w-full max-w-xs">
            <Search size={15} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-400 pointer-events-none" />
            <input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Search code or name" aria-label="Search items" className="input h-8 pl-8" />
          </div>
        </div>
        {items === null ? (
          <div className="p-3 space-y-2">{[0, 1, 2].map(i => <Skeleton key={i} className="h-9" />)}</div>
        ) : items.length === 0 ? (
          <EmptyState icon={<Boxes size={28} />} title={q ? 'No items match this search' : 'No items yet'} hint={q ? undefined : 'Upload the item master above.'} />
        ) : (
          <div className="overflow-x-auto">
            <table className="tbl">
              <thead><tr><th className="!pl-4 w-48">Item code</th><th>Item name</th><th className="w-24">Unit</th></tr></thead>
              <tbody>
                {items.map(i => (
                  <tr key={i.item_code}>
                    <td className="!pl-4 font-semibold text-ink-900 tabular-nums whitespace-nowrap">{i.item_code}</td>
                    <td className="text-ink-800">{i.item_name}</td>
                    <td className="text-ink-600">{i.unit || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {items.length === 100 && <p className="px-4 py-2 text-xs text-ink-500 border-t border-ink-200">Showing the first 100. Search to narrow down.</p>}
          </div>
        )}
      </section>
    </Page>
  );
}
