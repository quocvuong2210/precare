import {
  API_BASE_URL,
  currentAccessToken,
  restoreSession,
  ensureActivePregnancyProfileId,
  requireActivePregnancyProfileId,
  isUuid,
  safeParseJson,
  handleResponse,
} from './api';
import {
  submitManualCheckup,
  CreateManualCheckupPayload,
  ManualCheckupResponse,
  parseMetricNumber,
} from './manualEntry.service';

/* =========================================================================
   INTERFACES & TYPES CHO PARACLINICAL INGEST & UPLOAD
   ========================================================================= */

export interface IngestFilePayload {
  uri: string;
  name: string;
  type?: string;
  size?: number | null;
}

export interface IngestUploadResponseData {
  file_id: string;
  task_id: string;
  pregnancy_profile_id: string;
  checkup_id?: string | null;
  file_name: string;
  file_type: string;
  file_size_bytes: number;
  document_type: string;
  status: string;
  tracking_url: string;
  created_at: string;
  [key: string]: any;
}

export interface IngestBatchItem {
  file_id: string;
  task_id: string;
  file_name: string;
  file_size_bytes: number;
  status: string;
  [key: string]: any;
}

export interface IngestBatchResponseData {
  batch_id: string;
  total_files: number;
  successful_enqueued: number;
  failed_enqueued: number;
  tracking_url: string;
  items: IngestBatchItem[];
  [key: string]: any;
}

export interface IngestTaskStatusData {
  task_id: string;
  file_id: string;
  state: string;
  status?: string;
  progress_percentage: number;
  current_stage: string;
  stage_message: string;
  estimated_seconds_remaining: number;
  verification_url?: string;
  error_code?: string;
  can_retry: boolean;
  [key: string]: any;
}

export interface IngestBatchStatusItem {
  file_id: string;
  file_name: string;
  state: string;
  progress_percentage: number;
  status: string;
  verification_url?: string;
}

export interface IngestBatchStatusData {
  batch_id: string;
  total_files: number;
  completed_files: number;
  failed_files: number;
  overall_progress_percentage: number;
  is_all_finished: boolean;
  files: IngestBatchStatusItem[];
  [key: string]: any;
}

export interface IngestFileDetailData {
  id: string;
  file_id?: string;
  pregnancy_profile_id: string;
  checkup_id?: string | null;
  file_name: string;
  file_type: string;
  file_size_bytes: number;
  document_type: string;
  status: string;
  presigned_view_url: string;
  presigned_url?: string;
  url?: string;
  presigned_url_expires_in_seconds: number;
  uploaded_by?: {
    id: string;
    full_name: string;
    role: string;
  };
  ocr_raw_payload?: Record<string, any> | null;
  created_at: string;
  [key: string]: any;
}

interface IngestFileSummary {
  id: string;
  checkup_id?: string | null;
  file_name: string | null;
  file_type: string;
  status: string;
  created_at: string;
}

interface IngestFileListResponse {
  success: boolean;
  data: {
    items: IngestFileSummary[];
    pagination: { page: number; page_size: number; total_items: number; total_pages: number };
  };
}

export interface PollTaskOptions {
  intervalMs?: number;
  maxAttempts?: number;
  timeoutMs?: number;
  onProgress?: (data: IngestTaskStatusData) => void;
  isCancelled?: () => boolean;
}

export interface IngestPollResult {
  success: boolean;
  taskData: IngestTaskStatusData;
  fileDetail?: IngestFileDetailData | null;
  verificationPayload?: unknown | null;
  isTimedOut?: boolean;
  errorMessage?: string;
}

/* =========================================================================
   TIỆN ÍCH HỖ TRỢ XÁC THỰC VÀ ĐỊNH DẠNG FILE
   ========================================================================= */

export function resolveFileMimeType(fileName: string, rawMime?: string | null): string {
  if (rawMime && rawMime !== 'application/octet-stream') return rawMime;
  const lower = (fileName || '').toLowerCase();
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  return 'application/pdf';
}

async function getIngestAuthHeaders(isJson = false): Promise<Record<string, string>> {
  if (!currentAccessToken) {
    await restoreSession();
  }
  const authToken =
    currentAccessToken || '';
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  if (isJson) {
    headers['Content-Type'] = 'application/json';
  }
  if (authToken) {
    headers.Authorization = `Bearer ${authToken}`;
  }
  return headers;
}

/* =========================================================================
   NETWORK MULTIPART XỬ LÝ NATIVE XHR (CHO EXPO SDK 52+/57+ NEW ARCH)
   ========================================================================= */

/**
 * Tải file lên Backend bằng XMLHttpRequest thuần túy của React Native.
 * Tránh lỗi "Unsupported FormDataPart implementation" trên Expo SDK 52+ / 57.
 */
export async function uploadMultipartViaXHR<T = any>(
  url: string,
  formData: FormData,
  token?: string
): Promise<T> {
  const authToken =
    token || currentAccessToken || '';

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url, true);
    xhr.setRequestHeader('Accept', 'application/json');
    if (authToken) {
      xhr.setRequestHeader('Authorization', `Bearer ${authToken}`);
    }
    // Không gán thủ công Content-Type để React Native tự động gán boundary multipart chính xác

    xhr.onload = () => {
      try {
        const text = xhr.responseText;
        let json: any = {};
        try {
          json = JSON.parse(text);
        } catch {
          json = { message: text };
        }

        if (xhr.status >= 200 && xhr.status < 300) {
          resolve(json);
        } else {
          const detailMsg =
            json?.detail?.message ||
            (typeof json?.detail === 'string' ? json.detail : null) ||
            json?.message ||
            `HTTP ${xhr.status}: ${xhr.statusText || 'Yêu cầu tải lên thất bại'}`;
          reject(new Error(detailMsg));
        }
      } catch (err: any) {
        reject(new Error(err?.message || 'Lỗi xử lý phản hồi từ máy chủ.'));
      }
    };

    xhr.onerror = () => {
      console.log(`[XHR Error Event] status=${xhr.status}`);
      if (xhr.status > 0) {
        try {
          const json = JSON.parse(xhr.responseText);
          const msg =
            json?.detail?.message ||
            (typeof json?.detail === 'string' ? json.detail : null) ||
            json?.message;
          if (msg) {
            reject(new Error(msg));
            return;
          }
        } catch {}
      }
      reject(
        new Error(
          'Lỗi kết nối mạng khi tải tài liệu lên máy chủ. Vui lòng kiểm tra kết nối mạng hoặc máy chủ Backend.'
        )
      );
    };

    xhr.ontimeout = () => {
      reject(new Error('Hết thời gian chờ kết nối đến máy chủ PreCare (Timeout 60s).'));
    };

    xhr.timeout = 60000;
    xhr.send(formData);
  });
}

/**
 * Điều phối tải file: Thử fetch trước, nếu lỗi FormDataPart sẽ tự động Fallback sang native XHR
 */
export async function uploadParaclinicalFile<T = any>(
  url: string,
  formData: FormData,
  token?: string
): Promise<T> {
  const authToken =
    token || currentAccessToken || '';

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
      },
      body: formData,
    });

    const resJson: any = await safeParseJson(res);
    if (res.ok) {
      return resJson;
    }
    const errMsg =
      resJson?.detail?.message ||
      (typeof resJson?.detail === 'string' ? resJson.detail : null) ||
      resJson?.message ||
      `HTTP ${res.status}`;
    throw new Error(errMsg);
  } catch (err: any) {
    if (
      err?.message?.includes('Unsupported FormDataPart') ||
      err?.message?.includes('Network request failed')
    ) {
      console.log('[Upload] Fallback sang native XMLHttpRequest...');
      return await uploadMultipartViaXHR(url, formData, authToken);
    }
    throw err;
  }
}

/* =========================================================================
   8 APIS PARACLINICAL INGEST ĐẶC TẢ THEO SWAGGER
   ========================================================================= */

/**
 * 1. POST /api/v1/ingest/upload: Tải lên đơn lẻ phiếu khám cận lâm sàng & sinh task Celery
 */
export async function uploadSingleParaclinicalFile(
  file: IngestFilePayload,
  profileId?: string,
  options?: { checkupId?: string | null; documentType?: string }
): Promise<{ success: boolean; data: IngestUploadResponseData; message: string }> {
  const validProfileId =
    profileId && profileId !== 'profile_demo_01'
      ? profileId
      : await ensureActivePregnancyProfileId();

  const formData = new FormData();
  formData.append('file', {
    uri: file.uri,
    name: file.name,
    type: file.type || resolveFileMimeType(file.name),
  } as any);
  formData.append('pregnancy_profile_id', validProfileId);

  if (options?.checkupId) {
    formData.append('checkup_id', options.checkupId);
  }
  if (options?.documentType) {
    formData.append('document_type', options.documentType);
  }

  const data: any = await uploadParaclinicalFile(
    `${API_BASE_URL}/ingest/upload`,
    formData
  );

  return data;
}

// Giữ alias tương thích
export const ingestUploadSingle = uploadSingleParaclinicalFile;

/**
 * 2. POST /api/v1/ingest/upload-batch: Tải lên hàng loạt nhiều phiếu khám
 */
export async function uploadBatchParaclinicalFiles(
  files: IngestFilePayload[],
  profileId?: string,
  options?: { checkupId?: string | null; documentType?: string }
): Promise<{ success: boolean; data: IngestBatchResponseData; message: string }> {
  const validProfileId =
    profileId && profileId !== 'profile_demo_01'
      ? profileId
      : await ensureActivePregnancyProfileId();

  const formData = new FormData();
  files.forEach((f) => {
    formData.append('files', {
      uri: f.uri,
      name: f.name,
      type: f.type || resolveFileMimeType(f.name),
    } as any);
  });
  formData.append('pregnancy_profile_id', validProfileId);

  if (options?.checkupId) {
    formData.append('checkup_id', options.checkupId);
  }
  if (options?.documentType) {
    formData.append('document_type', options.documentType);
  }

  const data: any = await uploadParaclinicalFile(
    `${API_BASE_URL}/ingest/upload-batch`,
    formData
  );

  return data;
}

// Giữ alias tương thích
export const ingestUploadBatch = uploadBatchParaclinicalFiles;

/**
 * 3. GET /api/v1/ingest/tasks/{task_id}/status: Kiểm tra trạng thái Task Celery đơn lẻ
 */
export async function getIngestTaskStatus(
  taskId: string
): Promise<{ success: boolean; data: IngestTaskStatusData }> {
  const headers = await getIngestAuthHeaders(false);
  const response = await fetch(
    `${API_BASE_URL}/ingest/tasks/${encodeURIComponent(taskId)}/status`,
    {
      method: 'GET',
      headers,
    }
  );

  return await handleResponse(response);
}

/**
 * 4. GET /api/v1/ingest/batches/{batch_id}/status: Kiểm tra tiến trình Batch
 */
export async function getIngestBatchStatus(
  batchId: string
): Promise<{ success: boolean; data: IngestBatchStatusData }> {
  const headers = await getIngestAuthHeaders(false);
  const response = await fetch(
    `${API_BASE_URL}/ingest/batches/${encodeURIComponent(batchId)}/status`,
    {
      method: 'GET',
      headers,
    }
  );

  return await handleResponse(response);
}

/**
 * 5. GET /api/v1/ingest/files/{file_id}: Lấy chi tiết file và Presigned URL xem trước bản gốc
 */
export async function getIngestFileDetail(
  fileId: string
): Promise<{ success: boolean; data: IngestFileDetailData }> {
  const headers = await getIngestAuthHeaders(false);
  const preview = API_BASE_URL.startsWith('http://10.0.2.2:') ? '?preview=android_emulator' : '';
  const response = await fetch(
    `${API_BASE_URL}/ingest/files/${encodeURIComponent(fileId)}${preview}`,
    {
      method: 'GET',
      headers,
    }
  );

  return await handleResponse(response);
}

/**
 * 6. DELETE /api/v1/ingest/files/{file_id}: Xóa tài liệu khỏi Database & Object Storage
 */
export async function deleteIngestFile(
  fileId: string
): Promise<{ success: boolean; message: string; data?: any }> {
  const trimmedId = (fileId || '').trim();
  if (!isUuid(trimmedId)) {
    throw new Error(`Định danh file "${fileId}" không hợp lệ (cần mã UUID).`);
  }

  const headers = await getIngestAuthHeaders(false);
  const response = await fetch(
    `${API_BASE_URL}/ingest/files/${encodeURIComponent(trimmedId)}`,
    {
      method: 'DELETE',
      headers,
    }
  );

  if (response.status === 204) {
    return { success: true, message: 'Đã xóa tài liệu khỏi Database.', data: trimmedId };
  }
  return await handleResponse(response);
}

/**
 * 7. GET /api/v1/ingest/profiles/{profile_id}/files: Danh sách tài liệu đã tải lên của hồ sơ
 */
export async function getProfileIngestFiles(
  profileId?: string,
  params?: { status?: string; document_type?: string; page?: number; page_size?: number }
): Promise<IngestFileListResponse> {
  const validProfileId =
    profileId && profileId !== 'profile_demo_01'
      ? profileId
      : await ensureActivePregnancyProfileId();

  const queryParams = new URLSearchParams();
  if (params?.status) queryParams.append('status', params.status);
  if (params?.document_type) queryParams.append('document_type', params.document_type);
  queryParams.append('page', String(params?.page ?? 1));
  queryParams.append('page_size', String(params?.page_size ?? 20));

  const queryString = queryParams.toString() ? `?${queryParams.toString()}` : '';
  const headers = await getIngestAuthHeaders(false);
  const response = await fetch(
    `${API_BASE_URL}/ingest/profiles/${encodeURIComponent(validProfileId)}/files${queryString}`,
    {
      method: 'GET',
      headers,
    }
  );

  return await handleResponse(response);
}

/**
 * 8. POST /api/v1/ingest/files/{file_id}/retry: Gửi yêu cầu trích xuất lại nếu Celery failed
 */
export async function retryIngestFile(
  fileId: string
): Promise<{ success: boolean; message: string; data: string }> {
  const headers = await getIngestAuthHeaders(true);
  const response = await fetch(
    `${API_BASE_URL}/ingest/files/${encodeURIComponent(fileId)}/retry`,
    {
      method: 'POST',
      headers,
    }
  );

  return await handleResponse(response);
}

/* =========================================================================
   WORKFLOW ORCHESTRATORS (ĐIỀU PHỐI POLLING TIẾN TRÌNH & ĐỐI SOÁT)
   ========================================================================= */

/**
 * Tự động Polling tiến trình xử lý Celery cho một Task đơn lẻ:
 * - Theo dõi trạng thái STARTED/PROCESSING -> cập nhật tiến trình %
 * - Phát hiện khi kẹt PENDING quá timeoutMs (mặc định 18s)
 * - Tự động lấy file detail và presigned view url khi SUCCESS
 */
export async function pollIngestTaskUntilComplete(
  taskId: string,
  options?: PollTaskOptions & { initialFileId?: string }
): Promise<IngestPollResult> {
  const intervalMs = options?.intervalMs ?? 2000;
  const maxAttempts = options?.maxAttempts ?? 180;
  const timeoutMs = options?.timeoutMs ?? maxAttempts * intervalMs;
  const pendingStartTime = Date.now();
  let latestTaskData: IngestTaskStatusData | null = null;
  let resolvedFileId = options?.initialFileId;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    if (options?.isCancelled && options.isCancelled()) {
      return {
        success: false,
        taskData: latestTaskData || ({} as any),
        errorMessage: 'Đã hủy theo dõi tiến trình.',
      };
    }

    await new Promise((resolve) => setTimeout(resolve, intervalMs));

    try {
      const statusRes = await getIngestTaskStatus(taskId);
      const taskData: IngestTaskStatusData = statusRes?.data || (statusRes as any);
      latestTaskData = taskData;
      if (taskData.file_id) resolvedFileId = String(taskData.file_id);

      if (options?.onProgress) {
        options.onProgress(taskData);
      }

      const rawState = String(taskData?.state || taskData?.status || '').toUpperCase();

      // Trường hợp 1: Thành công
      if (
        rawState === 'SUCCESS' ||
        rawState === 'COMPLETED' ||
        rawState === 'DONE' ||
        rawState === 'PENDING_REVIEW' ||
        rawState === 'READY'
      ) {
        let fileDetail: IngestFileDetailData | null = null;
        if (resolvedFileId && isUuid(resolvedFileId)) {
          const detailRes = await getIngestFileDetail(resolvedFileId).catch(() => null);
          fileDetail = detailRes?.data || (detailRes as any);
        }

        const verificationPayload = fileDetail?.ocr_raw_payload ?? null;

        return {
          success: true,
          taskData,
          fileDetail,
          verificationPayload,
        };
      }

      // Trường hợp 2: Thất bại Celery
      if (rawState === 'FAILURE' || rawState === 'FAILED' || rawState === 'ERROR') {
        const errMsg =
          taskData?.stage_message ||
          taskData?.error_code ||
          'Quá trình trích xuất tài liệu gặp lỗi từ Celery Worker.';
        return {
          success: false,
          taskData,
          errorMessage: errMsg,
        };
      }

      // Trường hợp 3: Kiểm tra timeout khi kẹt ở PENDING/QUEUED
      const isPendingState = rawState === 'PENDING' || rawState === 'QUEUED' || !rawState;
      if (isPendingState) {
        const elapsed = Date.now() - pendingStartTime;
        if (elapsed >= timeoutMs) {
          return {
            success: false,
            taskData,
            isTimedOut: true,
            errorMessage:
              'Hệ thống đang bận hoặc hàng đợi xử lý quá tải. Vui lòng thử lại sau hoặc chuyển sang nhập tay kết quả.',
          };
        }
      }
    } catch (err: any) {
      console.log(`[UploadService] Lỗi vòng lặp polling task ${taskId} (lần ${attempt + 1}):`, err);
    }
  }

  return {
    success: false,
    taskData: latestTaskData || ({} as any),
    isTimedOut: true,
    errorMessage:
      'Thời gian chờ xử lý tài liệu vượt quá giới hạn cho phép. Vui lòng thử lại sau hoặc chuyển sang nhập tay kết quả.',
  };
}

/**
 * Gửi kết quả đối soát sinh trắc học đã xác nhận lên Backend:
 * Tạo bản ghi checkup với status = 'pending_verification' để Bác sĩ xem và duyệt trên Doctor Portal.
 */
export async function submitConfirmedOcrCheckup(params: {
  uploadedFileId: string;
  pregnancyProfileId?: string;
  checkupDate: string; // YYYY-MM-DD, lấy từ phiếu hoặc người dùng xác nhận
  metrics: {
    bpd?: string | number | null;
    hc?: string | number | null;
    ac?: string | number | null;
    fl?: string | number | null;
    efw?: string | number | null;
    crl?: string | number | null;
    nt?: string | number | null;
    afi?: string | number | null;
    fhr?: string | number | null;
    weight?: string | number | null;
    bp?: string | number | null;
  };
  notes?: string;
}): Promise<ManualCheckupResponse> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(params.checkupDate)) {
    throw new Error('Ngày khám không hợp lệ. Hãy nhập ngày theo định dạng DD/MM/YYYY.');
  }

  const profileId =
    params.pregnancyProfileId || (await requireActivePregnancyProfileId());

  const biometrics: CreateManualCheckupPayload['biometrics'] = {};
  const biometricKeys = ['bpd', 'hc', 'ac', 'fl', 'efw'] as const;
  for (const key of biometricKeys) {
    const parsed = parseMetricNumber(String(params.metrics[key] ?? ''));
    if (parsed !== undefined) biometrics[key] = parsed;
  }

  const weightKg = parseMetricNumber(String(params.metrics.weight ?? ''));
  const bloodPressure = String(params.metrics.bp ?? '').match(/(\d{2,3})\s*\/\s*(\d{2,3})/);
  const systolic = bloodPressure ? parseMetricNumber(bloodPressure[1]) : undefined;
  const diastolic = bloodPressure ? parseMetricNumber(bloodPressure[2]) : undefined;
  if ((systolic === undefined) !== (diastolic === undefined)) {
    throw new Error('Huyết áp cần có đủ hai chỉ số tâm thu và tâm trương.');
  }

  const payload: CreateManualCheckupPayload = {
    pregnancy_profile_id: profileId,
    uploaded_file_id: params.uploadedFileId,
    checkup_date: params.checkupDate,
    notes: params.notes || 'Kết quả trích xuất tài liệu cận lâm sàng (chờ Bác sĩ duyệt)',
    ...(weightKg !== undefined ? { weight_kg: weightKg } : {}),
    ...(systolic !== undefined && diastolic !== undefined
      ? { blood_pressure_systolic: systolic, blood_pressure_diastolic: diastolic }
      : {}),
    biometrics: Object.keys(biometrics).length ? biometrics : undefined,
  };

  return await submitManualCheckup(payload);
}
