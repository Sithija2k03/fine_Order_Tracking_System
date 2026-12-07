import { useNavigate } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { DEPARTMENTS, rememberDept } from '../lib/dept';
import { Page } from '../components/ui';

export default function DepartmentSelectPage() {
  const navigate = useNavigate();
  return (
    <Page>
      <div className="max-w-lg mx-auto lg:mt-10">
        <h1 className="text-xl font-semibold text-ink-900">Choose a department</h1>
        <p className="text-sm text-ink-500 mt-1">You can switch at any time from the department control.</p>
        <div className="panel mt-5 divide-y divide-ink-200">
          {DEPARTMENTS.map(d => (
            <button key={d.value} onClick={() => { rememberDept(d.value); navigate(`/admin/${d.value}/orders`); }}
              className="w-full flex items-center gap-4 px-4 py-4 text-left hover:bg-ink-50 active:bg-ink-100 first:rounded-t-lg last:rounded-b-lg">
              <span className="w-11 h-11 rounded-md bg-ink-100 text-ink-700 font-semibold inline-flex items-center justify-center shrink-0">
                {d.label[0]}
              </span>
              <span className="flex-1 text-base font-semibold text-ink-900">{d.label}</span>
              <ChevronRight size={18} className="text-ink-400" />
            </button>
          ))}
        </div>
      </div>
    </Page>
  );
}
