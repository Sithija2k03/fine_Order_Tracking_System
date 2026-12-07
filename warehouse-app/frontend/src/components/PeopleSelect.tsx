import { useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useLive, prefetch } from '../lib/useLive';
import { deptLabel, getRememberedDept, isDept, rememberDept } from '../lib/dept';
import { Page, PageHeader, EmptyState, Skeleton, Avatar } from './ui';
import { photoUrl } from '../lib/photo';
import { Users } from 'lucide-react';

// Shared "tap your name" screen for pickers and checkers.
// Opens straight on the last-used department (switch with one tap at the top).

interface Person { id: string; name: string; assigned_count?: number; picking_count?: number; photo_at?: string | null; }

export default function PeopleSelect({ role }: { role: 'picker' | 'checker' }) {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const fromUrl = params.get('dept');
  const dept = isDept(fromUrl) ? fromUrl : (isDept(getRememberedDept()) ? getRememberedDept()! : null);

  // Put the department in the URL so Back / refresh keep it
  useEffect(() => {
    if (dept && fromUrl !== dept) setParams({ dept }, { replace: true });
    if (dept) rememberDept(dept);
  }, [dept, fromUrl, setParams]);

  const listUrl = dept ? (role === 'picker' ? `/pickers?department=${dept}&counts=1` : `/checkers?department=${dept}`) : null;
  const { data, loading, error } = useLive<Person[]>(listUrl, role === 'picker' ? 30000 : 0);

  const title = role === 'picker' ? 'Pickers' : 'Checkers';

  return (
    <Page>
      <PageHeader title={title} subtitle={dept ? `${deptLabel(dept)} · select your name to open your work list` : 'Select your department'} />

      {dept && loading && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          {[0, 1, 2, 3, 4, 5].map(i => <Skeleton key={i} className="h-44" />)}
        </div>
      )}
      {error && <div className="panel px-4 py-3 text-sm text-red-800 border-red-200 bg-red-50">Could not load the list: {error}</div>}
      {dept && !loading && !error && data?.length === 0 && (
        <div className="panel"><EmptyState icon={<Users size={28} />} title={`No ${title.toLowerCase()} in this department`} hint="An admin can add people from the Team page." /></div>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        {(data || []).map(p => {
          const todo = p.assigned_count || 0;
          const busy = p.picking_count || 0;
          return (
            <button key={p.id}
              onPointerDown={() => prefetch(`/${role}s/${p.id}/orders`)}
              onClick={() => navigate(`/${role}/${p.id}?dept=${dept}`)}
              className="panel group flex flex-col items-center text-center px-3 pt-4 pb-3 hover:border-brand-400 hover:shadow-md active:bg-brand-50 transition">
              <span className="relative">
                <Avatar name={p.name} src={photoUrl(role, p.id, p.photo_at)} className="w-20 h-20 text-2xl" />
                {role === 'picker' && todo + busy > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-6 h-6 px-1.5 rounded-full bg-brand-600 text-white text-xs font-bold tabular-nums inline-flex items-center justify-center ring-2 ring-white">
                    {todo + busy}
                  </span>
                )}
              </span>
              <span className="mt-2.5 text-sm font-semibold text-ink-900 leading-snug break-words">{p.name}</span>
              {role === 'picker' && (
                <span className="mt-1.5 flex flex-wrap justify-center gap-1">
                  {todo > 0 && <span className="tag bg-sky-100 text-sky-800">{todo} to pick</span>}
                  {busy > 0 && <span className="tag bg-amber-100 text-amber-900">{busy} picking</span>}
                  {!todo && !busy && <span className="text-xs text-ink-400">No open orders</span>}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </Page>
  );
}
