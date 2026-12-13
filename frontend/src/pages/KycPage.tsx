

import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Alert, Button, FullPageSpinner, Spinner, TextField } from '../components/ui'
import { SelfieCapture } from '../components/SelfieCapture'
import { Modal } from '../components/Modal'
import { RAYS } from '../lib/styles'
import { useMe } from '../lib/auth'
import { api, ApiError } from '../lib/api'
import type { KycResult, KycStatus, User } from '../lib/types'

type Step = 'profile' | 'identity' | 'selfie'
type Identity = { id_type: 'bvn' | 'nin'; id_number: string }

const STEPS: { key: Step; label: string }[] = [
  { key: 'profile', label: 'Profile Basics' },
  { key: 'identity', label: 'Identity Verification' },
  { key: 'selfie', label: 'Biometrics Liveness' },
]

function StepMark({ state }: { state: 'done' | 'current' | 'todo' }) {
  if (state === 'todo') {
    return (
      <svg viewBox="0 0 24 24" className="size-6 text-slate-400" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
        <circle cx="12" cy="12" r="10" />
        <path d="m8 12 3 3 5-6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    )
  }
  return (
    <svg viewBox="0 0 24 24" className="size-6" aria-hidden="true">
      <circle cx="12" cy="12" r="11" className={state === 'done' ? 'fill-ink-900' : 'fill-brand-500'} />
      <path d="m8 12 3 3 5-6" fill="none" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

const REASONS: Record<string, string> = {
  liveness_failed: "We couldn't confirm a live photo.",
  selfie_mismatch: "Your selfie didn't match the photo on your BVN/NIN record.",
  id_not_verified: "We couldn't verify that BVN/NIN.",
  invalid_selfie: "We couldn't find a face in your photo.",
}

export default function KycPage() {
  const me = useMe()
  const kyc = useQuery({ queryKey: ['kyc'], queryFn: () => api.get<KycStatus>('/kyc') })
  const [chosenStep, setChosenStep] = useState<Step | null>(null)
  const [identity, setIdentity] = useState<Identity | null>(null)
  const [approvedWith, setApprovedWith] = useState<'bvn' | 'nin' | null>(null)
  const navigate = useNavigate()

  if (me.isPending || kyc.isPending) return <FullPageSpinner />
  if (kyc.isError || !me.data) {
    return (
      <div className="mx-auto max-w-md space-y-4">
        <Alert>{kyc.error?.message ?? 'Could not load your verification status.'}</Alert>
        <Button onClick={() => kyc.refetch()}>Try again</Button>
      </div>
    )
  }

  const user = me.data
  const profileDone = Boolean(user.country && user.phone)
  const step: Step = chosenStep ?? (profileDone ? 'identity' : 'profile')
  const stepIndex = STEPS.findIndex((s) => s.key === step)

  return (
    <div>
      <h1 className="text-2xl font-semibold text-slate-900">Complete KYC</h1>
      <nav aria-label="Breadcrumb" className="mt-1 text-sm text-slate-500">
        <Link to="/app" className="text-brand-600 hover:underline">Dashboard</Link> / Onboarding
      </nav>

      {kyc.data.status === 'approved' ? (
        <div className="mt-6 max-w-xl space-y-4 rounded-3xl border border-slate-200 bg-white p-8">
          <Alert tone="success">Your identity is verified. You can now open your salary account and run splits.</Alert>
          <Link to="/app" className="inline-flex h-12 items-center rounded-xl bg-brand-500 px-5 font-medium text-white hover:bg-brand-600">
            Go to dashboard
          </Link>
        </div>
      ) : (
        <div className="mt-6 grid gap-4 rounded-3xl border border-slate-200 bg-white p-3 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <aside className="rounded-2xl bg-gradient-to-b from-brand-50 to-white p-8">
            <svg viewBox="0 0 80 96" className="mx-auto mb-10 h-24 w-20" aria-hidden="true">
              <rect x="14" y="4" width="58" height="76" rx="6" className="fill-slate-100 stroke-slate-200" />
              <rect x="8" y="10" width="58" height="76" rx="6" className="fill-white stroke-slate-200" />
              <circle cx="37" cy="36" r="9" className="fill-slate-500" />
              <path d="M22 58c2-10 28-10 30 0z" className="fill-slate-500" />
              <rect x="20" y="64" width="34" height="4" rx="2" className="fill-slate-400" />
              <rect x="20" y="72" width="34" height="4" rx="2" className="fill-slate-400" />
            </svg>
            <ol className="space-y-6">
              {STEPS.map((s, i) => {
                const state = i < stepIndex ? 'done' : i === stepIndex ? 'current' : 'todo'
                return (
                  <li key={s.key} aria-current={state === 'current' ? 'step' : undefined} className="flex flex-col items-center gap-1 text-center">
                    <StepMark state={state} />
                    <span className={`text-lg ${state === 'current' ? 'font-medium text-brand-600' : state === 'done' ? 'text-slate-600' : 'text-slate-400'}`}>
                      {s.label}
                    </span>
                    <span className="sr-only">{state === 'done' ? '(done)' : state === 'current' ? '(current step)' : ''}</span>
                  </li>
                )
              })}
            </ol>
            <p className="mt-10 text-center text-sm text-slate-800">
              We'll use this number for verification and messages about your account.
            </p>
          </aside>

          <section className="rounded-2xl border border-slate-200 bg-slate-50 p-2">
            <div className="flex items-center justify-between px-3 py-2">
              <button
                type="button"
                disabled={step === 'profile'}
                onClick={() => setChosenStep(step === 'selfie' ? 'identity' : 'profile')}
                className="flex items-center gap-1 text-sm text-slate-700 hover:text-slate-900 disabled:text-slate-400"
              >
                <span aria-hidden="true">‹</span> Previous
              </button>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-6 sm:p-12">
            {kyc.data.status === 'rejected' && kyc.data.last_attempt && step !== 'profile' && (
              <div className="mb-6">
                <Alert tone="info">
                  Your last attempt wasn't successful.{' '}
                  {REASONS[kyc.data.last_attempt.failure_reason ?? ''] ?? ''} You can try again.
                </Alert>
              </div>
            )}

            {step === 'profile' && <ProfileStep user={user} onDone={() => setChosenStep('identity')} />}
            {step === 'identity' && (
              <IdentityStep
                initial={identity}
                onNext={(id) => {
                  setIdentity(id)
                  setChosenStep('selfie')
                }}
              />
            )}
            {step === 'selfie' && identity && (
              <SelfieStep
                identity={identity}
                onApproved={() => setApprovedWith(identity.id_type)}
              />
            )}
            </div>
          </section>
        </div>
      )}

      {approvedWith && (
        <Modal title="Identity Approved" onClose={() => setApprovedWith(null)} hideHeader>
          <div className="relative -mx-6 -mt-6 px-6 pt-10 text-center sm:-mx-8 sm:-mt-8">
            <div aria-hidden="true" className={`absolute inset-0 ${RAYS}`} />
            <span className="relative mx-auto grid size-36 place-items-center rounded-full bg-gradient-to-b from-ink-900 to-brand-500 text-white" aria-hidden="true">
              <svg viewBox="0 0 24 24" className="size-16" fill="none" stroke="currentColor" strokeWidth="3">
                <path d="m6 12 4 4 8-8" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </span>
            <p className="relative mt-12 text-2xl text-slate-900" aria-hidden="true">Identity Approved</p>
            <p className="relative mx-auto mt-2 max-w-sm text-slate-600">
              Your {approvedWith.toUpperCase()} and liveness check have been authenticated by the provider.
            </p>
          </div>
          <div className="mt-6 border-t border-slate-100 pt-6">
            <Button className="w-full" onClick={() => navigate('/app', { state: { setup: true } })}>
              Continue to Setup Checklist
            </Button>
          </div>
        </Modal>
      )}
    </div>
  )
}

// ---------- Step 1: profile ----------

function ProfileStep({ user, onDone }: { user: User; onDone: () => void }) {
  const queryClient = useQueryClient()
  const [phone, setPhone] = useState(user.phone ? user.phone.replace(/^\+234/, '') : '')
  const save = useMutation({
    mutationFn: () =>
      api.put('/me/profile', { country: 'NG', phone: '+234' + phone.replace(/\D/g, '').replace(/^0/, '') }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['me'] })
      onDone()
    },
  })
  const error = save.error instanceof ApiError ? save.error : null

  return (
    <form
      noValidate
      onSubmit={(e: FormEvent) => {
        e.preventDefault()
        save.mutate()
      }}
      className="space-y-6"
    >
      <div>
        <h2 className="text-2xl font-medium text-slate-900">Profile Basics</h2>
        <p className="mt-1 text-slate-600">Select your operating region and default currency for salary processing.</p>
      </div>
      {error && Object.keys(error.fields).length === 0 && <Alert>{error.message}</Alert>}

      <div>
        <label htmlFor="country" className="mb-1.5 block text-sm font-medium text-slate-700">Country</label>
        <select
          id="country"
          defaultValue="NG"
          className="h-14 w-full rounded-xl border border-slate-300 bg-white px-4 outline-none focus:border-brand-500 focus:ring-4 focus:ring-brand-100"
        >
          <option value="NG">Nigeria</option>
        </select>
      </div>

      <TextField
        label="Mobile Phone Number"
        type="tel"
        inputMode="tel"
        autoComplete="tel-national"
        placeholder="803 456 7890"
        leading="+234"
        value={phone}
        onChange={(e) => setPhone(e.target.value)}
        error={error?.fields.phone}
      />

      <Button type="submit" loading={save.isPending} className="w-full">
        Continue
      </Button>
    </form>
  )
}

// ---------- Step 2: identity number ----------

function IdentityStep({ initial, onNext }: { initial: Identity | null; onNext: (id: Identity) => void }) {
  const [idType, setIdType] = useState<'bvn' | 'nin'>(initial?.id_type ?? 'bvn')
  const [idNumber, setIdNumber] = useState(initial?.id_number ?? '')
  const [error, setError] = useState('')
  const label = idType === 'bvn' ? 'BVN' : 'NIN'

  return (
    <form
      noValidate
      onSubmit={(e: FormEvent) => {
        e.preventDefault()
        if (!/^[0-9]{11}$/.test(idNumber)) {
          setError(`Your ${label} is exactly 11 digits.`)
          return
        }
        onNext({ id_type: idType, id_number: idNumber })
      }}
      className="space-y-6"
    >
      <div>
        <h2 className="text-2xl font-medium text-slate-900">Select Verification Region</h2>
        <p className="mt-1 text-slate-600">Provide government identification credentials corresponding to your country.</p>
      </div>

      <fieldset>
        <legend className="sr-only">Verification region</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-slate-900 p-3">
            <span>
              <span className="block text-sm text-slate-900">Nigeria Identity</span>
              <span className="block text-xs text-slate-500">BVN + NIN</span>
            </span>
            <input type="radio" name="region" defaultChecked className="size-5 accent-slate-900" />
          </label>
          {/* In Figma; our verification provider only checks Nigerian IDs, so it can't be chosen yet. */}
          <label className="flex cursor-not-allowed items-center justify-between gap-3 rounded-xl border border-slate-200 p-3 opacity-60">
            <span>
              <span className="block text-sm text-slate-900">International ID</span>
              <span className="block text-xs text-slate-500">Passport / Driver's License · not available yet</span>
            </span>
            <input type="radio" name="region" disabled className="size-5" />
          </label>
        </div>
      </fieldset>

      <fieldset>
        <legend className="mb-2 text-sm font-medium text-slate-700">Select Identity Verification Method *</legend>
        <div className="inline-flex rounded-xl bg-slate-100 p-1">
          {(['bvn', 'nin'] as const).map((t) => (
            <label
              key={t}
              className={`cursor-pointer rounded-lg px-3 py-1.5 text-sm ${idType === t ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'}`}
            >
              <input
                type="radio"
                name="id_type"
                value={t}
                checked={idType === t}
                onChange={() => {
                  setIdType(t)
                  setError('')
                }}
                className="sr-only"
              />
              {t === 'bvn' ? 'Bank Verification Number (BVN)' : 'National ID (NIN)'}
            </label>
          ))}
        </div>
        <TextField
          className="mt-3"
          label={idType === 'bvn' ? 'Bank Verification Number (BVN)' : 'National Identification Number (NIN)'}
          inputMode="numeric"
          autoComplete="off"
          maxLength={11}
          placeholder="e.g,. 22234918239"
          value={idNumber}
          onChange={(e) => {
            setIdNumber(e.target.value.replace(/\D/g, ''))
            setError('')
          }}
          error={error}
          hint={
            (idType === 'bvn' ? 'Dial *565*0# on your registered mobile number to check BVN. ' : '') +
            'Your identifier is strictly encrypted and transmitted via secure TLS to the approved verification provider. It is never logged in plaintext.'
          }
        />
      </fieldset>

      <Button type="submit" className="w-full">
        Verify {label}
      </Button>
    </form>
  )
}

// ---------- Step 3: selfie and submit ----------

function SelfieStep({ identity, onApproved }: { identity: Identity; onApproved: () => void }) {
  const queryClient = useQueryClient()
  const [photo, setPhoto] = useState<string | null>(null)
  const submit = useMutation({
    mutationFn: () => api.post<KycResult>('/kyc', { ...identity, selfie_image: photo }),
    onSuccess: async (result) => {
      if (result.status === 'approved') onApproved()
      await queryClient.invalidateQueries({ queryKey: ['me'] })
      await queryClient.invalidateQueries({ queryKey: ['kyc'] })
    },
  })

  function retry() {
    setPhoto(null)
    submit.reset()
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-medium text-slate-900">Biometric Liveness Verification</h2>
        <p className="mt-1 text-slate-600">Ensure you are in good lighting. Look directly into the camera frame.</p>
      </div>

      {!photo && (
        <>
          <SelfieCapture onCapture={setPhoto} />
        </>
      )}

      {photo && (
        <div className="space-y-4">
          <img src={photo} alt="Your captured selfie" className="mx-auto aspect-[4/3] w-full rounded-2xl object-cover" />

          {submit.isPending && (
            <p className="flex items-center justify-center gap-2 text-slate-600" role="status">
              <Spinner className="text-brand-500" /> Verifying your identity. This can take up to 20 seconds…
            </p>
          )}
          {submit.isError && <Alert>{submit.error.message}</Alert>}
          {submit.data?.status === 'rejected' && <Alert>{submit.data.message}</Alert>}

          {!submit.isPending && submit.data?.status !== 'approved' && (
            <div className="grid grid-cols-2 gap-3">
              <Button type="button" variant="secondary" onClick={retry}>
                Retake
              </Button>
              <Button type="button" onClick={() => submit.mutate()} disabled={submit.data?.status === 'rejected'}>
                Submit for verification
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}