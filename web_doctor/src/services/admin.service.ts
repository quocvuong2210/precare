import axios from 'axios';
import api from './api';
import { deletionApi } from './deletion.service';
import type { UserRole } from '../types/auth.types';
import type {
  AdminOverviewStats,
  AdminUserItem,
  AuditLogItem,
  CreateDoctorPayload,
  LmsStandardSummary,
  PregnancyAssignmentItem,
  SystemServiceHealth,
} from '../types/admin.types';

interface BackendUserItem {
  id: string;
  email: string;
  full_name: string;
  phone_number?: string | null;
  role: UserRole;
  is_active: boolean;
  created_at?: string | null;
}

interface BackendPregnancyListItem {
  id: string;
  patient_id: string;
  patient_name?: string;
  patient_phone?: string | null;
  primary_doctor_name?: string | null;
  edd?: string;
  status?: string;
  current_gestational_age_formatted?: string;
}

interface BackendPregnancyListResponse {
  success?: boolean;
  data?: {
    items?: BackendPregnancyListItem[];
    pagination?: {
      total_items?: number;
    };
  };
  items?: BackendPregnancyListItem[];
  total_items?: number;
}

interface BackendAnalysisTraceItem {
  pregnancy_profile_id: string;
  warning_level: 'green' | 'yellow' | 'red';
  analyzed_at: string;
}

interface BackendGrowthCurveResponse {
  standard: 'intergrowth_21st' | 'hadlock';
  version: string;
  points?: Array<{ ga_days: number }>;
}

interface BackendAuditLogItem {
  id: number;
  user_id?: string | null;
  actor_role?: UserRole | null;
  action: string;
  target_table: string;
  target_id: string;
  ip_address?: string | null;
  accessed_at?: string | null;
}

function mapUser(raw: BackendUserItem): AdminUserItem {
  return {
    id: raw.id,
    email: raw.email,
    fullName: raw.full_name,
    phoneNumber: raw.phone_number ?? null,
    role: raw.role,
    isActive: raw.is_active,
    createdAt: raw.created_at ?? null,
  };
}

function getGatewayRootUrl(): string {
  const base = api.defaults.baseURL || 'http://localhost:8000/api/v1';
  return base.replace(/\/api\/v1\/?$/, '');
}

export const adminService = {
  async getOverviewStats(): Promise<AdminOverviewStats> {
    const [profilesRes, deletionsRes, usersRes, traceRes, auditRes] = await Promise.allSettled([
      api.get<BackendPregnancyListResponse>('/pregnancy-profiles', {
        params: { page: 1, page_size: 100 },
      }),
      deletionApi.getRequests('pending'),
      api.get<BackendUserItem[]>('/admin/users'),
      api.get<BackendAnalysisTraceItem[]>('/internal/analysis/traceability', {
        params: { limit: 200 },
      }),
      api.get<BackendAuditLogItem[]>('/admin/audit-logs', {
        params: { limit: 5 },
      }),
    ]);

    let activePregnancies: number | null = null;
    let unassignedProfiles: number | null = null;
    const pregnancyBreakdown = {
      active: 0,
      completed: 0,
      terminated: 0,
      assigned: 0,
      unassigned: 0,
    };
    if (profilesRes.status === 'fulfilled') {
      const raw = profilesRes.value.data;
      const items = raw.data?.items || raw.items || [];
      activePregnancies = raw.data?.pagination?.total_items ?? raw.total_items ?? items.length;
      unassignedProfiles = items.filter((p) => !p.primary_doctor_name).length;
      for (const item of items) {
        if (item.status === 'completed') pregnancyBreakdown.completed += 1;
        else if (item.status === 'terminated') pregnancyBreakdown.terminated += 1;
        else pregnancyBreakdown.active += 1;

        if (item.primary_doctor_name) pregnancyBreakdown.assigned += 1;
        else pregnancyBreakdown.unassigned += 1;
      }
    }

    const pendingDeletions =
      deletionsRes.status === 'fulfilled' ? deletionsRes.value.length : null;
    const userBreakdown = {
      doctors: 0,
      activeDoctors: 0,
      pregnantWomen: 0,
      admins: 0,
      lockedUsers: 0,
    };
    let totalUsers: number | null = null;
    if (usersRes.status === 'fulfilled') {
      const users = usersRes.value.data || [];
      totalUsers = users.length;
      for (const u of users) {
        if (u.role === 'doctor') {
          userBreakdown.doctors += 1;
          if (u.is_active) userBreakdown.activeDoctors += 1;
        } else if (u.role === 'pregnant_woman') {
          userBreakdown.pregnantWomen += 1;
        } else if (u.role === 'admin') {
          userBreakdown.admins += 1;
        }
        if (!u.is_active) userBreakdown.lockedUsers += 1;
      }
    }

    const latestByProfile = new Map<string, 'green' | 'yellow' | 'red'>();
    if (traceRes.status === 'fulfilled' && Array.isArray(traceRes.value.data)) {
      const sorted = [...traceRes.value.data].sort(
        (a, b) => new Date(b.analyzed_at).getTime() - new Date(a.analyzed_at).getTime(),
      );
      for (const row of sorted) {
        if (!latestByProfile.has(row.pregnancy_profile_id)) {
          latestByProfile.set(row.pregnancy_profile_id, row.warning_level);
        }
      }
    }

    let greenCount = 0;
    let yellowCount = 0;
    let redCount = 0;
    latestByProfile.forEach((level) => {
      if (level === 'red') redCount += 1;
      else if (level === 'yellow') yellowCount += 1;
      else greenCount += 1;
    });

    const recentAuditLogs: AuditLogItem[] =
      auditRes.status === 'fulfilled' && Array.isArray(auditRes.value.data)
        ? auditRes.value.data.map((row) => ({
            id: row.id,
            userId: row.user_id ?? null,
            actorRole: row.actor_role ?? null,
            action: row.action,
            targetTable: row.target_table,
            targetId: row.target_id,
            ipAddress: row.ip_address ?? null,
            accessedAt: row.accessed_at ?? null,
          }))
        : [];

    return {
      activePregnancies,
      unassignedProfiles,
      pendingDeletions,
      totalUsers,
      warningDistribution: {
        totalProfiles: latestByProfile.size,
        greenCount,
        yellowCount,
        redCount,
      },
      userBreakdown,
      pregnancyBreakdown,
      recentAuditLogs,
    };
  },

  async getSystemHealth(): Promise<SystemServiceHealth[]> {
    const rootUrl = getGatewayRootUrl();
    const results: SystemServiceHealth[] = [];

    const gwStart = performance.now();
    try {
      const res = await axios.get<{ status?: string }>(`${rootUrl}/health`, { timeout: 5000 });
      results.push({
        name: 'Backend API Gateway',
        endpoint: `${rootUrl}/health`,
        status: res.data?.status === 'healthy' ? 'healthy' : 'degraded',
        latencyMs: Math.round(performance.now() - gwStart),
        version: 'FastAPI',
      });
    } catch {
      results.push({
        name: 'Backend API Gateway',
        endpoint: `${rootUrl}/health`,
        status: 'offline',
        latencyMs: null,
        version: '—',
      });
    }

    const mlStart = performance.now();
    try {
      const res = await api.get<{
        status?: string;
        model_version?: string;
        rule_version?: string;
      }>('/internal/analysis/health');
      results.push({
        name: 'Analysis & ML Service (RACA-Net)',
        endpoint: '/api/v1/internal/analysis/health',
        status: res.data?.status === 'healthy' || res.status === 200 ? 'healthy' : 'degraded',
        latencyMs: Math.round(performance.now() - mlStart),
        version: res.data?.model_version || res.data?.rule_version || 'online',
      });
    } catch {
      results.push({
        name: 'Analysis & ML Service (RACA-Net)',
        endpoint: '/api/v1/internal/analysis/health',
        status: 'offline',
        latencyMs: null,
        version: '—',
      });
    }

    return results;
  },

  async getLmsStandards(): Promise<LmsStandardSummary[]> {
    const standards: Array<{ key: 'intergrowth_21st' | 'hadlock'; label: string }> = [
      { key: 'intergrowth_21st', label: 'INTERGROWTH-21st (Ưu tiên chính)' },
      { key: 'hadlock', label: 'Hadlock 1984/1991 (Dự phòng)' },
    ];

    const settled = await Promise.allSettled(
      standards.map((s) =>
        api.get<BackendGrowthCurveResponse>('/growth-references/curves', {
          params: { standard: s.key, metric: 'efw' },
        }),
      ),
    );

    return standards.map((s, idx) => {
      const res = settled[idx];
      if (res.status !== 'fulfilled') {
        return {
          standard: s.key,
          label: s.label,
          version: 'Chưa tải được',
          pointsCount: 0,
          gaRangeLabel: 'Không có dữ liệu từ API',
        };
      }
      const points = res.value.data.points || [];
      const minGa = points[0]?.ga_days;
      const maxGa = points[points.length - 1]?.ga_days;
      return {
        standard: s.key,
        label: s.label,
        version: res.value.data.version || 'v1.0',
        pointsCount: points.length,
        gaRangeLabel:
          minGa !== undefined && maxGa !== undefined
            ? `EFW: ${minGa}–${maxGa} ngày (${points.length} mốc)`
            : 'Chưa có mốc dữ liệu',
      };
    });
  },

  async listUsers(): Promise<AdminUserItem[]> {
    const res = await api.get<BackendUserItem[]>('/admin/users');
    return (res.data || []).map(mapUser);
  },

  async listDoctors(): Promise<AdminUserItem[]> {
    const res = await api.get<BackendUserItem[]>('/admin/doctors');
    return (res.data || []).map(mapUser);
  },

  async createDoctorAccount(payload: CreateDoctorPayload): Promise<AdminUserItem> {
    const res = await api.post<BackendUserItem>('/admin/doctors', {
      full_name: payload.fullName.trim(),
      email: payload.email.trim().toLowerCase(),
      password: payload.password,
      phone_number: payload.phoneNumber?.trim() || null,
    });
    return mapUser(res.data);
  },

  async toggleUserStatus(userId: string, nextActive: boolean): Promise<AdminUserItem> {
    const res = await api.patch<BackendUserItem>(`/admin/users/${userId}/status`, {
      is_active: nextActive,
    });
    return mapUser(res.data);
  },

  async listAssignments(): Promise<PregnancyAssignmentItem[]> {
    const res = await api.get<BackendPregnancyListResponse>('/pregnancy-profiles', {
      params: { page: 1, page_size: 100 },
    });
    const raw = res.data;
    const items = raw.data?.items || raw.items || [];
    return items.map((p) => ({
      profileId: p.id,
      patientId: p.patient_id,
      patientName: p.patient_name || 'Thai phụ',
      patientPhone: p.patient_phone ?? null,
      gestationalAgeLabel: p.current_gestational_age_formatted || 'Chưa cập nhật',
      edd: p.edd || '—',
      status: p.status || 'active',
      primaryDoctorName: p.primary_doctor_name ?? null,
    }));
  },

  async assignDoctorToProfile(
    profileId: string,
    doctorId: string,
  ): Promise<{ profileId: string; primaryDoctorName: string }> {
    const res = await api.patch<{
      profile_id: string;
      primary_doctor_name: string;
    }>(`/admin/pregnancy-profiles/${profileId}/assign-doctor`, {
      doctor_id: doctorId,
    });
    return {
      profileId: res.data.profile_id,
      primaryDoctorName: res.data.primary_doctor_name,
    };
  },

  async listAuditLogs(action?: string): Promise<AuditLogItem[]> {
    const res = await api.get<BackendAuditLogItem[]>('/admin/audit-logs', {
      params: action && action !== 'all' ? { action, limit: 150 } : { limit: 150 },
    });
    return (res.data || []).map((row) => ({
      id: row.id,
      userId: row.user_id ?? null,
      actorRole: row.actor_role ?? null,
      action: row.action,
      targetTable: row.target_table,
      targetId: row.target_id,
      ipAddress: row.ip_address ?? null,
      accessedAt: row.accessed_at ?? null,
    }));
  },
};
