import {
  SUBJECT_OF_USER_TYPE,
  type AccountHistoryDto,
  type AccountNoteCreateInput,
  type AccountNoteDto,
  type AccountRestrictionDto,
  type AccountSubject,
  type PlatformUserType,
  type RestrictionCreateInput,
  type RestrictionLiftInput,
  type RestrictionResultDto,
  type SignOutResultDto,
} from "@workspace/ops-contracts"

import type { OpsClient, PayoutRunDto } from "./index"

/** A person or an organization, with the same controls on both, for ops web and the ops phone app. */
export type AccessTarget = {
  subject: AccountSubject
  id: string
  /** What is typed to confirm. Null while Clerk is down and nobody can tell. */
  name: string | null
  read: () => Promise<AccountHistoryDto>
  restrict: (body: RestrictionCreateInput) => Promise<RestrictionResultDto>
  lift: (restrictionId: number, body: RestrictionLiftInput) => Promise<AccountRestrictionDto>
  addNote: (body: AccountNoteCreateInput) => Promise<AccountNoteDto>
  /** Nobody signs in as an organization. */
  signOut: (() => Promise<SignOutResultDto>) | null
  /** They deleted their account, so the only thing left to do is lift what still stands. */
  deleted?: boolean
}

export const personTarget = (client: OpsClient, type: PlatformUserType, id: string, name: string | null): AccessTarget => ({
  subject: SUBJECT_OF_USER_TYPE[type],
  id,
  name,
  read: () => client.users.get(type, id),
  restrict: (body) => client.users.restrict(type, id, body),
  lift: (restrictionId, body) => client.users.liftRestriction(type, id, restrictionId, body),
  addNote: (body) => client.users.addNote(type, id, body),
  signOut: () => client.users.signOutEverywhere(type, id),
})

/** Someone without a sign-in account any more. They have no name either, so the user id is typed to confirm. */
export const deletedPersonTarget = (client: OpsClient, type: PlatformUserType, id: string): AccessTarget => ({
  ...personTarget(client, type, id, id),
  read: async () => ({ restrictions: await client.users.restrictions(type, id), notes: [], timeline: [] }),
  signOut: null,
  deleted: true,
})

export const orgTarget = (client: OpsClient, id: number, name: string): AccessTarget => ({
  subject: "org",
  id: String(id),
  name,
  read: async () => {
    const { history } = await client.advertiserOrgs.get(id)
    // Only admins get it. Nothing here would look the same as everything lifted.
    if (!history) throw new Error("Only an admin can see this organization's history.")
    return history
  },
  restrict: (body) => client.advertiserOrgs.restrict(id, body),
  lift: (restrictionId, body) => client.advertiserOrgs.liftRestriction(id, restrictionId, body),
  addNote: (body) => client.advertiserOrgs.addNote(id, body),
  signOut: null,
})

type RunDriver = PayoutRunDto["drivers"][number]

/** A hold as the payout run tells it: enough to release it. */
export const holdInRun = (hold: NonNullable<RunDriver["hold"]>): AccountRestrictionDto => ({
  ...hold,
  kind: "payout_hold",
  publicMessage: null,
  endsAt: null,
  active: true,
  createdByEmail: "",
  createdAt: "",
  liftedAt: null,
  liftedByEmail: null,
})

export const runHistory = (driver: RunDriver): AccountHistoryDto => ({ restrictions: driver.hold ? [holdInRun(driver.hold)] : [], notes: [], timeline: [] })

/** For holding and releasing payouts from a run, which needs `payouts`. The person's own page is for admins, so this reads the run again. */
export const runTarget = (client: OpsClient, month: string, driver: RunDriver): AccessTarget => ({
  ...personTarget(client, "drivers", driver.driverUserId ?? "", driver.name),
  read: async () => {
    const now = (await client.payouts.getRun(month)).drivers.find((d) => d.driverProfileId === driver.driverProfileId)
    if (!now) throw new Error("This driver isn't in the run any more.")
    return runHistory(now)
  },
})
