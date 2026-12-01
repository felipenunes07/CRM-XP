import { afterEach, describe, expect, it, vi } from "vitest";
import * as XLSX from "xlsx";
import { collectFffPrices, parseFffProducts, parsePriceWorkbook } from "./supplierPriceSources.js";

describe("Fontes de preço", () => {
  it("importa os quatro blocos LZH/MEGAFOX, inclusive iPhone numérico e sem mensagem", () => {
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([
      ['MEGAFOX   Bateria'],
      ['', '', '', '', 'MI', '', '', '', 'MOTO', '', '', '', 'SANSUNG'],
      [13, '', 85, '', 'BN31', 'REDMI A1/S2', 35, '', 'BL270', 'G6PLAY/E5', 38, '', 'EB-BA336ABY', 'A33/A53', 45],
      ['', '(BT)13 Sem mensagem', 95, '', '', '', '', '', '', '', '', '', 'EB-BA336ABY', 'A33/A53', 38],
      ['', '', '', '', '', '', '', '', '', '', '', '', 'EB-BA530ABE', 'A530'],
    ]), 'MEGAFOX');
    const items = parsePriceWorkbook(XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }), 'bateria.xlsx');
    expect(items).toHaveLength(6);
    expect(items[0]).toMatchObject({ name: 'BATERIA IPHONE 13', code: '', price: 85 });
    expect(items[4]).toMatchObject({ name: 'BATERIA IPHONE 13 [SEM MENSAGEM]', price: 95 });
    expect(items.filter(item => item.code === 'EB-BA336ABY').map(item => item.price)).toEqual([45, 38]);
    expect(new Set(items.map(item => item.id)).size).toBe(6);
  });

  afterEach(() => vi.unstubAllGlobals());
  it("importa todas as abas e prioriza preço mínimo sem ler uma aba de instruções", () => {
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([["Instruções"]]), "Capa");
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([["Produto", "Preço", "Preço mínimo"], ["FRONTAL A01", 50, "R$ 33,50"]]), "Samsung");
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([["Produto", "Preço"], ["FRONTAL IPHONE 11", 80]]), "Apple");
    const items = parsePriceWorkbook(XLSX.write(book, { type: "buffer", bookType: "xlsx" }), "tabela.xlsx");
    expect(items.map((item) => item.price)).toEqual([33.5, 80]);
    expect(new Set(items.map((item) => item.id)).size).toBe(2);
  });
  it("converte centavos BRL, infere marca/categoria e preserva o código de produto", () => {
    const product = { id: 1, name: "A01 C/A", sku: "001", categories: [{ name: "SAMSUNG" }], prices: { price: "3800", currency_code: "BRL", currency_minor_unit: 2 } };
    expect(parseFffProducts([product])).toEqual([{ id: "1", name: "FRONTAL SAMSUNG A01 COM ARO", code: "001", price: 38 }]);
    expect(() => parseFffProducts([{ ...product, prices: { ...product.prices, currency_code: "USD" } }])).toThrow("BRL");
    expect(parseFffProducts([{ ...product, prices: { ...product.prices, price_range: { min: "100" } } }])).toEqual([]);
  });
  it("percorre todas as páginas e rejeita catálogos parciais", async () => {
    const product = { id: 1, name: "A01", sku: "1", categories: [{ name: "SAMSUNG" }], prices: { price: "3800", currency_code: "BRL", currency_minor_unit: 2 } };
    const fetchMock = vi.fn().mockResolvedValueOnce(new Response(JSON.stringify([product]), { headers: { "x-wp-totalpages": "2" } })).mockResolvedValueOnce(new Response("offline", { status: 503 }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(collectFffPrices()).rejects.toThrow("503");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
