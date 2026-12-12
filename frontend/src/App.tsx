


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
import RulesPage from './pages/RulesPage'
import TransactionsPage from './pages/TransactionsPage'
import SplitDetailPage from './pages/SplitDetailPage'
import AdminTransfersPage from './pages/AdminTransfersPage'


export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Landing />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/signup" element={<SignupPage />} />
      <Route path="/check-email" element={<CheckEmailPage />} />
      <Route path="/verify-email" element={<VerifyEmailPage />} />

      <Route element={<RequireAuth />}>
        <Route element={<AppLayout />}>
          <Route path="/app" element={<AppHome />} />
          <Route path="/app/kyc" element={<KycPage />} />
          <Route path="/app/transactions" element={<TransactionsPage />} />
          <Route path="/app/transactions/:id" element={<SplitDetailPage />} />
          <Route path="/app/wallets" element={<WalletsPage />} />
          <Route path="/app/rules" element={<RulesPage />} />
          <Route path="/app/admin" element={<AdminTransfersPage />} />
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