/**
 * Opens the audio the recorder listens to: the microphone, the sound the computer
 * plays (Teams, Zoom, YouTube…), or both.
 *
 * System audio comes from getDisplayMedia(). In the desktop app (Windows, macOS 14.2+)
 * Electron's main process answers it with 'loopback' (no picker); in Chrome on Windows
 * the user picks a screen and ticks "Share system audio".
 */
import type { AudioSource } from '@transcript/shared'

/** Thrown when the system-audio stream came back without any sound track */
export const SYSTEM_AUDIO_UNAVAILABLE = 'SYSTEM_AUDIO_UNAVAILABLE'

export function canCaptureSystemAudio(): boolean {
  if (window.relayDesktop) return window.relayDesktop.systemAudio
  return /Windows/i.test(navigator.userAgent) && typeof navigator.mediaDevices?.getDisplayMedia === 'function'
}

/** How long to watch a new system-audio track for macOS ending it (permission missing) */
const TRACK_CHECK_MS = 800

/**
 * Without the "System Audio Recording" permission macOS reports no error: the track
 * is just created dead, or ends right away. Resolves true if the track stays alive.
 */
function staysLive(track: MediaStreamTrack): Promise<boolean> {
  if (track.readyState === 'ended') return Promise.resolve(false)
  return new Promise((resolve) => {
    const onEnded = () => { clearTimeout(timer); resolve(false) }
    const timer = setTimeout(() => {
      track.removeEventListener('ended', onEnded)
      resolve(track.readyState === 'live')
    }, TRACK_CHECK_MS)
    track.addEventListener('ended', onEnded, { once: true })
  })
}

export function stopStreams(streams: MediaStream[]): void {
  for (const stream of streams) for (const track of stream.getTracks()) track.stop()
}

/** `onSystemAudioLost` runs if the computer's sound stops being recorded later on */
export async function openAudioStreams(source: AudioSource, onSystemAudioLost: () => void): Promise<MediaStream[]> {
  const streams: MediaStream[] = []
  try {
    if (source !== 'system') {
      streams.push(await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        video: false,
      }))
    }
    if (source !== 'mic') {
      // Video is required by the API; we only want the sound, so drop it right away
      const display = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true })
      for (const track of display.getVideoTracks()) {
        track.stop()
        display.removeTrack(track)
      }
      streams.push(display)
      const track = display.getAudioTracks()[0]
      if (!track || !(await staysLive(track))) throw new Error(SYSTEM_AUDIO_UNAVAILABLE)
      // Not fired when we stop the track ourselves
      track.addEventListener('ended', onSystemAudioLost, { once: true })
    }
    return streams
  } catch (err) {
    stopStreams(streams)
    throw err
  }
}
