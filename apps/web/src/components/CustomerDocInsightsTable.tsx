import type { CustomerDocInsightListItem } from "@olist-crm/shared";
import { Fragment, useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { CustomerInsightProductsPanel } from "./CustomerInsightProductsPanel";
import { formatCurrency, formatDate, formatNumber, statusLabel } from "../lib/format";

export function CustomerDocInsightsTable({ ranking }: { ranking: CustomerDocInsightListItem[] }) {
  const [expandedCustomerId, setExpandedCustomerId] = useState<string | null>(null);
  if (!ranking.length) {
    return (
      <div className="panel table-panel empty-panel">
        <div className="empty-state">Ainda nao encontramos compras de DOC para montar o ranking.</div>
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
              <th>Pecas DOC</th>
              <th>Pedidos DOC</th>
              <th>Faturamento DOC</th>
              <th>Ultima compra DOC</th>
            </tr>
          </thead>
          <tbody>
            {ranking.map((customer) => (
              <Fragment key={customer.id}>
              <tr>
                <td>
                  <button type="button" className="table-link-button customer-insight-toggle" onClick={() => setExpandedCustomerId((current) => current === customer.id ? null : customer.id)} aria-label={`Ver DOCs mais comprados por ${customer.displayName}`} aria-expanded={expandedCustomerId === customer.id} aria-controls={`customer-doc-products-${customer.id}`}>
                    {expandedCustomerId === customer.id ? <ChevronDown size={16} aria-hidden="true" /> : <ChevronRight size={16} aria-hidden="true" />}
                    <span className="table-link"><strong>{customer.displayName}</strong><span>{customer.customerCode}</span></span>
                  </button>
                </td>
                <td>
                  <span className={`status-badge status-${customer.status.toLowerCase()}`}>{statusLabel(customer.status)}</span>
                </td>
                <td>{formatNumber(customer.docQuantity)}</td>
                <td>{formatNumber(customer.docOrderCount)}</td>
                <td>{formatCurrency(customer.docRevenue)}</td>
                <td>{formatDate(customer.lastDocPurchaseAt)}</td>
              </tr>
              {expandedCustomerId === customer.id ? <tr className="customer-insight-products-row"><td colSpan={6}><CustomerInsightProductsPanel customer={customer} family="doc" /></td></tr> : null}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
