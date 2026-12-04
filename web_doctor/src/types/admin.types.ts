import type { UserRole } from './auth.types';

export type AdminTabType =
  | 'overview'
  | 'users'
  | 'assignments'
  | 'deletions'
  | 'audit-logs';

export interface AdminUserItem {
  id: string;
  email: string;
  fullName: string;
  phoneNumber?: string | null;
  role: UserRole;
  isActive: boolean;
  createdAt?: string | null;
}

export interface CreateDoctorPayload {
  fullName: string;
  email: string;
  password: string;
  phoneNumber?: string;
}

export interface PregnancyAssignmentItem {
  profileId: string;
  patientId: string;
  patientName: string;
  patientPhone: string | null;
  gestationalAgeLabel: string;
  edd: string;
  status: string;
  primaryDoctorName: string | null;
}

export interface AuditLogItem {
  id: number;
  userId: string | null;
  actorRole: UserRole | null;
  action: string;
  targetTable: string;
  targetId: string;
  ipAddress: string | null;
  accessedAt: string | null;
}

export interface SystemServiceHealth {
  name: string;
  endpoint: string;
  status: 'healthy' | 'degraded' | 'offline';
  latencyMs: number | null;
  version: string;
}

export interface LmsStandardSummary {
  standard: 'intergrowth_21st' | 'hadlock';
  label: string;
  version: string;
  pointsCount: number;
  gaRangeLabel: string;
}

export interface WarningDistributionStats {
  totalProfiles: number;
  greenCount: number;
  yellowCount: number;
  redCount: number;
}

export interface UserRoleBreakdown {
  doctors: number;
  activeDoctors: number;
  pregnantWomen: number;
  admins: number;
  lockedUsers: number;
}

export interface PregnancyStatusBreakdown {
  active: number;
  completed: number;
  terminated: number;
  assigned: number;
  unassigned: number;
}

export interface AdminOverviewStats {
  activePregnancies: number | null;
  unassignedProfiles: number | null;
  pendingDeletions: number | null;
  totalUsers: number | null;
  warningDistribution: WarningDistributionStats;
  userBreakdown: UserRoleBreakdown;
  pregnancyBreakdown: PregnancyStatusBreakdown;
  recentAuditLogs: AuditLogItem[];
}
