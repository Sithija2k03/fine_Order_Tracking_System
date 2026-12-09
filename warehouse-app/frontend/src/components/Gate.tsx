import { type ReactElement } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { Lock } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { ROLE_LABEL, type Perm } from '../lib/permissions';
import { Page } from './ui';

// Shows the page only if the signed-in role has one of the permissions.
// Not signed in → login page. Signed in without permission → a clear message.
export default function Gate({ perm, children }: { perm: Perm | Perm[]; children: ReactElement }) {
  const { can, isSignedIn } = useAuth();
  const perms = Array.isArray(perm) ? perm : [perm];
  if (perms.some(can)) return children;
  if (!isSignedIn) return <Navigate to="/login" replace />;
  return <NoAccess />;
}

export function NoAccess() {
  const { role, username } = useAuth();
  const navigate = useNavigate();
  return (
    <Page>
      <div className="panel max-w-md mx-auto mt-8 lg:mt-20 p-6 text-center">
        <span className="w-14 h-14 rounded-full bg-rose-50 text-rose-700 inline-flex items-center justify-center"><Lock size={26} /></span>
        <h1 className="text-lg font-semibold text-ink-900 mt-3">You don't have access permission for this feature</h1>
        <p className="text-sm text-ink-500 mt-1">
          Signed in as <b className="font-medium text-ink-700">{username}</b>{role && <> ({ROLE_LABEL[role]})</>}.
          Ask the administrator if you need access.
        </p>
        <button onClick={() => navigate(-1)} className="btn btn-secondary mt-5">Go back</button>
      </div>
    </Page>
  );
}
