import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { lazy, Suspense } from 'react';
import { AuthProvider } from './context/AuthContext';
import Gate from './components/Gate';
import UsersPage from './pages/admin/UsersPage';
// Charts library is large — load the analysis page only when it is opened
const AnalyticsPage = lazy(() => import('./pages/admin/AnalyticsPage'));
import LoginPage from './pages/LoginPage';
import RoleSelectPage from './pages/RoleSelectPage';
import DepartmentSelectPage from './pages/DepartmentSelectPage';
import AdminDashboard from './pages/admin/AdminDashboard';
import PickerSelectPage from './pages/PickerSelectPage';
import PickerDashboard from './pages/PickerDashboard';
import CheckerSelectPage from './pages/CheckerSelectPage';
import CheckerDashboard from './pages/CheckerDashboard';
import CheckSheet from './pages/CheckSheet';
import ItemMasterPage from './pages/admin/ItemMasterPage';
import CompletedOrdersPage from './pages/admin/CompletedOrdersPage';
import PickSheet from './pages/PickSheet';
import OrdersPage from './pages/admin/OrdersPanel'
import ApprovedOrdersPage from './pages/admin/ApprovedOrdersPage';
import SignOffPage from './pages/admin/SignOffPage';
import AppShell from './components/AppShell';
import { ToastProvider } from './components/Toast';

function App() {
  return (
    <AuthProvider>
      <ToastProvider>
      <BrowserRouter>
        <AppShell>
        <Routes>
          <Route path="/" element={<RoleSelectPage />} />
          <Route path="/login" element={<LoginPage />} />

          {/* Picker / checker screens — open without signing in on shared devices */}
          <Route path="/pickers" element={<Gate perm="pickers"><PickerSelectPage /></Gate>} />
          <Route path="/picker/:id" element={<Gate perm="pickers"><PickerDashboard /></Gate>} />
          <Route path="/picker/:id/pick/:orderId" element={<Gate perm="pickers"><PickSheet /></Gate>} />
          <Route path="/checkers" element={<Gate perm="checkers"><CheckerSelectPage /></Gate>} />
          <Route path="/checker/:id" element={<Gate perm="checkers"><CheckerDashboard /></Gate>} />
          <Route path="/checker/:id/check/:orderId" element={<Gate perm="checkers"><CheckSheet /></Gate>} />
          <Route path="/sheet/:orderId" element={<Gate perm={['orders', 'completed', 'checkers']}><PickSheet /></Gate>} />

          {/* Office — by role */}
          <Route path="/admin" element={<Gate perm="orders"><DepartmentSelectPage /></Gate>} />
          <Route path="/admin/users" element={<Gate perm="users"><UsersPage /></Gate>} />
          <Route path="/admin/items" element={<Gate perm="items"><ItemMasterPage /></Gate>} />
          <Route path="/admin/:department" element={<Gate perm="team"><AdminDashboard /></Gate>} />
          <Route path="/admin/:department/orders" element={<Gate perm="orders"><OrdersPage /></Gate>} />
          <Route path="/admin/:department/approved" element={<Gate perm="approved"><ApprovedOrdersPage /></Gate>} />
          <Route path="/admin/:department/completed" element={<Gate perm="completed"><CompletedOrdersPage /></Gate>} />
          <Route path="/admin/:department/analytics" element={<Gate perm="analytics"><Suspense fallback={<div className="p-6 text-sm text-ink-500">Loading analysis…</div>}><AnalyticsPage /></Suspense></Gate>} />
          <Route path="/admin/:department/signoff" element={<Gate perm="signoff"><SignOffPage /></Gate>} />

          <Route path="*" element={<Navigate to="/" />} />
        </Routes>
        </AppShell>
      </BrowserRouter>
      </ToastProvider>
    </AuthProvider>
  );
}

export default App;