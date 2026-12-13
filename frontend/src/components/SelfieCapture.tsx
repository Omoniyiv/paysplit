

import { useEffect, useRef, useState, type ChangeEvent } from 'react'
import { Button } from './ui'

// Shrink any photo to at most 800px and turn it into JPEG text, so it travels quickly.
function fileToJpeg(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      const scale = Math.min(1, 800 / Math.max(img.width, img.height))
      const canvas = document.createElement('canvas')
      canvas.width = Math.round(img.width * scale)
      canvas.height = Math.round(img.height * scale)
      canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height)
      URL.revokeObjectURL(url)
      resolve(canvas.toDataURL('image/jpeg', 0.85))
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('That file could not be read as an image.'))
    }
    img.src = url
  })
}

type CameraState = 'starting' | 'live' | 'denied' | 'unavailable'

export function SelfieCapture({ onCapture }: { onCapture: (dataUrl: string) => void }) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  // Decide "no camera support" up front, instead of setting state inside the effect.
  const [state, setState] = useState<CameraState>(() =>
    typeof navigator.mediaDevices?.getUserMedia === 'function' ? 'starting' : 'unavailable',
  )
  const [fileError, setFileError] = useState('')

  useEffect(() => {
    let cancelled = false
    if (typeof navigator.mediaDevices?.getUserMedia !== 'function') return
    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } }, audio: false })
      .then((stream) => {
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop())
          return
        }
        streamRef.current = stream
        if (videoRef.current) videoRef.current.srcObject = stream
        setState('live')
      })
      .catch((err: DOMException) => setState(err.name === 'NotAllowedError' ? 'denied' : 'unavailable'))

    // Cleanup: always switch the camera off when this component goes away.
    return () => {
      cancelled = true
      streamRef.current?.getTracks().forEach((t) => t.stop())
    }
  }, [])

  function capture() {
    const video = videoRef.current
    if (!video || !video.videoWidth) return
    const scale = Math.min(1, 640 / video.videoWidth)
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(video.videoWidth * scale)
    canvas.height = Math.round(video.videoHeight * scale)
    canvas.getContext('2d')!.drawImage(video, 0, 0, canvas.width, canvas.height)
    onCapture(canvas.toDataURL('image/jpeg', 0.85))
  }

  async function onFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    try {
      setFileError('')
      onCapture(await fileToJpeg(file))
    } catch (err) {
      setFileError((err as Error).message)
    }
  }

  return (
    <div className="space-y-4">
      <div className="relative aspect-[4/3] overflow-hidden rounded-2xl bg-slate-900">
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          aria-label="Live camera preview"
          className={`h-full w-full -scale-x-100 object-cover ${state === 'live' ? '' : 'invisible'}`}
        />
        {state === 'live' && (
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 grid place-items-center">
            <div className="aspect-square h-3/4 rounded-full border-4 border-green-600 shadow-[0_0_0_9999px_rgba(255,255,255,0.55)]" />
          </div>
        )}
        {state !== 'live' && (
          <div className="absolute inset-0 grid place-items-center p-6 text-center text-sm text-slate-200" role="status">
            {state === 'starting' && 'Starting your camera… Allow camera access if your browser asks.'}
            {state === 'denied' && 'Camera access was blocked. Allow it in your browser settings, or upload a photo below.'}
            {state === 'unavailable' && "We couldn't find a camera. Upload a clear photo of your face below."}
          </div>
        )}
      </div>

      <p className="text-center text-sm font-medium text-slate-900">Position your face inside the oval</p>
      {state === 'live' && (
        <Button type="button" className="w-full" onClick={capture}>
          Take shot
        </Button>
      )}

      {/* Not in Figma: only offered when the camera can't be used, so nobody gets stuck. */}
      {(state === 'denied' || state === 'unavailable') && (
        <label className="block cursor-pointer text-center text-sm font-medium text-brand-600 underline">
          Upload a photo instead
          <input type="file" accept="image/*" capture="user" className="sr-only" onChange={onFile} />
        </label>
      )}
      {fileError && <p className="text-center text-sm text-red-600">{fileError}</p>}
    </div>
  )
}