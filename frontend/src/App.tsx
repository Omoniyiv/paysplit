


import { Link, Route, Routes } from 'react-router'
import { RequireAuth } from './components/RequireAuth'
import { AppLayout } from './components/AppLayout'
import Landing from './pages/Landing'
import LoginPage from './pages/Login'
import SignupPage from './pages/Signup'
import CheckEmailPage from './pages/CheckEmail'
import VerifyEmailPage from './pages/VerifyEmail'
import AppHome from './pages/AppHome'
import KycPage from './pages/KycPage'
import WalletsPage from './pages/WalletsPage'
import WalletDetailPage from './pages/WalletDetailPage'
import BeneficiaryDetailPage from './pages/BeneficiaryDetailPage'
import RulesPage from './pages/RulesPage'
import TransactionsPage from './pages/TransactionsPage'
import AdminTransfersPage from './pages/AdminTransfersPage'
import AdminSalaryPaymentsPage from './pages/AdminSalaryPaymentsPage'
import { RequireAdmin } from './components/RequireAdmin'
import { AdminLayout } from './components/AdminLayout'
import AdminLoginPage from './pages/AdminLoginPage'
import AdminOverviewPage from './pages/AdminOverviewPage'
import AdminUsersPage from './pages/AdminUsersPage'
import ProfilePage from './pages/ProfilePage'
import ForgotPasswordPage from './pages/ForgotPassword'
import ResetPasswordPage from './pages/ResetPassword'
import LegalPage from './pages/LegalPage'
import AdminUserPage from './pages/AdminUserPage'
import AdminSettingsPage from './pages/AdminSettingsPage'


export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Landing />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/signup" element={<SignupPage />} />
      <Route path="/check-email" element={<CheckEmailPage />} />
      <Route path="/verify-email" element={<VerifyEmailPage />} />
      <Route path="/forgot-password" element={<ForgotPasswordPage />} />
      <Route path="/reset-password" element={<ResetPasswordPage />} />
      <Route path="/terms" element={<LegalPage kind="terms" />} />
      <Route path="/privacy" element={<LegalPage kind="privacy" />} />

      <Route element={<RequireAuth />}>
        <Route element={<AppLayout />}>
          <Route path="/app" element={<AppHome />} />
          <Route path="/app/kyc" element={<KycPage />} />
          <Route path="/app/transactions" element={<TransactionsPage />} />
          <Route path="/app/wallets" element={<WalletsPage />} />
          <Route path="/app/wallets/:id" element={<WalletDetailPage />} />
          <Route path="/app/wallets/beneficiaries/:id" element={<BeneficiaryDetailPage />} />
          <Route path="/app/rules" element={<RulesPage />} />
          <Route path="/app/settings" element={<ProfilePage />} />
        </Route>
      </Route>

      <Route path="/admin/login" element={<AdminLoginPage />} />
      <Route element={<RequireAdmin />}>
        <Route element={<AdminLayout />}>
          <Route path="/admin" element={<AdminOverviewPage />} />
          <Route path="/admin/users" element={<AdminUsersPage />} />
          <Route path="/admin/users/:id" element={<AdminUserPage />} />
          <Route path="/admin/settings" element={<AdminSettingsPage />} />
          <Route path="/admin/transfers" element={<AdminTransfersPage />} />
          <Route path="/admin/salary-payments" element={<AdminSalaryPaymentsPage />} />
        </Route>
      </Route>

      <Route
        path="*"
        element={
          <div className="p-10 text-center">
            <h1 className="text-2xl font-semibold">Page not found</h1>
            <Link to="/" className="mt-4 inline-block text-brand-600 underline">Go home</Link>
          </div>
        }
      />
    </Routes>
  )
}