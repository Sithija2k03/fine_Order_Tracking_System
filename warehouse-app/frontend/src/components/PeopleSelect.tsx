import { useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useLive, prefetch } from '../lib/useLive';
import { deptLabel, getRememberedDept, isDept, rememberDept } from '../lib/dept';
import { Page, PageHeader, EmptyState, Skeleton, Initials } from './ui';
import { Users } from 'lucide-react';

// Shared "tap your name" screen for pickers and checkers.
// Opens straight on the last-used department (switch with one tap at the top).

interface Person { id: string; name: string; assigned_count?: number; picking_count?: number; }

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
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
          {[0, 1, 2, 3, 4, 5].map(i => <Skeleton key={i} className="h-[4.5rem]" />)}
        </div>
      )}
      {error && <div className="panel px-4 py-3 text-sm text-red-800 border-red-200 bg-red-50">Could not load the list: {error}</div>}
      {dept && !loading && !error && data?.length === 0 && (
        <div className="panel"><EmptyState icon={<Users size={28} />} title={`No ${title.toLowerCase()} in this department`} hint="An admin can add people from the Team page." /></div>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
        {(data || []).map(p => {
          const todo = p.assigned_count || 0;
          const busy = p.picking_count || 0;
          return (
            <button key={p.id}
              onPointerDown={() => prefetch(`/${role}s/${p.id}/orders`)}
              onClick={() => navigate(`/${role}/${p.id}?dept=${dept}`)}
              className="panel flex items-center gap-2.5 px-3 py-3 min-h-[4.5rem] text-left hover:border-brand-300 hover:bg-brand-50/40 active:bg-brand-50">
              <Initials name={p.name} className="w-9 h-9 text-xs shrink-0" />
              <span className="min-w-0">
                <span className="block text-sm font-semibold text-ink-900 leading-snug break-words">{p.name}</span>
                {role === 'picker' && (
                  <span className={`block text-xs mt-0.5 ${todo || busy ? 'text-brand-700' : 'text-ink-400'}`}>
                    {todo || busy ? [todo && `${todo} to pick`, busy && `${busy} picking`].filter(Boolean).join(', ') : 'No open orders'}
                  </span>
                )}
              </span>
            </button>
          );
        })}
      </div>
    </Page>
  );
}
