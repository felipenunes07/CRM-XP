import type { CustomerBatteryInsightListItem, CustomerStatus } from "@olist-crm/shared";
import { statusLabel } from "./format";

export type BatteryInsightSortKey = "displayName" | "status" | "batteryQuantity" | "batteryOrderCount" | "batteryRevenue" | "lastBatteryPurchaseAt";
export type BatteryInsightSort = { key: BatteryInsightSortKey; direction: "asc" | "desc" };

function normalizeSearch(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
}

export function filterBatteryInsights(
  ranking: CustomerBatteryInsightListItem[],
  search: string,
  status: CustomerStatus | "",
  sort: BatteryInsightSort,
) {
  const term = normalizeSearch(search);
  return ranking
    .filter((customer) => (!status || customer.status === status)
      && normalizeSearch(`${customer.displayName} ${customer.customerCode}`).includes(term))
    .sort((left, right) => {
      const leftValue = sort.key === "status" ? statusLabel(left.status) : left[sort.key];
      const rightValue = sort.key === "status" ? statusLabel(right.status) : right[sort.key];
      if (leftValue === null && rightValue !== null) return 1;
      if (rightValue === null && leftValue !== null) return -1;
      const difference = typeof leftValue === "number" && typeof rightValue === "number"
        ? leftValue - rightValue
        : String(leftValue ?? "").localeCompare(String(rightValue ?? ""), "pt-BR", { sensitivity: "base", numeric: true });
      return (sort.direction === "asc" ? difference : -difference)
        || right.batteryQuantity - left.batteryQuantity
        || right.batteryOrderCount - left.batteryOrderCount
        || right.batteryRevenue - left.batteryRevenue
        || left.displayName.localeCompare(right.displayName, "pt-BR")
        || left.customerCode.localeCompare(right.customerCode, "pt-BR");
    });
}
