import { photoUrl } from '../lib/photo'

// The user's photo, or their first initial when there is no photo.
export function Avatar({
  firstName,
  photoVersion,
  size = 'size-7',
  text = 'text-sm',
  src,
}: {
  firstName: string
  photoVersion: number | null | undefined
  size?: string
  text?: string
  src?: string // another address for the photo (an admin viewing a user); the version is still added
}) {
  const url = photoVersion && src ? `${src}?v=${photoVersion}` : photoUrl(photoVersion)
  if (url) {
    return <img src={url} alt="" className={`${size} shrink-0 rounded-full object-cover`} />
  }
  return (
    <span aria-hidden="true" className={`grid ${size} ${text} shrink-0 place-items-center rounded-full bg-brand-100 font-semibold text-brand-700`}>
      {firstName.charAt(0).toUpperCase()}
    </span>
  )
}
