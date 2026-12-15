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
const { formatGrowthDifference, getClinicalResult, getGrowthDayAtPosition, getGrowthHorizon, getGrowthLineValue, getGrowthMeasurementLevel, getGrowthMeasurements, getGrowthPercentiles, getGrowthPosition, getGrowthReviewLevel, getGrowthTimeline, getGrowthViewport, getSharedReferenceDays, getSharedReferenceWindow, getVerifiedTrajectoryDetails, indexGrowthReference, pickPercentileAtVerticalPosition, splitGrowthReferences } = context.exports;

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
  const intergrowth = curve('intergrowth_21st', [
    point('hadlock', 142, 470, 641),
    point('intergrowth_21st', 154, 412, 560),
    { ...point('intergrowth_21st', 155, 420, 580), unit: 'mm' },
    point('intergrowth_21st', 157, 450, 580),
  ]);
  const band = indexGrowthReference('efw', intergrowth);
  assert.equal(band.get(142), undefined);
  assert.equal(band.get(154).p10, 412);
  assert.equal(band.get(155), undefined);
  assert.equal(band.get(156), undefined);
  assert.deepEqual(Array.from(splitGrowthReferences(band), (segment) => Array.from(segment, (point) => point.ga_days)), [
    [154],
    [157],
  ]);
  assert.equal(indexGrowthReference('efw', null).size, 0);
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
  assert.ok(Math.abs(normal.p95 - 116.44853626951472) < 1e-8);
  assert.ok(Math.abs(logNormal.p95 - 117.87863151706772) < 1e-6);
  assert.equal(getGrowthPercentiles({ ...linear, s_value: 0 }), undefined);
});

test('reference horizon rolls forward by two weeks without changing when a scan is selected', () => {
  const measurements = [{ gaDays: 234 }, { gaDays: 205 }];
  assert.equal(getGrowthHorizon(280, measurements), 294);
  assert.equal(getGrowthHorizon(287, measurements), 301);
  assert.equal(getGrowthHorizon(undefined, measurements), 248);

  const references = new Map([234, 294, 295].map((days) => [days, point('hadlock', days, 470, 641)]));
  const shown = splitGrowthReferences(references, getGrowthHorizon(280, measurements));
  assert.deepEqual(Array.from(shown, (segment) => segment[0].ga_days), [234, 294]);
});

test('measurement color follows the reference range and clinical review preserves the saved warning', () => {
  assert.equal(getGrowthMeasurementLevel('within'), 'green');
  assert.equal(getGrowthMeasurementLevel('above'), 'red');
  assert.equal(getGrowthMeasurementLevel('below'), 'yellow');
  assert.equal(getGrowthMeasurementLevel(undefined), undefined);
  assert.equal(getGrowthReviewLevel('green'), undefined);
  assert.equal(getGrowthReviewLevel('yellow'), 'yellow');
  assert.equal(getGrowthReviewLevel('red', true), 'red');
});

test('zoom keeps the selected age visible, respects chart edges, and resets to the full range', () => {
  const viewport = (focus, zoom, first = 98, last = 286) => {
    const { startDay, endDay } = getGrowthViewport(first, last, focus, zoom);
    return [startDay, endDay];
  };
  assert.deepEqual(viewport(224, 1), [98, 286]);
  assert.deepEqual(viewport(224, 2), [177, 271]);
  assert.deepEqual(viewport(224, 4), [201, 248]);
  assert.deepEqual(viewport(98, 4), [98, 145]);
  assert.deepEqual(viewport(286, 4), [239, 286]);
  assert.deepEqual(viewport(150, 4, 146, 158), [149, 152]);
  assert.deepEqual(viewport(224, 16), [218, 230]);
  assert.deepEqual(viewport(224, 32), [221, 227]);
  assert.deepEqual(viewport(149, 32, 146, 158), [148, 151]);
  assert.deepEqual(viewport(286, 32), [280, 286]);
});

test('the five bands share the continuous reference window, with earlier scans still selectable', () => {
  const visits = [{ gaDays: 112 }, { gaDays: 140 }, { gaDays: 161 }];
  const { startDay, endDay, throughGaDays } = getGrowthTimeline(182, visits);
  assert.deepEqual([startDay, endDay, throughGaDays], [98, 196, 196]);

  const referenceCurve = (firstDay) =>
    new Map(Array.from({ length: 201 - firstDay }, (_, index) => {
      const day = firstDay + index;
      return [day, point('intergrowth_21st', day, 500, 700)];
    }));
  const curves = [referenceCurve(154), ...Array.from({ length: 4 }, () => referenceCurve(98))];
  const shared = getSharedReferenceDays(curves);
  assert.equal(shared.has(153), false);
  const comparison = getSharedReferenceWindow(shared, 161, throughGaDays);
  assert.deepEqual([comparison.startDay, comparison.endDay], [154, 196]);
  const zoomed = getGrowthViewport(comparison.startDay, comparison.endDay, 161, 2);
  assert.deepEqual([zoomed.startDay, zoomed.endDay], [154, 175]);
  assert.equal(getSharedReferenceWindow(shared, 140, throughGaDays), undefined);

  curves[2].set(165, point('hadlock', 165, 500, 700));
  const sharedWithGap = getSharedReferenceDays(curves);
  assert.equal(sharedWithGap.has(165), false);
  const untilGap = getSharedReferenceWindow(sharedWithGap, 161, throughGaDays);
  assert.deepEqual([untilGap.startDay, untilGap.endDay], [154, 164]);
});

test('the shared time axis preserves measurements outside the usual chart range', () => {
  const timeline = getGrowthTimeline(154, [{ gaDays: 91 }, { gaDays: 173 }]);
  assert.deepEqual([timeline.startDay, timeline.endDay, timeline.throughGaDays], [91, 173, 168]);
});

test('a chart touch uses only the horizontal position and snaps to an exact gestational day', () => {
  assert.equal(getGrowthDayAtPosition(0, 300, 224, 230), 224);
  assert.equal(getGrowthDayAtPosition(74, 300, 224, 230), 225);
  assert.equal(getGrowthDayAtPosition(76, 300, 224, 230), 226);
  assert.equal(getGrowthDayAtPosition(300, 300, 224, 230), 230);
  assert.equal(getGrowthDayAtPosition(310, 300, 224, 230), 230);
  assert.equal(getGrowthDayAtPosition(40, 0, 224, 230), undefined);
});

test('the comparison marker follows the drawn line only between confirmed scans', () => {
  const points = [
    { id: 'early', gaDays: 220, value: 250 },
    { id: 'early-second', gaDays: 220, value: 260 },
    { id: 'late', gaDays: 230, value: 290 },
  ];
  assert.equal(getGrowthLineValue(points, 219), undefined);
  assert.equal(getGrowthLineValue(points, 231), undefined);
  assert.equal(getGrowthLineValue([points[0]], 221), undefined);
  assert.equal(getGrowthLineValue(points, 220).value, 260);
  assert.equal(getGrowthLineValue(points, 220, 'early').value, 250);
  assert.equal(getGrowthLineValue(points, 230).isMeasured, true);
  const mid = getGrowthLineValue(points, 225);
  assert.equal(mid.value, 275);
  assert.equal(mid.isMeasured, false);
  assert.equal(formatGrowthDifference(mid.value, 280, false, 'mm'), 'Thấp hơn 5 mm');
  assert.equal(formatGrowthDifference(mid.value, 270, false, 'mm'), 'Cao hơn 5 mm');
  assert.equal(formatGrowthDifference(mid.value, 275, false, 'mm'), 'Gần bằng mốc');
});

test('trajectory trend requires both verified visits and an unchanged LMS standard', () => {
  const earlier = { id: 'visit-a', biometricDataId: 'bio-a', gaDays: 196, date: '2026-06-01', value: 1175 };
  const later = { id: 'visit-b', biometricDataId: 'bio-b', gaDays: 224, date: '2026-06-29', value: 1620 };
  const prior = { biometric_data_id: 'bio-a', checkup_id: 'visit-a', ga_days: 196, checkup_date: earlier.date, value: 1175, percentile: 63 };
  const current = {
    biometric_data_id: 'bio-b', checkup_id: 'visit-b', ga_days: 224, checkup_date: later.date, value: 1620,
    percentile: 38, delta_value_from_prev: 445, delta_percentile_from_prev: -25, is_trajectory_drop_alert: true,
  };
  const trajectory = { metric: 'efw', standard: 'intergrowth_21st', lms_version: 'v1.0', measurements: [prior, current] };
  const references = new Map([
    [196, point('intergrowth_21st', 196, 930, 1280)],
    [224, point('intergrowth_21st', 224, 1480, 2050)],
  ]);

  const joined = getVerifiedTrajectoryDetails(trajectory, later, [earlier, later], references);
  assert.equal(joined.percentile, 38);
  assert.equal(joined.previousPercentile, 63);
  assert.equal(joined.deltaPercentile, -25);
  assert.equal(joined.deltaValue, 445);
  assert.equal(joined.dropAlert, true);
  const position = getGrowthPosition(later.value, references.get(later.gaDays));
  assert.equal(getGrowthMeasurementLevel(position), 'green');
  assert.equal(getGrowthReviewLevel('green', joined.dropAlert), 'yellow');
  assert.equal(getGrowthReviewLevel('red', joined.dropAlert), 'red');

  const pendingPredecessor = getVerifiedTrajectoryDetails(trajectory, later, [later], references);
  assert.equal(pendingPredecessor.percentile, 38);
  assert.equal(pendingPredecessor.previousPercentile, null);
  assert.equal(pendingPredecessor.deltaPercentile, null);
  assert.equal(pendingPredecessor.dropAlert, false);
  assert.equal(getVerifiedTrajectoryDetails(trajectory, { ...later, value: 1600 }, [earlier, later], references), undefined);

  references.set(196, point('hadlock', 196, 850, 1220));
  const mixedReferences = getVerifiedTrajectoryDetails(trajectory, later, [earlier, later], references);
  assert.equal(mixedReferences.deltaPercentile, null);
  assert.equal(mixedReferences.dropAlert, false);

  references.set(224, point('hadlock', 224, 1450, 2000));
  assert.equal(getVerifiedTrajectoryDetails(trajectory, later, [earlier, later], references), undefined);
});

test('chart JSX places rendered text inside a Text component', () => {
  for (const name of ['screens/ChartsScreen.tsx', 'components/FetalGrowthChart.tsx']) {
    const source = ts.createSourceFile(
      name, fs.readFileSync(path.join(__dirname, '../src', name), 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX,
    );
    const visit = (node) => {
      if (ts.isJsxText(node)) {
        const lines = node.getFullText(source).split(/\r?\n/);
        const visible = lines.map((line, index) => {
          const leftTrimmed = index === 0 ? line : line.trimStart();
          return index === lines.length - 1 ? leftTrimmed : leftTrimmed.trimEnd();
        }).filter(Boolean).join(' ');
        if (visible) {
          const tag = ts.isJsxElement(node.parent) ? node.parent.openingElement.tagName.getText(source) : '<fragment>';
          const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));
          assert.ok(['Text', 'SvgText'].includes(tag), `${name}:${line + 1} raw text in ${tag}`);
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
});

test('vertical guide comparison picks upper, median or lower percentile without moving to prior days', () => {
  const ys = { p95: 60, p50: 120, p5: 180 };
  assert.equal(pickPercentileAtVerticalPosition(45, ys), 'p95');
  assert.equal(pickPercentileAtVerticalPosition(115, ys), 'p50');
  assert.equal(pickPercentileAtVerticalPosition(175, ys), 'p5');
  assert.equal(pickPercentileAtVerticalPosition(Number.NaN, ys), undefined);

  const chartSource = fs.readFileSync(path.join(__dirname, '../src/components/FetalGrowthChart.tsx'), 'utf8');
  assert.equal(chartSource.includes('getGrowthDayAtPosition'), false);
  assert.equal(chartSource.includes('GROWTH_PERCENTILE_KEYS'), false);
  assert.equal(chartSource.includes('pickPercentileAtVerticalPosition'), false);
});

