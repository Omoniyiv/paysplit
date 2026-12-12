// Remembers, in this browser only, that a user closed or finished the setup wizard,
// so it doesn't open by itself again. Browser storage can be missing or blocked,
// so every use is wrapped: if it fails, the wizard just offers itself again — nothing breaks.
const key = (userId: string) => `paysplit.setup-dismissed.${userId}`

export function setupDismissed(userId: string | undefined) {
  if (!userId) return false
  try {
    return window.localStorage.getItem(key(userId)) === '1'
  } catch {
    return false
  }
}

export function rememberSetupDismissed(userId: string | undefined) {
  if (!userId) return
  try {
    window.localStorage.setItem(key(userId), '1')
  } catch {
    // storage blocked: nothing to do
  }
}
