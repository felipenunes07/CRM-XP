import type { CustomerInsightProductFamily } from "@olist-crm/shared";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { useAuth } from "../hooks/useAuth";
import { api } from "../lib/api";
import { formatCurrency, formatDate, formatNumber } from "../lib/format";

export function CustomerInsightProductsPanel({ customer, family }: {
  customer: { id: string; displayName: string; customerCode: string };
  family: CustomerInsightProductFamily;
}) {
  const { token } = useAuth();
  const label = family === "battery" ? "Baterias" : "DOCs de carga";
  const title = family === "battery" ? "Baterias mais compradas" : "DOCs de carga mais comprados";
  const query = useQuery({
    queryKey: ["customer-insight-products", family, customer.id],
    queryFn: () => api.customerInsightProducts(token!, family, customer.id),
    enabled: Boolean(token),
  });

  return (
    <section id={`customer-${family}-products-${customer.id}`} className="customer-insight-products-panel" aria-label={`${title} por ${customer.displayName}`}>
      <header className="customer-insight-products-header">
        <div>
          <strong>{title}</strong>
          <p className="panel-subcopy">{customer.displayName} · {customer.customerCode} · Do mais comprado para o menos comprado.</p>
        </div>
        {query.data ? <span>{formatNumber(query.data.products.length)} produtos</span> : null}
      </header>
      {query.isLoading ? <p className="page-loading">Carregando produtos do cliente...</p> : null}
      {query.isError ? (
        <div className="page-error" role="alert">
          <p>Não foi possível carregar os produtos deste cliente.</p>
          <button type="button" className="ghost-button" onClick={() => void query.refetch()}>Tentar novamente</button>
        </div>
      ) : null}
      {query.data ? (
        query.data.products.length ? (
          <div className="table-scroll">
            <table className="data-table customer-insight-products-table" aria-label={`${label} por quantidade comprada`}>
              <colgroup><col style={{ width: "48%" }} /><col style={{ width: "10%" }} /><col style={{ width: "10%" }} /><col style={{ width: "16%" }} /><col style={{ width: "16%" }} /></colgroup>
              <thead><tr><th>Produto / SKU</th><th aria-sort="descending">Quantidade ↓</th><th>Pedidos</th><th>Faturamento</th><th>Última compra</th></tr></thead>
              <tbody>
                {query.data.products.map((product) => (
                  <tr key={product.sku || product.itemDescription}>
                    <td><span className="table-link"><strong>{product.itemDescription}</strong><span>{product.sku || "Sem SKU"}</span></span></td>
                    <td>{formatNumber(product.quantity)}</td>
                    <td>{formatNumber(product.orderCount)}</td>
                    <td>{formatCurrency(product.salesAmount)}</td>
                    <td>{formatDate(product.lastOrderDate)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p className="empty-state">Nenhuma compra de {label.toLowerCase()} encontrada para este cliente.</p>
      ) : null}
      <Link className="customer-insight-products-profile" to={`/clientes/${customer.id}`}>Abrir ficha completa do cliente</Link>
    </section>
  );
}
