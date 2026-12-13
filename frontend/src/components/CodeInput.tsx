import { useRef, type ClipboardEvent, type KeyboardEvent } from 'react'

// Six boxes for a 6-digit email code (Figma "Please check your email").
// Typing moves to the next box, Backspace goes back, and pasting "123456" fills them all.
export function CodeInput({
  value,
  onChange,
  invalid,
  describedBy,
}: {
  value: string
  onChange: (code: string) => void
  invalid?: boolean
  describedBy?: string
}) {
  const boxes = useRef<(HTMLInputElement | null)[]>([])
  const digits = Array.from({ length: 6 }, (_, i) => value[i] ?? '')

  function setAt(i: number, d: string) {
    const next = digits.slice()
    next[i] = d
    onChange(next.join('').slice(0, 6))
  }

  function onKeyDown(i: number, e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Backspace' && !digits[i] && i > 0) {
      setAt(i - 1, '')
      boxes.current[i - 1]?.focus()
      e.preventDefault()
    } else if (e.key === 'ArrowLeft' && i > 0) {
      boxes.current[i - 1]?.focus()
    } else if (e.key === 'ArrowRight' && i < 5) {
      boxes.current[i + 1]?.focus()
    }
  }

  function onPaste(e: ClipboardEvent<HTMLInputElement>) {
    const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6)
    if (pasted) {
      e.preventDefault()
      onChange(pasted)
      boxes.current[Math.min(pasted.length, 5)]?.focus()
    }
  }

  return (
    <div role="group" aria-label="6-digit code" className="flex justify-center gap-2 sm:gap-3">
      {digits.map((d, i) => (
        <input
          key={i}
          ref={(el) => {
            boxes.current[i] = el
          }}
          value={d}
          inputMode="numeric"
          autoComplete={i === 0 ? 'one-time-code' : 'off'}
          maxLength={1}
          aria-label={`Digit ${i + 1}`}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
          onChange={(e) => {
            const v = e.target.value.replace(/\D/g, '')
            if (v.length > 1) {
              onChange((digits.slice(0, i).join('') + v).slice(0, 6)) // e.g. phone autofill
              return
            }
            setAt(i, v)
            if (v && i < 5) boxes.current[i + 1]?.focus()
          }}
          onKeyDown={(e) => onKeyDown(i, e)}
          onPaste={onPaste}
          className={`size-12 rounded-xl border text-center text-2xl text-slate-900 outline-none focus:border-brand-500 focus:ring-4 focus:ring-brand-100 sm:size-14 ${
            invalid ? 'border-red-400' : 'border-slate-300'
          }`}
        />
      ))}
    </div>
  )
}
