import React, { useEffect, useMemo, useState } from 'react';
import { Lock, Plus, Search, Unlock } from 'lucide-react';
import { adminService } from '../../services/admin.service';
import type { AdminUserItem, CreateDoctorPayload } from '../../types/admin.types';
import type { UserRole } from '../../types/auth.types';
import { UserFormModal } from '../../components/admin/UserFormModal';
import { useNotify } from '../../context/NotificationContext';

const ROLE_LABELS: Record<UserRole, { label: string; badge: string }> = {
  admin: { label: 'Quản trị viên', badge: 'bg-violet-50 text-violet-700' },
  doctor: { label: 'Bác sĩ', badge: 'bg-teal-50 text-teal-700' },
  pregnant_woman: { label: 'Thai phụ', badge: 'bg-sky-50 text-sky-700' },
};

export const AdminUsers: React.FC = () => {
  const { notify } = useNotify();
  const [users, setUsers] = useState<AdminUserItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | UserRole>('all');
  const [showCreateModal, setShowCreateModal] = useState(false);

  const loadUsers = async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const list = await adminService.listUsers();
      setUsers(list);
    } catch (err: unknown) {
      setUsers([]);
      setErrorMsg(err instanceof Error ? err.message : 'Không thể tải danh sách người dùng.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadUsers();
  }, []);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => {
      if (roleFilter !== 'all' && u.role !== roleFilter) return false;
      if (!q) return true;
      return (
        u.fullName.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        (u.phoneNumber || '').toLowerCase().includes(q)
      );
    });
  }, [users, search, roleFilter]);

  const handleCreateDoctor = async (payload: CreateDoctorPayload) => {
    await adminService.createDoctorAccount(payload);
    notify.success('Đã tạo tài khoản bác sĩ mới.');
    await loadUsers();
  };

  const handleToggleStatus = async (user: AdminUserItem) => {
    try {
      const updated = await adminService.toggleUserStatus(user.id, !user.isActive);
      setUsers((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
      notify.info(
        updated.isActive
          ? `Đã mở khóa tài khoản ${updated.fullName}.`
          : `Đã tạm khóa tài khoản ${updated.fullName}.`,
      );
    } catch (err: unknown) {
      notify.error(err instanceof Error ? err.message : 'Không thể cập nhật trạng thái.');
    }
  };

  return (
    <div className="space-y-5">
      {errorMsg && (
        <div className="bg-rose-50 border border-rose-200 rounded-2xl p-4 text-xs text-rose-800 font-medium">
          {errorMsg}
        </div>
      )}

      <div className="bg-white border border-slate-200/80 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 flex-1 min-w-[260px]">
          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm theo họ tên, email, số điện thoại..."
              className="w-full h-9 pl-9 pr-3 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-teal-600"
            />
          </div>

          <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-xl">
            {(
              [
                { id: 'all', label: 'Tất cả' },
                { id: 'doctor', label: 'Bác sĩ' },
                { id: 'pregnant_woman', label: 'Thai phụ' },
                { id: 'admin', label: 'Admin' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setRoleFilter(tab.id)}
                className={`px-3 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                  roleFilter === tab.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <button
          type="button"
          onClick={() => setShowCreateModal(true)}
          className="inline-flex items-center gap-2 px-4 h-9 rounded-xl bg-[#0D9488] hover:bg-[#0F766E] text-white text-xs font-semibold cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          Tạo tài khoản Bác sĩ
        </button>
      </div>

      <div className="bg-white border border-slate-200/80 rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200/80 text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                <th className="py-3 px-4">Người dùng</th>
                <th className="py-3 px-4">Số điện thoại</th>
                <th className="py-3 px-4">Vai trò</th>
                <th className="py-3 px-4">Trạng thái</th>
                <th className="py-3 px-4 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {loading ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-slate-400">
                    Đang tải danh sách tài khoản...
                  </td>
                </tr>
              ) : filteredUsers.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-slate-400">
                    Không tìm thấy tài khoản phù hợp.
                  </td>
                </tr>
              ) : (
                filteredUsers.map((user) => {
                  const roleMeta = ROLE_LABELS[user.role];
                  return (
                    <tr key={user.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-800">{user.fullName}</div>
                        <div className="text-xs text-slate-500">{user.email}</div>
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600">
                        {user.phoneNumber || '—'}
                      </td>
                      <td className="py-3 px-4">
                        <span className={`inline-flex px-2.5 py-0.5 rounded-full text-xs font-semibold ${roleMeta.badge}`}>
                          {roleMeta.label}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`inline-flex px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                            user.isActive
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-rose-50 text-rose-700'
                          }`}
                        >
                          {user.isActive ? 'Đang hoạt động' : 'Đang khóa'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right">
                        {user.role !== 'admin' && (
                          <button
                            type="button"
                            onClick={() => void handleToggleStatus(user)}
                            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                              user.isActive
                                ? 'bg-rose-50 text-rose-700 hover:bg-rose-100'
                                : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                            }`}
                          >
                            {user.isActive ? (
                              <>
                                <Lock className="w-3.5 h-3.5" /> Khóa
                              </>
                            ) : (
                              <>
                                <Unlock className="w-3.5 h-3.5" /> Mở khóa
                              </>
                            )}
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <UserFormModal
        open={showCreateModal}
        onClose={() => setShowCreateModal(false)}
        onSubmit={handleCreateDoctor}
      />
    </div>
  );
};
