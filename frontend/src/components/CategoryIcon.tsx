import { categoryIcon, categoryStyle } from '../lib/categories'

export function CategoryIcon({ category, size = 'size-10' }: { category: string; size?: string }) {
  const style = categoryStyle(category)
  return (
    <span className={`grid ${size} shrink-0 place-items-center rounded-xl text-white ${style.bg}`} aria-hidden="true">
      <svg viewBox="0 0 24 24" className="size-1/2" fill="none" stroke="currentColor" strokeWidth="1.8">
        <path d={categoryIcon(category)} strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </span>
  )
}
