import { Link } from 'react-router'
import { Modal } from './Modal'
import { RAYS } from '../lib/styles'

// Figma "Welcome to PaySplit, Paul": shown once, after a new user's first sign-in.
export function WelcomeDialog({ firstName, onClose }: { firstName: string; onClose: () => void }) {
  return (
    <Modal title={`Welcome to PaySplit, ${firstName}`} onClose={onClose} hideHeader>
      <div className="relative -mx-6 -mt-6 px-6 pt-10 text-center sm:-mx-8 sm:-mt-8">
        <div aria-hidden="true" className={`absolute inset-0 ${RAYS}`} />
        <span className="relative mx-auto grid size-36 place-items-center rounded-full bg-gradient-to-b from-ink-900 to-brand-500 text-white" aria-hidden="true">
          <svg viewBox="0 0 24 24" className="size-16" fill="none" stroke="currentColor" strokeWidth="3">
            <path d="m6 12 4 4 8-8" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </span>
        <p className="relative mt-12 text-2xl text-slate-900" aria-hidden="true">Welcome to PaySplit, {firstName}</p>
        <p className="relative mx-auto mt-2 max-w-md text-sm text-slate-600">
          Your account and security credentials are confirmed. Let's personalise your profile and set up your salary
          partitions in under 3 minutes.
        </p>
      </div>
      <ol className="mt-6 grid gap-3 sm:grid-cols-2">
        <li className="rounded-2xl border border-slate-200 p-5">
          <span className="rounded-full bg-slate-100 px-3 py-1 text-xs text-slate-500">★ Step 1</span>
          <p className="mt-3 text-lg font-medium text-slate-900">Profile &amp; Identity Verification</p>
          <p className="text-sm text-slate-600">Biometric liveness</p>
        </li>
        <li className="rounded-2xl border border-slate-200 p-5">
          <span className="rounded-full bg-slate-100 px-3 py-1 text-xs text-slate-500">★ Step 2</span>
          <p className="mt-3 text-lg font-medium text-slate-900">Setup Checklist</p>
          <p className="text-sm text-slate-600">Income, vaults &amp; rules</p>
        </li>
      </ol>
      <div className="mt-6 grid grid-cols-2 gap-3 border-t border-slate-100 pt-5">
        <button type="button" onClick={onClose} className="h-12 rounded-xl border border-slate-300 font-medium text-slate-800 hover:bg-slate-50">
          Go to Dashboard
        </button>
        <Link to="/app/kyc" onClick={onClose} className="inline-flex h-12 items-center justify-center rounded-xl bg-brand-500 font-medium text-white hover:bg-brand-600">
          Continue to KYC
        </Link>
      </div>
    </Modal>
  )
}
