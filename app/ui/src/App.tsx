import { Route, Routes } from 'react-router-dom';
import BasicLayout from './layouts/BasicLayout';
import ChangePasswordPage from './pages/ChangePasswordPage';
import HomePage from './pages/HomePage';
import LoginPage from './pages/LoginPage';

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/change-password" element={<ChangePasswordPage />} />
      <Route element={<BasicLayout />}>
        <Route path="/" element={<HomePage />} />
      </Route>
    </Routes>
  );
}