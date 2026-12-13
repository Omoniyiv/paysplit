// Remembers, in this browser only, small "already shown" facts for one user:
// that they closed the setup wizard, or saw the Welcome window. Browser storage can be missing or
// blocked, so every use is wrapped: if it fails, the window is simply offered again. Nothing breaks.
type Flag = 'setup-dismissed' | 'welcome-seen'
const key = (flag: Flag, userId: string) => `paysplit.${flag}.${userId}`

function read(flag: Flag, userId: string | undefined) {
  if (!userId) return false
  try {
    return window.localStorage.getItem(key(flag, userId)) === '1'
  } catch {
    return false
  }
}

function write(flag: Flag, userId: string | undefined) {
  if (!userId) return
  try {
    window.localStorage.setItem(key(flag, userId), '1')
  } catch {
    // storage blocked: nothing to do
  }
}

export const setupDismissed = (userId: string | undefined) => read('setup-dismissed', userId)
export const rememberSetupDismissed = (userId: string | undefined) => write('setup-dismissed', userId)
export const welcomeSeen = (userId: string | undefined) => read('welcome-seen', userId)
export const rememberWelcomeSeen = (userId: string | undefined) => write('welcome-seen', userId)
