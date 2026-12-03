import React, { useEffect, useState } from 'react';
import { UserCog } from 'lucide-react';
import { adminService } from '../../services/admin.service';
import type { AdminUserItem, PregnancyAssignmentItem } from '../../types/admin.types';
import { AssignDoctorModal } from '../../components/admin/AssignDoctorModal';
import { useNotify } from '../../context/NotificationContext';

const STATUS_BADGES: Record<string, { label: string; cls: string }> = {
  active: { label: 'Đang theo dõi', cls: 'bg-emerald-50 text-emerald-700' },
  completed: { label: 'Đã hoàn thành', cls: 'bg-slate-100 text-slate-700' },
  terminated: { label: 'Đã kết thúc', cls: 'bg-rose-50 text-rose-700' },
};

export const AdminAssignments: React.FC = () => {
  const { notify } = useNotify();
  const [items, setItems] = useState<PregnancyAssignmentItem[]>([]);
  const [doctors, setDoctors] = useState<AdminUserItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [editingItem, setEditingItem] = useState<PregnancyAssignmentItem | null>(null);

  const loadData = async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const [assignments, doctorList] = await Promise.all([
        adminService.listAssignments(),
        adminService.listDoctors(),
      ]);
      setItems(assignments);
      setDoctors(doctorList);
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Không thể tải danh sách hồ sơ từ Backend.',
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, []);

  const handleAssign = async (profileId: string, doctorId: string) => {
    const res = await adminService.assignDoctorToProfile(profileId, doctorId);
    setItems((prev) =>
      prev.map((it) =>
        it.profileId === res.profileId
          ? { ...it, primaryDoctorName: res.primaryDoctorName }
          : it,
      ),
    );
    notify.success(`Đã phân công ${res.primaryDoctorName} phụ trách hồ sơ.`);
  };

  return (
    <div className="space-y-4">
      {errorMsg && (
        <div className="bg-rose-50 border border-rose-200 rounded-2xl p-4 text-xs text-rose-800 font-medium">
          {errorMsg}
        </div>
      )}

      <div className="bg-white border border-slate-200/80 rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200/80 text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                <th className="py-3 px-4">Thai phụ / Mã hồ sơ</th>
                <th className="py-3 px-4">Tuổi thai & Dự sinh</th>
                <th className="py-3 px-4">Trạng thái hồ sơ</th>
                <th className="py-3 px-4">Bác sĩ phụ trách chính</th>
                <th className="py-3 px-4 text-right">Điều phối</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {loading ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-slate-400">
                    Đang tải danh sách hồ sơ thai kỳ thật từ Backend...
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-slate-400">
                    Chưa có hồ sơ thai kỳ nào trong cơ sở dữ liệu.
                  </td>
                </tr>
              ) : (
                items.map((item) => {
                  const statusMeta = STATUS_BADGES[item.status] || {
                    label: item.status,
                    cls: 'bg-slate-100 text-slate-700',
                  };
                  return (
                    <tr key={item.profileId} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-800">{item.patientName}</div>
                        <div className="text-[11px] text-slate-400 font-mono">
                          {item.profileId.slice(0, 13)}...
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-800">{item.gestationalAgeLabel}</div>
                        <div className="text-xs text-slate-500">EDD: {item.edd}</div>
                      </td>
                      <td className="py-3 px-4">
                        <span className={`inline-flex px-2.5 py-0.5 rounded-full text-xs font-semibold ${statusMeta.cls}`}>
                          {statusMeta.label}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        {item.primaryDoctorName ? (
                          <span className="font-medium text-slate-800">{item.primaryDoctorName}</span>
                        ) : (
                          <span className="inline-flex px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-50 text-amber-700">
                            Chưa phân công
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          disabled={doctors.length === 0}
                          onClick={() => setEditingItem(item)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-teal-50 text-teal-700 hover:bg-teal-100 cursor-pointer disabled:opacity-50"
                        >
                          <UserCog className="w-3.5 h-3.5" />
                          {item.primaryDoctorName ? 'Đổi bác sĩ' : 'Phân công'}
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <AssignDoctorModal
        assignment={editingItem}
        doctors={doctors}
        onClose={() => setEditingItem(null)}
        onSave={handleAssign}
      />
    </div>
  );
};
