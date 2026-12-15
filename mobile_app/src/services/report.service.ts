import { fetchWithTimeout, isUuid, requestAuthenticated, type GrowthStandard } from './api';

const REPORT_TIMEOUT_MS = 30_000;
const DEFAULT_REPORT_STANDARD: GrowthStandard = 'intergrowth_21st';

type PatientReport = {
  pdf: ArrayBuffer;
  savedOnServer: boolean;
};

export async function fetchReportProfileId(): Promise<string | null> {
  return requestAuthenticated('/pregnancy-profiles/active', { headers: { Accept: 'application/json' } }, async (response) => {
    if (response.status === 404) return null;
    if (!response.ok) throw new Error('Unable to load pregnancy profile');

    const profile: { data?: { id?: string } } = await response.json();
    const profileId = profile.data?.id;
    if (!profileId || !isUuid(profileId)) throw new Error('Invalid pregnancy profile');
    return profileId;
  });
}

async function readPdf(response: Response): Promise<ArrayBuffer> {
  if (!response.ok) throw new Error('Unable to download report');

  const pdf = await response.arrayBuffer();
  const header = new Uint8Array(pdf, 0, Math.min(pdf.byteLength, 5));
  if (String.fromCharCode(...header) !== '%PDF-') throw new Error('Invalid PDF response');
  return pdf;
}

export function previewPatientReport(profileId: string, standard: GrowthStandard = DEFAULT_REPORT_STANDARD): Promise<ArrayBuffer> {
  const path = `/records/${encodeURIComponent(profileId)}/export-pdf/download`;
  return requestAuthenticated(
    `${path}?standard=${standard}&report_type=patient`,
    { headers: { Accept: 'application/pdf' } },
    readPdf,
    REPORT_TIMEOUT_MS,
  );
}

export async function exportPatientReport(profileId: string, standard: GrowthStandard = DEFAULT_REPORT_STANDARD): Promise<PatientReport> {
  const savedReport = await requestAuthenticated(
    `/records/${encodeURIComponent(profileId)}/export-pdf`,
    {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ standard, report_type: 'patient' }),
    },
    async (response) => {
      if (response.status === 503) return null;
      if (!response.ok) throw new Error('Unable to export report');

      const report: { report_type?: string; pregnancy_profile_id?: string; download_url?: string } = await response.json();
      if (report.report_type !== 'patient' || report.pregnancy_profile_id !== profileId) {
        throw new Error('Unexpected report');
      }
      return report;
    },
    REPORT_TIMEOUT_MS,
  );

  const signedUrl = savedReport?.download_url;
  if (signedUrl && /^https?:\/\//i.test(signedUrl)) {
    try {
      // The signed URL authorizes this request without the PreCare session token.
      const response = await fetchWithTimeout(signedUrl, { headers: { Accept: 'application/pdf' } });
      return { pdf: await readPdf(response), savedOnServer: true };
    } catch {
      // The authenticated stream also works when the storage host is unreachable from the phone.
    }
  }

  return { pdf: await previewPatientReport(profileId, standard), savedOnServer: savedReport !== null };
}
