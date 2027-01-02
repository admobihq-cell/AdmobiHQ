import {
  PICTURE_SAVE_LIMIT_MS,
  buildListQueryParams,
  type BookingCreatedDto,
  type BookingCreateInput,
  type BookingCustomerMatch,
  type BookingPaymentInput,
  type BookingUpdateInput,
  type MediaFolderDto,
  type MediaUploadTicketDto,
  type OpsBookingDto,
  type BillingDocumentDto,
  type BillingDocumentInput,
  type BillingDocumentKind,
  type BillingDocumentListItemDto,
  type BillingDocumentOptionsDto,
  type BillingDocumentStatus,
  type BillingSendOutcome,
  type BillingStatusAction,
  type RecordBillingPaymentInput,
  type AnnouncementDto,
  type ApiErrorResponse,
  type AuditEventDto,
  type AuditListQueryParams,
  type AnnouncementTemplateCreateInput,
  type AnnouncementTemplateDto,
  type AnnouncementTemplateUpdateInput,
  type BroadcastCreateInput,
  type OpsMediaAssetDto,
  type OpsMediaUpdateInput,
  type PickedPicture,
  type OrgBroadcastCreateInput,
  type OrgBroadcastPreview,
  type OrgBroadcastPreviewInput,
  type BulkResponse,
  type AreaCapacityDto,
  type CampaignBoardDto,
  type OpsCampaignCalendarDto,
  type OpsCampaignDto,
  type CampaignListItemDto,
  type CampaignListQueryParams,
  type CreativeChangeReviewInput,
  type SafetyIncidentLogInput,
  type SosDriverMatchDto,
  type ListExportInput,
  type OpsListKey,
  type OpsSavedViewCreateInput,
  type SavedViewDto,
  type SavedViewUpdateInput,
  type AccountNoteCreateInput,
  type AccountNoteDto,
  type AccountPersonDto,
  type AccountRestrictionDto,
  type MemberRestoreInput,
  type OpsOwnershipTransferInput,
  type RestrictionCreateInput,
  type RestrictionLiftInput,
  type RestrictionResultDto,
  type SignOutResultDto,
  type HolidayConfirmInput,
  type HolidayCreateInput,
  type HolidayGreetingDto,
  type HolidayListDto,
  type HolidayPreviewDto,
  type HolidayUpdateInput,
  type BulkReviewInput,
  type BulkReviewResult,
  type CampaignReviewInput,
  type RecordTransactionInput,
  type ActionQueueItem,
  type AdvertiserDashboardDto,
  type IntegrationDto,
  type AttentionItemDto,
  type DeliveryDto,
  type FleetDashboardDto,
  type InventoryDto,
  type PipelineDto,
  type SupportDashboardDto,
  type FinanceLedgerDto,
  type FinanceOverviewDto,
  type FinancePayoutsDto,
  type RecordOptionsDto,
  type ToolCostsDto,
  type WalletRowDto,
  type DateRangeKey,
  type DocumentExportRequest,
  type DriverApplicationListItemDto,
  type DriverBulkInput,
  type DriverCreateInput,
  type DriverDto,
  type DriverProfileDto,
  type DriverProfileReviewInput,
  type DriverUpdateInput,
  type FleetBulkInput,
  type FleetCreateInput,
  type FleetPartnerDto,
  type FleetUpdateInput,
  type LeadBulkInput,
  type LeadCreateInput,
  type LeadDto,
  type LeadUpdateInput,
  type ListQueryParams,
  type MeDto,
  type MediaKitBulkInput,
  type MediaKitCreateInput,
  type MediaKitRequestDto,
  type MediaKitUpdateInput,
  type OpsAdvertiserOrgDetailDto,
  type OpsAdvertiserOrgListItemDto,
  type PaginatedResponse,
  type PlatformFlagDto,
  type PlatformFlagUpdateInput,
  type PauseDto,
  type PauseUpdateInput,
  JOBS,
  type JobKey,
  type SystemHealthDto,
  type CompanyDetails,
  type CompanyDto,
  type CompanyUpdateInput,
  type AlertChannel,
  type AlertPreferenceInput,
  type MyAlertsDto,
  type PlatformUserListDto,
  type PlatformUserType,
  type SafetyIncidentDetailDto,
  type SafetyIncidentDto,
  type SafetyIncidentMessageCreateInput,
  type SafetyIncidentOpsUpdateInput,
  type SafetyIncidentUpdateDto,
  type SafetyListQueryParams,
  type StatsResponseDto,
  type SuccessResponse,
  type SupportCaseDetailDto,
  type SupportCaseDto,
  type SupportCaseUpdateInput,
  type SupportListQueryParams,
  type SupportMessageCreateInput,
  type SupportMessageDto,
  type OpsRoleCreateInput,
  type OpsRoleDto,
  type OpsRoleUpdateInput,
  type PaginationParams,
  type TeamDto,
  type TeamInvitationDto,
  type TeamInviteInput,
  type TeamMemberDto,
  type TeamRoleUpdateInput,
  type WaitlistBulkInput,
  type WaitlistCreateInput,
  type WaitlistEntryDto,
  type WaitlistUpdateInput,
  type PaystackPageDto,
  type PaystackResource,
  type PaystackRowDto,
  type PaystackSummaryDto,
  moneyOutcomeUnknown,
  SearchResponseDto,
} from "@workspace/ops-contracts"

import { mediaListPath, type MediaListParams } from "@workspace/ops-contracts/customer-paths"
import { sendToStorage, type NativeFile } from "./send-to-storage"
export { sendToStorage }

import type { IntegrationTotals, IntegrationWrite } from "@workspace/ops-contracts/integration-costs"

import { getApiBaseUrl, publicApiUrl } from "./base-url"

export type PaystackListParams = {
  page?: number
  perPage?: number
  from?: string
  to?: string
  status?: string
  reference?: string
  email?: string
}

const paystackQuery = (q: Record<string, string | number | undefined>) =>
  new URLSearchParams(
    Object.entries(q).flatMap(([k, v]) => (v === undefined || v === "" ? [] : [[k, String(v)]])),
  ).toString()
import { OpsApiError } from "./errors"
import { formatApiError, formatApiErrorResponse } from "./format-error"
import { publicApiFetch, type PublicApiResult } from "./public-fetch"

export { OpsApiError, getApiBaseUrl, publicApiUrl, formatApiError, formatApiErrorResponse, publicApiFetch }
export type { PublicApiResult, DocumentExportRequest }

export type OpsClientOptions = {
  /** Base URL for the API, e.g. `https://api.admobihq.com` or `http://localhost:3003`. */
  baseUrl: string
  /** API path prefix. Defaults to `/v1`. */
  apiPrefix?: string
  /** Returns a Clerk session JWT, or null if unauthenticated. */
  getToken: () => Promise<string | null>
  /** Optional fetch implementation (defaults to global fetch). */
  fetch?: typeof fetch
  /** Abort a request if it hasn't completed within this many ms. Defaults to 12000. */
  requestTimeoutMs?: number
}

type EntityResource<
  TDto,
  TCreate,
  TUpdate,
  TBulk,
  TList extends ListQueryParams = ListQueryParams,
> = {
  list: (params?: TList) => Promise<PaginatedResponse<TDto>>
  get: (id: number) => Promise<TDto>
  create: (body: TCreate) => Promise<TDto>
  update: (id: number, body: TUpdate) => Promise<TDto>
  delete: (id: number) => Promise<SuccessResponse>
  bulk: (body: TBulk) => Promise<BulkResponse>
}

export type OpsClient = {
  me: {
    get: () => Promise<MeDto>
  }
  documents: {
    /** A PDF, or a workbook with `format: "xlsx"`. */
    export: (body: DocumentExportRequest) => Promise<Blob>
  }
  exports: {
    /** Every row matching the filters, as a file. 413 when there are too many: ask for narrower filters. */
    list: (body: ListExportInput) => Promise<Blob>
  }
  /** Your own saved filters. */
  savedViews: {
    list: (page: OpsListKey) => Promise<{ items: SavedViewDto[] }>
    create: (body: OpsSavedViewCreateInput) => Promise<SavedViewDto>
    update: (id: number, body: SavedViewUpdateInput) => Promise<SavedViewDto>
    delete: (id: number) => Promise<SuccessResponse>
  }
  /** Announcements → Holidays. All need `announcements`. */
  holidays: {
    /** The coming 12 months, soonest first. */
    list: () => Promise<HolidayListDto>
    create: (body: HolidayCreateInput) => Promise<HolidayGreetingDto>
    update: (id: number, body: HolidayUpdateInput) => Promise<HolidayGreetingDto>
    /** Confirming today starts sending at once; the answer doesn't wait for it to finish. */
    confirmDate: (id: number, body: HolidayConfirmInput) => Promise<HolidayGreetingDto>
    skip: (id: number) => Promise<HolidayGreetingDto>
    /** Sends nothing. */
    preview: (id: number) => Promise<HolidayPreviewDto>
  }
  /** The ops Media Manager: the team's own files, for messages and bookings. Needs `campaigns` or `announcements`. */
  media: {
    list: (params: MediaListParams) => Promise<PaginatedResponse<OpsMediaAssetDto>>
    upload: (file: File | NativeFile, folderId: number | null) => Promise<OpsMediaAssetDto>
    update: (id: number, body: OpsMediaUpdateInput) => Promise<OpsMediaAssetDto>
    /** For everyone. Messages and bookings that used it keep their own copy. */
    remove: (id: number) => Promise<SuccessResponse>
    /** Your own star. */
    star: (id: number, starred: boolean) => Promise<unknown>
    file: (id: number) => Promise<Blob>
    /** The same file, for an app that fetches it with the bearer token itself. */
    fileUrl: (id: number) => string
    /** The public copy a message shows. `alt` is needed when the file has no description yet. */
    messagePicture: (id: number, alt?: string) => Promise<PickedPicture>
    folders: {
      list: () => Promise<MediaFolderDto[]>
      create: (name: string) => Promise<MediaFolderDto>
      rename: (id: number, name: string) => Promise<unknown>
      /** The files inside stay. */
      remove: (id: number) => Promise<unknown>
    }
  }
  leads: EntityResource<
    LeadDto,
    LeadCreateInput,
    LeadUpdateInput,
    LeadBulkInput,
    ListQueryParams & { budget?: string; status?: string }
  >
  fleet: EntityResource<
    FleetPartnerDto,
    FleetCreateInput,
    FleetUpdateInput,
    FleetBulkInput,
    ListQueryParams & { city?: string; status?: string }
  >
  drivers: EntityResource<
    DriverDto,
    DriverCreateInput,
    DriverUpdateInput,
    DriverBulkInput,
    ListQueryParams & { city?: string; status?: string; vehicleType?: string }
  >
  waitlist: EntityResource<
    WaitlistEntryDto,
    WaitlistCreateInput,
    WaitlistUpdateInput,
    WaitlistBulkInput
  >
  mediaKit: EntityResource<
    MediaKitRequestDto,
    MediaKitCreateInput,
    MediaKitUpdateInput,
    MediaKitBulkInput
  >
  stats: {
    get: (params?: { range?: DateRangeKey }) => Promise<StatsResponseDto>
  }
  pushTokens: {
    register: (body: {
      expoPushToken: string
      platform?: "android" | "ios" | "web"
    }) => Promise<SuccessResponse>
    unregister: (body: { expoPushToken: string }) => Promise<SuccessResponse>
  }
  notifications: {
    broadcast: (body: BroadcastCreateInput) => Promise<AnnouncementDto>
    list: (params?: {
      page?: number
      pageSize?: number
      sortDir?: "asc" | "desc"
      search?: string
    }) => Promise<PaginatedResponse<AnnouncementDto>>
    delete: (id: number) => Promise<SuccessResponse>
    /** Message chosen advertiser organizations by in-app notice, push and email. */
    broadcastOrgs: (body: OrgBroadcastCreateInput) => Promise<AnnouncementDto>
    /** Who a send would reach. Sends nothing. */
    previewOrgBroadcast: (body: OrgBroadcastPreviewInput) => Promise<OrgBroadcastPreview>
    /** Organizations for the picker: by name search, or by id to name a pre-filled selection. */
    searchOrgs: (params: { q?: string; ids?: number[] }) => Promise<{ items: { id: number; name: string }[] }>
  }
  announcementTemplates: {
    list: (params?: { includeArchived?: boolean }) => Promise<{ items: AnnouncementTemplateDto[] }>
    create: (body: AnnouncementTemplateCreateInput) => Promise<AnnouncementTemplateDto>
    update: (id: number, body: AnnouncementTemplateUpdateInput) => Promise<AnnouncementTemplateDto>
    /** Archives; the template stays listed with `includeArchived`. */
    archive: (id: number) => Promise<SuccessResponse>
  }
  audit: {
    list: (params?: AuditListQueryParams) => Promise<PaginatedResponse<AuditEventDto>>
  }
  flags: {
    list: () => Promise<{ items: PlatformFlagDto[] }>
    update: (body: PlatformFlagUpdateInput) => Promise<PlatformFlagDto>
  }
  pauses: {
    /** Every switch, paused or not. Needs `flags`. */
    list: () => Promise<{ items: PauseDto[] }>
    update: (body: PauseUpdateInput) => Promise<PauseDto>
  }
  /** Settings → My alerts: always your own. */
  alerts: {
    mine: () => Promise<MyAlertsDto>
    update: (body: AlertPreferenceInput) => Promise<AlertPreferenceInput>
    sendTest: (channel: AlertChannel) => Promise<{ sentTo: string }>
  }
  /** Settings → Company & billing. Admins only. */
  company: {
    get: () => Promise<CompanyDto>
    update: (body: CompanyUpdateInput) => Promise<CompanyDto>
    /** Sample invoice PDF from details that needn't be saved. */
    sample: (details: CompanyDetails) => Promise<Blob>
  }
  /** Settings → Health. Admins only. */
  health: {
    get: () => Promise<SystemHealthDto>
    /** Waits for the job to finish, which can take minutes. */
    runJob: (job: JobKey) => Promise<unknown>
  }
  team: {
    list: () => Promise<TeamDto>
    invite: (body: TeamInviteInput) => Promise<TeamInvitationDto>
    updateRole: (userId: string, body: TeamRoleUpdateInput) => Promise<TeamMemberDto>
    removeMember: (userId: string) => Promise<SuccessResponse>
    revokeInvitation: (invitationId: string) => Promise<SuccessResponse>
  }
  users: {
    list: (params: {
      type: PlatformUserType
      query?: string
      limit?: number
      offset?: number
      sortBy?: "email" | "phone" | "createdAt"
      sortDir?: "asc" | "desc"
    }) => Promise<PlatformUserListDto>
    /** `id` is the Clerk user id throughout. Admins only, except a payout hold, which needs `payouts`. */
    get: (type: PlatformUserType, id: string) => Promise<AccountPersonDto>
    /** What is in force, for someone whose page is a 404 because they deleted their account. */
    restrictions: (type: PlatformUserType, id: string) => Promise<AccountRestrictionDto[]>
    restrict: (type: PlatformUserType, id: string, body: RestrictionCreateInput) => Promise<RestrictionResultDto>
    liftRestriction: (type: PlatformUserType, id: string, restrictionId: number, body?: RestrictionLiftInput) => Promise<AccountRestrictionDto>
    signOutEverywhere: (type: PlatformUserType, id: string) => Promise<SignOutResultDto>
    addNote: (type: PlatformUserType, id: string, body: AccountNoteCreateInput) => Promise<AccountNoteDto>
  }
  roles: {
    list: () => Promise<{ items: OpsRoleDto[] }>
    create: (body: OpsRoleCreateInput) => Promise<OpsRoleDto>
    update: (roleId: number, body: OpsRoleUpdateInput) => Promise<OpsRoleDto>
    delete: (roleId: number) => Promise<SuccessResponse>
  }
  support: {
    list: (params?: SupportListQueryParams) => Promise<PaginatedResponse<SupportCaseDto>>
    get: (id: number) => Promise<SupportCaseDetailDto>
    update: (id: number, body: SupportCaseUpdateInput) => Promise<SupportCaseDto>
    reply: (id: number, body: SupportMessageCreateInput) => Promise<SupportMessageDto>
  }
  safety: {
    list: (params?: SafetyListQueryParams) => Promise<PaginatedResponse<SafetyIncidentDto>>
    get: (id: number) => Promise<SafetyIncidentDetailDto>
    /** Logs an SOS for a driver who phoned. 409 when they already have one open, until `confirmed`. */
    log: (body: SafetyIncidentLogInput) => Promise<SafetyIncidentDto>
    searchDrivers: (q: string, signal?: AbortSignal) => Promise<{ items: SosDriverMatchDto[] }>
    update: (id: number, body: SafetyIncidentOpsUpdateInput) => Promise<SafetyIncidentDto>
    reply: (
      id: number,
      body: SafetyIncidentMessageCreateInput,
    ) => Promise<SafetyIncidentUpdateDto>
    /** No JSON endpoint for this — the file route streams raw bytes, so the
     * caller fetches it directly (with the same bearer token) rather than
     * going through request<T>()'s JSON parsing. */
    photoFileUrl: (incidentId: number, photoId: number) => string
  }
  driverApplications: {
    list: (
      params?: Partial<PaginationParams> & { status?: string },
    ) => Promise<PaginatedResponse<DriverApplicationListItemDto>>
    get: (id: number) => Promise<DriverProfileDto>
    review: (id: number, body: DriverProfileReviewInput) => Promise<DriverProfileDto>
    bulkReview: (body: BulkReviewInput) => Promise<BulkReviewResult>
    /** No JSON endpoint for this — the file route streams raw bytes, so the
     * caller fetches it directly (with the same bearer token) rather than
     * going through request<T>()'s JSON parsing. */
    documentFileUrl: (applicationId: number, documentId: number) => string
  }
  campaigns: {
    list: (params?: CampaignListQueryParams) => Promise<PaginatedResponse<CampaignListItemDto>>
    get: (id: number) => Promise<OpsCampaignDto>
    /** Every non-draft campaign grouped by board stage, 50 per column. */
    board: () => Promise<CampaignBoardDto>
    /** Campaigns by date and how full each area is. At most 42 days. */
    calendar: (from: string, to: string) => Promise<OpsCampaignCalendarDto>
    /** Books space for an approved campaign that has none. */
    bookSlots: (id: number) => Promise<{ plays: number }>
    /** Hours screens spend in each area and time of day: the space for sale. */
    areaCapacity: () => Promise<{ cells: AreaCapacityDto[] }>
    setAreaCapacity: (cells: AreaCapacityDto[]) => Promise<{ cells: AreaCapacityDto[] }>
    review: (id: number, body: CampaignReviewInput) => Promise<OpsCampaignDto>
    bulkReview: (body: BulkReviewInput) => Promise<BulkReviewResult>
    /** No JSON endpoint — the file route streams raw bytes, so the caller
     * fetches it directly (with the same bearer token) rather than going
     * through request<T>()'s JSON parsing. Same shape as
     * driverApplications.documentFileUrl above. */
    creativeFileUrl: (campaignId: number, creativeId: number) => string
    /** Approve or reject new artwork, or mark it loaded on the screens. */
    reviewCreativeChange: (campaignId: number, changeId: number, body: CreativeChangeReviewInput) => Promise<OpsCampaignDto>
    /** The new artwork's file; fetch it with the bearer token, as above. */
    creativeChangeFileUrl: (campaignId: number, changeId: number) => string
  }
  /** Campaigns ops books for a customer who called or emailed. Recording a payment needs `finances`. */
  bookings: {
    /** Waiting on the customer: to pay, or to send artwork. */
    list: () => Promise<{ items: OpsBookingDto[] }>
    customers: (q: { email?: string; phone?: string; text?: string }) => Promise<{ items: BookingCustomerMatch[] }>
    create: (body: BookingCreateInput) => Promise<BookingCreatedDto>
    get: (id: number) => Promise<OpsBookingDto>
    update: (id: number, body: BookingUpdateInput) => Promise<OpsBookingDto>
    /** A new link to the booking page, to copy; `email` sends it to the customer as well. */
    link: (id: number, email: boolean) => Promise<{ url: string; emailed: boolean }>
    cancel: (id: number) => Promise<OpsBookingDto>
    recordPayment: (id: number, body: BookingPaymentInput) => Promise<{ funded: boolean; dueKes: number; spaceProblem: string | null }>
    submit: (id: number) => Promise<OpsBookingDto>
    addArtwork: (id: number, file: File | NativeFile) => Promise<{ warning: string | null }>
    /** Gives the customer their own copy of a file in the ops Media Manager. */
    addArtworkFromMedia: (id: number, opsMediaId: number) => Promise<{ warning: string | null }>
    removeArtwork: (id: number, creativeId: number) => Promise<SuccessResponse>
  }
  /** Command palette record search; groups the caller lacks permission for are left out. */
  search: {
    query: (q: string, signal?: AbortSignal) => Promise<SearchResponseDto>
  }
  /** Hand-written quotes and invoices (outside the Paystack wallet). All need `finances`. */
  billingDocuments: {
    list: (params?: {
      kind?: BillingDocumentKind
      status?: BillingDocumentStatus
      orgId?: number
    }) => Promise<{ items: BillingDocumentListItemDto[] }>
    options: () => Promise<BillingDocumentOptionsDto>
    get: (id: number) => Promise<BillingDocumentDto>
    create: (body: BillingDocumentInput) => Promise<BillingDocumentDto>
    /** Drafts only; a sent document answers 409. */
    update: (id: number, body: BillingDocumentInput) => Promise<BillingDocumentDto>
    /** Sending also emails the PDF to the customer; `emailedTo` / `emailError` say how that went. */
    changeStatus: (id: number, action: BillingStatusAction) => Promise<BillingDocumentDto & BillingSendOutcome>
    /** Quote → new draft invoice. */
    convert: (id: number) => Promise<BillingDocumentDto>
    /** Append-only; never touches the wallet. */
    recordPayment: (id: number, body: RecordBillingPaymentInput) => Promise<BillingDocumentDto>
    /** Unsaved editor state → PDF. Pass `id` for a saved document so its real number and pill show. */
    preview: (body: { id?: number; document: BillingDocumentInput }, signal?: AbortSignal) => Promise<Blob>
    pdf: (id: number) => Promise<Blob>
  }
  advertiserOrgs: {
    list: (
      params?: Partial<PaginationParams>,
    ) => Promise<PaginatedResponse<OpsAdvertiserOrgListItemDto>>
    get: (id: number) => Promise<OpsAdvertiserOrgDetailDto>
    /** The rest are for admins only. */
    restrict: (id: number, body: RestrictionCreateInput) => Promise<RestrictionResultDto>
    liftRestriction: (id: number, restrictionId: number, body: RestrictionLiftInput) => Promise<AccountRestrictionDto>
    addNote: (id: number, body: AccountNoteCreateInput) => Promise<AccountNoteDto>
    restoreMember: (id: number, memberId: number, body: MemberRestoreInput) => Promise<SuccessResponse>
    /** Makes a new link; the one already sent stops working. */
    resendInvitation: (id: number, invitationId: number) => Promise<SuccessResponse>
    transferOwnership: (id: number, body: OpsOwnershipTransferInput) => Promise<SuccessResponse>
  }
  finance: {
    /** Appends a wallet ledger row. Needs the `finances` permission; the ledger has no edit or delete. */
    recordTransaction: (body: RecordTransactionInput) => Promise<{ id: number; amountKes: number }>
    /** Refunds unused credit to the org's original Paystack payments. Needs `finances`. */
    refund: (body: { orgId: number; amountKes: number; reason: string }) => Promise<{ refundIds: number[]; rejected?: number; unconfirmed?: number }>
    /** Live Paystack KES balance. Needs `finances`. */
    paystackBalance: () => Promise<{ balanceKes: number }>
    /** Live Paystack data for the Paystack tab. Needs `finances`. */
    paystack: {
      summary: (range?: { from?: string; to?: string }) => Promise<PaystackSummaryDto>
      list: <R extends PaystackResource>(resource: R, query: PaystackListParams) => Promise<PaystackPageDto<PaystackRowDto[R]>>
      /** Re-check one payment (`settlePayment`), or import Paystack refunds. */
      sync: (body: { reference: string } | { refunds: true }) => Promise<{ result?: string; imported?: number }>
      /** Paystack-hosted CSV of KES transactions. */
      exportCsv: (body: { from?: string; to?: string; status?: string }) => Promise<{ url: string }>
    }
    /** Finances reads, each needing `finances`. `range` is a dashboard range (`7d`, `30d`, `90d`, `all`). */
    overview: (range: DateRangeKey) => Promise<FinanceOverviewDto>
    ledger: (range: DateRangeKey) => Promise<FinanceLedgerDto>
    wallets: () => Promise<WalletRowDto[]>
    payouts: (range: DateRangeKey) => Promise<FinancePayoutsDto>
    /** Payments and payouts that need a person, shown first on the Overview. */
    attention: () => Promise<AttentionItemDto[]>
    /** Organizations and campaigns offered by the Record transaction and Refund forms. */
    recordOptions: () => Promise<RecordOptionsDto>
    toolCosts: () => Promise<ToolCostsDto>
    /** Settled payments ops hasn't looked at yet (the nav badge). */
    unseenCount: () => Promise<{ count: number }>
    /** Stamps every unseen settled payment as seen; call when the Ledger opens. */
    markSeen: () => Promise<{ marked: number }>
  }
  integrations: {
    /** Every tool and subscription plus the monthly USD / KES totals. Ops admin only. */
    list: () => Promise<{ items: IntegrationDto[]; totals: IntegrationTotals }>
    create: (body: IntegrationWrite) => Promise<IntegrationDto>
    /** Replaces the record: send every field, as the form does. */
    update: (id: number, body: IntegrationWrite) => Promise<IntegrationDto>
    remove: (id: number) => Promise<{ ok: true }>
    /** Loads the starter list. Refused (409) once there is anything in the ledger. */
    seed: () => Promise<{ count: number }>
  }
  actionQueue: {
    /** The header bell: counts that need someone, filtered to the caller's permissions. Any ops user. `href` is an ops-console path. */
    list: (range?: DateRangeKey) => Promise<{ items: ActionQueueItem[] }>
  }
  dashboards: {
    /** The Campaigns dashboard, one tab at a time. Needs `campaigns`; money is null without `finances`. */
    campaignsPipeline: (range: DateRangeKey) => Promise<PipelineDto>
    campaignsDelivery: (range: DateRangeKey) => Promise<DeliveryDto>
    campaignsInventory: (range: DateRangeKey) => Promise<InventoryDto>
    /** Needs `drivers`; the `money` block is absent without `finances`. */
    fleet: (range: DateRangeKey) => Promise<FleetDashboardDto>
    /** Needs `campaigns`; spend figures are absent without `finances`. */
    advertisers: (range: DateRangeKey) => Promise<AdvertiserDashboardDto & { window: { start: string; end: string } }>
    /** Needs `support`; `safety` is null without `safety`. */
    support: (range: DateRangeKey) => Promise<SupportDashboardDto>
  }
  payouts: {
    /** A month's payout run: eligible drivers and any saved payout. Needs `finances`. */
    getRun: (month: string) => Promise<PayoutRunDto>
    /** Save typed amounts as pending payouts. Needs `finances`. */
    saveRun: (body: { periodMonth: string; items: { driverProfileId: number; amountKes: number }[] }) => Promise<{
      saved: number
      skipped: { driverProfileId: number; reason: string }[]
    }>
    /** Send payouts through Paystack Transfers. Needs `payouts`. */
    disburse: (payoutIds: number[]) => Promise<PayoutDisburseResult>
    /** Resend a failed payout with the same reference. Needs `payouts`. */
    retry: (id: number) => Promise<PayoutDisburseResult>
  }
}

export type PayoutRunDto = {
  month: string
  drivers: {
    driverProfileId: number
    /** Clerk user id, to place or lift a hold. Absent on an older API. */
    driverUserId?: string
    /** Nothing is sent while this is set; what they are owed still shows. */
    hold?: { id: number; reason: string } | null
    name: string
    method: "mpesa" | "bank"
    destinationMasked: string | null
    bankName: string | null
    /** When the driver last changed where payouts go, if in the last 30 days. Absent on an older API. */
    detailsChangedAt?: string | null
    payout: { id: number; amountKes: number; status: string; failureReason: string | null; estimatedFeeKes: number } | null
  }[]
}

export type PayoutDisburseResult = { queued: number; skipped: { id: number; reason: string }[] }

/**
 * For sends the API may take minutes over (it may run for five): payouts, refunds, announcements. Giving
 * up sooner says "try again" while money moves or everyone is being messaged, and it happens twice.
 */
const SLOW_TIMEOUT_MS = 310_000

function normalizeBaseUrl(baseUrl: string): string {
  return baseUrl.replace(/\/$/, "")
}

async function parseError(res: Response): Promise<OpsApiError> {
  let body: ApiErrorResponse | undefined
  try {
    body = (await res.json()) as ApiErrorResponse
  } catch {
    body = undefined
  }
  return new OpsApiError(
    formatApiErrorResponse(body, res.status),
    res.status,
    body?.issues,
    body,
  )
}

export function createOpsClient(options: OpsClientOptions): OpsClient {
  const baseUrl = normalizeBaseUrl(options.baseUrl)
  const apiPrefix = options.apiPrefix ?? "/v1"
  const fetchImpl = options.fetch ?? fetch
  const requestTimeoutMs = options.requestTimeoutMs ?? 12_000

  async function request<T>(
    path: string,
    init: RequestInit = {},
    timeoutMs: number = requestTimeoutMs,
  ): Promise<T> {
    const token = await options.getToken()
    const headers = new Headers(init.headers)
    // FormData needs the runtime-generated multipart boundary header, not JSON.
    if (!headers.has("Content-Type") && init.body && !(init.body instanceof FormData)) {
      headers.set("Content-Type", "application/json")
    }
    if (token) {
      headers.set("Authorization", `Bearer ${token}`)
    }

    const controller = new AbortController()
    const callerSignal = init.signal
    const onCallerAbort = () => controller.abort()
    if (callerSignal) {
      if (callerSignal.aborted) controller.abort()
      else callerSignal.addEventListener("abort", onCallerAbort)
    }
    const timer = setTimeout(() => controller.abort(), timeoutMs)

    let res: Response
    try {
      res = await fetchImpl(`${baseUrl}${path}`, {
        ...init,
        headers,
        signal: controller.signal,
      })
    } catch (err) {
      if (controller.signal.aborted) {
        throw new OpsApiError(
          "Request timed out. Check your connection and try again.",
          408,
        )
      }
      throw err
    } finally {
      clearTimeout(timer)
      callerSignal?.removeEventListener("abort", onCallerAbort)
    }

    if (!res.ok) {
      throw await parseError(res)
    }

    if (res.status === 204) {
      return undefined as T
    }

    return (await res.json()) as T
  }

  async function requestBlob(
    path: string,
    init: RequestInit = {},
    timeoutMs: number = requestTimeoutMs,
  ): Promise<Blob> {
    const token = await options.getToken()
    const headers = new Headers(init.headers)
    if (!headers.has("Content-Type") && init.body) {
      headers.set("Content-Type", "application/json")
    }
    if (token) {
      headers.set("Authorization", `Bearer ${token}`)
    }

    // Same caller-signal linking as request(): a superseded preview cancels its render.
    const controller = new AbortController()
    const callerSignal = init.signal
    const onCallerAbort = () => controller.abort()
    if (callerSignal) {
      if (callerSignal.aborted) controller.abort()
      else callerSignal.addEventListener("abort", onCallerAbort)
    }
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    // The limit covers the whole download, so a file that stops halfway ends in an error.
    try {
      const res = await fetchImpl(`${baseUrl}${path}`, {
        ...init,
        headers,
        signal: controller.signal,
      })
      if (!res.ok) throw await parseError(res)
      return await res.blob()
    } catch (err) {
      if (controller.signal.aborted) {
        throw new OpsApiError(
          "Request timed out. Check your connection and try again.",
          408,
        )
      }
      throw err
    } finally {
      clearTimeout(timer)
      callerSignal?.removeEventListener("abort", onCallerAbort)
    }
  }

  function createEntityResource<
    TDto,
    TCreate,
    TUpdate,
    TBulk,
    TList extends ListQueryParams = ListQueryParams,
  >(apiPath: string): EntityResource<TDto, TCreate, TUpdate, TBulk, TList> {
    return {
      list: (params = {} as TList) => {
        const query = buildListQueryParams({
          page: params.page,
          pageSize: params.pageSize,
          search: params.search,
          sortBy: params.sortBy,
          sortDir: params.sortDir,
          budget: "budget" in params ? params.budget : undefined,
          status: "status" in params ? params.status : undefined,
          city: "city" in params ? params.city : undefined,
          vehicleType: "vehicleType" in params ? params.vehicleType : undefined,
        })
        const qs = query.toString()
        return request<PaginatedResponse<TDto>>(
          `${apiPath}${qs ? `?${qs}` : ""}`,
        )
      },
      get: (id) => request<TDto>(`${apiPath}/${id}`),
      create: (body) =>
        request<TDto>(apiPath, {
          method: "POST",
          body: JSON.stringify(body),
        }),
      update: (id, body) =>
        request<TDto>(`${apiPath}/${id}`, {
          method: "PATCH",
          body: JSON.stringify(body),
        }),
      delete: (id) =>
        request<SuccessResponse>(`${apiPath}/${id}`, { method: "DELETE" }),
      bulk: (body) =>
        request<BulkResponse>(`${apiPath}/bulk`, {
          method: "POST",
          body: JSON.stringify(body),
        }),
    }
  }

  const userPath = (type: PlatformUserType, id: string) => `${apiPrefix}/users/${type}/${encodeURIComponent(id)}`

  return {
    me: {
      get: () => request<MeDto>(`${apiPrefix}/me`),
    },
    documents: {
      export: (body: DocumentExportRequest) =>
        requestBlob(`${apiPrefix}/ops/documents/export`, { method: "POST", body: JSON.stringify(body) }, SLOW_TIMEOUT_MS),
    },
    exports: {
      list: (body) => requestBlob(`${apiPrefix}/ops/exports`, { method: "POST", body: JSON.stringify(body) }, SLOW_TIMEOUT_MS),
    },
    savedViews: {
      list: (page) => request(`${apiPrefix}/saved-views?page=${page}`),
      create: (body) => request(`${apiPrefix}/saved-views`, { method: "POST", body: JSON.stringify(body) }),
      update: (id, body) => request(`${apiPrefix}/saved-views/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
      delete: (id) => request(`${apiPrefix}/saved-views/${id}`, { method: "DELETE" }),
    },
    holidays: {
      list: () => request(`${apiPrefix}/ops/holidays`),
      create: (body) => request(`${apiPrefix}/ops/holidays`, { method: "POST", body: JSON.stringify(body) }),
      update: (id, body) => request(`${apiPrefix}/ops/holidays/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
      confirmDate: (id, body) =>
        request(`${apiPrefix}/ops/holidays/${id}/confirm`, { method: "POST", body: JSON.stringify(body) }, SLOW_TIMEOUT_MS),
      skip: (id) => request(`${apiPrefix}/ops/holidays/${id}/skip`, { method: "POST" }),
      preview: (id) => request(`${apiPrefix}/ops/holidays/${id}/preview`, {}, SLOW_TIMEOUT_MS),
    },
    media: {
      list: (params) => request(mediaListPath(params, `${apiPrefix}/ops/media`)),
      upload: async (file, folderId) => {
        const ticket = await request<MediaUploadTicketDto>(`${apiPrefix}/ops/media/uploads`, {
          method: "POST",
          body: JSON.stringify({ contentType: file.type, sizeBytes: file.size }),
        })
        const upload = await sendToStorage(ticket, file)
        return request<OpsMediaAssetDto>(`${apiPrefix}/ops/media`, { method: "POST", body: JSON.stringify({ ...upload, folderId }) }).catch((error: unknown) => {
          if (!moneyOutcomeUnknown(error instanceof OpsApiError ? error.status : null)) throw error
          throw new Error("We got no answer, so we don't know if the file was saved. Check your connection and look for the file in the Media Manager before you try again.")
        })
      },
      update: (id, body) => request(`${apiPrefix}/ops/media/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
      remove: (id) => request(`${apiPrefix}/ops/media/${id}`, { method: "DELETE" }),
      star: (id, starred) => request(`${apiPrefix}/ops/media/${id}/star`, { method: starred ? "PUT" : "DELETE" }),
      file: (id) => requestBlob(`${apiPrefix}/ops/media/${id}/file`, {}, SLOW_TIMEOUT_MS),
      fileUrl: (id) => `${baseUrl}${apiPrefix}/ops/media/${id}/file`,
      messagePicture: (id, alt) =>
        request(`${apiPrefix}/ops/media/${id}/message-picture`, { method: "POST", body: JSON.stringify({ alt }) }, PICTURE_SAVE_LIMIT_MS),
      folders: {
        list: () => request(`${apiPrefix}/ops/media/folders`),
        create: (name) => request(`${apiPrefix}/ops/media/folders`, { method: "POST", body: JSON.stringify({ name }) }),
        rename: (id, name) => request(`${apiPrefix}/ops/media/folders/${id}`, { method: "PATCH", body: JSON.stringify({ name }) }),
        remove: (id) => request(`${apiPrefix}/ops/media/folders/${id}`, { method: "DELETE" }),
      },
    },
    leads: createEntityResource(`${apiPrefix}/leads`),
    fleet: createEntityResource(`${apiPrefix}/fleet`),
    drivers: createEntityResource(`${apiPrefix}/drivers`),
    waitlist: createEntityResource(`${apiPrefix}/waitlist`),
    mediaKit: createEntityResource(`${apiPrefix}/media-kit`),
    stats: {
      get: (params) => {
        const query = buildListQueryParams({ range: params?.range })
        const qs = query.toString()
        return request<StatsResponseDto>(`${apiPrefix}/stats${qs ? `?${qs}` : ""}`)
      },
    },
    pushTokens: {
      register: (body) =>
        request<SuccessResponse>(`${apiPrefix}/push-tokens`, {
          method: "POST",
          body: JSON.stringify(body),
        }),
      unregister: (body) =>
        request<SuccessResponse>(`${apiPrefix}/push-tokens`, {
          method: "DELETE",
          body: JSON.stringify(body),
        }),
    },
    notifications: {
      broadcast: (body) =>
        request<AnnouncementDto>(`${apiPrefix}/notifications/broadcast`, {
          method: "POST",
          body: JSON.stringify(body),
        }, SLOW_TIMEOUT_MS),
      list: (params) => {
        const query = buildListQueryParams({
          page: params?.page,
          pageSize: params?.pageSize,
          sortDir: params?.sortDir,
          search: params?.search,
        })
        const qs = query.toString()
        return request<PaginatedResponse<AnnouncementDto>>(
          `${apiPrefix}/notifications${qs ? `?${qs}` : ""}`,
        )
      },
      delete: (id) =>
        request<SuccessResponse>(`${apiPrefix}/notifications/${id}`, { method: "DELETE" }),
      broadcastOrgs: (body) =>
        request<AnnouncementDto>(`${apiPrefix}/notifications/broadcast-orgs`, {
          method: "POST",
          body: JSON.stringify(body),
        }, SLOW_TIMEOUT_MS),
      previewOrgBroadcast: (body) =>
        request<OrgBroadcastPreview>(`${apiPrefix}/notifications/broadcast-orgs/preview`, {
          method: "POST",
          body: JSON.stringify(body),
        }),
      searchOrgs: ({ q, ids }) => {
        const query = new URLSearchParams()
        if (q) query.set("q", q)
        if (ids?.length) query.set("ids", ids.join(","))
        const qs = query.toString()
        return request<{ items: { id: number; name: string }[] }>(
          `${apiPrefix}/notifications/broadcast-orgs/orgs${qs ? `?${qs}` : ""}`,
        )
      },
    },
    announcementTemplates: {
      list: (params) =>
        request<{ items: AnnouncementTemplateDto[] }>(
          `${apiPrefix}/ops/announcement-templates${params?.includeArchived ? "?includeArchived=1" : ""}`,
        ),
      create: (body) =>
        request<AnnouncementTemplateDto>(`${apiPrefix}/ops/announcement-templates`, {
          method: "POST",
          body: JSON.stringify(body),
        }),
      update: (id, body) =>
        request<AnnouncementTemplateDto>(`${apiPrefix}/ops/announcement-templates/${id}`, {
          method: "PATCH",
          body: JSON.stringify(body),
        }),
      archive: (id) =>
        request<SuccessResponse>(`${apiPrefix}/ops/announcement-templates/${id}`, { method: "DELETE" }),
    },
    audit: {
      list: (params = {}) => {
        const query = buildListQueryParams({
          page: params.page,
          pageSize: params.pageSize,
          search: params.search,
          sortBy: params.sortBy,
          sortDir: params.sortDir,
          entity_type: params.entity_type,
          actor_email: params.actor_email,
          app: params.app,
          action: params.action,
        })
        const qs = query.toString()
        return request<PaginatedResponse<AuditEventDto>>(
          `${apiPrefix}/audit${qs ? `?${qs}` : ""}`,
        )
      },
    },
    flags: {
      list: () => request<{ items: PlatformFlagDto[] }>(`${apiPrefix}/flags`),
      update: (body) =>
        request<PlatformFlagDto>(`${apiPrefix}/flags`, {
          method: "PATCH",
          body: JSON.stringify(body),
        }),
    },
    alerts: {
      mine: () => request<MyAlertsDto>(`${apiPrefix}/ops/alerts`),
      update: (body) => request<AlertPreferenceInput>(`${apiPrefix}/ops/alerts`, { method: "PATCH", body: JSON.stringify(body) }),
      sendTest: (channel) =>
        request<{ sentTo: string }>(`${apiPrefix}/ops/alerts/test`, { method: "POST", body: JSON.stringify({ channel }) }),
    },
    company: {
      get: () => request<CompanyDto>(`${apiPrefix}/ops/company`),
      update: (body) => request<CompanyDto>(`${apiPrefix}/ops/company`, { method: "PATCH", body: JSON.stringify(body) }),
      sample: (details) => requestBlob(`${apiPrefix}/ops/company/sample`, { method: "POST", body: JSON.stringify(details) }, 30_000),
    },
    health: {
      get: () => request<SystemHealthDto>(`${apiPrefix}/ops/health`),
      runJob: (job) => request<unknown>(JOBS[job].path, { method: "POST" }, SLOW_TIMEOUT_MS),
    },
    pauses: {
      list: () => request<{ items: PauseDto[] }>(`${apiPrefix}/pauses`),
      update: (body) =>
        request<PauseDto>(`${apiPrefix}/pauses`, {
          method: "PATCH",
          body: JSON.stringify(body),
        }),
    },
    team: {
      list: () => request<TeamDto>(`${apiPrefix}/team`),
      invite: (body) =>
        request<TeamInvitationDto>(`${apiPrefix}/team`, {
          method: "POST",
          body: JSON.stringify(body),
        }),
      updateRole: (userId, body) =>
        request<TeamMemberDto>(`${apiPrefix}/team/${userId}`, {
          method: "PATCH",
          body: JSON.stringify(body),
        }),
      removeMember: (userId) =>
        request<SuccessResponse>(`${apiPrefix}/team/${userId}`, { method: "DELETE" }),
      revokeInvitation: (invitationId) =>
        request<SuccessResponse>(`${apiPrefix}/team/invitations/${invitationId}`, {
          method: "DELETE",
        }),
    },
    users: {
      list: (params) => {
        const query = buildListQueryParams({
          type: params.type,
          query: params.query,
          limit: params.limit,
          offset: params.offset,
          sortBy: params.sortBy,
          sortDir: params.sortDir,
        })
        const qs = query.toString()
        return request<PlatformUserListDto>(`${apiPrefix}/users${qs ? `?${qs}` : ""}`)
      },
      get: (type, id) => request(userPath(type, id)),
      restrictions: (type, id) => request(`${userPath(type, id)}/restrictions`),
      restrict: (type, id, body) => request(`${userPath(type, id)}/restrictions`, { method: "POST", body: JSON.stringify(body) }),
      liftRestriction: (type, id, restrictionId, body = {}) =>
        request(`${userPath(type, id)}/restrictions/${restrictionId}/lift`, { method: "POST", body: JSON.stringify(body) }),
      signOutEverywhere: (type, id) => request(`${userPath(type, id)}/sign-out`, { method: "POST" }),
      addNote: (type, id, body) => request(`${userPath(type, id)}/notes`, { method: "POST", body: JSON.stringify(body) }),
    },
    roles: {
      list: () => request<{ items: OpsRoleDto[] }>(`${apiPrefix}/roles`),
      create: (body) =>
        request<OpsRoleDto>(`${apiPrefix}/roles`, {
          method: "POST",
          body: JSON.stringify(body),
        }),
      update: (roleId, body) =>
        request<OpsRoleDto>(`${apiPrefix}/roles/${roleId}`, {
          method: "PATCH",
          body: JSON.stringify(body),
        }),
      delete: (roleId) =>
        request<SuccessResponse>(`${apiPrefix}/roles/${roleId}`, { method: "DELETE" }),
    },
    support: {
      list: (params = {}) => {
        const query = buildListQueryParams({
          page: params.page,
          pageSize: params.pageSize,
          search: params.search,
          sortBy: params.sortBy,
          sortDir: params.sortDir,
          status: params.status,
          category: params.category,
          assignedToClerkId: params.assignedToClerkId,
        })
        const qs = query.toString()
        return request<PaginatedResponse<SupportCaseDto>>(
          `${apiPrefix}/support${qs ? `?${qs}` : ""}`,
        )
      },
      get: (id) => request<SupportCaseDetailDto>(`${apiPrefix}/support/${id}`),
      update: (id, body) =>
        request<SupportCaseDto>(`${apiPrefix}/support/${id}`, {
          method: "PATCH",
          body: JSON.stringify(body),
        }),
      reply: (id, body) =>
        request<SupportMessageDto>(`${apiPrefix}/support/${id}/messages`, {
          method: "POST",
          body: JSON.stringify(body),
        }),
    },
    safety: {
      list: (params = {}) => {
        const query = buildListQueryParams({
          page: params.page,
          pageSize: params.pageSize,
          search: params.search,
          sortBy: params.sortBy,
          sortDir: params.sortDir,
          status: params.status,
          type: params.type,
          severity: params.severity,
        })
        const qs = query.toString()
        return request<PaginatedResponse<SafetyIncidentDto>>(
          `${apiPrefix}/safety-incidents${qs ? `?${qs}` : ""}`,
        )
      },
      get: (id) => request<SafetyIncidentDetailDto>(`${apiPrefix}/safety-incidents/${id}`),
      log: (body) => request(`${apiPrefix}/safety-incidents`, { method: "POST", body: JSON.stringify(body) }),
      searchDrivers: (q, signal) => request(`${apiPrefix}/safety-incidents/drivers?q=${encodeURIComponent(q)}`, { signal }),
      update: (id, body) =>
        request<SafetyIncidentDto>(`${apiPrefix}/safety-incidents/${id}`, {
          method: "PATCH",
          body: JSON.stringify(body),
        }),
      reply: (id, body) =>
        request<SafetyIncidentUpdateDto>(`${apiPrefix}/safety-incidents/${id}/messages`, {
          method: "POST",
          body: JSON.stringify(body),
        }),
      photoFileUrl: (incidentId, photoId) =>
        `${baseUrl}${apiPrefix}/safety-incidents/${incidentId}/photos/${photoId}/file`,
    },
    driverApplications: {
      list: (params = {}) => {
        const query = buildListQueryParams({
          page: params.page,
          pageSize: params.pageSize,
          search: params.search,
          status: "status" in params ? params.status : undefined,
        })
        const qs = query.toString()
        return request<PaginatedResponse<DriverApplicationListItemDto>>(
          `${apiPrefix}/driver-applications${qs ? `?${qs}` : ""}`,
        )
      },
      get: (id) => request<DriverProfileDto>(`${apiPrefix}/driver-applications/${id}`),
      review: (id, body) =>
        request<DriverProfileDto>(`${apiPrefix}/driver-applications/${id}/review`, {
          method: "PATCH",
          body: JSON.stringify(body),
        }),
      bulkReview: (body) =>
        request<BulkReviewResult>(`${apiPrefix}/driver-applications/bulk-review`, {
          method: "POST",
          body: JSON.stringify(body),
        }),
      documentFileUrl: (applicationId, documentId) =>
        `${baseUrl}${apiPrefix}/driver-applications/${applicationId}/documents/${documentId}/file`,
    },
    campaigns: {
      list: (params = {}) => {
        const query = buildListQueryParams({
          page: params.page,
          pageSize: params.pageSize,
          search: params.search,
          status: params.status,
          market: params.market,
          period: params.period,
          artworkChange: params.artworkChange,
          sort: params.sort,
        })
        const qs = query.toString()
        return request<PaginatedResponse<CampaignListItemDto>>(
          `${apiPrefix}/campaigns${qs ? `?${qs}` : ""}`,
        )
      },
      get: (id) => request<OpsCampaignDto>(`${apiPrefix}/campaigns/${id}`),
      board: () => request<CampaignBoardDto>(`${apiPrefix}/campaigns/board`),
      calendar: (from, to) =>
        request<OpsCampaignCalendarDto>(`${apiPrefix}/ops/campaign-calendar?from=${from}&to=${to}`),
      bookSlots: (id) => request<{ plays: number }>(`${apiPrefix}/campaigns/${id}/slots`, { method: "POST" }),
      areaCapacity: () => request<{ cells: AreaCapacityDto[] }>(`${apiPrefix}/ops/area-capacity`),
      setAreaCapacity: (cells) =>
        request<{ cells: AreaCapacityDto[] }>(`${apiPrefix}/ops/area-capacity`, {
          method: "PUT",
          body: JSON.stringify({ cells }),
        }),
      review: (id, body) =>
        request<OpsCampaignDto>(`${apiPrefix}/campaigns/${id}/review`, {
          method: "PATCH",
          body: JSON.stringify(body),
        }),
      bulkReview: (body) =>
        request<BulkReviewResult>(`${apiPrefix}/campaigns/bulk-review`, {
          method: "POST",
          body: JSON.stringify(body),
        }),
      creativeFileUrl: (campaignId, creativeId) =>
        `${baseUrl}${apiPrefix}/campaigns/${campaignId}/creatives/${creativeId}/file`,
      reviewCreativeChange: (campaignId, changeId, body) =>
        request(`${apiPrefix}/campaigns/${campaignId}/creative-changes/${changeId}`, { method: "PATCH", body: JSON.stringify(body) }),
      creativeChangeFileUrl: (campaignId, changeId) =>
        `${baseUrl}${apiPrefix}/campaigns/${campaignId}/creative-changes/${changeId}/file`,
    },
    search: {
      query: (q, signal) =>
        request<SearchResponseDto>(`${apiPrefix}/ops/search?q=${encodeURIComponent(q)}`, { signal }),
    },
    bookings: {
      list: () => request(`${apiPrefix}/ops/bookings`),
      customers: (q) => request(`${apiPrefix}/ops/bookings/customers?${new URLSearchParams(q)}`),
      create: (body) => request(`${apiPrefix}/ops/bookings`, { method: "POST", body: JSON.stringify(body) }),
      get: (id) => request(`${apiPrefix}/ops/bookings/${id}`),
      update: (id, body) => request(`${apiPrefix}/ops/bookings/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
      link: (id, email) => request(`${apiPrefix}/ops/bookings/${id}/link`, { method: "POST", body: JSON.stringify({ email }) }),
      cancel: (id) => request(`${apiPrefix}/ops/bookings/${id}/cancel`, { method: "POST" }),
      recordPayment: (id, body) =>
        request(`${apiPrefix}/ops/bookings/${id}/payments`, { method: "POST", body: JSON.stringify(body) }),
      submit: (id) => request(`${apiPrefix}/ops/bookings/${id}/submit`, { method: "POST" }),
      addArtwork: async (id, file) => {
        const ticket = await request<MediaUploadTicketDto>(`${apiPrefix}/ops/bookings/${id}/uploads`, {
          method: "POST",
          body: JSON.stringify({ contentType: file.type, sizeBytes: file.size }),
        })
        const upload = await sendToStorage(ticket, file)
        return request(`${apiPrefix}/ops/bookings/${id}/creatives`, {
          method: "POST",
          body: JSON.stringify({ ...upload, slot: "all" }),
        })
      },
      addArtworkFromMedia: (id, opsMediaId) =>
        request(`${apiPrefix}/ops/bookings/${id}/creatives`, { method: "POST", body: JSON.stringify({ opsMediaId }) }, SLOW_TIMEOUT_MS),
      removeArtwork: (id, creativeId) =>
        request(`${apiPrefix}/ops/bookings/${id}/creatives/${creativeId}`, { method: "DELETE" }),
    },
    billingDocuments: {
      list: (params = {}) => {
        const query = new URLSearchParams()
        if (params.kind) query.set("kind", params.kind)
        if (params.status) query.set("status", params.status)
        if (params.orgId) query.set("orgId", String(params.orgId))
        const qs = query.toString()
        return request<{ items: BillingDocumentListItemDto[] }>(
          `${apiPrefix}/ops/billing-documents${qs ? `?${qs}` : ""}`,
        )
      },
      options: () => request<BillingDocumentOptionsDto>(`${apiPrefix}/ops/billing-documents/options`),
      get: (id) => request<BillingDocumentDto>(`${apiPrefix}/ops/billing-documents/${id}`),
      create: (body) =>
        request<BillingDocumentDto>(`${apiPrefix}/ops/billing-documents`, {
          method: "POST",
          body: JSON.stringify(body),
        }),
      update: (id, body) =>
        request<BillingDocumentDto>(`${apiPrefix}/ops/billing-documents/${id}`, {
          method: "PATCH",
          body: JSON.stringify(body),
        }),
      changeStatus: (id, action) =>
        request<BillingDocumentDto & BillingSendOutcome>(`${apiPrefix}/ops/billing-documents/${id}/status`, {
          method: "POST",
          body: JSON.stringify({ action }),
          // Sending renders the PDF and emails it before it answers.
        }, 60_000),
      convert: (id) =>
        request<BillingDocumentDto>(`${apiPrefix}/ops/billing-documents/${id}/convert`, { method: "POST" }),
      recordPayment: (id, body) =>
        request<BillingDocumentDto>(`${apiPrefix}/ops/billing-documents/${id}/payments`, {
          method: "POST",
          body: JSON.stringify(body),
        }),
      // A PDF render takes longer than a JSON call.
      preview: (body, signal) =>
        requestBlob(
          `${apiPrefix}/ops/billing-documents/preview`,
          { method: "POST", body: JSON.stringify(body), signal },
          30_000,
        ),
      pdf: (id) => requestBlob(`${apiPrefix}/ops/billing-documents/${id}/pdf`, {}, 30_000),
    },
    advertiserOrgs: {
      list: (params = {}) => {
        const query = buildListQueryParams({
          page: params.page,
          pageSize: params.pageSize,
          search: params.search,
        })
        const qs = query.toString()
        return request<PaginatedResponse<OpsAdvertiserOrgListItemDto>>(
          `${apiPrefix}/advertiser-orgs${qs ? `?${qs}` : ""}`,
        )
      },
      get: (id) => request<OpsAdvertiserOrgDetailDto>(`${apiPrefix}/advertiser-orgs/${id}`),
      restrict: (id, body) => request(`${apiPrefix}/advertiser-orgs/${id}/restrictions`, { method: "POST", body: JSON.stringify(body) }),
      liftRestriction: (id, restrictionId, body) =>
        request(`${apiPrefix}/advertiser-orgs/${id}/restrictions/${restrictionId}/lift`, { method: "POST", body: JSON.stringify(body) }),
      addNote: (id, body) => request(`${apiPrefix}/advertiser-orgs/${id}/notes`, { method: "POST", body: JSON.stringify(body) }),
      restoreMember: (id, memberId, body) =>
        request(`${apiPrefix}/advertiser-orgs/${id}/members/${memberId}/restore`, { method: "POST", body: JSON.stringify(body) }),
      resendInvitation: (id, invitationId) =>
        request(`${apiPrefix}/advertiser-orgs/${id}/invitations/${invitationId}/resend`, { method: "POST" }),
      transferOwnership: (id, body) =>
        request(`${apiPrefix}/advertiser-orgs/${id}/transfer-ownership`, { method: "POST", body: JSON.stringify(body) }),
    },
    finance: {
      recordTransaction: (body) =>
        request<{ id: number; amountKes: number }>(`${apiPrefix}/ops/finance/transactions`, {
          method: "POST",
          body: JSON.stringify(body),
        }),
      refund: (body) =>
        request<{ refundIds: number[]; rejected?: number; unconfirmed?: number }>(`${apiPrefix}/ops/payments/refunds`, {
          method: "POST",
          body: JSON.stringify(body),
        }, SLOW_TIMEOUT_MS),
      paystackBalance: () => request<{ balanceKes: number }>(`${apiPrefix}/ops/payments/balance`),
      paystack: {
        summary: (range = {}) => request<PaystackSummaryDto>(`${apiPrefix}/ops/paystack/summary?${paystackQuery(range)}`),
        list: (resource, query) => request(`${apiPrefix}/ops/paystack/${resource}?${paystackQuery(query)}`),
        sync: (body) => request(`${apiPrefix}/ops/paystack/sync`, { method: "POST", body: JSON.stringify(body) }),
        exportCsv: (body) =>
          request<{ url: string }>(`${apiPrefix}/ops/paystack/export`, { method: "POST", body: JSON.stringify(body) }),
      },
      overview: (range) => request<FinanceOverviewDto>(`${apiPrefix}/ops/finance/overview?range=${range}`),
      ledger: (range) => request<FinanceLedgerDto>(`${apiPrefix}/ops/finance/ledger?range=${range}`),
      wallets: () => request<WalletRowDto[]>(`${apiPrefix}/ops/finance/wallets`),
      payouts: (range) => request<FinancePayoutsDto>(`${apiPrefix}/ops/finance/payouts?range=${range}`),
      attention: () => request<AttentionItemDto[]>(`${apiPrefix}/ops/finance/attention`),
      recordOptions: () => request<RecordOptionsDto>(`${apiPrefix}/ops/finance/record-options`),
      toolCosts: () => request<ToolCostsDto>(`${apiPrefix}/ops/finance/tool-costs`),
      unseenCount: () => request<{ count: number }>(`${apiPrefix}/ops/payments/unseen`),
      markSeen: () => request<{ marked: number }>(`${apiPrefix}/ops/payments/unseen`, { method: "POST" }),
    },
    integrations: {
      list: () => request<{ items: IntegrationDto[]; totals: IntegrationTotals }>(`${apiPrefix}/ops/integrations`),
      create: (body) => request<IntegrationDto>(`${apiPrefix}/ops/integrations`, { method: "POST", body: JSON.stringify(body) }),
      update: (id, body) => request<IntegrationDto>(`${apiPrefix}/ops/integrations/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
      remove: (id) => request<{ ok: true }>(`${apiPrefix}/ops/integrations/${id}`, { method: "DELETE" }),
      seed: () => request<{ count: number }>(`${apiPrefix}/ops/integrations/seed`, { method: "POST" }),
    },
    actionQueue: {
      list: (range = "30d") => request<{ items: ActionQueueItem[] }>(`${apiPrefix}/ops/action-queue?range=${range}`),
    },
    dashboards: {
      campaignsPipeline: (range) => request<PipelineDto>(`${apiPrefix}/ops/dashboards/campaigns?tab=pipeline&range=${range}`),
      campaignsDelivery: (range) => request<DeliveryDto>(`${apiPrefix}/ops/dashboards/campaigns?tab=delivery&range=${range}`),
      campaignsInventory: (range) => request<InventoryDto>(`${apiPrefix}/ops/dashboards/campaigns?tab=inventory&range=${range}`),
      fleet: (range) => request<FleetDashboardDto>(`${apiPrefix}/ops/dashboards/fleet?range=${range}`),
      advertisers: (range) =>
        request<AdvertiserDashboardDto & { window: { start: string; end: string } }>(`${apiPrefix}/ops/dashboards/advertisers?range=${range}`),
      support: (range) => request<SupportDashboardDto>(`${apiPrefix}/ops/dashboards/support?range=${range}`),
    },
    payouts: {
      getRun: (month) => request<PayoutRunDto>(`${apiPrefix}/ops/payouts?month=${encodeURIComponent(month)}`),
      saveRun: (body) =>
        request(`${apiPrefix}/ops/payouts`, { method: "POST", body: JSON.stringify(body) }),
      disburse: (payoutIds) =>
        request<PayoutDisburseResult>(`${apiPrefix}/ops/payouts/disburse`, {
          method: "POST",
          body: JSON.stringify({ payoutIds }),
        }, SLOW_TIMEOUT_MS),
      retry: (id) => request<PayoutDisburseResult>(`${apiPrefix}/ops/payouts/${id}/retry`, { method: "POST" }, SLOW_TIMEOUT_MS),
    },
  }
}
export * from "./access-target"
