// Adapter boundaries. There is deliberately no default network endpoint.
import type { Role } from '../core/schema'
export interface IdentityProvider {
  verify(
    assertion: string,
  ): Promise<{ subject: string; displayName: string; roles: Role[]; organization: string; expires: number }>
}
export interface OpportunityProvider {
  readOpportunity(
    code: string,
    subject: string,
  ): Promise<{ opportunityId: string; customerId: string; name: string; owner: string }>
}
export interface ApprovalProvider {
  submit(payload: {
    idempotencyKey: string
    projectId: string
    revision: number
    bookId: string
    scope: 'city' | 'province'
    subject: string
    amountCents: number
  }): Promise<{ externalId: string }>
  status(
    externalId: string,
  ): Promise<{
    state: 'pending' | 'accepted' | 'rejected'
    reference: string
    revision: number
    scope: string
    expires: number
  }>
}
