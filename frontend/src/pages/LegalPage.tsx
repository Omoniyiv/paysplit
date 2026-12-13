import { Link } from 'react-router'
import { Logo } from '../components/Logo'

// Short, plain-language Terms of Use and Privacy Policy for the sandbox project.
// They describe what PaySplit actually does today; they are not legal advice.
const PAGES = {
  terms: {
    title: 'Terms of Use',
    points: [
      'PaySplit is a sandbox project built for an assessment. No real money moves: payments use test (sandbox) accounts.',
      'You must be at least 18 years old to create an account.',
      'You are responsible for the rules you create and the recipients you add. Check account details before saving them.',
      "A split rule only runs when there is enough money for it in full; otherwise it is skipped and you're told why.",
      'We may suspend an account that is used to break the law or to harm others.',
    ],
  },
  privacy: {
    title: 'Privacy Policy',
    points: [
      'We keep your name, email, phone number, salary account details and your rules, so the service can work.',
      'For identity checks, your BVN or NIN and a selfie are sent to our verification provider. We store only a masked ID number and the result, never the full number or your selfie.',
      'Passwords are stored only as a bcrypt hash. Sessions use secure, HttpOnly cookies.',
      'We send you emails about your account and your money. You can turn most of them off in Profile & Setting; security emails are always sent.',
      'Admins can view your account to support you; every such view is recorded in an audit log.',
    ],
  },
} as const

export default function LegalPage({ kind }: { kind: keyof typeof PAGES }) {
  const page = PAGES[kind]
  return (
    <div className="min-h-screen bg-slate-50">
      <header className="mx-auto flex max-w-3xl items-center justify-between px-6 py-6">
        <Link to="/" aria-label="PaySplit home"><Logo /></Link>
      </header>
      <main className="mx-auto max-w-3xl px-6 pb-16">
        <h1 className="text-3xl font-semibold text-slate-900">{page.title}</h1>
        <ul className="mt-6 list-disc space-y-3 pl-5 text-slate-700">
          {page.points.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      </main>
    </div>
  )
}
