const assert = require('node:assert/strict');
const { test } = require('node:test');
const controller = require('../src/controllers/mockInterviewController');
const registerInterviewSocket = require('../src/realtime/interviewSocket');
const { createLocalInterviewSession } = require('../src/config/localInterviews');
const { calculateSessionAverages } = require('../src/services/mockInterviewService');

function createSession(userId, status = 'live') {
  return createLocalInterviewSession({
    user: userId,
    interviewType: 'technical',
    role: 'Software Engineer',
    experienceLevel: 'mid',
    status,
    startedAt: new Date(Date.now() - 60000),
    currentQuestionIndex: 0,
    questions: [
      { id: 'question-1', question: 'Explain a system design tradeoff.' },
      { id: 'question-2', question: 'How would you measure its performance?' },
    ],
    transcript: [],
    cameraMetrics: [],
    audioMetrics: [],
    feedback: [],
    scores: {
      communicationScore: 60,
      confidenceScore: 65,
      technicalAccuracyScore: 70,
      behavioralScore: 55,
      eyeContactScore: 60,
      overallScore: 0,
    },
    metrics: {
      averageSpeechRate: 0,
      averageEyeContact: 0,
      averageConfidence: 0,
      averageAttention: 0,
    },
  });
}

async function invoke(handler, { sessionId, userId, body = {}, file, app } = {}) {
  let response;
  const res = {
    status(statusCode) {
      this.statusCode = statusCode;
      return this;
    },
    json(payload) {
      response = { status: this.statusCode, body: payload };
      return response;
    },
    apiSuccess(data, message, statusCode = 200) {
      response = { status: statusCode, body: { success: true, data, message } };
      return response;
    },
  };
  const req = {
    params: { id: sessionId, sessionId },
    user: { id: userId },
    body,
    file,
    app: app || { get: () => null },
  };
  await handler(req, res, (error) => {
    if (error) throw error;
  });
  return response;
}

test('recorded answer retries persist one transcript and one audio metric', async () => {
  const userId = 'integrity-recording-user';
  const session = createSession(userId);
  const request = {
    sessionId: session._id,
    userId,
    body: {
      answerId: '4ea7f80a-fae4-43c0-9067-6ef005b40f57',
      questionId: 'question-1',
      transcript: 'I designed a scalable system and evaluated the database tradeoffs.',
      durationMs: '12000',
    },
    file: { buffer: Buffer.alloc(0), mimetype: 'audio/webm' },
  };

  const first = await invoke(controller.transcribeAudio, request);
  const retry = await invoke(controller.transcribeAudio, request);

  assert.equal(first.status, 200);
  assert.equal(retry.status, 200);
  assert.equal(retry.body.data.duplicate, true);
  assert.equal(session.transcript.filter((entry) => entry.answerId === request.body.answerId).length, 1);
  assert.equal(session.audioMetrics.filter((entry) => entry.answerId === request.body.answerId).length, 1);
});

test('manual transcript retries persist one answer and return current state', async () => {
  const userId = 'integrity-transcript-user';
  const session = createSession(userId);
  const request = {
    sessionId: session._id,
    userId,
    body: {
      answerId: '47f4f3d9-09f7-4a82-8a3c-c5743b015993',
      questionId: 'question-1',
      transcript: 'I used a database index to reduce latency and explained the tradeoff.',
    },
  };

  const first = await invoke(controller.processTranscript, request);
  const retry = await invoke(controller.processTranscript, request);

  assert.equal(first.status, 200);
  assert.equal(retry.status, 200);
  assert.equal(retry.body.data.duplicate, true);
  assert.equal(session.transcript.filter((entry) => entry.answerId === request.body.answerId).length, 1);
  assert.equal(session.audioMetrics.length, 0);
});

test('session owners are required to persist transcript and camera updates', async () => {
  const session = createSession('integrity-session-owner');
  const transcriptResponse = await invoke(controller.processTranscript, {
    sessionId: session._id,
    userId: 'integrity-other-user',
    body: { transcript: 'Unauthorized answer.' },
  });
  const cameraResponse = await invoke(controller.recordCameraMetrics, {
    sessionId: session._id,
    userId: 'integrity-other-user',
    body: {},
  });

  assert.equal(transcriptResponse.status, 403);
  assert.equal(cameraResponse.status, 403);
  assert.equal(session.transcript.length, 0);
  assert.equal(session.cameraMetrics.length, 0);
});

test('concurrent completion retries finalize once and award gamification once', async () => {
  const userId = 'integrity-completion-user';
  const session = createSession(userId);
  const activityCalls = [];
  const finalize = () => controller.finalizeInterviewSession({
    sessionId: session._id,
    userId,
    recordActivityFn: async (activity) => {
      activityCalls.push(activity);
      return { awarded: true };
    },
  });

  const results = await Promise.all([finalize(), finalize(), finalize()]);
  const completedAt = session.endedAt;
  const retry = await finalize();

  assert.equal(session.status, 'completed');
  assert.equal(activityCalls.length, 1);
  assert.equal(results.filter((result) => !result.alreadyCompleted).length, 1);
  assert.equal(retry.alreadyCompleted, true);
  assert.equal(session.endedAt, completedAt);
  assert.equal(session.scores.overallScore, Math.round(calculateSessionAverages(session).overallScore));
});

test('REST and Socket.IO reject transcript and camera updates after completion', async () => {
  const userId = 'integrity-closed-session-user';
  const session = createSession(userId, 'completed');
  const transcriptRequest = {
    sessionId: session._id,
    userId,
    body: {
      answerId: 'a329a6c8-1ced-47a3-b7bd-cb35282d88ef',
      questionId: 'question-1',
      transcript: 'This must not be persisted.',
    },
  };
  const transcriptResponse = await invoke(controller.processTranscript, transcriptRequest);
  const audioResponse = await invoke(controller.transcribeAudio, {
    ...transcriptRequest,
    file: { buffer: Buffer.alloc(0), mimetype: 'audio/webm' },
  });
  const cameraResponse = await invoke(controller.recordCameraMetrics, {
    sessionId: session._id,
    userId,
    body: {},
  });

  const socketHandlers = new Map();
  const emitted = [];
  const socket = {
    user: { id: userId },
    on: (event, handler) => socketHandlers.set(event, handler),
    emit: (event, payload) => emitted.push({ event, payload }),
    join: () => {},
  };
  let onConnection;
  registerInterviewSocket({
    use: () => {},
    on: (event, handler) => {
      if (event === 'connection') onConnection = handler;
    },
  });
  onConnection(socket);
  await socketHandlers.get('interview:transcript')({ sessionId: session._id });
  await socketHandlers.get('interview:audio-metrics')({ sessionId: session._id });
  await socketHandlers.get('interview:end')({ sessionId: session._id });
  await socketHandlers.get('interview:camera-metrics')({ sessionId: session._id, metrics: {} });

  assert.equal(transcriptResponse.status, 409);
  assert.equal(audioResponse.status, 409);
  assert.equal(cameraResponse.status, 409);
  assert.equal(session.transcript.length, 0);
  assert.equal(session.audioMetrics.length, 0);
  assert.equal(session.cameraMetrics.length, 0);
  assert.equal(emitted.length, 4);
  assert.ok(emitted.every((item) => item.event === 'interview:error' && item.payload.status === 409));
});

test('media cleanup stops recorder tracks, streams, timers and browser resources', async () => {
  const { cleanupInterviewMedia } = await import('../../client/src/utils/interviewMediaCleanup.mjs');
  const calls = [];
  const track = { stop: () => calls.push('track-stopped') };
  const stream = { getTracks: () => [track] };
  const recorder = {
    state: 'recording',
    stream,
    stop: () => calls.push('recorder-stopped'),
  };
  const recognition = { stop: () => calls.push('recognition-stopped') };
  const videoElement = {
    srcObject: stream,
    pause: () => calls.push('video-paused'),
  };
  const socket = { disconnect: () => calls.push('socket-disconnected') };
  const speechSynthesis = { cancel: () => calls.push('speech-cancelled') };

  cleanupInterviewMedia({
    streams: [stream],
    recorder,
    recognition,
    timers: [1, null, 2],
    videoElement,
    socket,
    speechSynthesis,
    clearIntervalFn: (timer) => calls.push(`timer-${timer}-cleared`),
    onError: (error) => {
      throw error;
    },
  });

  assert.equal(calls.filter((call) => call === 'track-stopped').length, 1);
  assert.ok(calls.includes('recorder-stopped'));
  assert.ok(calls.includes('recognition-stopped'));
  assert.ok(calls.includes('timer-1-cleared'));
  assert.ok(calls.includes('timer-2-cleared'));
  assert.ok(calls.includes('video-paused'));
  assert.ok(calls.includes('socket-disconnected'));
  assert.ok(calls.includes('speech-cancelled'));
  assert.equal(videoElement.srcObject, null);
});
