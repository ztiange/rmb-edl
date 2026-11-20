import type { ReactNode } from 'react';
import { Route, Routes } from 'react-router-dom';
import { RequirePermission } from './auth/RequirePermission';
import { NAV_ROUTES } from './auth/permissions';
import BasicLayout from './layouts/BasicLayout';
import AccountsPage from './pages/AccountsPage';
import AdvanceApplicationsPage from './pages/AdvanceApplicationsPage';
import ApprovalsPage from './pages/ApprovalsPage';
import ChangePasswordPage from './pages/ChangePasswordPage';
import DirectApplicationsPage from './pages/DirectApplicationsPage';
import DutiesPage from './pages/DutiesPage';
import EmployeesPage from './pages/EmployeesPage';
import HomePage from './pages/HomePage';
import LoginPage from './pages/LoginPage';
import PendingArrangementsPage from './pages/PendingArrangementsPage';
import RolesPage from './pages/RolesPage';
import StatementImportPage from './pages/StatementImportPage';

// 路由表由 NAV_ROUTES 派生：菜单与守卫共用同一份路径与权限声明。
const PAGES: Record<string, ReactNode> = {
  '/': <HomePage />,
  '/authorder/direct-applications': <DirectApplicationsPage />,
  '/authorder/advance-applications': <AdvanceApplicationsPage />,
  '/authorder/approvals': <ApprovalsPage />,
  '/fundexecution/arrangements': <PendingArrangementsPage />,
  '/fundexecution/statement-import': <StatementImportPage />,
  '/organization/employees': <EmployeesPage />,
  '/organization/duties': <DutiesPage />,
  '/accessctl/roles': <RolesPage />,
  '/accessctl/accounts': <AccountsPage />,
};

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/change-password" element={<ChangePasswordPage />} />
      <Route element={<BasicLayout />}>
        {NAV_ROUTES.map((route) => (
          <Route
            key={route.path}
            path={route.path}
            element={<RequirePermission permission={route.permission}>{PAGES[route.path]}</RequirePermission>}
          />
        ))}
      </Route>
    </Routes>
  );
}
