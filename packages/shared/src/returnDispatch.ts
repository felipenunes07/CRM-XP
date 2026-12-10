export interface ReturnDeadlineRules {
  triageDays: number;
  vvDays: number;
  warrantyDays: number | null;
  weekdays: boolean;
  version: number;
}

/** The start date is day zero. Weekdays are Monday through Friday in São Paulo. */
export function returnDeadline(
  start: string,
  days: number,
  weekdays: boolean,
): string {
  const day = new Date(start.slice(0, 10) + 'T12:00:00Z');
  while (days > 0) {
    day.setUTCDate(day.getUTCDate() + 1);
    if (!weekdays || (day.getUTCDay() !== 0 && day.getUTCDay() !== 6)) days--;
  }
  return day.toISOString().slice(0, 10);
}
export interface ReturnPurchase {
  order: string;
  sku: string;
  model: string;
  date: string;
}
export interface DeclaredPart {
  model: string;
  quantity: number;
  defect: string;
  lot: string;
  purchase: ReturnPurchase | null;
}
export interface CheckedPart {
  model: string;
  quantity: number;
  note: string;
  vv: boolean;
  lot?: string;
  purchase?: ReturnPurchase | null;
}
export interface CustomerShipment {
  id: string;
  customerId: string;
  customer: string;
  code: string;
  sentOn: string;
  lines: DeclaredPart[];
  checked: CheckedPart[] | null;
  caseId: string | null;
  warrantyDays: number | null;
  weekdays: boolean;
}
