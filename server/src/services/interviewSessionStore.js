const mongoose = require('mongoose');
const MockInterviewSession = require('../models/MockInterviewSession');
const {
  createLocalInterviewSession,
  getLocalInterviewSessionById,
  listLocalInterviewSessionsByUser,
  cloneSession,
} = require('../config/localInterviews');

function isMongoReady() {
  return mongoose.connection.readyState === 1;
}

const ACTIVE_SESSION_STATUSES = ['created', 'live'];

async function createInterviewSession(payload) {
  if (isMongoReady()) {
    return MockInterviewSession.create(payload);
  }

  return createLocalInterviewSession(payload);
}

async function findInterviewSessionById(sessionId) {
  if (isMongoReady()) {
    return MockInterviewSession.findById(sessionId);
  }

  return getLocalInterviewSessionById(sessionId);
}

async function listInterviewSessionsByUser(userId) {
  if (isMongoReady()) {
    return MockInterviewSession.find({ user: userId }).sort({ createdAt: -1 }).limit(20).lean();
  }

  return listLocalInterviewSessionsByUser(userId);
}

async function appendInterviewAnswer({
  sessionId,
  userId,
  expectedQuestionIndex,
  answerId,
  transcript,
  audioMetric,
  feedback,
  scores,
  metrics,
  nextQuestionIndex,
}) {
  const filter = {
    _id: sessionId,
    user: userId,
    status: { $in: ACTIVE_SESSION_STATUSES },
    currentQuestionIndex: expectedQuestionIndex,
    'transcript.answerId': { $ne: answerId },
  };
  const update = {
    $push: {
      transcript,
      ...(audioMetric ? { audioMetrics: audioMetric } : {}),
      ...(feedback.length ? { feedback: { $each: feedback } } : {}),
    },
    $set: {
      currentQuestionIndex: nextQuestionIndex,
      scores,
      metrics,
    },
  };

  if (isMongoReady()) {
    return MockInterviewSession.findOneAndUpdate(filter, update, {
      new: true,
      runValidators: true,
    });
  }

  const session = getLocalInterviewSessionById(sessionId);
  if (
    !session ||
    String(session.user) !== String(userId) ||
    !ACTIVE_SESSION_STATUSES.includes(session.status) ||
    Number(session.currentQuestionIndex || 0) !== expectedQuestionIndex ||
    (session.transcript || []).some((entry) => entry.answerId === answerId)
  ) {
    return null;
  }

  session.transcript.push(transcript);
  if (audioMetric) session.audioMetrics.push(audioMetric);
  session.feedback.push(...feedback);
  session.currentQuestionIndex = nextQuestionIndex;
  session.scores = scores;
  session.metrics = metrics;
  await session.save();
  return session;
}

async function appendCameraMetricToActiveSession({ sessionId, userId, cameraMetric, scores, metrics }) {
  const filter = {
    _id: sessionId,
    user: userId,
    status: { $in: ACTIVE_SESSION_STATUSES },
  };

  if (isMongoReady()) {
    return MockInterviewSession.findOneAndUpdate(filter, {
      $push: { cameraMetrics: cameraMetric },
      $set: { scores, metrics },
    }, {
      new: true,
      runValidators: true,
    });
  }

  const session = getLocalInterviewSessionById(sessionId);
  if (!session || String(session.user) !== String(userId) || !ACTIVE_SESSION_STATUSES.includes(session.status)) {
    return null;
  }

  session.cameraMetrics.push(cameraMetric);
  session.scores = scores;
  session.metrics = metrics;
  await session.save();
  return session;
}

async function completeActiveInterviewSession(sessionId, userId, completion, expectedUpdatedAt) {
  const filter = {
    _id: sessionId,
    user: userId,
    status: { $in: ACTIVE_SESSION_STATUSES },
  };
  if (expectedUpdatedAt) filter.updatedAt = expectedUpdatedAt;

  if (isMongoReady()) {
    return MockInterviewSession.findOneAndUpdate(filter, { $set: completion }, {
      new: true,
      runValidators: true,
    });
  }

  const session = getLocalInterviewSessionById(sessionId);
  if (
    !session ||
    String(session.user) !== String(userId) ||
    !ACTIVE_SESSION_STATUSES.includes(session.status) ||
    (expectedUpdatedAt && new Date(session.updatedAt).getTime() !== new Date(expectedUpdatedAt).getTime())
  ) {
    return null;
  }

  Object.assign(session, completion);
  await session.save();
  return session;
}

async function markInterviewSessionLive(sessionId, userId) {
  if (isMongoReady()) {
    const updated = await MockInterviewSession.findOneAndUpdate({
      _id: sessionId,
      user: userId,
      status: 'created',
    }, {
      $set: { status: 'live' },
    }, {
      new: true,
      runValidators: true,
    });
    return updated || MockInterviewSession.findOne({
      _id: sessionId,
      user: userId,
      status: { $in: ['live', 'completed'] },
    });
  }

  const session = getLocalInterviewSessionById(sessionId);
  if (!session || String(session.user) !== String(userId)) return null;
  if (session.status === 'created') {
    session.status = 'live';
    await session.save();
  }
  return session;
}

function serializeInterviewSession(session) {
  return cloneSession(session);
}

module.exports = {
  appendCameraMetricToActiveSession,
  appendInterviewAnswer,
  completeActiveInterviewSession,
  createInterviewSession,
  findInterviewSessionById,
  listInterviewSessionsByUser,
  markInterviewSessionLive,
  serializeInterviewSession,
  isMongoReady,
};