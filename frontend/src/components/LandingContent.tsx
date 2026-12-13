import { Link } from 'react-router'
import { LogoMark } from './Logo'

// Figma "Landing Page" (6418:11594): dark page, top bar, headline, store badges, laptop showing the dashboard.
// Also drawn (dimmed, not clickable) behind the sign-in windows.
// About PaySplit / Blog / Contact and the store badges are shown exactly as in Figma but are not links:
// those pages and a mobile app don't exist (agreed decision, see BUILD_NOTES S1).
export function LandingContent() {
  return (
    <div className="relative min-h-screen overflow-hidden bg-[#0a0a0b] text-white">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0">
        <div className="absolute -bottom-40 -left-40 size-[48rem] rounded-full bg-[#0d3a5c]/70 blur-3xl" />
        <div className="absolute right-0 top-1/3 size-[36rem] rounded-full bg-[#10263a]/50 blur-3xl" />
      </div>

      <header className="relative mx-auto flex max-w-7xl items-center justify-between gap-4 px-6 py-5 sm:px-12">
        <Link to="/" aria-label="PaySplit home" className="flex items-center gap-2 font-semibold">
          <LogoMark className="size-7 text-brand-500" /> Paysplit
        </Link>
        <nav aria-label="Main" className="hidden items-center gap-10 text-sm text-white md:flex">
          <span>About PaySplit</span>
          <span>Blog</span>
          <span>Contact</span>
        </nav>
        <div className="flex items-center gap-6">
          <Link to="/login" className="flex items-center gap-2 text-sm hover:underline">
            Login <span aria-hidden="true">→</span>
          </Link>
          <Link to="/signup" className="inline-flex h-12 items-center gap-2 rounded-xl bg-brand-500 px-5 text-sm font-medium hover:bg-brand-600">
            Get Started <span aria-hidden="true">→</span>
          </Link>
        </div>
      </header>

      <main className="relative mx-auto grid max-w-7xl items-center gap-10 px-6 pb-24 pt-16 sm:px-12 lg:grid-cols-[minmax(0,520px)_1fr] lg:pt-28">
        <div>
          <h1 className="text-5xl leading-[0.92] [font-family:Arial,Helvetica,sans-serif] sm:text-6xl lg:text-[66px]">
            We automate salary partitions that ignite financial clarity.
          </h1>
          <div className="mt-8 flex flex-wrap gap-2">
            <StoreBadge store="App Store" />
            <StoreBadge store="Google play" />
          </div>
        </div>
        <Laptop />
      </main>
    </div>
  )
}

function StoreBadge({ store }: { store: 'App Store' | 'Google play' }) {
  return (
    <span className="inline-flex h-14 items-center gap-3 rounded-xl bg-black/80 px-5">
      {store === 'App Store' ? (
        <svg viewBox="0 0 24 24" className="size-7" fill="currentColor" aria-hidden="true">
          <path d="M16.4 12.6c0-2.4 2-3.5 2-3.6-1.1-1.6-2.8-1.8-3.4-1.8-1.4-.2-2.8.8-3.5.8s-1.9-.8-3.1-.8C6.8 7.3 5.3 8.2 4.5 9.6c-1.7 2.9-.4 7.3 1.2 9.6.8 1.2 1.8 2.5 3 2.4 1.2 0 1.7-.8 3.1-.8s1.9.8 3.1.8c1.3 0 2.1-1.2 2.9-2.3.9-1.3 1.3-2.6 1.3-2.7 0 0-2.6-1-2.7-4zM14.1 5.5c.6-.8 1.1-1.9 1-3-.9 0-2.1.6-2.7 1.4-.6.7-1.1 1.8-1 2.9 1 .1 2.1-.5 2.7-1.3z" />
        </svg>
      ) : (
        <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
          <path d="M4 3.5v17l9-8.5-9-8.5zM4 3.5l12 7M4 20.5l12-7M16 10.5l4 2-4 2" strokeLinejoin="round" />
        </svg>
      )}
      <span className="leading-tight">
        <span className="block text-[10px] text-white/80">Download on the</span>
        <span className="block text-base font-medium">{store}</span>
      </span>
    </span>
  )
}

// A drawing of the PaySplit dashboard on a laptop, as in the Figma hero. Decorative only.
function Laptop() {
  return (
    <div aria-hidden="true" className="relative mx-auto w-full max-w-2xl [perspective:1600px]">
      <div className="origin-bottom [transform:rotateY(-14deg)_rotateX(4deg)]">
        <div className="rounded-t-2xl border-[10px] border-b-0 border-[#1c1c1e] bg-[#1c1c1e] shadow-2xl">
          <div className="overflow-hidden rounded-t-md bg-slate-50 text-[7px] text-slate-900 sm:text-[9px]">
            <div className="flex items-center justify-between bg-white px-3 py-2">
              <span className="flex items-center gap-1 font-semibold"><LogoMark className="size-3 text-brand-500" /> Paysplit</span>
              <span className="flex gap-3"><b className="border-b border-brand-500">Dashboard</b><span>Transactions</span><span>My Wallet</span><span>Split Rules</span></span>
              <span className="rounded border border-slate-200 px-1.5">Paul</span>
            </div>
            <div className="flex items-end justify-between gap-2 bg-gradient-to-br from-[#06121e] to-[#0f2a44] px-3 py-4 text-white">
              <div>
                <p className="text-[11px] sm:text-sm">Good Afternoon, Paul!</p>
                <p className="opacity-70">Saturday, December 25th, 2025</p>
              </div>
              <div className="w-1/3 rounded-md bg-white/10 p-2">
                <p className="opacity-80">Notification</p>
                <p className="mt-1">Split ₦47,500 to Emergency wallet account.</p>
              </div>
              <span className="rounded bg-brand-500 px-2 py-1">+ Create Wallet</span>
            </div>
            <div className="grid grid-cols-4 gap-2 p-3">
              {[
                ['Unallocated Balance', '₦850,000'],
                ['Split Allocation', '₦612,500'],
                ['Total in Vaults', '₦1,610,000'],
                ['Next Split Run', 'Nov 25, 2026'],
              ].map(([k, v]) => (
                <div key={k} className="rounded-md bg-gradient-to-b from-sky-50 to-white p-2 ring-1 ring-slate-200">
                  <p className="text-slate-500">{k}</p>
                  <p className="mt-2 text-[10px] font-semibold sm:text-xs">{v}</p>
                </div>
              ))}
            </div>
            <div className="grid grid-cols-3 gap-2 px-3 pb-4">
              <div className="col-span-2 h-16 rounded-md bg-white ring-1 ring-slate-200 sm:h-24" />
              <div className="grid h-16 place-items-center rounded-md bg-white ring-1 ring-slate-200 sm:h-24">
                <span className="size-10 rounded-full border-4 border-brand-500 border-r-ink-900 sm:size-14" />
              </div>
            </div>
          </div>
        </div>
        <div className="mx-[-6%] h-4 rounded-b-2xl bg-gradient-to-b from-[#3a3a3c] to-[#151516]" />
      </div>
      <div className="absolute -bottom-10 left-[-20%] right-[-20%] h-12 bg-gradient-to-b from-white/10 to-transparent blur-sm" />
    </div>
  )
}
