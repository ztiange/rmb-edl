import type { ReactNode } from 'react';
import { Route, Routes } from 'react-router-dom';
import { RequirePermission } from './auth/RequirePermission';
import { NAV_ROUTES, PERM } from './auth/permissions';
import BasicLayout from './layouts/BasicLayout';
import AccountsPage from './pages/AccountsPage';
import AdvanceApplicationsPage from './pages/AdvanceApplicationsPage';
import AdvanceFilingEditorPage from './pages/AdvanceFilingEditorPage';
import AdvanceFilingsPage from './pages/AdvanceFilingsPage';
import AdvanceSettlementsPage from './pages/AdvanceSettlementsPage';
import ChangePasswordPage from './pages/ChangePasswordPage';
import DirectFilingEditorPage from './pages/DirectFilingEditorPage';
import DirectFilingsPage from './pages/DirectFilingsPage';
import DutiesPage from './pages/DutiesPage';
import EmployeesPage from './pages/EmployeesPage';
import HomePage from './pages/HomePage';
import LoginPage from './pages/LoginPage';
import PendingArrangementsPage from './pages/PendingArrangementsPage';
import RolesPage from './pages/RolesPage';
import StatementImportPage from './pages/StatementImportPage';
import TaskWorkbenchPage from './pages/TaskWorkbenchPage';

// 路由表由 NAV_ROUTES 派生：菜单与守卫共用同一份路径与权限声明。
const PAGES: Record<string, ReactNode> = {
  '/': <HomePage />,
  '/reimbursement/direct-filings': <DirectFilingsPage />,
  '/reimbursement/advance-filings': <AdvanceFilingsPage />,
  '/workflow/tasks': <TaskWorkbenchPage />,
  '/authorder/advance-applications': <AdvanceApplicationsPage />,
  '/authorder/advance-settlements': <AdvanceSettlementsPage />,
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
        {/* 整页编辑器按填报编号路由；菜单只列列表页，权限判定与列表共用同一权限点 */}
        <Route
          path="/reimbursement/direct-filings/:id"
          element={
            <RequirePermission permission={PERM.fileDirect}>
              <DirectFilingEditorPage />
            </RequirePermission>
          }
        />
        <Route
          path="/reimbursement/advance-filings/:id"
          element={
            <RequirePermission permission={PERM.fileAdvance}>
              <AdvanceFilingEditorPage />
            </RequirePermission>
          }
        />
      </Route>
    </Routes>
  );
}
