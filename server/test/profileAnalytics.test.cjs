const assert = require('node:assert/strict');
const { after, test } = require('node:test');
const {
  getLocalCodingChallengeById,
  localCodingAttempts,
} = require('../src/config/localCodingStore');
const { getUserAnalytics } = require('../src/services/analyticsService');

const createdAttempts = [];

after(() => {
  for (const attempt of createdAttempts) {
    const index = localCodingAttempts.indexOf(attempt);
    if (index >= 0) localCodingAttempts.splice(index, 1);
  }
});

test('analytics includes only the current user local coding submissions', async () => {
  const challenge = getLocalCodingChallengeById('local-coding-1');
  const ownAttempt = {
    _id: 'local-attempt-profile-test',
    user: 'profile-test-user',
    challenge: challenge._id,
    language: 'javascript',
    status: 'accepted',
    score: 100,
    runtimeMs: 8,
    createdAt: '2026-01-01T00:00:00.000Z',
  };
  const otherAttempt = {
    ...ownAttempt,
    _id: 'local-attempt-other-user',
    user: 'another-user',
  };
  localCodingAttempts.push(ownAttempt, otherAttempt);
  createdAttempts.push(ownAttempt, otherAttempt);

  const analytics = await getUserAnalytics('profile-test-user');

  assert.equal(analytics.codingHistory.length, 1);
  assert.equal(analytics.codingHistory[0].challenge, challenge.title);
  assert.equal(analytics.codingHistory[0].score, 100);
  assert.equal(analytics.summary.totalCodingAttempts, 1);
});
