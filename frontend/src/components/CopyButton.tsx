import { useState } from 'react'

// A small icon button that copies text and says "Copied" for a moment.
export function CopyButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false)

  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      // Clipboard blocked by the browser: the text is on screen to copy by hand.
    }
  }

  return (
    <button
      type="button"
      onClick={copy}
      aria-label={copied ? `${label} copied` : `Copy ${label}`}
      className="inline-grid size-8 place-items-center rounded-lg text-slate-900 hover:bg-slate-100"
    >
      {copied ? (
        <svg viewBox="0 0 24 24" className="size-5 text-green-600" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="m5 12 5 5 9-10" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      ) : (
        <svg viewBox="0 0 24 24" className="size-5" fill="currentColor" aria-hidden="true">
          <rect x="8" y="8" width="13" height="13" rx="3" />
          <path d="M5 16a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1H9a3 3 0 0 0-3 3v7H5z" />
        </svg>
      )}
      <span className="sr-only" aria-live="polite">{copied ? 'Copied' : ''}</span>
    </button>
  )
}
