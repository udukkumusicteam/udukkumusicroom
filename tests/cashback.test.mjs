import test from 'node:test';
import assert from 'node:assert/strict';
import { CASHBACK_POLICY_VERSION, MIN_VIDEO_ON_MINUTES, evaluateCashback, evaluateSessionValidity } from '../src/lib/cashback.mjs';

test('applies Habit 8-Day brochure attendance tiers and published price', () => {
  assert.deepEqual(evaluateCashback({ packageCode: 'habit_8_day', validAttendanceCount: 4, evidenceComplete: true }), {
    status: 'not_eligible', percentage: 0, refundPaise: 0, policyVersion: CASHBACK_POLICY_VERSION,
  });
  assert.equal(evaluateCashback({ packageCode: 'habit_8_day', validAttendanceCount: 5, evidenceComplete: true }).refundPaise, 39950);
  assert.equal(evaluateCashback({ packageCode: 'habit_8_day', validAttendanceCount: 8, evidenceComplete: true }).refundPaise, 71910);
});

test('applies Habit 12-Day tiers at 50% and 90% of the brochure price', () => {
  assert.equal(evaluateCashback({ packageCode: 'habit_12_day', validAttendanceCount: 6, evidenceComplete: true }).status, 'not_eligible');
  assert.equal(evaluateCashback({ packageCode: 'habit_12_day', validAttendanceCount: 7, evidenceComplete: true }).refundPaise, 49950);
  assert.equal(evaluateCashback({ packageCode: 'habit_12_day', validAttendanceCount: 12, evidenceComplete: true }).refundPaise, 89910);
});

test('holds unlisted Habit 24-Day count 13 for manual review', () => {
  assert.deepEqual(evaluateCashback({ packageCode: 'habit_24_day', validAttendanceCount: 13, evidenceComplete: true }), {
    status: 'manual_review', percentage: null, refundPaise: null, policyVersion: CASHBACK_POLICY_VERSION,
  });
  assert.equal(evaluateCashback({ packageCode: 'habit_24_day', validAttendanceCount: 14, evidenceComplete: true }).refundPaise, 94950);
  assert.equal(evaluateCashback({ packageCode: 'habit_24_day', validAttendanceCount: 24, evidenceComplete: true }).refundPaise, 170910);
});

test('withholds a calculation while required attendance evidence is pending', () => {
  assert.equal(evaluateCashback({ packageCode: 'habit_12_day', validAttendanceCount: 12, evidenceComplete: false }).status, 'pending_verification');
  assert.equal(evaluateCashback({ packageCode: 'unknown', validAttendanceCount: 12, evidenceComplete: true }).status, 'manual_review');
  assert.equal(evaluateCashback({ packageCode: 'habit_8_day', validAttendanceCount: 9, evidenceComplete: true }).status, 'manual_review');
});

test('requires verified facilitator attendance and at least 40 verified video-on minutes', () => {
  assert.equal(MIN_VIDEO_ON_MINUTES, 40);
  assert.equal(evaluateSessionValidity({ facilitatorMarkedPresent: true, videoOnMinutes: 40, videoEvidenceVerified: true }), 'valid');
  assert.equal(evaluateSessionValidity({ facilitatorMarkedPresent: true, videoOnMinutes: 39, videoEvidenceVerified: true }), 'invalid');
  assert.equal(evaluateSessionValidity({ facilitatorMarkedPresent: true, videoOnMinutes: 40, videoEvidenceVerified: false }), 'pending_verification');
  assert.equal(evaluateSessionValidity({ facilitatorMarkedPresent: undefined, videoOnMinutes: undefined, videoEvidenceVerified: false }), 'pending_verification');
  assert.equal(evaluateSessionValidity({ facilitatorMarkedPresent: false, videoOnMinutes: 0, videoEvidenceVerified: true }), 'invalid');
});
