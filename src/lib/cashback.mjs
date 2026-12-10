/**
 * UMR cashback rules transcribed from the supplied UMR Brochure.
 * This pure helper is not connected to production records, payouts, or frontend inputs.
 */
export const CASHBACK_POLICY_VERSION = 'umr-brochure-tier-table-v1';
export const MIN_VIDEO_ON_MINUTES = 40;

export const PACKAGE_CASHBACK_RULES = Object.freeze({
  habit_8_day: Object.freeze({ feePaise: 79900, maxSessions: 8, bands: [[0, 4, 0], [5, 6, 50], [7, 8, 90]] }),
  habit_12_day: Object.freeze({ feePaise: 99900, maxSessions: 12, bands: [[0, 6, 0], [7, 10, 50], [11, 12, 90]] }),
  habit_24_day: Object.freeze({ feePaise: 189900, maxSessions: 24, bands: [[0, 12, 0], [14, 20, 50], [21, 24, 90]] }),
});

/**
 * Applies the brochure's session-validity requirement conservatively.
 * `facilitatorMarkedPresent` must come from a facilitator record; video minutes must
 * come from verified evidence, never from a client timer or meeting-link click.
 */
export function evaluateSessionValidity({ facilitatorMarkedPresent, videoOnMinutes, videoEvidenceVerified }) {
  if (facilitatorMarkedPresent === false) return 'invalid';
  if (facilitatorMarkedPresent !== true || videoEvidenceVerified !== true || !Number.isFinite(videoOnMinutes)) {
    return 'pending_verification';
  }
  return videoOnMinutes >= MIN_VIDEO_ON_MINUTES ? 'valid' : 'invalid';
}

/**
 * Evaluates only a backend-derived count of verified valid sessions.
 * `evidenceComplete` must be false if any session needed for calculation is awaiting
 * facilitator/video verification. Never pass a client-submitted count here.
 */
export function evaluateCashback({ packageCode, validAttendanceCount, evidenceComplete }) {
  const rule = Object.hasOwn(PACKAGE_CASHBACK_RULES, packageCode) ? PACKAGE_CASHBACK_RULES[packageCode] : undefined;
  if (!rule || !Number.isInteger(validAttendanceCount) || validAttendanceCount < 0 || validAttendanceCount > (rule?.maxSessions ?? 0)) {
    return { status: 'manual_review', percentage: null, refundPaise: null, policyVersion: CASHBACK_POLICY_VERSION };
  }
  if (evidenceComplete !== true) {
    return { status: 'pending_verification', percentage: null, refundPaise: null, policyVersion: CASHBACK_POLICY_VERSION };
  }

  const band = rule.bands.find(([minimum, maximum]) => validAttendanceCount >= minimum && validAttendanceCount <= maximum);
  if (!band) {
    // The brochure has no Habit 24-Day tier for 13 sessions. Do not infer one.
    return { status: 'manual_review', percentage: null, refundPaise: null, policyVersion: CASHBACK_POLICY_VERSION };
  }

  const percentage = band[2];
  const refundPaise = Math.round(rule.feePaise * percentage / 100);
  return {
    status: percentage === 0 ? 'not_eligible' : 'eligible',
    percentage,
    refundPaise,
    policyVersion: CASHBACK_POLICY_VERSION,
  };
}
