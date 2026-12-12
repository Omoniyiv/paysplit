// One button at the bottom of a form (see components/FormActions.tsx).
// - With `next`: it saves the form, then tells the parent which button was pressed ("close", "rule", "next"…).
// - With `onClick`: it doesn't save (Cancel, Go Back, Skip).
// The same form can then sit in its own window or inside the setup wizard with different buttons.
export type FormAction = {
  label: string
  variant?: 'primary' | 'secondary'
  next?: string
  onClick?: () => void
}

// The button that runs when the user presses Enter: the last one that saves.
export function defaultNext(actions: FormAction[]) {
  return [...actions].reverse().find((a) => a.next)?.next ?? 'close'
}
