export function cleanupInterviewMedia({
  streams = [],
  recorder,
  recognition,
  timers = [],
  videoElement,
  socket,
  speechSynthesis,
  clearIntervalFn = clearInterval,
  onError = (error) => console.warn('Interview media cleanup failed.', error),
} = {}) {
  if (recorder && recorder.state !== 'inactive') {
    try {
      recorder.stop()
    } catch (error) {
      onError(error)
    }
  }

  const tracks = new Set()
  for (const stream of [...streams, recorder?.stream]) {
    for (const track of stream?.getTracks?.() || []) tracks.add(track)
  }
  for (const track of tracks) {
    try {
      track.stop()
    } catch (error) {
      onError(error)
    }
  }

  for (const timer of timers) {
    if (timer != null) clearIntervalFn(timer)
  }

  if (recognition) {
    try {
      recognition.stop()
    } catch (error) {
      onError(error)
    }
  }

  if (videoElement) {
    videoElement.srcObject = null
    videoElement.pause?.()
  }
  socket?.disconnect?.()
  speechSynthesis?.cancel?.()
}
