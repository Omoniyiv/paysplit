

export type User = {
  id: string
  first_name: string
  last_name: string
  email: string
  country: string | null
  phone: string | null
  kyc_status: string
  role: 'user' | 'admin'
  photo_version: number | null // changes when the profile photo changes; null = no photo
}

export type KycStatus = {
  status: 'not_started' | 'in_progress' | 'approved' | 'rejected' | string
  last_attempt: {
    id_type: 'bvn' | 'nin'
    id_number_masked: string
    status: string
    failure_reason: string | null
    created_at: string
  } | null
}

export type KycResult = { status: 'approved' | 'rejected'; reason: string | null; message: string }



export type BankAccount = { bank_name: string; bank_code: string; account_number: string }

export type SalaryAccountInfo = {
  account: {
    account_name: string
    currency: string
    balance_kobo: number
    bank_accounts: BankAccount[] | null
  } | null
  expected_salary_day: number | null
  next_expected_salary_date: string | null
}

export type Wallet = {
  id: string
  name: string
  category: string
  target_kobo: number | null
  description: string | null
  accent_color: string | null
  balance_kobo: number
  created_at: string
}

export type PreviewLine = {
  priority: number
  rule_name: string
  destination_type: 'wallet' | 'beneficiary'
  destination_name: string
  method: string
  requested_kobo: number
  allocated_kobo: number
  available_before_kobo: number
  skip_reason?: string
}

export type SplitPreview = {
  available_kobo: number
  allocated_kobo: number
  remaining_kobo: number
  can_run: boolean
  reason: string
  lines: PreviewLine[]
}

export type ExecutionSummary = {
  id: string
  trigger: string
  status: string
  note: string | null
  salary_payment_id: string | null
  base_kobo: number
  available_kobo: number
  allocated_kobo: number
  remaining_kobo: number
  to_wallets_kobo: number
  to_beneficiaries_kobo: number
  created_at: string
}

export type AllocationView = {
  id: string
  rule_id: string
  rule_name: string
  destination_type: 'wallet' | 'beneficiary'
  destination_id: string
  destination_name: string
  priority: number
  method: 'fixed' | 'percentage'
  rule_value: number // kobo for fixed, basis points for percentage
  requested_kobo: number
  allocated_kobo: number
  available_before_kobo: number
  status: string
  skip_reason: string | null
  transfer_status: string | null
  transfer_reference: string | null
}

export type ExecutionDetail = { execution: ExecutionSummary; allocations: AllocationView[] }
export type SplitList = { items: ExecutionSummary[]; next_before: string | null }



export type Bank = { code: string; name: string }

export type Beneficiary = {
  id: string
  name: string
  category: string
  bank_code: string
  bank_name: string
  account_number: string // masked (******6768) in lists, full when you open one
  account_name: string | null
  narration: string | null
  created_at: string
}


export type Rule = {
  id: string
  name: string
  destination_type: 'wallet' | 'beneficiary'
  destination_id: string
  destination_name: string
  destination_category: string
  method: 'fixed' | 'percentage'
  amount_kobo: number | null
  percentage_bps: number | null
  priority: number
  status: 'draft' | 'active' | 'paused'
  created_at: string
  allocated_this_month_kobo?: number
  condition_type: 'any' | 'min_amount' | 'sender'
  condition_min_kobo: number | null
  condition_sender: string | null
  execution_mode: 'per_inflow' | 'monthly_target'
  monthly_target_kobo: number | null
}


export type AdminTransfer = {
  id: string
  reference: string
  status: string
  amount_kobo: number
  beneficiary_name: string
  user_email: string
  last_error: string | null
  created_at: string
}
export type AdminOverview = {
  total_users: number
  verified_users: number
  unverified_users: number
  total_salary_kobo: number
  paid_users: number
  simulation_enabled: boolean
}

// Overview boxes: the newest five rows matching the search, and how many match in total.
export type AdminRecentUsers = {
  items: {
    id: string
    first_name: string
    last_name: string
    email: string
    kyc_status: string
    role: string
    created_at: string
  }[]
  total: number
}

export type AdminRecentPayments = {
  items: {
    id: string
    user_id: string
    first_name: string
    last_name: string
    email: string
    reference: string
    pay_id: string
    amount_kobo: number
    simulated: boolean
    received_at: string
  }[]
  total: number
}

export type AdminUser = {
  id: string
  first_name: string
  last_name: string
  email: string
  role: string
  country: string | null
  created_at: string
  kyc_status: string
  kyc_id_type: 'bvn' | 'nin' | null
  has_salary_account: boolean
  salary_bank_name: string | null
  salary_account_masked: string | null
  total_paid_kobo: number
  expected_salary_kobo: number | null
  expected_salary_day: number | null
  paid_this_month: boolean
}

export type AdminUserList = { items: AdminUser[]; total: number; page: number; page_size: number }

// Every salary payment on the platform (admin Salary Payments page, PRD FR-31).
export type AdminSalaryPayment = {
  id: string
  user_id: string
  first_name: string
  last_name: string
  email: string
  pay_id: string
  reference: string // the provider's reference
  provider: string
  account_number: string | null
  amount_kobo: number
  settled_kobo: number
  simulated: boolean
  received_at: string
  split_execution_id: string | null
  split_status: string | null // null: the split hasn't run (yet)
}

export type AdminSalaryPaymentList = { items: AdminSalaryPayment[]; total: number; page: number; page_size: number }

export type ActivityItem = {
  kind: 'salary' | 'wallet' | 'withdrawal' | 'transfer'
  id: string
  execution_id: string | null
  title: string
  destination: string
  category: string
  amount_kobo: number
  direction: 'in' | 'internal' | 'return' | 'out'
  status: string
  reference: string
  simulated: boolean
  occurred_at: string
  destination_id: string | null
}

export type ActivityList = { items: ActivityItem[]; total: number; page: number; page_size: number }

export type MonthTotals = {
  month: string // "2026-12"
  salary_in_kobo: number
  to_wallets_kobo: number
  to_beneficiaries_kobo: number
}

export type Insights = { months: MonthTotals[]; active_rules: number }

export type ActivityDetail = {
  item: ActivityItem
  details: {
    bank_name?: string
    account_number_masked?: string
    account_name?: string | null
    narration?: string | null
    provider_reference?: string | null
    failure_reason?: string | null
    fee_kobo?: number
    completed_at?: string | null
    rule_name?: string
  }
}

export type LinkedRule = {
  id: string
  name: string
  method: 'fixed' | 'percentage'
  amount_kobo: number | null
  percentage_bps: number | null
  priority: number
  status: 'draft' | 'active' | 'paused'
  updated_at: string
}

export type WalletSummary = {
  wallet: Wallet
  total_allocated_kobo: number
  total_moved_out_kobo: number
  rule: LinkedRule | null
}

export type BeneficiarySummary = { beneficiary: Beneficiary; total_sent_kobo: number; rule: LinkedRule | null }

// Profile & Setting (GET /api/me/settings)
export type NotificationPrefs = {
  salary_received: boolean
  split_summary: boolean
  transfer_receipt: boolean
  transfer_failed: boolean
}

export type Settings = {
  account_id: string
  first_name: string
  last_name: string
  email: string
  phone: string | null
  kyc_status: string
  names_locked: boolean
  member_since: string
  employer: string | null
  expected_salary_kobo: number | null
  expected_salary_day: number | null
  password_updated_at: string
  notifications: NotificationPrefs
}

// Analytics was removed (greyed out in Figma). These two types stay only until
// pages/AnalyticsPage.tsx is deleted with git rm; then they can go too.
export type AnalyticsPeriod = 'this_month' | 'last_month' | 'last_3_months' | 'this_year'
export type Analytics = {
  period: AnalyticsPeriod
  from: string
  to: string
  inflow_kobo: number
  inflow_payments: number
  inflow_payments_split: number
  to_wallets_kobo: number
  to_beneficiaries_kobo: number
  held_kobo: number
  settled: number
  held: number
  failed: number
  condition_skips: number
  monthly_rules: number
  monthly_rules_met: number
}

// GET /api/admin/users/{id}
export type AdminUserDetail = {
  id: string
  first_name: string
  last_name: string
  email: string
  country: string | null
  phone_masked: string | null
  kyc_status: string
  joined_at: string
  photo_version: number | null
  employer: string | null
  expected_salary_kobo: number | null
  expected_salary_day: number | null
  wallets: number
  wallet_balance_kobo: number
  beneficiaries: number
  beneficiary_categories: number
  active_rules: number
  account_name: string | null
  bank_accounts: { bank_name: string; account_number: string }[]
  kyc: {
    provider: string
    id_type: string
    id_number_masked: string
    status: 'approved' | 'rejected' | 'provider_error'
    liveness_passed: boolean | null
    selfie_matched: boolean | null
    created_at: string
  }[]
}
