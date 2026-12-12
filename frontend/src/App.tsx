

import { Route, Routes, Link } from 'react-router'
import { RequireAuth } from './components/RequireAuth'
import Landing from './pages/Landing'
import LoginPage from './pages/Login'
import SignupPage from './pages/Signup'
import CheckEmailPage from './pages/CheckEmail'
import VerifyEmailPage from './pages/VerifyEmail'
import AppHome from './pages/AppHome'

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Landing />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/signup" element={<SignupPage />} />
      <Route path="/check-email" element={<CheckEmailPage />} />
      <Route path="/verify-email" element={<VerifyEmailPage />} />

      <Route element={<RequireAuth />}>
        <Route path="/app" element={<AppHome />} />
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