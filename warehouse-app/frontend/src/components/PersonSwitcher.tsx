import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useLive, prefetch } from '../lib/useLive';
import { Avatar } from './ui';
import { photoUrl } from '../lib/photo';

// Horizontal strip of names at the top of a picker/checker dashboard.
// One tap jumps straight to another person — no going back through menus.

interface Person { id: string; name: string; assigned_count?: number; picking_count?: number; photo_at?: string | null; }

export default function PersonSwitcher({ role, dept, currentId }: {
  role: 'picker' | 'checker'; dept: string; currentId?: string;
}) {
  const navigate = useNavigate();
  const listUrl = role === 'picker' ? `/pickers?department=${dept}&counts=1` : `/checkers?department=${dept}`;
  const { data } = useLive<Person[]>(listUrl, role === 'picker' ? 30000 : 0);
  const activeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => { activeRef.current?.scrollIntoView({ inline: 'center', block: 'nearest' }); }, [currentId, data]);

  if (!data?.length) return null;

  return (
    <div className="-mx-3 sm:mx-0 mb-4 overflow-x-auto no-scrollbar border-b border-ink-200">
      <div className="flex gap-1 px-3 sm:px-0 w-max">
        {data.map(p => {
          const active = p.id === currentId;
          const todo = (p.assigned_count || 0) + (p.picking_count || 0);
          return (
            <button key={p.id} ref={active ? activeRef : undefined}
              onPointerDown={() => prefetch(`/${role}s/${p.id}/orders`)}
              onClick={() => !active && navigate(`/${role}/${p.id}?dept=${dept}`, { replace: true })}
              aria-current={active ? 'page' : undefined}
              className={`relative shrink-0 inline-flex items-center gap-1.5 h-10 px-3 text-sm transition-colors
                ${active ? 'text-ink-900 font-semibold' : 'text-ink-500 hover:text-ink-800'}`}>
              <Avatar name={p.name} src={photoUrl(role, p.id, p.photo_at)} className={`w-6 h-6 text-[10px] ${active ? '' : 'opacity-80'}`} />
              {p.name}
              {todo > 0 && (
                <span className={`min-w-5 h-5 px-1 inline-flex items-center justify-center rounded text-[11px] font-semibold tabular-nums
                  ${active ? 'bg-brand-600 text-white' : 'bg-ink-200 text-ink-700'}`}>{todo}</span>
              )}
              {active && <span className="absolute left-2 right-2 -bottom-px h-0.5 bg-brand-600" />}
            </button>
          );
        })}
      </div>
    </div>
  );
}
