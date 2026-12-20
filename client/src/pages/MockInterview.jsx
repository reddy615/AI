import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { io } from 'socket.io-client'
import api from '../api/api'
import Skeleton from '../components/Skeleton'
import LoadingOverlay from '../components/LoadingOverlay'
import { useToast } from '../components/ToastProvider'
import InterviewSidebar from '../components/InterviewSidebar'
import WebcamMonitor from '../components/WebcamMonitor'
import FeedbackPanel from '../components/FeedbackPanel'
import {
  analyzeFaceFrame,
  ensureFaceApiModels,
  getFaceApiModelState,
  isFaceApiReady,
} from '../services/faceApiService'
import { getApiBaseUrl } from '../utils/runtimeConfig'
import { cleanupInterviewMedia } from '../utils/interviewMediaCleanup.mjs'

const interviewTypes = [
  { value: 'hr', label: 'HR' },
  { value: 'technical', label: 'Technical' },
  { value: 'behavioral', label: 'Behavioral' },
]

const faceModelBaseUrl = '/models/face-api'

function clamp(value, min = 0, max = 100) {
  return Math.max(min, Math.min(max, value))
}

function getWebSpeechRecognition() {
  return window.SpeechRecognition || window.webkitSpeechRecognition || null
}

function createAnswerId() {
  if (window.crypto?.randomUUID) return window.crypto.randomUUID()
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (character) => {
    const random = Math.floor(Math.random() * 16)
    return (character === 'x' ? random : (random & 0x3) | 0x8).toString(16)
  })
}

export default function MockInterview() {
  const [form, setForm] = useState({ interviewType: 'technical', role: 'Software Engineer', experienceLevel: 'mid', weakAreas: '' })
  const [session, setSession] = useState(null)
  const [currentQuestion, setCurrentQuestion] = useState(null)
  const [loadingSession, setLoadingSession] = useState(false)
  const [loadingModels, setLoadingModels] = useState(false)
  const [modelStatus, setModelStatus] = useState('models not loaded')
  const [modelState, setModelState] = useState(getFaceApiModelState())
  const [cameraMetrics, setCameraMetrics] = useState({ faceDetected: false, eyeContactScore: 0, confidenceScore: 0, attentionScore: 0, emotion: 'neutral' })
  const [cameraFeedback, setCameraFeedback] = useState([])
  const [scores, setScores] = useState({ communicationScore: 0, confidenceScore: 0, technicalAccuracyScore: 0, behavioralScore: 0, eyeContactScore: 0, overallScore: 0 })
  const [metrics, setMetrics] = useState({ averageSpeechRate: 0, averageEyeContact: 0, averageConfidence: 0, averageAttention: 0 })
  const [transcript, setTranscript] = useState('')
  const [liveTranscript, setLiveTranscript] = useState('')
  const [draftTranscript, setDraftTranscript] = useState('')
  const [followUps, setFollowUps] = useState([])
  const [realTimeStatus, setRealTimeStatus] = useState('')
  const [feedBackItems, setFeedBackItems] = useState([])
  const [audioStatus, setAudioStatus] = useState('Idle')
  const [isRecording, setIsRecording] = useState(false)
  const [isSubmittingAnswer, setIsSubmittingAnswer] = useState(false)
  const [sessionEnded, setSessionEnded] = useState(false)
  const [sessionEnding, setSessionEnding] = useState(false)
  const [mediaStopped, setMediaStopped] = useState(false)
  const [endedSession, setEndedSession] = useState(null)
  const [elapsedSeconds, setElapsedSeconds] = useState(0)
  const [assistantNote, setAssistantNote] = useState('Start an interview to hear the AI interviewer ask your first question.')
  const toast = useToast()

  const videoRef = useRef(null)
  const cameraStreamRef = useRef(null)
  const audioStreamRef = useRef(null)
  const mediaRecorderRef = useRef(null)
  const recordedChunksRef = useRef([])
  const socketRef = useRef(null)
  const speechRecognitionRef = useRef(null)
  const elapsedIntervalRef = useRef(null)
  const cameraLoopRef = useRef(null)
  const recordingStateRef = useRef(null)
  const answerSubmissionRef = useRef(false)
  const endingRef = useRef(false)
  const microphoneCleanupRef = useRef(null)
  const componentActiveRef = useRef(true)
  const sessionEndedRef = useRef(false)
  const modelsReadyRef = useRef(false)
  const interviewStartedAtRef = useRef(null)

  const cleanupMedia = useCallback(() => {
    if (recordingStateRef.current) recordingStateRef.current.discardUpload = true
    microphoneCleanupRef.current?.()
    cleanupInterviewMedia({
      streams: [cameraStreamRef.current, audioStreamRef.current],
      recorder: mediaRecorderRef.current,
      recognition: speechRecognitionRef.current,
      timers: [elapsedIntervalRef.current, cameraLoopRef.current],
      videoElement: videoRef.current,
      socket: socketRef.current,
      speechSynthesis: window.speechSynthesis,
    })
    cameraStreamRef.current = null
    audioStreamRef.current = null
    mediaRecorderRef.current = null
    speechRecognitionRef.current = null
    elapsedIntervalRef.current = null
    cameraLoopRef.current = null
    socketRef.current = null
  }, [])

  const registerMicrophoneCleanup = useCallback((cleanup) => {
    microphoneCleanupRef.current = cleanup
  }, [])

  const speakQuestion = useCallback((questionText) => {
    if (!questionText || !window.speechSynthesis) return
    const utterance = new SpeechSynthesisUtterance(questionText)
    utterance.rate = 0.95
    utterance.pitch = 1.0
    window.speechSynthesis.cancel()
    window.speechSynthesis.speak(utterance)
  }, [])

  const stopSpeechRecognition = useCallback(() => {
    if (speechRecognitionRef.current) {
      try {
        speechRecognitionRef.current.stop()
      } catch (error) {
        console.warn(error)
      }
      speechRecognitionRef.current = null
    }
  }, [])

  const stopRecording = useCallback(() => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        answerSubmissionRef.current = true
        mediaRecorderRef.current.stop()
        setAudioStatus('Processing answer...')
      } catch (error) {
        answerSubmissionRef.current = false
        console.error('[mock-interview:recording] unable to stop recorder', error)
        setAudioStatus('Unable to stop recording')
      }
    }
    setIsRecording(false)
    stopSpeechRecognition()
  }, [stopSpeechRecognition])

  const resetTranscriptState = useCallback(() => {
    setTranscript('')
    setLiveTranscript('')
    setDraftTranscript('')
    setFollowUps([])
    setRealTimeStatus('')
    setFeedBackItems([])
    setCameraFeedback([])
    setAudioStatus('Idle')
    setIsRecording(false)
    setIsSubmittingAnswer(false)
    setSessionEnded(false)
    setSessionEnding(false)
    setMediaStopped(false)
    sessionEndedRef.current = false
    endingRef.current = false
    setEndedSession(null)
    setAssistantNote('Start an interview to hear the AI interviewer ask your first question.')
  }, [])

  const attachSocket = useCallback((nextSession) => {
    if (socketRef.current) {
      socketRef.current.disconnect()
      socketRef.current = null
    }

    const socket = io(getApiBaseUrl(), {
      transports: ['websocket'],
      auth: { token: localStorage.getItem('token') },
    })

    socket.on('connect', () => {
      if (nextSession?._id) {
        socket.emit('interview:join', { sessionId: nextSession._id })
      }
    })

    socket.on('interview:session', ({ session: liveSession, currentQuestion: nextQuestion, scores: nextScores, metrics: nextMetrics }) => {
      if (!componentActiveRef.current || sessionEndedRef.current) return
      setSession(liveSession)
      setCurrentQuestion(nextQuestion)
      setScores(nextScores || liveSession?.scores || {})
      setMetrics(nextMetrics || liveSession?.metrics || {})
      setAssistantNote(nextQuestion?.question || 'AI interviewer is preparing the next question.')
    })

    socket.on('interview:camera-feedback', ({ metrics: nextMetrics, scores: nextScores, summary }) => {
      if (!componentActiveRef.current || sessionEndedRef.current) return
      if (nextMetrics) {
        setCameraMetrics(nextMetrics)
        setCameraFeedback(nextMetrics.feedback || [])
      }
      if (nextScores) setScores(nextScores)
      if (summary) setMetrics(summary)
      if (Array.isArray(nextMetrics?.feedback)) {
        setFeedBackItems((current) => [...current, ...nextMetrics.feedback].slice(-8))
      }
    })

    socket.on('interview:ended', ({ session: completedSession }) => {
      sessionEndedRef.current = true
      cleanupMedia()
      setSessionEnded(true)
      setEndedSession(completedSession)
      setSession(completedSession)
      setScores(completedSession?.scores || {})
      setMetrics(completedSession?.metrics || {})
      setAssistantNote('Interview finished. Review the score summary and feedback below.')
    })

    socket.on('interview:error', ({ message }) => {
      if (!componentActiveRef.current || sessionEndedRef.current) return
      setAssistantNote(message || 'Socket error')
    })

    socketRef.current = socket
  }, [cleanupMedia])

  const loadFaceModels = useCallback(async () => {
    setLoadingModels(true)
    try {
      const nextState = await ensureFaceApiModels()
      setModelState(nextState)
      modelsReadyRef.current = Boolean(nextState.loaded)
      setModelStatus(nextState.message || (nextState.loaded ? 'vision models ready' : 'heuristic vision mode'))
    } catch (error) {
      console.warn('Face models not available, falling back to heuristic camera metrics.', error)
      toast.error('Face analysis is unavailable. Continuing in fallback mode.')
      modelsReadyRef.current = false
      setModelState(getFaceApiModelState())
      setModelStatus('heuristic vision mode')
    } finally {
      setLoadingModels(false)
    }
  }, [toast])

  const initCamera = useCallback(async () => {
    console.log('[mock-interview:camera] requesting getUserMedia', {
      secureContext: window.isSecureContext,
      hasMediaDevices: Boolean(navigator.mediaDevices),
      cameraPermission: navigator.permissions ? 'queryable' : 'not-supported',
    })

    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('navigator.mediaDevices.getUserMedia is not available')
    }

    const videoStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false })
    if (!componentActiveRef.current || sessionEndedRef.current) {
      videoStream.getTracks().forEach((track) => track.stop())
      throw new Error('Interview ended before camera access completed')
    }
    cameraStreamRef.current = videoStream
    if (videoRef.current) {
      videoRef.current.srcObject = videoStream
      try {
        await videoRef.current.play()
      } catch (error) {
        videoStream.getTracks().forEach((track) => track.stop())
        cameraStreamRef.current = null
        videoRef.current.srcObject = null
        throw error
      }
    }

    try {
      const audioStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false })
      if (!componentActiveRef.current || sessionEndedRef.current) {
        audioStream.getTracks().forEach((track) => track.stop())
      } else {
        audioStreamRef.current = audioStream
      }
    } catch (audioError) {
      audioStreamRef.current = null
      console.warn('[mock-interview:camera] microphone unavailable', audioError)
    }

    console.log('[mock-interview:camera] camera stream started', {
      videoTracks: videoStream.getVideoTracks().map((track) => track.label),
      audioTracks: audioStreamRef.current?.getAudioTracks().map((track) => track.label) || [],
    })

    return { videoStream, audioStream: audioStreamRef.current }
  }, [])

  const analyzeFrame = useCallback(async () => {
    if (!videoRef.current) return
    const nextMetrics = await analyzeFaceFrame(videoRef.current, { averageSpeechRate: metrics.averageSpeechRate })
    if (!componentActiveRef.current || sessionEndedRef.current) return
    modelsReadyRef.current = Boolean(isFaceApiReady())
    setModelState(nextMetrics.modelState || getFaceApiModelState())
    setModelStatus(nextMetrics.modelState?.message || (nextMetrics.modelState?.loaded ? 'vision models ready' : 'heuristic vision mode'))
    setCameraMetrics(nextMetrics)
    setCameraFeedback(nextMetrics.feedback || [])
    socketRef.current?.emit('interview:camera-metrics', { sessionId: session?._id, metrics: nextMetrics })
    return nextMetrics
  }, [metrics.averageSpeechRate, session?._id])

  const startCameraLoop = useCallback(() => {
    if (cameraLoopRef.current) clearInterval(cameraLoopRef.current)
    cameraLoopRef.current = setInterval(() => {
      analyzeFrame().catch((error) => console.error(error))
    }, 2500)
  }, [analyzeFrame])

  const startSpeechRecognition = useCallback(() => {
    const Recognition = getWebSpeechRecognition()
    if (!Recognition) return null
    const recognition = new Recognition()
    recognition.continuous = true
    recognition.interimResults = true
    recognition.lang = 'en-US'
    recognition.onresult = (event) => {
      if (!componentActiveRef.current || sessionEndedRef.current) return
      const transcriptText = Array.from(event.results)
        .map((result) => result[0]?.transcript || '')
        .join(' ')
      setLiveTranscript(transcriptText)
    }
    recognition.onerror = (event) => {
      if (componentActiveRef.current && !sessionEndedRef.current) console.error('Speech recognition error', event)
    }
    recognition.start()
    speechRecognitionRef.current = recognition
    return recognition
  }, [])

  const applyAnswerResult = useCallback((payload, audio = false) => {
    if (!componentActiveRef.current || sessionEndedRef.current) return
    const updatedSession = payload.session
    if (updatedSession) {
      setSession(updatedSession)
      setScores(updatedSession.scores || {})
      setMetrics(updatedSession.metrics || {})
    }
    const nextQuestion = payload.currentQuestion
      || updatedSession?.questions?.[updatedSession.currentQuestionIndex]
      || null
    setCurrentQuestion(nextQuestion)
    if (payload.transcript != null) setTranscript(payload.transcript)
    setLiveTranscript('')
    setDraftTranscript('')
    if (payload.evaluation) {
      setRealTimeStatus(payload.evaluation.summary || 'Answer evaluated.')
      setFollowUps(payload.followUps || [])
      setFeedBackItems((current) => [...current, ...(payload.evaluation.feedback || [])].slice(-8))
      setAssistantNote('Your answer was evaluated. Continue with the next question or review the follow-up prompts.')
    }
    if (audio) {
      setAudioStatus(`Transcript ready (${payload.speechMetrics?.wordsPerMinute || 0} wpm)`)
    }
  }, [])

  const startRecording = useCallback(async () => {
    if (!session?._id || !componentActiveRef.current || sessionEndedRef.current || mediaStopped) return
    if (answerSubmissionRef.current) return

    try {
      if (!audioStreamRef.current) {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('Microphone access is not available in this browser')
        const audioStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false })
        if (!componentActiveRef.current || sessionEndedRef.current) {
          audioStream.getTracks().forEach((track) => track.stop())
          return
        }
        audioStreamRef.current = audioStream
      }

      const audioTrack = audioStreamRef.current?.getAudioTracks?.()[0]
      if (!audioTrack) {
        setAudioStatus('Microphone unavailable')
        return
      }

      recordedChunksRef.current = []
      const recordingStream = new MediaStream([audioTrack])
      const recorder = new MediaRecorder(recordingStream, { mimeType: 'audio/webm' })
      const recordingState = {
        answerId: createAnswerId(),
        discardUpload: false,
        startedAt: Date.now(),
        sessionId: session._id,
        questionId: currentQuestion?.id,
      }
      recordingStateRef.current = recordingState
      recorder.ondataavailable = (event) => {
        if (event.data?.size) recordedChunksRef.current.push(event.data)
      }
      recorder.onstop = async () => {
        if (recordingState.discardUpload) return
        if (recordingStateRef.current === recordingState) recordingStateRef.current = null
        if (mediaRecorderRef.current === recorder) mediaRecorderRef.current = null
        answerSubmissionRef.current = true
        setIsSubmittingAnswer(true)
        const blob = new Blob(recordedChunksRef.current, { type: 'audio/webm' })
        const formData = new FormData()
        formData.append('audio', blob, 'answer.webm')
        formData.append('answerId', recordingState.answerId)
        formData.append('questionId', recordingState.questionId || '')
        formData.append('durationMs', String(Math.max(1000, Date.now() - recordingState.startedAt)))
        formData.append('transcript', liveTranscript || transcript)

        setAudioStatus('Transcribing answer...')
        try {
          const response = await api.post(`/api/mock-interviews/${recordingState.sessionId}/transcribe`, formData, {
            headers: { 'Content-Type': 'multipart/form-data' },
          })
          const payload = response.data.data || response.data
          applyAnswerResult(payload, true)
        } catch (error) {
          console.error(error)
          if (componentActiveRef.current) setAudioStatus('Failed to transcribe answer')
        } finally {
          answerSubmissionRef.current = false
          if (componentActiveRef.current) setIsSubmittingAnswer(false)
        }
      }

      recorder.start()
      mediaRecorderRef.current = recorder
      setIsRecording(true)
      setAudioStatus('Recording answer...')
      try {
        startSpeechRecognition()
      } catch (error) {
        console.warn('[mock-interview:recording] speech recognition unavailable', error)
      }
    } catch (error) {
      console.error('[mock-interview:recording] unable to start', error)
      if (componentActiveRef.current) {
        setAudioStatus('Microphone unavailable')
        toast.error(error.message || 'Unable to start microphone recording.')
      }
      stopSpeechRecognition()
    }
  }, [applyAnswerResult, currentQuestion?.id, liveTranscript, mediaStopped, session, startSpeechRecognition, stopSpeechRecognition, toast, transcript])

  const submitTranscript = useCallback(async (text) => {
    if (!session?._id || !componentActiveRef.current || sessionEndedRef.current || isRecording || answerSubmissionRef.current) return
    const answerText = String(text || '').trim()
    if (!answerText) {
      setAssistantNote('Please record or type an answer before sending it.')
      return
    }

    answerSubmissionRef.current = true
    setIsSubmittingAnswer(true)
    try {
      setAssistantNote('AI interviewer is analyzing your response and preparing the next question.')
      const response = await api.post(`/api/mock-interviews/${session._id}/transcript`, {
        answerId: createAnswerId(),
        transcript: answerText,
        questionId: currentQuestion?.id,
      })
      applyAnswerResult(response.data.data || response.data)
    } catch (error) {
      console.error(error)
      toast.error(error.response?.data?.message || 'Unable to submit your answer.')
    } finally {
      answerSubmissionRef.current = false
      if (componentActiveRef.current) setIsSubmittingAnswer(false)
    }
  }, [applyAnswerResult, currentQuestion?.id, isRecording, session, toast])

  const sendTranscript = useCallback(() => {
    return submitTranscript(draftTranscript || liveTranscript || transcript)
  }, [draftTranscript, liveTranscript, submitTranscript, transcript])

  const nextQuestion = useCallback(() => {
    return submitTranscript(draftTranscript || liveTranscript || transcript || 'No response submitted.')
  }, [draftTranscript, liveTranscript, submitTranscript, transcript])

  const endInterview = useCallback(async () => {
    if (!session?._id || endingRef.current) return
    endingRef.current = true
    sessionEndedRef.current = true
    setSessionEnding(true)
    setMediaStopped(true)
    setIsRecording(false)
    setAudioStatus('Media stopped. Saving interview...')
    cleanupMedia()
    try {
      const response = await api.post(`/api/mock-interviews/${session._id}/end`)
      const payload = response.data.data || response.data
      if (!componentActiveRef.current) return
      setEndedSession(payload.session)
      setSession(payload.session)
      setSessionEnded(true)
    } catch (error) {
      console.error(error)
      if (componentActiveRef.current) {
        toast.error(error.response?.data?.message || 'Interview media is stopped, but completion was not confirmed. Select End Interview to retry.')
        setAssistantNote('Media is stopped. Retry End Interview to confirm the saved report.')
      }
    } finally {
      endingRef.current = false
      if (componentActiveRef.current) setSessionEnding(false)
    }
  }, [cleanupMedia, session, toast])

  const startInterview = async (event) => {
    event.preventDefault()
    setLoadingSession(true)
    componentActiveRef.current = true
    sessionEndedRef.current = false
    resetTranscriptState()
    setElapsedSeconds(0)
    console.log('[mock-interview:start] submit clicked', {
      interviewType: form.interviewType,
      role: form.role,
      experienceLevel: form.experienceLevel,
      weakAreas: form.weakAreas,
    })

    try {
      const weakAreas = form.weakAreas.split(',').map((item) => item.trim()).filter(Boolean)
      const response = await api.post('/api/mock-interviews/start', {
        interviewType: form.interviewType,
        role: form.role,
        experienceLevel: form.experienceLevel,
        weakAreas,
      })
      if (!componentActiveRef.current) return

      console.log('[mock-interview:start] API response', {
        status: response.status,
        data: response.data,
      })

      const payload = response.data.data || response.data
      const nextSession = payload.session
      console.log('[mock-interview:start] parsed session', {
        sessionId: nextSession?._id,
        status: nextSession?.status,
        questionCount: nextSession?.questions?.length || 0,
      })

      setSession(nextSession)
      setCurrentQuestion(nextSession?.questions?.[0] || null)
      setScores(nextSession?.scores || scores)
      setMetrics(nextSession?.metrics || metrics)
      setTranscript('')
      setLiveTranscript('')
      setDraftTranscript('')
      setFollowUps([])
      setFeedBackItems([])
      setAssistantNote(nextSession?.questions?.[0]?.question || 'AI interviewer is preparing the first question.')
      attachSocket(nextSession)
      await loadFaceModels()
      if (!componentActiveRef.current || sessionEndedRef.current) return
      try {
        const media = await initCamera()
        if (!componentActiveRef.current || sessionEndedRef.current) return
        setModelStatus('camera ready')
        setAudioStatus(media.audioStream ? 'Camera and microphone ready' : 'Camera ready; microphone unavailable')
        startCameraLoop()
      } catch (cameraError) {
        if (!componentActiveRef.current || sessionEndedRef.current) return
        console.warn('Camera/microphone unavailable, continuing in text mode.', cameraError)
        toast.error('Camera or microphone unavailable. You can continue in text mode.')
        setModelStatus('camera unavailable - text mode')
        setAudioStatus('Text mode available')
      }
      interviewStartedAtRef.current = Date.now()
      if (elapsedIntervalRef.current) clearInterval(elapsedIntervalRef.current)
      elapsedIntervalRef.current = setInterval(() => setElapsedSeconds(Math.floor((Date.now() - interviewStartedAtRef.current) / 1000)), 1000)
    } catch (error) {
      if (!componentActiveRef.current) return
      console.error('[mock-interview:start] failed', error)
      toast.error('Unable to start the mock interview. Please try again.')
      setAssistantNote('Failed to start the interview session.')
    } finally {
      if (componentActiveRef.current) setLoadingSession(false)
    }
  }

  useEffect(() => {
    const idleCallback = window.requestIdleCallback
      ? window.requestIdleCallback(() => {
        loadFaceModels().catch(() => {})
      })
      : window.setTimeout(() => {
        loadFaceModels().catch(() => {})
      }, 800)

    return () => {
      if (window.cancelIdleCallback && typeof idleCallback === 'number') {
        window.cancelIdleCallback(idleCallback)
      } else {
        clearTimeout(idleCallback)
      }
    }
  }, [loadFaceModels])

  useEffect(() => {
    if (currentQuestion?.question) {
      speakQuestion(currentQuestion.question)
    }
  }, [currentQuestion?.question, speakQuestion])

  useEffect(() => {
    console.log('[mock-interview:state] session changed', {
      hasSession: Boolean(session),
      sessionId: session?._id,
      status: session?.status,
      questionCount: session?.questions?.length || 0,
      currentQuestion: currentQuestion?.question || null,
      loadingSession,
      loadingModels,
      modelStatus,
      cameraStatus: modelStatus,
      isRecording,
    })
  }, [currentQuestion?.question, isRecording, loadingModels, loadingSession, modelStatus, session])

  useEffect(() => {
    componentActiveRef.current = true
    const handlePageHide = () => {
      componentActiveRef.current = false
      cleanupMedia()
    }
    const handlePageShow = () => {
      if (!sessionEndedRef.current) componentActiveRef.current = true
    }
    window.addEventListener('pagehide', handlePageHide)
    window.addEventListener('pageshow', handlePageShow)

    return () => {
      componentActiveRef.current = false
      window.removeEventListener('pagehide', handlePageHide)
      window.removeEventListener('pageshow', handlePageShow)
      cleanupMedia()
    }
  }, [cleanupMedia])

  const combinedTranscript = useMemo(() => [liveTranscript, transcript, draftTranscript].filter(Boolean).join('\n').trim(), [draftTranscript, liveTranscript, transcript])

  return (
    <div className="space-y-8 relative">
      <LoadingOverlay
        visible={loadingSession || loadingModels}
        title={loadingSession ? 'Starting interview' : 'Loading interview models'}
        subtitle={loadingSession ? 'Preparing your live AI mock interview session.' : 'Loading webcam and feedback models.'}
      />
      <section className="overflow-hidden rounded-3xl bg-gradient-to-br from-slate-950 via-slate-900 to-indigo-950 px-6 py-8 text-white shadow-xl sm:px-8">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-3xl">
            <p className="text-sm uppercase tracking-[0.25em] text-indigo-300">Stage 3 Mock Interview</p>
            <h1 className="mt-3 text-3xl font-bold sm:text-4xl">AI interviewer, webcam analysis, voice interaction, and real-time scoring.</h1>
            <p className="mt-3 max-w-2xl text-sm text-slate-300 sm:text-base">
              Start an HR, technical, or behavioral interview and get live feedback on communication, confidence, eye contact, and response quality.
            </p>
          </div>
          <div className="rounded-2xl bg-white/10 px-4 py-3 text-sm text-slate-100 backdrop-blur">
            <div>Elapsed: {elapsedSeconds}s</div>
            <div>Live score: {Math.round(scores.overallScore || 0)}</div>
          </div>
        </div>
      </section>

      {!session ? (
        <form onSubmit={startInterview} className="grid gap-4 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm lg:grid-cols-2 premium-card">
          <label className="flex flex-col gap-2 text-sm font-medium text-slate-700">
            Interview Type
            <select name="interviewType" value={form.interviewType} onChange={(event) => setForm((current) => ({ ...current, interviewType: event.target.value }))} className="rounded-xl border border-slate-300 px-4 py-3">
              {interviewTypes.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-2 text-sm font-medium text-slate-700">
            Target Role
            <input value={form.role} onChange={(event) => setForm((current) => ({ ...current, role: event.target.value }))} className="rounded-xl border border-slate-300 px-4 py-3" />
          </label>
          <label className="flex flex-col gap-2 text-sm font-medium text-slate-700">
            Experience Level
            <select value={form.experienceLevel} onChange={(event) => setForm((current) => ({ ...current, experienceLevel: event.target.value }))} className="rounded-xl border border-slate-300 px-4 py-3">
              <option value="junior">Junior</option>
              <option value="mid">Mid</option>
              <option value="senior">Senior</option>
            </select>
          </label>
          <label className="flex flex-col gap-2 text-sm font-medium text-slate-700 lg:col-span-2">
            Weak Areas
            <input value={form.weakAreas} onChange={(event) => setForm((current) => ({ ...current, weakAreas: event.target.value }))} className="rounded-xl border border-slate-300 px-4 py-3" placeholder="arrays, leadership, system design" />
          </label>
          <div className="lg:col-span-2 flex items-center gap-3">
            <button type="submit" className="rounded-xl bg-slate-900 px-5 py-3 text-sm font-semibold text-white">
              {loadingSession ? 'Starting...' : 'Start Interview'}
            </button>
            <span className="text-sm text-slate-500">The AI interviewer will ask the first question automatically.</span>
          </div>
        </form>
      ) : !sessionEnded ? (
        <div className="grid gap-6 xl:grid-cols-[1.45fr_0.85fr]">
          <div className="space-y-6">
            <WebcamMonitor
              videoRef={videoRef}
              cameraMetrics={cameraMetrics}
              loadingModels={loadingModels}
              modelStatus={modelStatus}
              modelState={modelState}
              feedback={cameraFeedback}
            />

            <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm premium-card">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <div className="text-xs uppercase tracking-[0.18em] text-slate-500">AI Interviewer</div>
                  <h2 className="mt-1 text-2xl font-bold text-slate-900">{currentQuestion?.question || 'Waiting for the AI interviewer...'}</h2>
                </div>
                <button onClick={() => speakQuestion(currentQuestion?.question)} className="rounded-xl bg-slate-100 px-4 py-2 text-sm font-semibold text-slate-700">Repeat Question</button>
              </div>
              <div className="mt-4 rounded-xl bg-slate-50 p-4 text-sm text-slate-700">{assistantNote}</div>
              <div className="mt-4 space-y-2 text-sm text-slate-600">
                <div><span className="font-semibold text-slate-900">Role:</span> {session.role}</div>
                <div><span className="font-semibold text-slate-900">Type:</span> {session.interviewType}</div>
                <div><span className="font-semibold text-slate-900">Current Question:</span> {currentQuestion?.order != null ? currentQuestion.order + 1 : 1}</div>
              </div>
            </div>

            <FeedbackPanel
              scores={scores}
              metrics={metrics}
              feedback={feedBackItems}
              followUps={followUps}
              realTimeStatus={realTimeStatus}
            />
          </div>

          <InterviewSidebar
            session={session}
            currentQuestion={currentQuestion}
            transcript={combinedTranscript}
            audioStatus={audioStatus}
            cameraStatus={modelStatus}
            isRecording={isRecording}
            onStartRecording={startRecording}
            onStopRecording={stopRecording}
            onSendTranscript={sendTranscript}
            onNext={nextQuestion}
            onEnd={endInterview}
            onDraftTranscriptChange={setDraftTranscript}
            isEnding={sessionEnding}
            mediaStopped={mediaStopped}
            isSubmittingAnswer={isSubmittingAnswer}
            onMicrophoneCleanupReady={registerMicrophoneCleanup}
          />
        </div>
      ) : null}

      {sessionEnded && endedSession ? (
        <section className="grid gap-6 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm lg:grid-cols-2 premium-card">
          <div>
            <h3 className="text-lg font-semibold text-slate-900">Session Summary</h3>
            <div className="mt-4 grid grid-cols-2 gap-3 text-sm">
              <SummaryCard label="Overall Score" value={endedSession.scores?.overallScore || 0} />
              <SummaryCard label="Communication" value={endedSession.scores?.communicationScore || 0} />
              <SummaryCard label="Confidence" value={endedSession.scores?.confidenceScore || 0} />
              <SummaryCard label="Eye Contact" value={endedSession.scores?.eyeContactScore || 0} />
            </div>
            <div className="mt-4 rounded-xl bg-slate-50 p-4 text-sm text-slate-700">
              {endedSession.summary || 'Your interview is complete. Review the recommendations on the dashboard for follow-up practice.'}
            </div>
          </div>
          <div>
            <h3 className="text-lg font-semibold text-slate-900">Recommendations</h3>
            <div className="mt-4 space-y-3 text-sm text-slate-700">
              {feedBackItems.length ? feedBackItems.map((item) => <div key={item} className="rounded-xl bg-slate-50 p-4">{item}</div>) : <Skeleton className="h-24" />}
            </div>
          </div>
        </section>
      ) : null}
    </div>
  )
}

function SummaryCard({ label, value }) {
  return (
    <div className="rounded-xl bg-slate-50 p-4">
      <div className="text-xs uppercase tracking-[0.18em] text-slate-500">{label}</div>
      <div className="mt-1 text-2xl font-bold text-slate-900">{Math.round(value || 0)}</div>
    </div>
  )
}
