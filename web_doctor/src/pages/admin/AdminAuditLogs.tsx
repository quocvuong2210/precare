import React, { useEffect, useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { adminService } from '../../services/admin.service';
import type { AuditLogItem } from '../../types/admin.types';

export const AdminAuditLogs: React.FC = () => {
  const [logs, setLogs] = useState<AuditLogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [query, setQuery] = useState('');
  const [actionFilter, setActionFilter] = useState('all');

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      setErrorMsg('');
      try {
        const rows = await adminService.listAuditLogs(actionFilter);
        setLogs(rows);
      } catch (err: unknown) {
        setLogs([]);
        setErrorMsg(
          err instanceof Error ? err.message : 'Không thể tải nhật ký kiểm toán.',
        );
      } finally {
        setLoading(false);
      }
    };
    void load();
  }, [actionFilter]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return logs;
    return logs.filter((row) =>
      (row.userId || '').toLowerCase().includes(q) ||
      row.targetId.toLowerCase().includes(q) ||
      row.targetTable.toLowerCase().includes(q) ||
      row.action.toLowerCase().includes(q),
    );
  }, [logs, query]);

  const actionOptions = useMemo(() => {
    const unique = Array.from(new Set(logs.map((l) => l.action)));
    return ['all', ...unique];
  }, [logs]);

  return (
    <div className="space-y-4">
      {errorMsg && (
        <div className="bg-rose-50 border border-rose-200 rounded-2xl p-4 text-xs text-rose-800 font-medium">
          {errorMsg}
        </div>
      )}

      <div className="bg-white border border-slate-200/80 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[240px] max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Tìm theo Actor UUID, Target UUID hoặc tên bảng..."
            className="w-full h-9 pl-9 pr-3 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-teal-600"
          />
        </div>

        <select
          value={actionFilter}
          onChange={(e) => setActionFilter(e.target.value)}
          className="h-9 px-3 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 bg-white focus:outline-none focus:border-teal-600"
        >
          {actionOptions.map((act) => (
            <option key={act} value={act}>
              {act === 'all' ? 'Tất cả hành động' : act}
            </option>
          ))}
        </select>
      </div>

      <div className="bg-white border border-slate-200/80 rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200/80 text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                <th className="py-3 px-4">Thời gian</th>
                <th className="py-3 px-4">Hành động</th>
                <th className="py-3 px-4">Actor UUID</th>
                <th className="py-3 px-4">Bảng / Target UUID</th>
                <th className="py-3 px-4">IP</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {loading ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-slate-400 text-sm">
                    Đang tải nhật ký kiểm toán...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-slate-400 text-sm">
                    Không có bản ghi nào khớp bộ lọc.
                  </td>
                </tr>
              ) : (
                filtered.map((row) => (
                  <tr key={row.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 text-slate-500 whitespace-nowrap font-mono">
                      {row.accessedAt ? new Date(row.accessedAt).toLocaleString('vi-VN') : '—'}
                    </td>
                    <td className="py-3 px-4">
                      <span className="inline-flex px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-mono font-semibold">
                        {row.action}
                      </span>
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-600">
                      {row.userId ? `${row.userId.slice(0, 13)}...` : 'system'}{' '}
                      {row.actorRole ? `(${row.actorRole})` : ''}
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-500">
                      {row.targetTable} / {row.targetId.slice(0, 13)}...
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-500">{row.ipAddress || '—'}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
