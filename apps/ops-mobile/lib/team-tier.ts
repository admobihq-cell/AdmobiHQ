import type { OpsRoleDto, TeamRoleUpdateInput } from "@workspace/ops-contracts"

/** One picker holds both kinds of access: "admin", or a member with a role. */
export const ADMIN_VALUE = "admin"
export const memberValue = (roleId: number) => `member:${roleId}`

export const tierOptions = (roles: OpsRoleDto[]) => [{ value: ADMIN_VALUE, label: "Admin" }, ...roles.map((role) => ({ value: memberValue(role.id), label: role.name }))]

export function decodeTier(value: string): TeamRoleUpdateInput | null {
  if (value === ADMIN_VALUE) return { tier: "admin" }
  const roleId = Number(value.slice("member:".length))
  return value.startsWith("member:") && Number.isFinite(roleId) ? { tier: "member", roleId } : null
}
