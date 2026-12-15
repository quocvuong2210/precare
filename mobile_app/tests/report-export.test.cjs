const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const profileId = '4fbfdafa-5856-4b99-a34b-dd60c1e504ae';
const signedUrl = 'https://storage.example.test/report.pdf?X-Amz-Signature=synthetic';
const reportPath = `/records/${profileId}/export-pdf`;
const pdfFixture = '%PDF-1.4\n%%EOF';

function compile(filename) {
  return ts.transpileModule(fs.readFileSync(path.join(__dirname, '../src/services', filename), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
}

const apiCode = compile('api.ts');
const reportCode = compile('report.service.ts');

function setup(respond) {
  const requests = [];
  const context = {
    exports: {}, AbortController, setTimeout, clearTimeout, console,
    require: (name) => {
      if (name === 'react-native') return { Platform: { OS: 'android' } };
      if (name === 'expo-secure-store') return { getItemAsync: async () => null };
      return {};
    },
    fetch: async (url, options) => {
      requests.push({ url, options });
      return respond(url, options);
    },
  };
  vm.runInNewContext(apiCode, context);
  const api = context.exports;
  api.currentAccessToken = 'synthetic-token';

  const service = { exports: {}, require: () => api };
  vm.runInNewContext(reportCode, service);
  return { reports: service.exports, requests };
}

function savedReport(reportType = 'patient', id = profileId) {
  return Response.json({ report_type: reportType, pregnancy_profile_id: id, download_url: signedUrl });
}

test('uses the authenticated active pregnancy and handles a missing profile', async () => {
  const { reports, requests } = setup(() => Response.json({ data: { id: profileId } }));
  assert.equal(await reports.fetchReportProfileId(), profileId);
  assert.ok(requests[0].url.endsWith('/pregnancy-profiles/active'));
  assert.equal(requests[0].options.headers.Authorization, 'Bearer synthetic-token');
  const missing = setup(() => new Response(null, { status: 404 }));
  assert.equal(await missing.reports.fetchReportProfileId(), null);
});

test('exports the patient template with the selected standard and sends no bearer token to storage', async () => {
  const { reports, requests } = setup((url) => url === signedUrl ? new Response(pdfFixture) : savedReport());
  const result = await reports.exportPatientReport(profileId, 'hadlock');
  assert.equal(result.savedOnServer, true);
  assert.equal(Buffer.from(result.pdf).toString(), pdfFixture);
  assert.ok(requests[0].url.endsWith(reportPath));
  assert.equal(requests[0].options.method, 'POST');
  assert.equal(requests[0].options.headers.Authorization, 'Bearer synthetic-token');
  assert.deepEqual(JSON.parse(requests[0].options.body), { standard: 'hadlock', report_type: 'patient' });
  assert.equal(requests[1].url, signedUrl);
  assert.equal(requests[1].options.headers.Authorization, undefined);
});

test('falls back to the authenticated patient stream when storage cannot save or serve the PDF', async () => {
  for (const storageSaved of [true, false]) {
    const { reports, requests } = setup((url) => {
      if (url === signedUrl) throw new Error('Storage unreachable');
      if (url.endsWith(reportPath)) return storageSaved ? savedReport() : new Response(null, { status: 503 });
      return new Response(pdfFixture);
    });
    const result = await reports.exportPatientReport(profileId, 'hadlock');
    assert.equal(result.savedOnServer, storageSaved);
    assert.equal(Buffer.from(result.pdf).toString(), pdfFixture);
    const stream = requests.at(-1);
    assert.ok(stream.url.endsWith(`${reportPath}/download?standard=hadlock&report_type=patient`));
    assert.equal(stream.options.headers.Authorization, 'Bearer synthetic-token');
    assert.equal(requests.filter(({ options }) => options.method === 'POST').length, 1);
  }
});

test('rejects a doctor report or a different profile without following the signed URL', async () => {
  for (const response of [savedReport('doctor'), savedReport('patient', 'other-profile')]) {
    const { reports, requests } = setup(() => response);
    await assert.rejects(reports.exportPatientReport(profileId, 'intergrowth_21st'), /Unexpected report/);
    assert.equal(requests.length, 1);
  }
});

test('preview requests the patient stream without saving and rejects a non-PDF body', async () => {
  const { reports, requests } = setup(() => new Response('Upstream error'));
  await assert.rejects(reports.previewPatientReport(profileId, 'intergrowth_21st'), /Invalid PDF/);
  assert.equal(requests.length, 1);
  assert.ok(requests[0].url.endsWith(`${reportPath}/download?standard=intergrowth_21st&report_type=patient`));
  assert.equal(requests[0].options.method ?? 'GET', 'GET');
});

test('automatic preview and explicit export use the same default reference', async () => {
  const { reports, requests } = setup((url, options) =>
    options.method === 'POST' ? savedReport() : new Response(pdfFixture)
  );

  assert.equal(Buffer.from(await reports.previewPatientReport(profileId)).toString(), pdfFixture);
  assert.equal(requests.length, 1);
  assert.ok(requests[0].url.endsWith(`${reportPath}/download?standard=intergrowth_21st&report_type=patient`));
  assert.equal(requests[0].options.method ?? 'GET', 'GET');

  await reports.exportPatientReport(profileId);
  assert.equal(requests[1].options.method, 'POST');
  assert.deepEqual(JSON.parse(requests[1].options.body), { standard: 'intergrowth_21st', report_type: 'patient' });
});
