import { useQuery } from '@tanstack/react-query'
import { api, ApiError } from './api'
import type { User } from './types'

// useMe answers "who is signed in?" It returns null when nobody is.
export function useMe() {
  return useQuery({
    queryKey: ['me'],
    queryFn: async () => {
      try {
        return await api.get<User>('/me')
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) return null
        throw e
      }
    },
    staleTime: 60_000,
  })
}