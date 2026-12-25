/**
 * Opens the audio the recorder listens to: the microphone, the sound the computer
 * plays (Teams, Zoom, YouTube…), or both.
 *
 * System audio comes from getDisplayMedia(). In the Windows desktop app, Electron's
 * main process answers it with 'loopback' (no picker); in Chrome on Windows the user
 * picks a screen and ticks "Share system audio". Not offered on macOS yet.
 */
import type { AudioSource } from '@transcript/shared'

/** Thrown when the system-audio stream came back without any sound track */
export const SYSTEM_AUDIO_UNAVAILABLE = 'SYSTEM_AUDIO_UNAVAILABLE'

export function canCaptureSystemAudio(): boolean {
  return /Windows/i.test(navigator.userAgent) && typeof navigator.mediaDevices?.getDisplayMedia === 'function'
}

export function stopStreams(streams: MediaStream[]): void {
  for (const stream of streams) for (const track of stream.getTracks()) track.stop()
}

export async function openAudioStreams(source: AudioSource): Promise<MediaStream[]> {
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
      if (display.getAudioTracks().length === 0) throw new Error(SYSTEM_AUDIO_UNAVAILABLE)
      streams.push(display)
    }
    return streams
  } catch (err) {
    stopStreams(streams)
    throw err
  }
}
