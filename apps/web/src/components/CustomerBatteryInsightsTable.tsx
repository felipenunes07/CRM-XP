import type { CustomerBatteryInsightListItem, CustomerStatus } from "@olist-crm/shared";
import { Fragment, useState } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronDown, ChevronRight } from "lucide-react";
import { CustomerInsightProductsPanel } from "./CustomerInsightProductsPanel";
import { filterBatteryInsights, type BatteryInsightSort, type BatteryInsightSortKey } from "../lib/customerBatteryInsights";
import { formatCurrency, formatDate, formatNumber, statusLabel } from "../lib/format";

const columns: Array<{ key: BatteryInsightSortKey; label: string }> = [
  { key: "displayName", label: "Cliente" },
  { key: "status", label: "Status" },
  { key: "batteryQuantity", label: "Baterias" },
  { key: "batteryOrderCount", label: "Pedidos com bateria" },
  { key: "batteryRevenue", label: "Faturamento de baterias" },
  { key: "lastBatteryPurchaseAt", label: "Última compra de bateria" },
];

export function CustomerBatteryInsightsTable({ ranking }: { ranking: CustomerBatteryInsightListItem[] }) {
  const [expandedCustomerId, setExpandedCustomerId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<CustomerStatus | "">("");
  const [sort, setSort] = useState<BatteryInsightSort>({ key: "batteryQuantity", direction: "desc" });
  const rows = filterBatteryInsights(ranking, search, status, sort);

  const selectSort = (key: BatteryInsightSortKey) => setSort((current) => ({
    key,
    direction: current.key === key
      ? (current.direction === "asc" ? "desc" : "asc")
      : (key === "displayName" || key === "status" ? "asc" : "desc"),
  }));

  if (!ranking.length) {
    return (
      <div className="panel table-panel empty-panel">
        <div className="empty-state">Ainda nao encontramos compras de baterias para montar o ranking.</div>
      </div>
    );
  }

  return (
    <>
      <section className="panel" aria-label="Filtros do ranking de baterias">
        <div className="filters-grid filters-grid-four">
          <label>
            Buscar
            <input placeholder="Nome ou código" value={search} onChange={(event) => setSearch(event.target.value)} />
          </label>
          <label>
            Status
            <select value={status} onChange={(event) => setStatus(event.target.value as CustomerStatus | "")}>
              <option value="">Todos</option>
              <option value="ACTIVE">Ativos</option>
              <option value="ATTENTION">Em atenção</option>
              <option value="INACTIVE">Inativos</option>
            </select>
          </label>
          <label>
            Ordenar por
            <select value={sort.key} onChange={(event) => selectSort(event.target.value as BatteryInsightSortKey)}>
              {columns.map((column) => <option key={column.key} value={column.key}>{column.label}</option>)}
            </select>
          </label>
          <label>
            Ordem
            <select value={sort.direction} onChange={(event) => setSort({ ...sort, direction: event.target.value as "asc" | "desc" })}>
              <option value="desc">Decrescente</option>
              <option value="asc">Crescente</option>
            </select>
          </label>
        </div>
        <p className="panel-subcopy" role="status">
          {formatNumber(rows.length)} de {formatNumber(ranking.length)} clientes. Os indicadores acima consideram toda a base.
        </p>
      </section>
      <div className="panel table-panel">
        <div className="table-scroll">
          <table className="data-table customer-doc-table">
            <thead>
              <tr>
                {columns.map((column) => {
                  const active = sort.key === column.key;
                  const Icon = active ? (sort.direction === "asc" ? ArrowUp : ArrowDown) : ArrowUpDown;
                  return (
                    <th key={column.key} aria-sort={active ? (sort.direction === "asc" ? "ascending" : "descending") : "none"}>
                      <button type="button" className={`table-sort-button ${active ? "active" : ""}`} onClick={() => selectSort(column.key)}>
                        <span>{column.label}</span><Icon size={14} aria-hidden="true" />
                      </button>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {rows.map((customer) => (
                <Fragment key={customer.id}>
                <tr>
                  <td>
                    <button type="button" className="table-link-button customer-insight-toggle" onClick={() => setExpandedCustomerId((current) => current === customer.id ? null : customer.id)} aria-label={`Ver baterias mais compradas por ${customer.displayName}`} aria-expanded={expandedCustomerId === customer.id} aria-controls={`customer-battery-products-${customer.id}`}>
                      {expandedCustomerId === customer.id ? <ChevronDown size={16} aria-hidden="true" /> : <ChevronRight size={16} aria-hidden="true" />}
                      <span className="table-link"><strong>{customer.displayName}</strong><span>{customer.customerCode}</span></span>
                    </button>
                  </td>
                  <td>
                    <span className={`status-badge status-${customer.status.toLowerCase()}`}>{statusLabel(customer.status)}</span>
                  </td>
                  <td>{formatNumber(customer.batteryQuantity)}</td>
                  <td>{formatNumber(customer.batteryOrderCount)}</td>
                  <td>{formatCurrency(customer.batteryRevenue)}</td>
                  <td>{formatDate(customer.lastBatteryPurchaseAt)}</td>
                </tr>
                {expandedCustomerId === customer.id ? <tr className="customer-insight-products-row"><td colSpan={6}><CustomerInsightProductsPanel customer={customer} family="battery" /></td></tr> : null}
                </Fragment>
              ))}
              {!rows.length ? <tr><td colSpan={6} className="empty-state">Nenhum cliente encontrado com esses filtros.</td></tr> : null}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
