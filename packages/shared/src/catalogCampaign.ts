export type CatalogCampaignBenefit = 'fixed' | 'percent' | 'table';
export interface CatalogCampaignDraft {
  name: string;
  code: string;
  benefitType: CatalogCampaignBenefit | null;
  benefitValue: string | null;
  startsAt: string | null;
  endsAt: string | null;
  signupStartsAt: string | null;
  signupEndsAt: string | null;
}
export interface CatalogCampaign extends CatalogCampaignDraft {
  id: string;
  status: 'draft' | 'active' | 'paused';
  revision: number;
}
export interface CatalogCampaignUse {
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
  users: number;
  buyers: number;
  page: number;
  pageSize: number;
}
export interface CatalogCampaignOrder { number: string; date: string; totalCents: number; }
export interface CatalogCampaignSignups {
  items: { id: string; fullName: string; email: string | null; phone: string | null; createdAt: string }[];
  total: number;
  pageSize: number;
}
