export const catalogCampaignTables = ['0', '1', '2', '3', '4', '-1', '-2', '3%', '5%'] as const;
export type CatalogCampaignTable = typeof catalogCampaignTables[number];
export interface CatalogCampaignDraft {
  name: string;
  code: string;
  benefitType: 'table' | null;
  benefitValue: CatalogCampaignTable | null;
  startsAt: string | null;
  endsAt: string | null;
  signupStartsAt: string | null;
  signupEndsAt: string | null;
}
export interface LiveSlot { weekday: number; hour: number; lives: number; activations: number; quotes: number; buyers: number; }
export interface CatalogCampaign extends CatalogCampaignDraft {
  liveLocal?: string | null;
  id: string;
  status: 'draft' | 'active' | 'paused';
  revision: number;
}
export interface CatalogQuoteLine { sku: string; description: string; quantity: number; unitCents: number; promotional: boolean }
export interface CatalogCampaignUse {
  shareRequestedAt?: string | null;
  id: string;
  fullName: string;
  email: string | null;
  phone: string | null;
  customerCode: string | null;
  quoteNumber: number;
  quoteId: string;
  usedAt: string;
  discountCents: number;
  totalCents: number;
  orderNumber: string | null;
  saleCents: number | null;
}
export interface CatalogCampaignReport {
  items: CatalogCampaignUse[];
  total: number;
  quotedCents: string;
  claimedAccounts: number;
  users: number;
  buyers: number;
  page: number;
  pageSize: number;
}
export interface CatalogCampaignClaims {
  items: { accountId: string; fullName: string; email: string | null; phone: string | null; claimedAt: string }[];
  total: number;
  pageSize: number;
}
export interface CatalogCampaignOrder { number: string; date: string; totalCents: number; }
export interface CatalogCampaignSignups {
  items: { id: string; fullName: string; email: string | null; phone: string | null; createdAt: string }[];
  total: number;
  pageSize: number;
}
