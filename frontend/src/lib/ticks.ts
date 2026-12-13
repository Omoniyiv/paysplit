import { useState } from 'react'

// Which rows of a table are ticked. Figma's tables have a tick box on each row and one in the
// header that ticks every row on the page. Figma shows no action for ticked rows, so ticking
// only marks them; it changes nothing.
export function useTicks(ids: string[]) {
  const [ticked, setTicked] = useState<Set<string>>(new Set())
  // Only count rows still on screen (after a search or a page change).
  const visible = ids.filter((id) => ticked.has(id))
  const all = ids.length > 0 && visible.length === ids.length
  const some = visible.length > 0 && !all
  return {
    has: (id: string) => ticked.has(id),
    all,
    some,
    toggle: (id: string) =>
      setTicked((prev) => {
        const next = new Set(prev)
        if (next.has(id)) next.delete(id)
        else next.add(id)
        return next
      }),
    toggleAll: () => setTicked(all ? new Set() : new Set(ids)),
  }
}
