

import { Link } from 'react-router'
import { Logo } from '../components/Logo'

export default function Landing() {
  return (
    <div className="relative min-h-screen overflow-hidden bg-ink-900 text-white">
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-[radial-gradient(ellipse_at_bottom_left,rgba(51,166,245,0.35),transparent_60%)]"
      />
      <header className="relative flex items-center justify-between px-6 py-6 sm:px-12">
        <Logo dark />
        <nav className="flex items-center gap-3">
          <Link to="/login" className="rounded-xl px-4 py-2.5 font-medium hover:bg-white/10">
            Login →
          </Link>
          <Link to="/signup" className="rounded-xl bg-brand-500 px-5 py-3 font-medium hover:bg-brand-600">
            Get Started →
          </Link>
        </nav>
      </header>
      <main className="relative px-6 pt-20 sm:px-12 sm:pt-32">
        <h1 className="max-w-2xl text-5xl font-medium leading-tight sm:text-6xl">
          We automate salary partitions that ignite financial clarity.
        </h1>
        <p className="mt-6 max-w-xl text-lg text-slate-300">
          Your salary arrives. PaySplit moves it to savings and the people you support, by your rules, every pay day.
        </p>
      </main>
    </div>
  )
}