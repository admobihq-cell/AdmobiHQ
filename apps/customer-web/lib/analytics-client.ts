import type {
  CustomerBillingDocumentDto,
  FinanceSummaryDto,
  InvoiceDto,
  StatementRowDto,
  TransactionPageDto,
} from "@workspace/ops-contracts"
import {
  rangeQuery,
  transactionsPath,
  type RangeParams,
  type TransactionParams,
} from "@workspace/ops-contracts/customer-paths"

import { authedFetch, type GetToken } from "@/lib/campaigns-client"

export {
  rangeQuery,
  reportPath,
  transactionsPath,
  type RangeParams,
  type ReportFilterParams,
  type ReportRoute,
  type TransactionParams,
} from "@workspace/ops-contracts/customer-paths"

/** Root key for every dashboard read. Mutations that move money invalidate it. */
export const ANALYTICS_QUERY_KEY = ["customer-analytics"] as const

export async function getFinanceSummary(
  getToken: GetToken,
  range: RangeParams
): Promise<FinanceSummaryDto> {
  const res = await authedFetch(getToken, `/v1/customer/finance/summary?${rangeQuery(range)}`)
  return res.json()
}

export async function getTransactions(
  getToken: GetToken,
  params: TransactionParams
): Promise<TransactionPageDto> {
  const res = await authedFetch(getToken, transactionsPath(params))
  return res.json()
}

export async function getInvoices(getToken: GetToken): Promise<InvoiceDto[]> {
  const res = await authedFetch(getToken, "/v1/customer/finance/invoices")
  return (await res.json()).items
}

/** Quotes and invoices ops wrote by hand and sent to this org. */
export async function getBillingDocuments(getToken: GetToken): Promise<CustomerBillingDocumentDto[]> {
  const res = await authedFetch(getToken, "/v1/customer/finance/documents")
  return (await res.json()).items
}

export async function getStatements(getToken: GetToken): Promise<StatementRowDto[]> {
  const res = await authedFetch(getToken, "/v1/customer/finance/statements")
  return (await res.json()).items
}

// ---------------------------------------------------------------------------
// Reports
// ---------------------------------------------------------------------------

export async function getReport<T>(getToken: GetToken, path: string): Promise<T> {
  const res = await authedFetch(getToken, path)
  return res.json()
}
