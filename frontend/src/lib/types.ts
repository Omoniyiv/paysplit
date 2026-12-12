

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