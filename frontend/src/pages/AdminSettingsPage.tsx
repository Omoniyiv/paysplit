import { useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Alert, Button, Spinner } from '../components/ui'
import { Avatar } from '../components/Avatar'
import { PersonalDetailsForm } from '../components/PersonalDetailsForm'
import { ChangePasswordForm } from '../components/ChangePasswordForm'
import { api, ApiError } from '../lib/api'
import { useMe } from '../lib/auth'
import { shrinkPhoto } from '../lib/photo'
import type { Settings } from '../lib/types'

// Figma "Admin → Setting": the admin's own profile card with Sign Out, personal details,
// and an inline change-password form. Same API routes as the user's Profile & Setting page.
export default function AdminSettingsPage() {
  const me = useMe()
  const settings = useQuery({ queryKey: ['settings'], queryFn: () => api.get<Settings>('/me/settings') })

  if (settings.isPending || !me.data) {
    return (
      <p className="flex items-center gap-2 text-slate-500" role="status">
        <Spinner className="text-brand-500" /> Loading…
      </p>
    )
  }
  if (settings.isError) return <Alert>{settings.error.message}</Alert>
  const s = settings.data
  const updated = new Date(s.password_updated_at).toLocaleDateString('en-GB').replaceAll('/', '.')

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-slate-900">Setting</h1>
        <nav aria-label="Breadcrumb" className="mt-1 text-sm text-slate-500">
          <Link to="/admin" className="text-brand-600 hover:underline">Dashboard</Link> / Setting
        </nav>
      </div>

      <div className="grid gap-4 rounded-3xl border border-slate-200 bg-white p-4 lg:grid-cols-[minmax(0,26rem)_1fr]">
        <AdminCard settings={s} photoVersion={me.data.photo_version} />

        <div className="space-y-1 rounded-2xl bg-slate-50 p-2">
          <h2 className="px-3 pb-3 pt-4 text-lg font-medium text-slate-900">Personal details</h2>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <PersonalDetailsForm key={`${s.first_name}|${s.last_name}|${s.phone}`} settings={s} phoneOptional />
          </div>
          <h2 className="px-3 pb-3 pt-4 text-lg font-medium text-slate-900">Security</h2>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-lg text-slate-900">Password</p>
            <p className="mb-4 text-sm text-slate-500">Last updated {updated}</p>
            <ChangePasswordForm inline />
          </div>
        </div>
      </div>
    </div>
  )
}

function AdminCard({ settings, photoVersion }: { settings: Settings; photoVersion: number | null }) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const fileRef = useRef<HTMLInputElement>(null)
  const [photoError, setPhotoError] = useState('')
  const upload = useMutation({
    mutationFn: async (file: File) => api.put<{ photo_version: number }>('/me/photo', await shrinkPhoto(file)),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['me'] }),
    onError: (e) => setPhotoError(e instanceof ApiError ? (e.fields.photo ?? e.message) : (e as Error).message),
  })
  const logout = useMutation({
    mutationFn: () => api.post('/auth/logout'),
    onSuccess: () => {
      queryClient.clear()
      navigate('/admin/login', { replace: true })
    },
  })

  return (
    <div className="self-start rounded-2xl bg-gradient-to-b from-sky-50 to-white p-5">
      <div className="flex items-center gap-4">
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          className="rounded-full border-4 border-white shadow-sm"
          aria-label="Change profile photo"
          title="Change profile photo"
        >
          <Avatar firstName={settings.first_name} photoVersion={photoVersion} size="size-20" text="text-2xl" />
        </button>
        <div className="min-w-0">
          <p className="truncate text-2xl font-medium text-slate-900">{settings.first_name} {settings.last_name}</p>
          <p className="text-sm text-slate-500">Administrator</p>
        </div>
      </div>
      <input
        ref={fileRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/heic"
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (f) {
            setPhotoError('')
            upload.mutate(f)
          }
        }}
      />
      {upload.isPending && <p className="mt-2 text-sm text-slate-500" role="status">Uploading photo…</p>}
      {photoError && <div className="mt-3"><Alert>{photoError}</Alert></div>}

      <dl className="mt-5 space-y-3 border-t border-slate-200 pt-4 text-sm">
        <div className="flex items-center justify-between gap-3">
          <dt className="text-slate-500">Account ID:</dt>
          <dd className="truncate font-medium text-slate-900">{settings.email}</dd>
        </div>
        <div className="flex items-center justify-between gap-3">
          <dt className="text-slate-500">Created:</dt>
          <dd className="font-medium text-slate-900">{new Date(settings.member_since).toISOString().slice(0, 10)}</dd>
        </div>
      </dl>
      <Button
        variant="secondary"
        className="mt-5 w-full border-brand-500 text-brand-600"
        loading={logout.isPending}
        onClick={() => logout.mutate()}
      >
        Sign Out
      </Button>
    </div>
  )
}
