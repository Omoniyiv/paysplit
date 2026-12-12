

// Every request to the backend goes through here, so errors are handled the same way everywhere.

export class ApiError extends Error {
  status: number
  code: string
  fields: Record<string, string>

  constructor(status: number, code: string, message: string, fields: Record<string, string> = {}) {
    super(message)
    this.status = status
    this.code = code
    this.fields = fields
  }
}

type ErrorBody = { error?: { code?: string; message?: string; fields?: Record<string, string> } }

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response
  // A Blob (a picture) is sent as it is; anything else is sent as JSON.
  const raw = body instanceof Blob
  try {
    res = await fetch(`/api${path}`, {
      method,
      credentials: 'same-origin',
      headers: body === undefined ? undefined : { 'Content-Type': raw ? body.type : 'application/json' },
      body: body === undefined ? undefined : raw ? body : JSON.stringify(body),
    })
  } catch {
    throw new ApiError(0, 'network_error', "We couldn't reach PaySplit. Check your connection and try again.")
  }

  if (res.status === 204) return undefined as T

  const data: unknown = await res.json().catch(() => null)
  if (!res.ok) {
    const e = (data as ErrorBody | null)?.error
    throw new ApiError(
      res.status,
      e?.code ?? 'unknown_error',
      e?.message ?? 'Something went wrong. Please try again.',
      e?.fields ?? {},
    )
  }
  return data as T
}

export const api = {
  get: <T>(path: string) => request<T>('GET', path),
  post: <T>(path: string, body?: unknown) => request<T>('POST', path, body),
  put: <T>(path: string, body?: unknown) => request<T>('PUT', path, body),
  del: <T>(path: string) => request<T>('DELETE', path),
}