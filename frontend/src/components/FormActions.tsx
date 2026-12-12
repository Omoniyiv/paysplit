import { Button } from './ui'
import type { FormAction } from '../lib/forms'

// The row of buttons at the bottom of a form. See lib/forms.ts for what each button can do.

export function FormActions({
  actions,
  busy,
  pendingNext,
  disabled,
  onNext,
}: {
  actions: FormAction[]
  busy: boolean
  pendingNext?: string
  disabled?: boolean
  onNext: (next: string) => void
}) {
  return (
    <div className={`grid gap-3 border-t border-slate-100 pt-5 ${actions.length > 1 ? 'grid-cols-2' : ''}`}>
      {actions.map((a) =>
        a.next ? (
          <Button
            key={a.label}
            type="button"
            variant={a.variant ?? 'primary'}
            loading={busy && pendingNext === a.next}
            disabled={busy || disabled}
            onClick={() => onNext(a.next!)}
          >
            {a.label}
          </Button>
        ) : (
          <Button key={a.label} type="button" variant={a.variant ?? 'secondary'} disabled={busy} onClick={a.onClick}>
            {a.label}
          </Button>
        ),
      )}
    </div>
  )
}
