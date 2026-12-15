import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseGestationalAgeDays,
  evaluateNonLmsMetric,
  formatStandardRange,
  formatPercentileLabel,
  computeExpectedGaDays,
  evaluateGaMismatch,
} from './biometricReference.ts';

test('parseGestationalAgeDays parses Vietnamese, English, and shorthand formats', () => {
  assert.equal(parseGestationalAgeDays('32 tuần 2 ngày'), 226);
  assert.equal(parseGestationalAgeDays('12w 0d'), 84);
  assert.equal(parseGestationalAgeDays('32w2d'), 226);
  assert.equal(parseGestationalAgeDays('32 tuần'), 224);
  assert.equal(parseGestationalAgeDays('32+2'), 226);
  assert.equal(parseGestationalAgeDays(''), null);
  assert.equal(parseGestationalAgeDays('   '), null);
  assert.equal(parseGestationalAgeDays('không rõ'), null);
});

test('evaluateNonLmsMetric evaluates FHR across gestational age windows', () => {
  const early = evaluateNonLmsMetric('FHR', 35, 130);
  assert.equal(early.standardRange, 'Chưa ổn định (< 6 tuần)');
  assert.equal(early.alertMessage, null);

  const w8 = evaluateNonLmsMetric('FHR', 56, 170);
  assert.equal(w8.standardRange, '90 - 180 bpm');
  assert.equal(w8.badge, 'Bình thường');
  assert.equal(w8.alertMessage, null);

  const w32Low = evaluateNonLmsMetric('FHR', 226, 105);
  assert.equal(w32Low.standardRange, '110 - 160 bpm');
  assert.equal(w32Low.badge, 'Cảnh báo');
  assert.notEqual(w32Low.alertMessage, null);

  const unmeasured = evaluateNonLmsMetric('FHR', 226, 0);
  assert.equal(unmeasured.standardRange, '110 - 160 bpm');
  assert.equal(unmeasured.badge, '--');
  assert.equal(unmeasured.alertMessage, null);
});

test('evaluateNonLmsMetric evaluates AFI across gestational age windows', () => {
  const w10 = evaluateNonLmsMetric('AFI', 70, 0);
  assert.equal(w10.standardRange, 'Không áp dụng (Quý 1)');
  assert.equal(w10.alertMessage, null);

  const w32Low = evaluateNonLmsMetric('AFI', 226, 3.0);
  assert.equal(w32Low.standardRange, '5.0 - 24.0 cm');
  assert.equal(w32Low.badge, 'Cảnh báo');
  assert.notEqual(w32Low.alertMessage, null);

  const w32Normal = evaluateNonLmsMetric('AFI', 226, 13.5);
  assert.equal(w32Normal.standardRange, '5.0 - 24.0 cm');
  assert.equal(w32Normal.badge, 'Bình thường');
  assert.equal(w32Normal.alertMessage, null);
});

test('evaluateNonLmsMetric evaluates NT across gestational age windows', () => {
  const w12High = evaluateNonLmsMetric('NT', 84, 3.2);
  assert.equal(w12High.standardRange, '< 3.0 mm');
  assert.equal(w12High.badge, 'Cảnh báo');
  assert.notEqual(w12High.alertMessage, null);

  const w32 = evaluateNonLmsMetric('NT', 226, 0);
  assert.equal(w32.standardRange, 'Ngoài cửa sổ đo (11–13w6d)');
  assert.equal(w32.badge, '--');
  assert.equal(w32.alertMessage, null);

  const w32Abnormal = evaluateNonLmsMetric('NT', 226, 3.5);
  assert.equal(w32Abnormal.standardRange, 'Ngoài cửa sổ đo (11–13w6d)');
  assert.equal(w32Abnormal.badge, 'Cảnh báo');
  assert.notEqual(w32Abnormal.alertMessage, null);
});

test('formatStandardRange and formatPercentileLabel format LMS outputs', () => {
  assert.equal(formatStandardRange(74.5, 85.9, 'mm'), '74.5 - 85.9 mm');
  assert.equal(formatStandardRange(1750, 2250, 'g'), '1,750 - 2,250 g');
  assert.equal(formatPercentileLabel(49.4, 1950), '49th percentile');
  assert.equal(formatPercentileLabel(null, 1950), '--');
  assert.equal(formatPercentileLabel(50, 0), '--');
});

test('computeExpectedGaDays and evaluateGaMismatch flag trimester and >14d discrepancies', () => {
  // EDD 2027-06-24, visit date 2026-12-15 -> ~191 days left -> ~89 days GA (12w5d, Quý 1)
  const expected = computeExpectedGaDays('2027-06-24', '2026-12-15');
  assert.equal(expected, 89);

  // Within <= 14 days -> no mismatch
  assert.equal(evaluateGaMismatch(95, 89), null);

  // Quý 3 scan (224 days, 32w0d) on Quý 1 profile (89 days, 12w5d) -> high severity
  const mismatch = evaluateGaMismatch(224, 89);
  assert.notEqual(mismatch, null);
  assert.equal(mismatch?.severity, 'high');
  assert.equal(mismatch?.docTrimester, 3);
  assert.equal(mismatch?.expectedTrimester, 1);

  // Same trimester, 16 days diff -> moderate severity
  const moderate = evaluateGaMismatch(170, 154);
  assert.equal(moderate?.severity, 'moderate');
});
