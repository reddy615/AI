const { randomUUID } = require('crypto');
const asyncHandler = require('../utils/asyncHandler');
const { sendError } = require('../utils/apiResponse');
const {
  createSession,
  evaluateTranscript,
  buildFollowUpQuestions,
  appendSessionFeedback,
  calculateSessionAverages,
} = require('../services/mockInterviewService');
const { transcribeAudio, estimateSpeechMetrics } = require('../services/speechService');
const { analyzeCameraFrame, summarizeCameraMetrics } = require('../services/cameraService');
const { recordActivity } = require('../services/gamificationService');
const {
  appendCameraMetricToActiveSession,
  appendInterviewAnswer,
  completeActiveInterviewSession,
  findInterviewSessionById,
  listInterviewSessionsByUser,
  serializeInterviewSession,
} = require('../services/interviewSessionStore');

const ACTIVE_SESSION_STATUSES = new Set(['created', 'live']);

function sessionOperationError(session, userId) {
  if (!session) return { status: 404, message: 'Session not found' };
  if (String(session.user) !== String(userId)) return { status: 403, message: 'Forbidden' };
  if (session.status === 'completed') return { status: 409, message: 'Interview session is completed' };
  if (!ACTIVE_SESSION_STATUSES.has(session.status)) return { status: 409, message: 'Interview session is not active' };
  return null;
}

function duplicateAnswerResult(session, answerId) {
  const transcript = (session.transcript || []).find((entry) => entry.answerId === answerId);
  const audioMetric = (session.audioMetrics || []).find((entry) => entry.answerId === answerId);
  return {
    answerId,
    duplicate: true,
    transcript: transcript?.text || '',
    speechMetrics: audioMetric ? {
      wordsPerMinute: audioMetric.wordsPerMinute,
      confidence: audioMetric.confidence,
      sentiment: audioMetric.sentiment,
      clarityScore: audioMetric.clarityScore,
    } : undefined,
    session: serializeInterviewSession(session),
    currentQuestion: session.questions?.[session.currentQuestionIndex] || null,
  };
}

async function persistAnswer({ sessionId, userId, answerId, transcript, questionId, audioMetric }) {
  let session = await findInterviewSessionById(sessionId);
  const operationError = sessionOperationError(session, userId);
  if (operationError) return { error: operationError };

  const duplicate = (session.transcript || []).some((entry) => entry.answerId === answerId);
  if (duplicate) return { result: duplicateAnswerResult(session, answerId) };

  const question = session.questions.find((item) => String(item.id) === String(questionId))
    || session.questions[session.currentQuestionIndex]
    || session.questions[0];
  if (!question) return { error: { status: 409, message: 'No interview question is available' } };

  const nextSession = serializeInterviewSession(session);
  if (audioMetric) nextSession.audioMetrics.push(audioMetric);
  const evaluation = evaluateTranscript({
    transcript,
    interviewType: session.interviewType,
    question,
    cameraMetrics: session.cameraMetrics || [],
    audioMetrics: nextSession.audioMetrics || [],
  });
  const transcriptEntry = {
    answerId,
    role: 'candidate',
    text: transcript,
    timestamp: new Date(),
    confidence: evaluation.confidenceScore,
  };
  nextSession.transcript.push(transcriptEntry);
  const feedbackCount = nextSession.feedback.length;
  appendSessionFeedback(nextSession, evaluation);
  const feedback = nextSession.feedback.slice(feedbackCount);
  const nextQuestionIndex = Math.min(
    Number(session.currentQuestionIndex || 0) + 1,
    Math.max(session.questions.length - 1, 0),
  );
  const updated = await appendInterviewAnswer({
    sessionId,
    userId,
    expectedQuestionIndex: Number(session.currentQuestionIndex || 0),
    answerId,
    transcript: transcriptEntry,
    audioMetric,
    feedback,
    scores: nextSession.scores,
    metrics: nextSession.metrics,
    nextQuestionIndex,
  });

  if (!updated) {
    session = await findInterviewSessionById(sessionId);
    const updatedError = sessionOperationError(session, userId);
    if (updatedError) return { error: updatedError };
    if ((session.transcript || []).some((entry) => entry.answerId === answerId)) {
      return { result: duplicateAnswerResult(session, answerId) };
    }
    return { error: { status: 409, message: 'The interview answer could not be applied to the current question' } };
  }

  return {
    result: {
      answerId,
      duplicate: false,
      transcript,
      speechMetrics: audioMetric ? {
        wordsPerMinute: audioMetric.wordsPerMinute,
        confidence: audioMetric.confidence,
        sentiment: audioMetric.sentiment,
        clarityScore: audioMetric.clarityScore,
      } : undefined,
      evaluation,
      followUps: buildFollowUpQuestions({ interviewType: updated.interviewType, responseText: transcript, question }),
      session: serializeInterviewSession(updated),
      currentQuestion: updated.questions?.[updated.currentQuestionIndex] || null,
    },
  };
}

exports.startSession = asyncHandler(async (req, res) => {
  const { interviewType = 'technical', role = 'Software Engineer', experienceLevel = 'mid', weakAreas = [] } = req.body;
  console.log('[mock-interview:start] request', {
    userId: req.user.id,
    interviewType,
    role,
    experienceLevel,
    weakAreas,
  });

  const session = await createSession({
    userId: req.user.id,
    interviewType,
    role,
    experienceLevel,
    weakAreas,
  });

  console.log('[mock-interview:start] created session', {
    sessionId: session?._id,
    status: session?.status,
    questionCount: session?.questions?.length || 0,
  });

  return res.apiSuccess({ session: serializeInterviewSession(session) }, 'Mock interview session created', 201);
});

exports.getSession = asyncHandler(async (req, res) => {
  const session = await findInterviewSessionById(req.params.id);
  if (!session) return sendError(res, 'Session not found', 404);
  if (String(session.user) !== String(req.user.id)) return sendError(res, 'Forbidden', 403);
  return res.apiSuccess({ session: serializeInterviewSession(session) }, 'Session loaded');
});

async function finalizeInterviewSession({ sessionId, userId, recordActivityFn = recordActivity }) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    let session = await findInterviewSessionById(sessionId);
    if (!session) return { error: { status: 404, message: 'Session not found' } };
    if (String(session.user) !== String(userId)) return { error: { status: 403, message: 'Forbidden' } };
    if (session.status === 'completed') {
      return { session: serializeInterviewSession(session), alreadyCompleted: true, gamification: null };
    }
    if (!ACTIVE_SESSION_STATUSES.has(session.status)) {
      return { error: { status: 409, message: 'Interview session is not active' } };
    }

    const endedAt = new Date();
    const finalSession = serializeInterviewSession(session);
    const averages = calculateSessionAverages(finalSession);
    finalSession.metrics = { ...finalSession.metrics, ...averages };
    finalSession.scores.overallScore = Math.round(averages.overallScore);
    finalSession.status = 'completed';
    finalSession.endedAt = endedAt;
    finalSession.durationSeconds = session.startedAt
      ? Math.max(1, Math.round((endedAt.getTime() - new Date(session.startedAt).getTime()) / 1000))
      : 0;
    finalSession.summary = session.feedback?.length ? session.feedback[0].message : 'Interview completed.';

    const completedSession = await completeActiveInterviewSession(sessionId, userId, {
      status: finalSession.status,
      endedAt: finalSession.endedAt,
      durationSeconds: finalSession.durationSeconds,
      summary: finalSession.summary,
      metrics: finalSession.metrics,
      scores: finalSession.scores,
    }, session.updatedAt);
    if (completedSession) {
      const gamification = await recordActivityFn({
        userId,
        source: 'interview',
        score: completedSession.scores.overallScore,
        accuracy: completedSession.scores.overallScore,
        module: completedSession.interviewType,
        durationSeconds: completedSession.durationSeconds,
      });
      return {
        session: serializeInterviewSession(completedSession),
        alreadyCompleted: false,
        gamification,
      };
    }

    session = await findInterviewSessionById(sessionId);
    if (session && String(session.user) === String(userId) && session.status === 'completed') {
      return { session: serializeInterviewSession(session), alreadyCompleted: true, gamification: null };
    }
    const operationError = sessionOperationError(session, userId);
    if (operationError) return { error: operationError };
  }

  return { error: { status: 409, message: 'Interview session changed while it was being completed; retry the request' } };
}

exports.finalizeInterviewSession = finalizeInterviewSession;

exports.endSession = asyncHandler(async (req, res) => {
  const result = await finalizeInterviewSession({
    sessionId: req.params.id,
    userId: req.user.id,
  });
  if (result.error) return sendError(res, result.error.message, result.error.status);

  if (!result.alreadyCompleted) {
    req.app.get('io')?.to(String(req.params.id)).emit('interview:ended', {
      session: result.session,
    });
  }
  return res.apiSuccess({
    session: result.session,
    gamification: result.gamification,
    alreadyCompleted: result.alreadyCompleted,
  }, 'Session completed');
});

exports.transcribeAudio = asyncHandler(async (req, res) => {
  const { sessionId } = req.params;
  const session = await findInterviewSessionById(sessionId);
  const operationError = sessionOperationError(session, req.user.id);
  if (operationError) return sendError(res, operationError.message, operationError.status);

  const answerId = req.body.answerId || randomUUID();
  if ((session.transcript || []).some((entry) => entry.answerId === answerId)) {
    return res.apiSuccess(duplicateAnswerResult(session, answerId), 'Answer already processed');
  }
  const audioBuffer = req.file?.buffer || Buffer.alloc(0);
  const recognizedTranscript = await transcribeAudio({ audioBuffer, mimeType: req.file?.mimetype || 'audio/webm' });
  const transcript = String(recognizedTranscript || req.body.transcript || '').trim();
  const durationMs = Number(req.body.durationMs || 0);
  const speechMetrics = estimateSpeechMetrics(transcript, durationMs);
  const audioMetric = {
    answerId,
    timestamp: new Date(),
    transcript,
    wordsPerMinute: speechMetrics.wordsPerMinute,
    confidence: speechMetrics.confidence,
    sentiment: speechMetrics.sentiment,
    clarityScore: speechMetrics.clarityScore,
  };
  const result = await persistAnswer({
    sessionId,
    userId: req.user.id,
    answerId,
    transcript,
    questionId: req.body.questionId,
    audioMetric,
  });
  if (result.error) return sendError(res, result.error.message, result.error.status);
  return res.apiSuccess(result.result, 'Audio analyzed');
});

exports.processTranscript = asyncHandler(async (req, res) => {
  const { sessionId } = req.params;
  const { transcript = '', questionId } = req.body;
  const answerId = req.body.answerId || randomUUID();
  const result = await persistAnswer({
    sessionId,
    userId: req.user.id,
    answerId,
    transcript: String(transcript).trim(),
    questionId,
  });
  if (result.error) return sendError(res, result.error.message, result.error.status);
  return res.apiSuccess(result.result, 'Transcript processed');
});

exports.recordCameraMetrics = asyncHandler(async (req, res) => {
  const { sessionId } = req.params;
  const session = await findInterviewSessionById(sessionId);
  const operationError = sessionOperationError(session, req.user.id);
  if (operationError) return sendError(res, operationError.message, operationError.status);

  const metrics = analyzeCameraFrame(req.body || {});
  const cameraMetric = {
    timestamp: new Date(),
    faceDetected: metrics.faceDetected,
    eyeContactScore: metrics.eyeContactScore,
    emotion: metrics.emotion,
    confidenceScore: metrics.confidenceScore,
    attentionScore: metrics.attentionScore,
    speakingIntensity: metrics.speakingIntensity,
  };
  const scores = {
    ...session.scores,
    eyeContactScore: Math.round((session.scores.eyeContactScore + metrics.eyeContactScore) / 2),
    confidenceScore: Math.round((session.scores.confidenceScore + metrics.confidenceScore) / 2),
  };
  const nextSession = serializeInterviewSession(session);
  nextSession.cameraMetrics.push(cameraMetric);
  nextSession.scores = scores;
  const averages = calculateSessionAverages(nextSession);
  const updated = await appendCameraMetricToActiveSession({
    sessionId,
    userId: req.user.id,
    cameraMetric,
    scores,
    metrics: {
      ...session.metrics,
      ...averages,
      ...summarizeCameraMetrics(nextSession.cameraMetrics),
    },
  });
  if (!updated) {
    const latest = await findInterviewSessionById(sessionId);
    const latestError = sessionOperationError(latest, req.user.id);
    return sendError(res, latestError?.message || 'Camera metrics could not be recorded', latestError?.status || 409);
  }

  return res.apiSuccess({ metrics, feedback: metrics.feedback }, 'Camera metrics recorded');
});

exports.listSessions = asyncHandler(async (req, res) => {
  const sessions = await listInterviewSessionsByUser(req.user.id);
  return res.apiSuccess({ sessions }, 'Sessions loaded');
});
