import type { CustomerInsightProductFamily } from "@olist-crm/shared";
import { useQuery } from "@tanstack/react-query";
import { X } from "lucide-react";
import { useEffect, useRef } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../hooks/useAuth";
import { api } from "../lib/api";
import { formatCurrency, formatDate, formatNumber } from "../lib/format";

export function CustomerInsightProductsDialog({ customer, family, onClose }: {
  customer: { id: string; displayName: string; customerCode: string };
  family: CustomerInsightProductFamily;
  onClose: () => void;
}) {
  const { token } = useAuth();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const label = family === "battery" ? "Baterias" : "DOCs de carga";
  const title = family === "battery" ? "Baterias mais compradas" : "DOCs de carga mais comprados";
  const query = useQuery({
    queryKey: ["customer-insight-products", family, customer.id],
    queryFn: () => api.customerInsightProducts(token!, family, customer.id),
    enabled: Boolean(token),
  });

  useEffect(() => {
    const dialog = dialogRef.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);

  return (
    <dialog ref={dialogRef} className="panel customer-insight-products-dialog" aria-label={`${title} por ${customer.displayName}`} onCancel={onClose}>
      <header className="panel-header">
        <div>
          <p className="eyebrow">{title}</p>
          <h3>{customer.displayName}</h3>
          <p className="panel-subcopy">{customer.customerCode} · Histórico completo, do mais comprado para o menos comprado.</p>
        </div>
        <button type="button" className="ghost-button icon-only" onClick={onClose} aria-label="Fechar produtos do cliente" autoFocus><X size={20} /></button>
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
            <table className="data-table" aria-label={`${label} por quantidade comprada`}>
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
      <Link className="table-link" to={`/clientes/${customer.id}`}>Abrir ficha completa do cliente</Link>
    </dialog>
  );
}
