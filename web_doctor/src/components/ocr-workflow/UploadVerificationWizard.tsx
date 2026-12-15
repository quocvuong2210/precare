import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';

import {

  UploadFileItem,

  DocumentExtractionData,

  createBlankManualExtractionData,

  createDefaultExtractionData,

} from './mockOcrData';

import { Step1Upload } from './Step1Upload';

import { Step2Review } from './Step2Review';

import { Step3Approval } from './Step3Approval';

import { Loader2, AlertCircle } from 'lucide-react';

import {

  ingestService,

  isValidUuid,

  mapFileDetailToExtractionData,

} from '../../services/ingest.service';

import { createCheckup } from '../../services/checkup.service';
import { fetchPregnancyProfileByIdApi } from '../../services/pregnancyProfile.service';



export interface InitialReviewFileInfo {

  id: string;

  name: string;

  sizeFormatted: string;

  ocrConfidence?: number;

  doctorPerformer?: string;

  isManualEntry?: boolean;

}



interface UploadVerificationWizardProps {

  pregnancyProfileId: string;

  patientName: string;

  gestationalAge?: string;

  initialStep?: 1 | 2 | 3;

  initialReviewFile?: InitialReviewFileInfo | null;

  onClose: () => void;

  onSaveSuccess: (savedData?: DocumentExtractionData) => void;

  onDeleteSuccess?: (deletedFileId: string) => void;

}



const WIZARD_STORAGE_KEY = 'precare_upload_wizard_state';



interface PersistedWizardState {

  currentStep: 2 | 3;

  currentPatientId: string;

  currentPatientName: string;

  activeFileIndex: number;

  files: Omit<UploadFileItem, 'file'>[];

  extractionsMap: Record<string, DocumentExtractionData>;

}



function loadPersistedWizardState(): PersistedWizardState | null {

  try {

    const raw = sessionStorage.getItem(WIZARD_STORAGE_KEY);

    if (!raw) return null;

    const parsed = JSON.parse(raw) as PersistedWizardState;

    if (parsed && (parsed.currentStep === 2 || parsed.currentStep === 3)) {

      return parsed;

    }

  } catch {

    // ignore storage errors

  }

  return null;

}



export const UploadVerificationWizard: React.FC<UploadVerificationWizardProps> = ({

  pregnancyProfileId,

  patientName,

  gestationalAge,

  initialStep = 1,

  initialReviewFile = null,

  onClose,

  onSaveSuccess,

  onDeleteSuccess,

}) => {

  const persisted = !initialReviewFile && initialStep !== 1 ? loadPersistedWizardState() : null;



  const [currentStep, setCurrentStep] = useState<1 | 2 | 3>(

    initialReviewFile ? 2 : persisted?.currentStep ?? initialStep

  );

  const [currentPatientId, setCurrentPatientId] = useState(

    persisted?.currentPatientId ?? pregnancyProfileId

  );

  const [currentPatientName, setCurrentPatientName] = useState(

    persisted?.currentPatientName ?? patientName

  );
  const [selectedVisitDate, setSelectedVisitDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [profileEdd, setProfileEdd] = useState<string | null>(null);
  const [profileGaText, setProfileGaText] = useState<string>(gestationalAge || '');

  useEffect(() => {
    let cancelled = false;
    if (!isValidUuid(currentPatientId)) {
      setProfileEdd(null);
      setProfileGaText(gestationalAge || '');
      return;
    }
    fetchPregnancyProfileByIdApi(currentPatientId)
      .then((profile) => {
        if (cancelled || !profile) return;
        setProfileEdd(profile.edd || null);
        const days = profile.gestationalAgeDays;
        setProfileGaText(
          typeof days === 'number' && days > 0
            ? `${Math.floor(days / 7)} tuần ${days % 7} ngày`
            : gestationalAge || '',
        );
      })
      .catch(() => {
        if (!cancelled) {
          setProfileEdd(null);
          setProfileGaText(gestationalAge || '');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [currentPatientId, gestationalAge]);

  const [files, setFiles] = useState<UploadFileItem[]>(() => {

    if (persisted?.files?.length) return persisted.files;

    if (!initialReviewFile) return [];

    return [

      {

        id: initialReviewFile.id,

        name: initialReviewFile.name,

        size: 0,

        sizeFormatted: initialReviewFile.sizeFormatted,

        type: initialReviewFile.name.toLowerCase().endsWith('.pdf')

          ? 'application/pdf'

          : 'image/jpeg',

        progress: 100,

        status: 'completed',

      },

    ];

  });

  const [activeFileIndex, setActiveFileIndex] = useState<number>(

    persisted?.activeFileIndex ?? 0

  );

  const [isOcrProcessing, setIsOcrProcessing] = useState<boolean>(false);

  const [isDeletingFile, setIsDeletingFile] = useState<boolean>(false);

  const [apiError, setApiError] = useState<string | null>(null);

  const blobUrlsRef = useRef<string[]>([]);

  const fetchedReviewFileIdRef = useRef<string | null>(null);

  const [processingStageText, setProcessingStageText] = useState<string>(

    'Hệ thống đang chạy bộ bóc tách số hóa dữ liệu và đối chiếu chuẩn an toàn RACA-Net.'

  );



  useEffect(() => {

    return () => {

      blobUrlsRef.current.forEach((u) => URL.revokeObjectURL(u));

    };

  }, []);



  // Store extracted data per file ID or index

  const [extractionsMap, setExtractionsMap] = useState<Record<string, DocumentExtractionData>>(() => {

    if (persisted?.extractionsMap) return persisted.extractionsMap;

    if (!initialReviewFile) return {};

    const prefilled = initialReviewFile.isManualEntry

      ? createBlankManualExtractionData(

          initialReviewFile.id,

          initialReviewFile.name,

          initialReviewFile.sizeFormatted,

          patientName

        )

      : createDefaultExtractionData(

          initialReviewFile.id,

          initialReviewFile.name,

          initialReviewFile.sizeFormatted,

          patientName

        );

    return {

      [initialReviewFile.id]: {

        ...prefilled,

        ocrConfidence: initialReviewFile.ocrConfidence ?? prefilled.ocrConfidence,

        doctorPerformer: initialReviewFile.doctorPerformer ?? prefilled.doctorPerformer,

        gestationalAgeFormatted: gestationalAge || prefilled.gestationalAgeFormatted,

      },

    };

  });



  // Lưu trạng thái Bước 2 & 3 vào sessionStorage để giữ nguyên màn hình khi chuyển tab/chức năng khác

  useEffect(() => {

    if (currentStep === 2 || currentStep === 3) {

      try {

        const serializableFiles = files.map(({ file: _file, ...rest }) => rest);

        const stateToSave: PersistedWizardState = {

          currentStep,

          currentPatientId,

          currentPatientName,

          activeFileIndex,

          files: serializableFiles,

          extractionsMap,

        };

        sessionStorage.setItem(WIZARD_STORAGE_KEY, JSON.stringify(stateToSave));

      } catch {

        // ignore quota errors

      }

    } else {

      sessionStorage.removeItem(WIZARD_STORAGE_KEY);

    }

  }, [currentStep, currentPatientId, currentPatientName, activeFileIndex, files, extractionsMap]);



  // Nếu duyệt file thật (UUID) từ hàng đợi, gọi API lấy Presigned URL & ocr_raw_payload từ Backend

  useEffect(() => {

    const reviewFileId = initialReviewFile?.id;

    if (reviewFileId && isValidUuid(reviewFileId) && fetchedReviewFileIdRef.current !== reviewFileId) {

      fetchedReviewFileIdRef.current = reviewFileId;

      ingestService

        .getFileDetail(reviewFileId)

        .then((detail) => {

          const mapped = mapFileDetailToExtractionData(detail, currentPatientName);

          setExtractionsMap((prev) => ({

            ...prev,

            [reviewFileId]: mapped,

          }));

        })

        .catch((err) => {

          fetchedReviewFileIdRef.current = null;

          console.warn('[Ingest] Không thể tải chi tiết file từ API, giữ dữ liệu preview:', err);

        });

    }

  }, [initialReviewFile?.id, currentPatientName]);



  // Get active extraction data

  const currentFile = files[activeFileIndex];

  const activeExtraction: DocumentExtractionData =

    (currentFile && extractionsMap[currentFile.id]) ||

    createDefaultExtractionData(

      currentFile?.id || 'default-file',

      currentFile?.name || 'Phieu_kham_thai_32W.pdf',

      currentFile?.sizeFormatted || '2.4 MB',

      patientName

    );



  const handleUpdateActiveExtraction = (updated: DocumentExtractionData) => {

    if (currentFile) {

      setExtractionsMap((prev) => ({

        ...prev,

        [currentFile.id]: updated,

      }));

    }

  };



  // Start OCR extraction from Step 1 to Step 2 (Fast Path / Slow Path API + Local Preview Fallback)

  const handleStartOcr = async () => {

    setApiError(null);

    setIsOcrProcessing(true);

    setProcessingStageText('Đang tải tài liệu lên hệ thống lưu trữ bảo mật...');



    const realFiles = files.filter((f) => Boolean(f.file));

    const canCallBackendApi =

      isValidUuid(currentPatientId) && realFiles.length > 0;



    if (canCallBackendApi) {

      try {

        const nextMap: Record<string, DocumentExtractionData> = {};

        const nextFiles: UploadFileItem[] = [...files];



        if (realFiles.length === 1 && realFiles[0].file) {

          const targetItem = realFiles[0];

          const uploadRes = await ingestService.uploadSingleDocument(

            targetItem.file!,

            currentPatientId,

            'ultrasound_report',

            undefined,

            (pct) => {

              setFiles((prev) =>

                prev.map((f) =>

                  f.id === targetItem.id ? { ...f, progress: pct } : f

                )

              );

            }

          );



          if (uploadRes.task_id) {

            setProcessingStageText(

              'Đang đọc text layer PDF (Fast Path) và phân tích bảng chỉ số...'

            );

            await ingestService.pollTaskUntilFinished(

              uploadRes.task_id,

              (status) => {

                if (status.stage_message) {

                  setProcessingStageText(status.stage_message);

                }

              }

            );

          }



          const detail = await ingestService.getFileDetail(uploadRes.file_id);

          const rawMapped = mapFileDetailToExtractionData(detail, currentPatientName);
          const mapped = { ...rawMapped, visitDate: rawMapped.visitDate || selectedVisitDate };



          // Đồng bộ lại file_id thật từ Backend

          const idx = nextFiles.findIndex((f) => f.id === targetItem.id);

          if (idx !== -1) {

            nextFiles[idx] = {

              ...nextFiles[idx],

              id: uploadRes.file_id,

              progress: 100,

              status: 'completed',

            };

          }

          nextMap[uploadRes.file_id] = mapped;

        } else {

          // Batch Upload (> 1 files)

          const rawFileObjs = realFiles.map((f) => f.file!);

          const batchRes = await ingestService.uploadDocumentsBatch(

            rawFileObjs,

            currentPatientId,

            'ultrasound_report'

          );



          setProcessingStageText(

            `Đã tiếp nhận ${batchRes.successful_enqueued}/${batchRes.total_files} tài liệu. Đang bóc tách song song...`

          );



          await ingestService.pollBatchUntilFinished(batchRes.batch_id, (st) => {

            setProcessingStageText(

              `Đang trích xuất hàng loạt (${st.completed_files}/${st.total_files} hoàn thành)...`

            );

          });



          const details = await Promise.all(

            batchRes.items.map((item) => ingestService.getFileDetail(item.file_id))

          );



          details.forEach((detail, i) => {

            const rawMapped = mapFileDetailToExtractionData(detail, currentPatientName);
          const mapped = { ...rawMapped, visitDate: rawMapped.visitDate || selectedVisitDate };

            nextMap[detail.id] = mapped;

            const matchIdx = nextFiles.findIndex(

              (f) => f.id === detail.id || f.name === detail.file_name

            );

            const targetIdx = matchIdx !== -1 ? matchIdx : i;

            if (nextFiles[targetIdx]) {

              nextFiles[targetIdx] = {

                ...nextFiles[targetIdx],

                id: detail.id,

                progress: 100,

                status: 'completed',

              };

            }

          });

        }



        setFiles(nextFiles);

        setExtractionsMap(nextMap);

        setActiveFileIndex(0);

        setIsOcrProcessing(false);

        setCurrentStep(2);

        return;

      } catch (err: unknown) {

        const axiosErr = err as {

          response?: { status?: number; data?: { detail?: string } };

          message?: string;

        };

        const detailMsg =

          axiosErr?.response?.data?.detail ||

          axiosErr?.message ||

          'Không thể kết nối tới Backend Fast Path / Celery Worker.';

        console.error('[Ingest API] Lỗi xử lý tài liệu:', err);

        setApiError(

          `Lỗi trích xuất từ Backend (${axiosErr?.response?.status || 'Network'}): ${detailMsg}`

        );

        setIsOcrProcessing(false);

        return;

      }

    }



    // Fallback chế độ Mock Offline (chỉ chạy khi chưa có UUID hồ sơ thật từ Database)

    setProcessingStageText(

      'Đang nạp bản xem trước cục bộ và dữ liệu mẫu đối chiếu...'

    );

    const initialMap: Record<string, DocumentExtractionData> = {};

    files.forEach((file) => {

      const baseMock = createDefaultExtractionData(

        file.id,

        file.name,

        file.sizeFormatted,

        currentPatientName

      );

      let localBlobUrl: string | undefined;

      if (file.file) {

        localBlobUrl = URL.createObjectURL(file.file);

        blobUrlsRef.current.push(localBlobUrl);

      }

      initialMap[file.id] = {

        ...baseMock,

        presignedViewUrl: localBlobUrl,

        fileType: file.type,

      };

    });

    setExtractionsMap(initialMap);

    setActiveFileIndex(0);



    setTimeout(() => {

      setIsOcrProcessing(false);

      setCurrentStep(2);

    }, 500);

  };



  // Xác nhận và lưu hồ sơ ở Bước 3

  const handleFallbackToManualEntry = () => {

    const manualMap: Record<string, DocumentExtractionData> = {};

    const targetFiles = files.length > 0 ? files : [

      {

        id: `manual-${Date.now()}`,

        name: 'Phieu_nhap_tay.pdf',

        size: 0,

        sizeFormatted: '—',

        type: 'application/pdf',

        progress: 100,

        status: 'completed' as const,

      },

    ];



    targetFiles.forEach((file) => {

      const blank = createBlankManualExtractionData(

        file.id,

        file.name,

        file.sizeFormatted,

        currentPatientName

      );

      let localBlobUrl: string | undefined;

      if (file.file) {

        localBlobUrl = URL.createObjectURL(file.file);

        blobUrlsRef.current.push(localBlobUrl);

      }

      manualMap[file.id] = {

        ...blank,

        presignedViewUrl: localBlobUrl,

        fileType: file.type,

      };

    });



    if (files.length === 0) {

      setFiles(targetFiles);

    }

    setExtractionsMap(manualMap);

    setActiveFileIndex(0);

    setApiError(null);

    setCurrentStep(2);

  };



  const handleDeleteActiveFile = async () => {

    const targetFileId = activeExtraction.fileId || currentFile?.id || '';

    setApiError(null);

    setIsDeletingFile(true);

    try {

      if (isValidUuid(targetFileId)) {

        await ingestService.deleteUploadedFile(targetFileId);

      }



      const deletedId = currentFile?.id;

      const remainingFiles = files.filter((_, idx) => idx !== activeFileIndex);

      setFiles(remainingFiles);

      if (deletedId) {

        setExtractionsMap((prev) => {

          const next = { ...prev };

          delete next[deletedId];

          return next;

        });

      }



      if (remainingFiles.length > 0) {

        setActiveFileIndex((prev) => Math.min(prev, remainingFiles.length - 1));

      } else if (onDeleteSuccess) {

        onDeleteSuccess(targetFileId);

      } else {

        onClose();

      }

    } catch (err: any) {

      const msg =

        err?.response?.data?.detail ||

        err?.response?.data?.message ||

        err?.message ||

        'Không thể xóa tài liệu khỏi hàng đợi.';

      setApiError(msg);

    } finally {

      setIsDeletingFile(false);

    }

  };



  const handleConfirmStep3 = async () => {

    setApiError(null);

    if (isValidUuid(currentPatientId)) {

      try {

        const todayIso = new Date().toISOString().slice(0, 10);

        const formattedDate =

          /^\d{4}-\d{2}-\d{2}$/.test(activeExtraction.visitDate) &&

          activeExtraction.visitDate <= todayIso

            ? activeExtraction.visitDate

            : todayIso;



        const getBio = (code: string, min: number, max: number) => {

          const found = activeExtraction.biometrics.find((m) => m.code === code);

          if (!found || typeof found.value !== 'number') return null;

          return found.value >= min && found.value <= max ? found.value : null;

        };



        const bpdVal = getBio('BPD', 10, 120);

        const hcVal = getBio('HC', 50, 400);

        const acVal = getBio('AC', 50, 450);

        const flVal = getBio('FL', 5, 95);

        const efwVal = getBio('EFW', 50, 6000);

        const hasAnyBiometrics =

          bpdVal !== null ||

          hcVal !== null ||

          acVal !== null ||

          flVal !== null ||

          efwVal !== null;



        const sysBp = activeExtraction.vitals.bloodPressureSystolic;

        const diaBp = activeExtraction.vitals.bloodPressureDiastolic;

        const validBp =

          sysBp >= 60 && sysBp <= 250 && diaBp >= 40 && diaBp <= 150 && sysBp > diaBp;



        const wKg = activeExtraction.vitals.weightKg;

        const validWeight = wKg >= 30 && wKg <= 200 ? wKg : null;



        const savedCheckup = await createCheckup({

          pregnancy_profile_id: currentPatientId,

          checkup_date: formattedDate,

          weight_kg: validWeight,

          blood_pressure_systolic: validBp ? sysBp : null,

          blood_pressure_diastolic: validBp ? diaBp : null,

          notes: [

            activeExtraction.conclusions.fetalCondition,

            activeExtraction.conclusions.maternalNotes,

            activeExtraction.conclusions.followUpAdvice,

          ]

            .filter(Boolean)

            .join('\n'),

          biometrics: hasAnyBiometrics

            ? {

                bpd: bpdVal,

                hc: hcVal,

                ac: acVal,

                fl: flVal,

                efw: efwVal,

              }

            : null,

        });

        if (isValidUuid(activeExtraction.fileId)) {

          await ingestService.verifyUploadedFile(activeExtraction.fileId, savedCheckup?.id, {

            visit_date: formattedDate,

            biometrics: {

              bpd_mm: bpdVal,

              hc_mm: hcVal,

              ac_mm: acVal,

              fl_mm: flVal,

              efw_g: efwVal,

            },

            vitals: {

              weight_kg: validWeight,

              blood_pressure_systolic: validBp ? sysBp : null,

              blood_pressure_diastolic: validBp ? diaBp : null,

              heart_rate_bpm: activeExtraction.vitals.heartRateBpm || null,

              temperature_c: activeExtraction.vitals.temperatureC || null,

              bmi: activeExtraction.vitals.bmi || null,

            },

            conclusions: activeExtraction.conclusions,

          });

        }

      } catch (err: any) {

        const msg =

          err?.response?.data?.detail ||

          err?.response?.data?.message ||

          err?.message ||

          'Không thể lưu hồ sơ khám và cập nhật trạng thái duyệt lên Backend. Vui lòng thử lại.';

        console.error('[Checkup API] Lỗi khi lưu và phê duyệt phiếu khám:', err);

        setApiError(msg);

        return;

      }

    }

    onSaveSuccess(activeExtraction);

  };



  return (

    <div className="relative space-y-4">

      {/* API Error Banner */}

      {apiError && (

        <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-rose-800 shadow-xs">

          <div className="flex items-start gap-2.5">

            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />

            <div>

              <div className="font-bold text-rose-900">

                {currentStep === 3

                  ? 'Không thể lưu & phê duyệt hồ sơ'

                  : currentStep === 2

                  ? 'Thao tác trên phiếu khám không thành công'

                  : 'Không thể trích xuất tự động từ Backend'}

              </div>

              <div className="mt-0.5">{apiError}</div>

            </div>

          </div>

          <div className="flex items-center gap-2 shrink-0">

            {currentStep === 1 && files.length > 0 && (

              <button

                type="button"

                onClick={handleFallbackToManualEntry}

                className="px-3.5 py-1.5 rounded-xl bg-[#275248] hover:bg-[#1f423a] text-white font-bold shadow-xs transition-colors cursor-pointer"

              >

                Nhập tay thủ công

              </button>

            )}

            <button

              type="button"

              onClick={() => setApiError(null)}

              className="px-2.5 py-1.5 text-rose-600 hover:text-rose-900 font-semibold cursor-pointer"

            >

              Đóng

            </button>

          </div>

        </div>

      )}



      {/* OCR Processing Overlay Spinner */}
      {isOcrProcessing &&
        createPortal(
          <div className="fixed inset-0 z-50 bg-slate-950/40 backdrop-blur-xs flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl p-6 shadow-2xl border border-slate-200 text-center max-w-sm w-full space-y-3 animate-page-enter">
              <Loader2 className="w-8 h-8 animate-spin text-[#275248] mx-auto" />
              <h4 className="text-sm font-bold text-slate-800">
                Đang phân tích cấu trúc &amp; trích xuất OCR...
              </h4>
              <p className="text-xs text-slate-500">
                {processingStageText}
              </p>
            </div>
          </div>,
          document.body
        )}

      {/* Step 1: Chọn & tải tệp */}

      {currentStep === 1 && (

        <Step1Upload

          files={files}

          onFilesChange={setFiles}

          onStartOcr={handleStartOcr}

          onBackToResults={onClose}

          patientName={currentPatientName}

          selectedPatientId={currentPatientId}
          visitDate={selectedVisitDate}
          onVisitDateChange={setSelectedVisitDate}

          onSelectPatient={(pid, pname) => {

            setCurrentPatientId(pid);

            setCurrentPatientName(pname);

          }}

        />

      )}



      {/* Step 2: Xử lý & đối chiếu tài liệu */}

      {currentStep === 2 && (

        <Step2Review

          files={files}

          activeFileIndex={activeFileIndex}

          onSelectFileIndex={setActiveFileIndex}

          extractionData={activeExtraction}

          onUpdateExtractionData={handleUpdateActiveExtraction}

          onBackToStep1={() => setCurrentStep(1)}

          onBackToQueue={initialReviewFile ? onClose : undefined}

          onDeleteFile={handleDeleteActiveFile}

          isDeletingFile={isDeletingFile}

          onProceedToStep3={() => setCurrentStep(3)}

          patientName={currentPatientName}

          profileEdd={profileEdd}

          profileGestationalAge={profileGaText}

        />

      )}



      {/* Step 3: Kiểm tra & xác nhận */}

      {currentStep === 3 && (

        <Step3Approval

          extractionData={activeExtraction}

          onBackToStep2={() => setCurrentStep(2)}

          onConfirmAndSave={handleConfirmStep3}

          patientName={currentPatientName}

          profileEdd={profileEdd}

          profileGestationalAge={profileGaText}

        />

      )}

    </div>

  );

};

