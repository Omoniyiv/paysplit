

import { useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Alert, Button, FullPageSpinner, Spinner, TextField } from '../components/ui'
import { SelfieCapture } from '../components/SelfieCapture'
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
            <ol className="space-y-6">
              {STEPS.map((s, i) => {
                const done = i < stepIndex
                const current = i === stepIndex
                return (
                  <li key={s.key} aria-current={current ? 'step' : undefined} className="flex flex-col items-center gap-1 text-center">
                    <span
                      className={`grid size-6 place-items-center rounded-full border-2 text-xs ${
                        done || current ? 'border-brand-500 bg-brand-500 text-white' : 'border-slate-300 text-slate-400'
                      }`}
                    >
                      {done ? '✓' : i + 1}
                    </span>
                    <span className={`text-lg ${current ? 'font-medium text-brand-600' : 'text-slate-500'}`}>{s.label}</span>
                  </li>
                )
              })}
            </ol>
            <p className="mt-10 text-center text-sm text-slate-600">
              We verify your identity before any money moves, as required for Nigerian financial services.
            </p>
          </aside>

          <section className="rounded-2xl border border-slate-200 p-6 sm:p-10">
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
                onBack={() => setChosenStep('profile')}
                onNext={(id) => {
                  setIdentity(id)
                  setChosenStep('selfie')
                }}
              />
            )}
            {step === 'selfie' && identity && <SelfieStep identity={identity} onBack={() => setChosenStep('identity')} />}
          </section>
        </div>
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
        <p className="mt-1 text-slate-600">Select your country and add your mobile number.</p>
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
        <p className="mt-1.5 text-sm text-slate-500">PaySplit currently supports Nigeria.</p>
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

function IdentityStep({
  initial,
  onBack,
  onNext,
}: {
  initial: Identity | null
  onBack: () => void
  onNext: (id: Identity) => void
}) {
  const [idType, setIdType] = useState<'bvn' | 'nin'>(initial?.id_type ?? 'bvn')
  const [idNumber, setIdNumber] = useState(initial?.id_number ?? '')
  const [error, setError] = useState('')

  return (
    <form
      noValidate
      onSubmit={(e: FormEvent) => {
        e.preventDefault()
        if (!/^[0-9]{11}$/.test(idNumber)) {
          setError(`Your ${idType.toUpperCase()} is exactly 11 digits.`)
          return
        }
        onNext({ id_type: idType, id_number: idNumber })
      }}
      className="space-y-6"
    >
      <button type="button" onClick={onBack} className="text-sm text-slate-500 hover:text-slate-800">
        ← Previous
      </button>
      <div>
        <h2 className="text-2xl font-medium text-slate-900">Identity Verification</h2>
        <p className="mt-1 text-slate-600">Choose one. We only keep a masked copy (like 222*****222).</p>
      </div>

      <fieldset>
        <legend className="mb-2 text-sm font-medium text-slate-700">Verify with</legend>
        <div className="grid grid-cols-2 gap-3">
          {(['bvn', 'nin'] as const).map((t) => (
            <label
              key={t}
              className={`flex cursor-pointer items-center gap-3 rounded-xl border p-4 ${
                idType === t ? 'border-brand-500 bg-brand-50' : 'border-slate-300'
              }`}
            >
              <input type="radio" name="id_type" value={t} checked={idType === t} onChange={() => setIdType(t)} className="accent-brand-500" />
              <span className="font-medium">{t === 'bvn' ? 'BVN' : 'NIN'}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <TextField
        label={idType === 'bvn' ? 'Bank Verification Number (BVN)' : 'National Identification Number (NIN)'}
        inputMode="numeric"
        autoComplete="off"
        maxLength={11}
        placeholder="11 digits"
        value={idNumber}
        onChange={(e) => {
          setIdNumber(e.target.value.replace(/\D/g, ''))
          setError('')
        }}
        error={error}
        hint={idType === 'bvn' ? 'Dial *565*0# from your registered line to see your BVN.' : undefined}
      />

      <Button type="submit" className="w-full">
        Continue
      </Button>
    </form>
  )
}

// ---------- Step 3: selfie and submit ----------

function SelfieStep({ identity, onBack }: { identity: Identity; onBack: () => void }) {
  const queryClient = useQueryClient()
  const [photo, setPhoto] = useState<string | null>(null)
  const submit = useMutation({
    mutationFn: () => api.post<KycResult>('/kyc', { ...identity, selfie_image: photo }),
    onSuccess: async () => {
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
      <button type="button" onClick={onBack} disabled={submit.isPending} className="text-sm text-slate-500 hover:text-slate-800">
        ← Previous
      </button>
      <div>
        <h2 className="text-2xl font-medium text-slate-900">Biometrics Liveness</h2>
        <p className="mt-1 text-slate-600">Take a clear photo of your face to confirm it's really you.</p>
      </div>

      {!photo && (
        <>
          <ul className="list-disc space-y-1 pl-5 text-sm text-slate-600">
            <li>Face the camera directly, in good light.</li>
            <li>Remove glasses, hats or anything covering your face.</li>
            <li>Keep a neutral expression, with only your face in the frame.</li>
          </ul>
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