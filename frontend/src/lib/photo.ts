// Profile photos are shrunk in the browser before upload: a 256×256 JPEG is about 20 KB,
// small enough to keep in the database and quick to load on a slow connection.
const SIZE = 256

export async function shrinkPhoto(file: File): Promise<Blob> {
  if (!file.type.startsWith('image/')) throw new Error('Choose a picture file (JPG or PNG).')
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file)
  } catch {
    throw new Error("We couldn't read that picture. Try a JPG or PNG.")
  }
  // Cut the biggest centred square, then scale it to 256×256.
  const side = Math.min(bitmap.width, bitmap.height)
  const canvas = document.createElement('canvas')
  canvas.width = SIZE
  canvas.height = SIZE
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Your browser cannot resize pictures.')
  ctx.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, SIZE, SIZE)
  bitmap.close()
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not prepare the picture.'))), 'image/jpeg', 0.85),
  )
}

export function photoUrl(version: number | null | undefined) {
  return version ? `/api/me/photo?v=${version}` : null
}
