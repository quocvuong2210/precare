const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');

const file = fs.readFileSync(path.join(__dirname, '../src/utils/fetalGrowth.ts'), 'utf8');
const compiled = ts.transpileModule(file, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;
const context = { exports: {} };
vm.runInNewContext(compiled, context);
const { formatGrowthDifference, getClinicalResult, getGrowthDayAtPosition, getGrowthHorizon, getGrowthLineValue, getGrowthMeasurements, getGrowthPercentiles, getGrowthPosition, getGrowthViewport, getGrowthWarningLevel, getVerifiedTrajectoryDetails, pickPercentileAtVerticalPosition, selectGrowthReferences, splitGrowthReferences } = context.exports;

function checkup(id, date, gaDays, biometric) {
  return {
    id,
    checkup_date: date,
    created_at: `${date}T09:00:00Z`,
    gestational_age: { days: gaDays, trimester: 2 },
    biometric_data: biometric,
  };
}

function point(standard, gaDays, p10, p90) {
  return { standard, metric: 'efw', ga_days: gaDays, unit: 'g', p10, p90, version: 'v1.0' };
}

function curve(standard, points) {
  return { standard, metric: 'efw', unit: 'g', points, version: 'v1.0' };
}

test('each metric uses verified checkups and keeps distinct measurements in the same week', () => {
  const first = checkup('first', '2026-06-01', 141, {
    status: 'verified', efw: 350, bpd: 48, hc: 177, ac: 152, fl: 33,
  });
  const second = checkup('second', '2026-06-03', 143, { status: 'verified', efw: 365, hc: 181 });
  const pending = checkup('pending', '2026-06-05', 145, { status: 'pending_verification', efw: 370, hc: 183 });
  const invalid = checkup('invalid', '2026-06-06', 146, { status: 'verified', efw: 0, hc: NaN });
  const rows = [second, pending, invalid, first];

  assert.deepEqual(Array.from(getGrowthMeasurements(rows, 'efw'), ({ id, gaDays, value }) => [id, gaDays, value]), [
    ['first', 141, 350],
    ['second', 143, 365],
  ]);
  assert.deepEqual(Array.from(getGrowthMeasurements(rows, 'hc'), ({ value }) => value), [177, 181]);
  for (const [metric, expected] of [['bpd', 48], ['ac', 152], ['fl', 33]]) {
    assert.deepEqual(Array.from(getGrowthMeasurements(rows, metric), ({ value }) => value), [expected]);
  }
  assert.equal(rows[0].id, 'second');
});

test('keeps one reference band across the week-22 boundary without filling missing days', () => {
  const hadlock = curve('hadlock', [
    point('hadlock', 142, 470, 641),
    point('hadlock', 153, 580, 780),
    point('hadlock', 154, 590, 795),
    point('hadlock', 155, 600, 810),
  ]);
  const intergrowth = curve('intergrowth_21st', [
    point('intergrowth_21st', 154, 412, 560),
    { ...point('intergrowth_21st', 155, 420, 580), unit: 'mm' },
    point('intergrowth_21st', 157, 450, 580),
  ]);
  const band = selectGrowthReferences('efw', [{ gaDays: 142 }, { gaDays: 154 }], intergrowth, hadlock);
  assert.equal(band.get(154).p10, 590);
  assert.equal(band.get(157), undefined);
  assert.ok([...band.values()].every(({ standard }) => standard === 'hadlock'));
  assert.deepEqual(Array.from(splitGrowthReferences(band), (segment) => Array.from(segment, (point) => point.ga_days)), [
    [142],
    [153, 154, 155],
  ]);

  const preferred = selectGrowthReferences('efw', [{ gaDays: 154 }], intergrowth, hadlock);
  assert.equal(preferred.get(154).standard, 'intergrowth_21st');
  assert.equal(preferred.get(155), undefined);
  assert.equal(preferred.get(156), undefined);
  assert.equal(preferred.get(157).standard, 'intergrowth_21st');
  assert.equal(selectGrowthReferences('efw', [], null, null).size, 0);
});

test('includes both boundaries in the displayed reference range', () => {
  const band = point('intergrowth_21st', 154, 412, 560);
  assert.equal(getGrowthPosition(411.99, band), 'below');
  assert.equal(getGrowthPosition(412, band), 'within');
  assert.equal(getGrowthPosition(560, band), 'within');
  assert.equal(getGrowthPosition(560.01, band), 'above');
});

test('uses the newest saved result for the exact visit and biometric record', () => {
  const measurement = { id: 'visit', biometricDataId: 'current-biometric' };
  const result = getClinicalResult([
    { checkup_id: 'visit', biometric_data_id: 'old-biometric', warning_level: 'green' },
    { checkup_id: 'previous-visit', biometric_data_id: 'current-biometric', warning_level: 'yellow' },
    { checkup_id: 'visit', biometric_data_id: 'current-biometric', warning_level: 'red' },
    { checkup_id: 'visit', biometric_data_id: 'current-biometric', warning_level: 'green' },
  ], measurement);

  assert.equal(result.warning_level, 'red');
  assert.equal(getClinicalResult([result], { ...measurement, biometricDataId: 'missing' }), undefined);
});

test('derives P5 and P95 from both linear and log-normal LMS references', () => {
  const linear = { ...point('hadlock', 142, 87, 113), p50: 100, l_value: 1, m_value: 100, s_value: 0.1 };
  const logarithmic = { ...linear, l_value: 0 };
  const normal = getGrowthPercentiles(linear);
  const logNormal = getGrowthPercentiles(logarithmic);
  assert.ok(Math.abs(normal.p5 - 83.55146373048528) < 1e-8);
  assert.equal(normal.p50, 100);
