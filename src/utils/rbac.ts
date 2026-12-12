import type { UserRole } from '../types/heatshield';

export const VALID_ROLES: readonly UserRole[] = [
  'SafetyDirector',
  'SiteSupervisor',
  'HseEngineer',
  'Worker',
] as const;

export const ROLE_LABELS: Record<UserRole, string> = {
  SafetyDirector: 'Safety Director',
  SiteSupervisor: 'Site Supervisor',
  HseEngineer: 'HSE Engineer',
  Worker: 'Worker',
};

export const PRIVILEGED_ROLES: readonly UserRole[] = [
  'SafetyDirector',
  'SiteSupervisor',
  'HseEngineer',
] as const;

/**
 * Derives authorization role strictly from server-verified role/group assignments.
 * Defaults to least-privilege ('Worker') if no recognized privileged role is present.
 * Never trusts client-supplied self-signup role strings.
 */
export function resolveRoleFromGroups(groups: unknown): UserRole {
  const list = Array.isArray(groups)
    ? groups.map((g) => String(g).trim())
    : typeof groups === 'string'
      ? groups
          .split(',')
          .map((g) => g.trim())
          .filter(Boolean)
      : [];

  if (list.includes('SafetyDirector')) return 'SafetyDirector';
  if (list.includes('SiteSupervisor')) return 'SiteSupervisor';
  if (list.includes('HseEngineer')) return 'HseEngineer';
  return 'Worker';
}

export function isPrivilegedRole(role: UserRole): boolean {
  return PRIVILEGED_ROLES.includes(role);
}

export function canMutateWorksites(role: UserRole): boolean {
  return role === 'SafetyDirector' || role === 'SiteSupervisor' || role === 'HseEngineer';
}

export function canDispatchAlerts(role: UserRole): boolean {
  return role === 'SafetyDirector' || role === 'SiteSupervisor' || role === 'HseEngineer';
}

export function canViewReports(role: UserRole): boolean {
  return role === 'SafetyDirector' || role === 'SiteSupervisor' || role === 'HseEngineer';
}

export function canRunHeatwaveDrill(role: UserRole): boolean {
  return role === 'SafetyDirector' || role === 'SiteSupervisor' || role === 'HseEngineer';
}

export function canManageUserRoles(role: UserRole): boolean {
  return role === 'SafetyDirector';
}
