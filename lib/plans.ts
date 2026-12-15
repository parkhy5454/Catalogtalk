// Plan limits and display info. The database enforces the same numbers (supabase/migrations/v50_plan_quota.sql),
// so keep the two in sync when a limit changes.
export type PlanId = 'free' | 'starter' | 'pro' | 'team'

const MB = 1024 * 1024
const GB = 1024 * MB

export const PLANS: Record<PlanId, {
  label: string
  catalogs: number | null   // null = unlimited
  storageBytes: number
  maxPages: number
  priceWon: number          // monthly, KRW (안내용: 결제 연동 전)
  seatNote?: string
}> = {
  free: { label: '무료', catalogs: 3, storageBytes: 300 * MB, maxPages: 30, priceWon: 0 },
  starter: { label: '스타터', catalogs: 20, storageBytes: 3 * GB, maxPages: 100, priceWon: 9900 },
  pro: { label: '프로', catalogs: null, storageBytes: 20 * GB, maxPages: 300, priceWon: 29900 },
  team: { label: '팀', catalogs: null, storageBytes: 100 * GB, maxPages: 300, priceWon: 59000, seatNote: '5명 포함, 추가 1명당 9,900원' },
}

export function planOf(value: string | null | undefined): PlanId {
  return value === 'starter' || value === 'pro' || value === 'team' ? value : 'free'
}

export function formatBytes(bytes: number): string {
  if (bytes >= GB) return `${(bytes / GB).toFixed(bytes >= 10 * GB ? 0 : 1)}GB`
  return `${Math.max(1, Math.round(bytes / MB))}MB`
}
