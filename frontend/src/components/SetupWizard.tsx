import { useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Modal } from './Modal'
import { Alert, Button, Spinner } from './ui'
import { SalarySourceFields } from './SalarySourceFields'
import { WalletFields } from './WalletForm'
import { BeneficiaryFields } from './BeneficiaryForm'
import { RuleFields } from './RuleForm'
import { api } from '../lib/api'
import type { Beneficiary, Rule, Settings, Wallet } from '../lib/types'

// Figma "Configure your Salary Partitions" (Setup Checklist): five steps for a new user.
// Step 2 "Link Account" is shown as in Figma but marked "not available yet": linking a card or a
// direct debit can't work in the sandbox, and salary arrives by bank transfer anyway.
// Each step reuses the same form as the rest of the app, with the wizard's own buttons.
const STEPS = [
  { title: 'Income', sub: 'Salary Info', icon: 'M4 8h16v11H4zM9 8V6a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M4 13h16' },
  { title: 'Link Account', sub: 'Payroll Source', icon: 'M3 10 12 4l9 6M5 10v8M9 10v8M15 10v8M19 10v8M3 20h18' },
  { title: 'Wallets', sub: 'Savings Pocket', icon: 'M5 8h14v12H5zM9 8V6a3 3 0 0 1 6 0v2M12 12v4M10.5 13.5h3' },
  { title: 'Recipients', sub: 'Beneficiary', icon: 'M7 3h7l5 5v13H7zM14 3v5h5M10 13h6M10 17h6' },
  { title: 'Rules', sub: 'Split Strategy', icon: 'M12 3a2 2 0 1 1 0 4 2 2 0 0 1 0-4zM5 15a2 2 0 1 1 0 4 2 2 0 0 1 0-4zM19 15a2 2 0 1 1 0 4 2 2 0 0 1 0-4zM10.5 6.5 6 15M13.5 6.5 18 15M7 17h10' },
]

export function SetupWizard({ onClose }: { onClose: () => void }) {
  const [step, setStep] = useState(0)
  const [newWallet, setNewWallet] = useState<string | null>(null)
  const [newRecipient, setNewRecipient] = useState<string | null>(null)
  const [draftNote, setDraftNote] = useState<string | null>(null)

  const settings = useQuery({ queryKey: ['settings'], queryFn: () => api.get<Settings>('/me/settings') })
  const wallets = useQuery({ queryKey: ['wallets'], queryFn: () => api.get<Wallet[]>('/wallets') })
  const beneficiaries = useQuery({ queryKey: ['beneficiaries'], queryFn: () => api.get<Beneficiary[]>('/beneficiaries') })
  const rules = useQuery({ queryKey: ['rules'], queryFn: () => api.get<Rule[]>('/rules') })

  const back = () => setStep((s) => Math.max(0, s - 1))
  const next = () => setStep((s) => Math.min(STEPS.length - 1, s + 1))
  const ready = settings.data && wallets.data && beneficiaries.data && rules.data
  const walletCount = wallets.data?.length ?? 0
  const recipientCount = beneficiaries.data?.length ?? 0

  // The rule step starts on what was just created: the new wallet first, else the new recipient.
  const initialDestination = newWallet ? `wallet:${newWallet}` : newRecipient ? `beneficiary:${newRecipient}` : undefined

  return (
    <Modal title="Configure your Salary Partitions" onClose={onClose}>
      <p className="-mt-4 text-sm text-slate-600">Complete 5 steps to activate automated payroll distribution.</p>

      <ol className="my-6 grid grid-cols-5" aria-label="Setup steps">
        {STEPS.map((s, i) => {
          const done = i < step
          const current = i === step
          const circle = (
            <span
              className={`relative z-10 grid size-10 place-items-center rounded-xl border ${
                done || current ? 'border-brand-100 bg-brand-100 text-brand-600' : 'border-slate-200 bg-white text-slate-400'
              }`}
            >
              <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                <path d={s.icon} strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </span>
          )
          return (
            <li key={s.title} className="relative flex flex-col items-center text-center" aria-current={current ? 'step' : undefined}>
              {i < STEPS.length - 1 && (
                <span
                  aria-hidden="true"
                  className={`absolute left-1/2 top-5 h-0.5 w-full ${i < step ? 'bg-brand-500' : 'bg-slate-200'}`}
                >
                  {current && <span className="absolute left-[60%] top-1/2 size-2 -translate-y-1/2 rounded-full bg-brand-500" />}
                </span>
              )}
              {done ? (
                <button type="button" onClick={() => setStep(i)} className="rounded-xl" aria-label={`Go back to ${s.title}`}>
                  {circle}
                </button>
              ) : (
                circle
              )}
              <span className={`mt-2 text-sm ${current ? 'font-medium text-slate-900' : 'text-slate-700'}`}>{s.title}</span>
              <span className="text-xs text-slate-500">{s.sub}</span>
              <span className="sr-only">{done ? '(done)' : current ? '(current step)' : ''}</span>
            </li>
          )
        })}
      </ol>

      {!ready ? (
        <p className="flex items-center gap-2 text-slate-600" role="status">
          <Spinner className="text-brand-500" /> Loading…
        </p>
      ) : step === 0 ? (
        <StepBody title="Salary Income Source">
          <SalarySourceFields
            settings={settings.data}
            actions={[
              { label: 'Skip', onClick: next },
              { label: 'Next', next: 'next' },
            ]}
            onSaved={next}
          />
        </StepBody>
      ) : step === 1 ? (
        <StepBody title="Add a payment method">
          <fieldset disabled className="grid gap-3 opacity-60 sm:grid-cols-2">
            <legend className="sr-only">Payment method (not available yet)</legend>
            {[
              ['Link a debit card', 'Verify your card with a one time charge of ₦100. it is added to your remaining balance.'],
              ['Link a bank account', 'Set up a direct debit so you can add money straight from your bank account.'],
            ].map(([title, text]) => (
              <label key={title} className="flex items-start justify-between gap-3 rounded-xl border border-slate-200 p-3">
                <span>
                  <span className="block text-sm text-slate-900">{title}</span>
                  <span className="block text-sm text-slate-500">{text}</span>
                </span>
                <input type="radio" name="payment_method" className="mt-1 size-5" />
              </label>
            ))}
          </fieldset>
          <p className="mt-4 text-sm text-slate-600">
            Not available yet. Your salary arrives by bank transfer into your PaySplit account, so no card or direct debit is needed.
          </p>
          <div className="mt-6 grid grid-cols-2 gap-3 border-t border-slate-100 pt-5">
            <Button variant="secondary" onClick={next}>Skip</Button>
            <Button disabled>Link Card</Button>
          </div>
        </StepBody>
      ) : step === 2 ? (
        <StepBody title="Create First Wallet">
          <WalletFields
            actions={[
              { label: 'Go Back', onClick: back },
              { label: 'Next', next: 'next' },
            ]}
            onSaved={(w) => {
              setNewWallet(w.id)
              next()
            }}
          />
        </StepBody>
      ) : step === 3 ? (
        <StepBody title="Create First Recipient/Beneficiary">
          <BeneficiaryFields
            showNickname={false}
            actions={[
              { label: 'Go Back', onClick: back },
              { label: 'Create Split Rule', next: 'next' },
            ]}
            onSaved={(b) => {
              setNewRecipient(b.id)
              next()
            }}
          />
        </StepBody>
      ) : draftNote ? (
        <div className="space-y-6">
          <Alert tone="info">
            Your rule was saved, but it couldn't be switched on yet: {draftNote} You can activate it from the Split Rules page.
          </Alert>
          <Button className="w-full" onClick={onClose}>Go to dashboard</Button>
        </div>
      ) : walletCount + recipientCount === 0 ? (
        <StepBody title="Create First Split Rule">
          <Alert tone="info">A rule needs somewhere to send money. Go back and create a wallet or a recipient first.</Alert>
          <Button variant="secondary" className="mt-5 w-full" onClick={() => setStep(2)}>Go Back</Button>
        </StepBody>
      ) : (
        <StepBody title="Create First Split Rule">
          <RuleFields
            key={initialDestination ?? 'none'}
            simple
            initialDestination={initialDestination}
            rules={rules.data}
            wallets={wallets.data}
            beneficiaries={beneficiaries.data}
            actions={[{ label: 'Complete Setup & Launch Dashboard', next: 'done' }]}
            onSaved={({ activationError }) => (activationError ? setDraftNote(activationError) : onClose())}
          />
        </StepBody>
      )}
    </Modal>
  )
}

function StepBody({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title}>
      <h3 className="mb-4 text-lg font-medium text-slate-900">{title}</h3>
      {children}
    </section>
  )
}
