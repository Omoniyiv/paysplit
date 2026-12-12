

export type User = {
  id: string
  first_name: string
  last_name: string
  email: string
  country: string | null
  phone: string | null
  kyc_status: string
  role: 'user' | 'admin'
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