const { verifyAccessToken } = require('../utils/jwt');
const { calculateSessionAverages } = require('../services/mockInterviewService');
const { analyzeCameraFrame, summarizeCameraMetrics } = require('../services/cameraService');
const {
  appendCameraMetricToActiveSession,
  findInterviewSessionById,
  markInterviewSessionLive,
  serializeInterviewSession,
} = require('../services/interviewSessionStore');

const ACTIVE_SESSION_STATUSES = new Set(['created', 'live']);

function emitOperationError(socket, message, status = 409) {
  socket.emit('interview:error', { message, status });
}

async function rejectSocketPersistence(socket, { sessionId } = {}, operation) {
  try {
    const session = await findInterviewSessionById(sessionId);
    if (!session) return emitOperationError(socket, 'Session not found', 404);
    if (String(session.user) !== String(socket.user.id)) return emitOperationError(socket, 'Forbidden', 403);
    if (session.status === 'completed') {
      return emitOperationError(socket, 'Interview session is completed', 409);
    }
    return emitOperationError(socket, `Use the REST endpoint to ${operation}`, 409);
  } catch (error) {
    console.error(`[mock-interview:socket] rejected ${operation} request failed`, error);
    return emitOperationError(socket, `Unable to ${operation}`, 500);
  }
}

function registerInterviewSocket(io) {
  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth?.token || socket.handshake.headers?.authorization?.split(' ')[1];
      if (!token) return next(new Error('Unauthorized'));
      const decoded = verifyAccessToken(token);
      socket.user = { id: decoded.id, role: decoded.role };
      next();
    } catch (error) {
      next(new Error('Unauthorized'));
    }
  });

  io.on('connection', (socket) => {
    socket.on('interview:join', async ({ sessionId } = {}) => {
      try {
        let session = await findInterviewSessionById(sessionId);
        if (!session) return emitOperationError(socket, 'Session not found', 404);
        if (String(session.user) !== String(socket.user.id)) return emitOperationError(socket, 'Forbidden', 403);
        if (!ACTIVE_SESSION_STATUSES.has(session.status)) {
          return emitOperationError(socket, 'Interview session is completed or inactive', 409);
        }

        session = await markInterviewSessionLive(sessionId, socket.user.id);
        if (!session || !ACTIVE_SESSION_STATUSES.has(session.status)) {
          return emitOperationError(socket, 'Interview session is completed or inactive', 409);
        }

        socket.join(sessionId);
        socket.emit('interview:session', {
          sessionId,
          session: serializeInterviewSession(session),
          currentQuestion: session.questions[session.currentQuestionIndex] || null,
          scores: session.scores,
          metrics: session.metrics,
        });
      } catch (error) {
        console.error('[mock-interview:socket] join failed', error);
        emitOperationError(socket, 'Unable to join interview session', 500);
      }
    });

    socket.on('interview:transcript', (payload) => {
      return rejectSocketPersistence(socket, payload, 'submit interview answers');
    });

    socket.on('interview:audio-metrics', (payload) => {
      return rejectSocketPersistence(socket, payload, 'submit recorded answers');
    });

    socket.on('interview:end', (payload) => {
      return rejectSocketPersistence(socket, payload, 'complete the interview');
    });

    socket.on('interview:camera-metrics', async ({ sessionId, metrics } = {}) => {
      try {
        const session = await findInterviewSessionById(sessionId);
        if (!session) return emitOperationError(socket, 'Session not found', 404);
        if (String(session.user) !== String(socket.user.id)) return emitOperationError(socket, 'Forbidden', 403);
        if (!ACTIVE_SESSION_STATUSES.has(session.status)) {
          return emitOperationError(socket, 'Interview session is completed or inactive', 409);
        }

        const analyzed = analyzeCameraFrame(metrics || {});
        const cameraMetric = {
          timestamp: new Date(),
          faceDetected: analyzed.faceDetected,
          eyeContactScore: analyzed.eyeContactScore,
          emotion: analyzed.emotion,
          confidenceScore: analyzed.confidenceScore,
          attentionScore: analyzed.attentionScore,
          speakingIntensity: analyzed.speakingIntensity,
        };
        const scores = {
          ...session.scores,
          eyeContactScore: Math.round((session.scores.eyeContactScore + analyzed.eyeContactScore) / 2),
          confidenceScore: Math.round((session.scores.confidenceScore + analyzed.confidenceScore) / 2),
        };
        const nextSession = serializeInterviewSession(session);
        nextSession.cameraMetrics.push(cameraMetric);
        nextSession.scores = scores;
        const averages = calculateSessionAverages(nextSession);
        const updated = await appendCameraMetricToActiveSession({
          sessionId,
          userId: socket.user.id,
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
          if (!latest || latest.status === 'completed') {
            return emitOperationError(socket, 'Interview session is completed or unavailable', latest ? 409 : 404);
          }
          if (String(latest.user) !== String(socket.user.id)) return emitOperationError(socket, 'Forbidden', 403);
          return emitOperationError(socket, 'Camera metrics could not be recorded', 409);
        }

        socket.emit('interview:camera-feedback', {
          metrics: analyzed,
          scores: updated.scores,
          summary: updated.metrics,
        });
      } catch (error) {
        console.error('[mock-interview:socket] camera metrics failed', error);
        emitOperationError(socket, 'Unable to record camera metrics', 500);
      }
    });
  });
}

module.exports = registerInterviewSocket;
