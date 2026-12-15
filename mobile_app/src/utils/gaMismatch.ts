export interface GaMismatchResult {
  severity: 'moderate' | 'high';
  diffDays: number;
  diffWeeks: number;
  docGaDays: number;
  expectedGaDays: number;
  docTrimester: 1 | 2 | 3;
  expectedTrimester: 1 | 2 | 3;
  message: string;
}

const DAY_IN_MS = 24 * 60 * 60 * 1000;

function parseDateToUtcMidnight(dateStr: string | null | undefined): number | null {
  if (!dateStr) return null;
  const trimmed = dateStr.trim();
  const isoMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) {
    const ms = Date.UTC(Number(isoMatch[1]), Number(isoMatch[2]) - 1, Number(isoMatch[3]));
    return Number.isFinite(ms) ? ms : null;
  }
  const dmyMatch = trimmed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (dmyMatch) {
    const ms = Date.UTC(Number(dmyMatch[3]), Number(dmyMatch[2]) - 1, Number(dmyMatch[1]));
    return Number.isFinite(ms) ? ms : null;
  }
  return null;
}

export function getTrimesterFromGaDays(gaDays: number): 1 | 2 | 3 {
  if (gaDays < 98) return 1;
  if (gaDays < 196) return 2;
  return 3;
}

export function formatGaWeeksDays(gaDays: number): string {
  const safe = Math.max(0, Math.round(gaDays));
  const w = Math.floor(safe / 7);
  const d = safe % 7;
  return `${w}w${d}d`;
}

export function computeExpectedGaDays(
  eddIso: string | null | undefined,
  visitDateStr?: string | null,
): number | null {
  const eddMs = parseDateToUtcMidnight(eddIso);
  if (eddMs === null) return null;

  const refMs =
    parseDateToUtcMidnight(visitDateStr) ??
    (() => {
      const now = new Date();
      return Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
    })();

  const expected = 280 - Math.round((eddMs - refMs) / DAY_IN_MS);
  if (expected < 14 || expected > 310) return null;
  return expected;
}

export function evaluateGaMismatch(
  docGaDays: number | null,
  expectedGaDays: number | null,
): GaMismatchResult | null {
  if (
    docGaDays === null ||
    expectedGaDays === null ||
    !Number.isFinite(docGaDays) ||
    !Number.isFinite(expectedGaDays) ||
    docGaDays <= 0 ||
    expectedGaDays <= 0
  ) {
    return null;
  }

  const diffDays = Math.abs(Math.round(docGaDays) - Math.round(expectedGaDays));
  if (diffDays <= 14) return null;

  const docTrimester = getTrimesterFromGaDays(docGaDays);
  const expectedTrimester = getTrimesterFromGaDays(expectedGaDays);
  const severity: 'moderate' | 'high' =
    diffDays >= 28 || docTrimester !== expectedTrimester ? 'high' : 'moderate';
  const diffWeeks = Math.round((diffDays / 7) * 10) / 10;

  return {
    severity,
    diffDays,
    diffWeeks,
    docGaDays: Math.round(docGaDays),
    expectedGaDays: Math.round(expectedGaDays),
    docTrimester,
    expectedTrimester,
    message: `Hồ sơ thai kỳ dự kiến ${formatGaWeeksDays(expectedGaDays)} (Quý ${expectedTrimester}), nhưng phiếu siêu âm ghi nhận ${formatGaWeeksDays(docGaDays)} (Quý ${docTrimester}) — chênh lệch ${diffWeeks} tuần (${diffDays} ngày). Hãy kiểm tra lại đúng phiếu khám trước khi gửi.`,
  };
}
