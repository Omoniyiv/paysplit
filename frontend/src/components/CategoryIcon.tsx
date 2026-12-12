import { categoryIcon, categoryStyle } from '../lib/categories'

export function CategoryIcon({ category, size = 'size-10', bg }: { category: string; size?: string; bg?: string }) {
  return (
    <span className={`grid ${size} shrink-0 place-items-center rounded-xl text-white ${bg ?? categoryStyle(category).bg}`} aria-hidden="true">
      <svg viewBox="0 0 24 24" className="size-1/2" fill="none" stroke="currentColor" strokeWidth="1.8">
        <path d={categoryIcon(category)} strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </span>
  )
}
