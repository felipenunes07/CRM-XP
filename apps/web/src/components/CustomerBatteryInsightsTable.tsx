import type { CustomerBatteryInsightListItem } from "@olist-crm/shared";
import { Link } from "react-router-dom";
import { formatCurrency, formatDate, formatNumber, statusLabel } from "../lib/format";

export function CustomerBatteryInsightsTable({ ranking }: { ranking: CustomerBatteryInsightListItem[] }) {
  if (!ranking.length) {
    return (
      <div className="panel table-panel empty-panel">
        <div className="empty-state">Ainda nao encontramos compras de baterias para montar o ranking.</div>
      </div>
    );
  }

  return (
    <div className="panel table-panel">
      <div className="table-scroll">
        <table className="data-table customer-doc-table">
          <thead>
            <tr>
              <th>Cliente</th>
              <th>Status</th>
              <th>Baterias</th>
              <th>Pedidos com bateria</th>
              <th>Faturamento de baterias</th>
              <th>Última compra de bateria</th>
            </tr>
          </thead>
          <tbody>
            {ranking.map((customer) => (
              <tr key={customer.id}>
                <td>
                  <Link className="table-link" to={`/clientes/${customer.id}`}>
                    <strong>{customer.displayName}</strong>
                    <span>{customer.customerCode}</span>
                  </Link>
                </td>
                <td>
                  <span className={`status-badge status-${customer.status.toLowerCase()}`}>{statusLabel(customer.status)}</span>
                </td>
                <td>{formatNumber(customer.batteryQuantity)}</td>
                <td>{formatNumber(customer.batteryOrderCount)}</td>
                <td>{formatCurrency(customer.batteryRevenue)}</td>
                <td>{formatDate(customer.lastBatteryPurchaseAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
