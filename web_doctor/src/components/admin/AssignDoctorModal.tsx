import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import type { AdminUserItem, PregnancyAssignmentItem } from '../../types/admin.types';
import { ModalPortal } from '../ui/ModalPortal';

interface AssignDoctorModalProps {
  assignment: PregnancyAssignmentItem | null;
  doctors: AdminUserItem[];
  onClose: () => void;
  onSave: (profileId: string, doctorId: string) => Promise<void>;
}

export const AssignDoctorModal: React.FC<AssignDoctorModalProps> = ({
  assignment,
  doctors,
  onClose,
  onSave,
}) => {
  const [selectedDoctorId, setSelectedDoctorId] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setSelectedDoctorId(doctors[0]?.id || '');
    setError('');
  }, [assignment, doctors]);

  if (!assignment) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedDoctorId) {
      setError('Vui lòng chọn bác sĩ phụ trách.');
      return;
    }
    try {
      setSaving(true);
      await onSave(assignment.profileId, selectedDoctorId);
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Không thể phân công bác sĩ.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalPortal>
      <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-md shadow-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
          <h3 className="text-base font-bold text-slate-800">
            Phân công bác sĩ — {assignment.patientName}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-500 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="p-5 space-y-4 text-sm">
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/70 text-xs text-slate-600 space-y-1">
            <div>
              <strong>Tuổi thai:</strong> {assignment.gestationalAgeLabel}
            </div>
            <div>
              <strong>Ngày dự sinh (EDD):</strong> {assignment.edd}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1.5">
              Chọn bác sĩ phụ trách chính *
            </label>
            <select
              value={selectedDoctorId}
              onChange={(e) => setSelectedDoctorId(e.target.value)}
              className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-white text-sm focus:outline-none focus:border-teal-600"
            >
              {doctors.map((doc) => (
                <option key={doc.id} value={doc.id}>
                  {doc.fullName} ({doc.email})
                </option>
              ))}
            </select>
          </div>

          {error && (
            <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 font-medium">
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 h-9 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 h-9 rounded-xl bg-[#0D9488] hover:bg-[#0F766E] text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
            >
              {saving ? 'Đang lưu...' : 'Lưu phân công'}
            </button>
          </div>
        </form>
      </div>
    </div>
    </ModalPortal>
  );
};
