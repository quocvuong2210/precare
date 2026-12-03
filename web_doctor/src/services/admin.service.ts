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
