import { useEffect, useRef } from 'react'

// The small square tick box in Figma's tables (first column).
// indeterminate: the header box when only some rows are ticked.
export function TickBox({
  checked,
  indeterminate = false,
  onChange,
  label,
}: {
  checked: boolean
  indeterminate?: boolean
  onChange: () => void
  label: string
}) {
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = indeterminate
  }, [indeterminate])
  return (
    <input
      ref={ref}
      type="checkbox"
      checked={checked}
      onChange={onChange}
      onClick={(e) => e.stopPropagation()}
      aria-label={label}
      className="size-4 cursor-pointer rounded border-slate-300 accent-brand-500"
    />
  )
}
