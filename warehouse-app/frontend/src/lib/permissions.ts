// Who can do what. Kept in one place so the sidebar, pages and buttons agree.
// The server enforces the same rules — this only decides what the screens offer.

export type Role = 'superadmin' | 'admin' | 'checker' | 'picker';
export type Perm =
  | 'orders'          // see sales orders
  | 'orders.assign'   // assign / unassign pickers
  | 'orders.manage'   // upload report, add, cancel, restore, approve, delete
  | 'signoff' | 'pickers' | 'checkers' | 'completed' | 'approved'
  | 'team'            // see the team page
  | 'team.edit'       // add / remove people, photos
  | 'items'           // item master
  | 'export'
  | 'analytics'       // analysis dashboards
  | 'users';          // user accounts

const ALL: Perm[] = ['orders', 'orders.assign', 'orders.manage', 'signoff', 'pickers', 'checkers', 'completed',
  'approved', 'team', 'team.edit', 'items', 'export', 'analytics', 'users'];

const MATRIX: Record<Role | 'guest', Perm[]> = {
  superadmin: ALL,
  admin: ALL.filter(p => p !== 'users'),
  checker: ['orders', 'orders.assign', 'pickers', 'checkers', 'completed', 'team', 'export'],
  picker: ['pickers', 'signoff'],
  guest: ['pickers', 'checkers'],          // not signed in: the shared picker / checker screens
};

export const ROLE_LABEL: Record<Role, string> = {
  superadmin: 'Super admin', admin: 'Administrator', checker: 'Checker', picker: 'Picker',
};

export const canRole = (role: Role | null, perm: Perm) => MATRIX[role || 'guest'].includes(perm);

export const NO_ACCESS = "❌ You don't have access permission for this feature";
