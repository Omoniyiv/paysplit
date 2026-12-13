import { useQuery } from '@tanstack/react-query'
import { api } from './api'
import { useMe } from './auth'
import { formatDay, formatNaira } from './money'
import type { ActivityList, Insights, SalaryAccountInfo, User } from './types'

// The notifications shown in the dashboard's notification card AND in the bell menu (Figma top bar),
// so both always say the same thing: the user's next step first, then their latest splits.

export type Note = { text: string; to: string }

function nextStep(user: User, hasAccount: boolean, activeRules: number, info?: SalaryAccountInfo): Note {
  if (user.kyc_status !== 'approved')
    return { text: 'Welcome to PaySplit. Your next step is to verify your identity so money can move.', to: '/app/kyc' }
  if (!hasAccount) return { text: 'Open your salary account to get the account number you give your employer.', to: '#salary-account' }
  if (activeRules === 0) return { text: 'Create and activate a split rule so each salary is shared automatically.', to: '/app/rules' }
  if (!info?.next_expected_salary_date) return { text: 'Tell us your payday so we can show when your next split will run.', to: '#next-split' }
  return {
    text: `Your next salary is expected on ${formatDay(info.next_expected_salary_date)}. ${activeRules} active rule${activeRules === 1 ? '' : 's'} will run automatically.`,
    to: '/app/rules',
  }
}

export function useUserNotifications(): Note[] {
  const me = useMe()
  const salary = useQuery({ queryKey: ['salary-account'], queryFn: () => api.get<SalaryAccountInfo>('/salary-account') })
  const insights = useQuery({ queryKey: ['insights'], queryFn: () => api.get<Insights>('/insights?months=9') })
  const recent = useQuery({
    queryKey: ['activity', '', 'hero'],
    queryFn: () => api.get<ActivityList>('/activity?type=all&limit=5'),
  })
  if (!me.data) return []
  const step = nextStep(me.data, Boolean(salary.data?.account), insights.data?.active_rules ?? 0, salary.data)
  return [
    step,
    ...(recent.data?.items ?? [])
      .filter((it) => it.kind === 'wallet' || it.kind === 'transfer')
      .slice(0, 2)
      .map((it) => ({
        text: `Split ${formatNaira(it.amount_kobo)} to ${it.destination}${it.kind === 'wallet' ? ' wallet' : ''}.`,
        to: '/app/transactions',
      })),
  ]
}
