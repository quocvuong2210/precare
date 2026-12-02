import React, { useEffect, useState } from 'react';
import { FileText, Loader2 } from 'lucide-react';
import {
  fetchPregnancyProfilesApi,
  PregnancyRecordItem,
} from '../services/pregnancyProfile.service';
import { ClinicalReportPanel } from '../components/ClinicalReportPanel';
import { useSettings } from '../context/SettingsContext';

export const Reports: React.FC = () => {
  const { preferences } = useSettings();
  const isEn = preferences.language === 'en';
  const [records, setRecords] = useState<PregnancyRecordItem[]>([]);
  const [selectedProfileId, setSelectedProfileId] = useState<string>('');
  const [isLoading, setIsLoading] = useState<boolean>(true);

  useEffect(() => {
    let active = true;
    const loadProfiles = async () => {
      setIsLoading(true);
      try {
        const res = await fetchPregnancyProfilesApi({ page: 1, page_size: 50 });
        if (!active) return;
        setRecords(res.items);
        if (res.items.length > 0) {
          setSelectedProfileId(res.items[0].id);
        }
      } catch {
        if (active) setRecords([]);
      } finally {
        if (active) setIsLoading(false);
      }
    };
    void loadProfiles();
    return () => {
      active = false;
    };
  }, []);

  const selectedRecord = records.find((r) => r.id === selectedProfileId);

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-teal-50 text-[#275248] flex items-center justify-center">
            <FileText className="w-4.5 h-4.5" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              {isEn ? 'Clinical PDF Report Center' : 'Trung tâm Báo cáo Lâm sàng PDF'}
            </h2>
            <p className="text-xs text-slate-500">
              {isEn
                ? 'Select a pregnancy profile to preview A4 printouts, export PDF to MinIO/S3, and view report history.'
                : 'Chọn hồ sơ thai phụ để xem trước bản in A4, kết xuất PDF lên MinIO/S3 và xem lịch sử báo cáo.'}
            </p>
          </div>
        </div>

        <div className="w-full sm:w-80">
          {isLoading ? (
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <Loader2 className="w-4 h-4 animate-spin" />{' '}
              {isEn ? 'Loading profiles...' : 'Đang tải danh sách hồ sơ...'}
            </div>
          ) : (
            <select
              value={selectedProfileId}
              onChange={(e) => setSelectedProfileId(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800 focus:border-[#275248] focus:outline-none"
            >
              {records.length === 0 ? (
                <option value="">
                  {isEn ? 'No pregnancy profiles available' : 'Chưa có hồ sơ thai kỳ'}
                </option>
              ) : (
                records.map((rec) => (
                  <option key={rec.id} value={rec.id}>
                    {rec.patientName} — {rec.gestationalAgeFormatted} (EDD: {rec.edd})
                  </option>
                ))
              )}
            </select>
          )}
        </div>
      </div>

      {selectedProfileId ? (
        <ClinicalReportPanel
          pregnancyProfileId={selectedProfileId}
          patientName={selectedRecord?.patientName}
        />
      ) : !isLoading ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center text-xs text-slate-500">
          {isEn
            ? 'No pregnancy profiles available to export reports.'
            : 'Không có hồ sơ thai kỳ nào để kết xuất báo cáo.'}
        </div>
      ) : null}
    </div>
  );
};
