import { deletedPersonTarget as deletedActions, orgTarget as orgActions, personTarget as personActions, type AccessTarget as Actions, type OpsClient } from "@workspace/ops-api-client"
import type { PlatformUserType } from "@workspace/ops-contracts"

/** `queryKeys`: the page this is on, and everything that shows the same thing. */
export type AccessTarget = Actions & { queryKeys: readonly (readonly unknown[])[] }

export const personKey = (type: PlatformUserType, id: string) => ["ops-platform-user", type, id] as const
export const orgKey = (id: number) => ["ops-advertiser-org", id] as const

export const personTarget = (client: OpsClient, type: PlatformUserType, id: string, name: string | null): AccessTarget => ({
  ...personActions(client, type, id, name),
  queryKeys: [personKey(type, id), ["ops-platform-users"]],
})

export const deletedPersonTarget = (client: OpsClient, type: PlatformUserType, id: string): AccessTarget => ({
  ...deletedActions(client, type, id),
  queryKeys: [personKey(type, id)],
})

/** Campaigns say whether their organization is suspended. */
export const orgTarget = (client: OpsClient, id: number, name: string): AccessTarget => ({
  ...orgActions(client, id, name),
  queryKeys: [orgKey(id), ["ops-campaigns"]],
})
