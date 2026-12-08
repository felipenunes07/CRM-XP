import * as XLSX from 'xlsx';
import { HttpError } from '../../lib/httpError.js';

export type CouponBenefit = { benefit_type: 'fixed' | 'percent' | 'table'; benefit_value: string };
export type CouponLine = { sku: string; quantity: number };
export type CouponCatalog = 'telas' | 'baterias';

const sheetUrl = 'https://docs.google.com/spreadsheets/d/1qAuw2ebWPJmcy_gl4Qf48GfmnSGLZumDfs62fpG2BGA/gviz/tq?tqx=out:csv&';
const normalize = (s: string) => s.trim().toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '');

// O Sheets pode exportar as células em reais com vírgula ou ponto decimal.
function cents(cell: string | undefined) {
  const value = cell?.trim().replace(/^R\$\s*/i, '');
  if (!value) return 0;
  const decimal = /^\d+(?:\.\d{1,2})?$/.test(value) ? value :
    /^(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d{1,2})?$/.test(value) ? value.replace(/\./g, '').replace(',', '.') : '';
  const result = Math.round(Number(decimal) * 100);
  return Number.isSafeInteger(result) ? result : 0;
}

export async function loadCouponSheet(catalog: CouponCatalog) {
  const url = sheetUrl + (catalog === 'baterias' ? 'gid=1316894528' : 'sheet=CAT%C3%81LOGO');
  try {
    const response = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(12_000) });
    if (!response.ok) throw new Error('sheet');
    return await response.text();
  } catch {
    throw new HttpError(503, 'Não foi possível conferir os preços na planilha. Tente novamente.');
  }
}

export function priceCoupon(csv: string, items: CouponLine[], tier: string, benefit: CouponBenefit) {
  const workbook = XLSX.read(csv, { type: 'string', raw: true, FS: ',' });
  const rows = XLSX.utils.sheet_to_json<string[]>(workbook.Sheets[workbook.SheetNames[0]!]!, { header: 1, defval: '', raw: false });
  const headers = (rows.shift() ?? []).map(normalize);
  const skuIndex = headers.indexOf('sku');
  const modelIndex = headers.indexOf('modelo');
  const active = headers.indexOf('ativo');
  const known = skuIndex === 0 && modelIndex === 1 && headers.indexOf('qualidade') === 3 && active === 6;
  const baseNamed = headers.findIndex(h => ['valor','preco','valor +5','preco +5','mais 5','+5'].includes(h));
  const promoNamed = headers.findIndex(h => ['promocao','promo','parceiro','preco parceiro','preco de parceiro'].includes(h));
  const base = baseNamed >= 0 ? baseNamed : known && !headers[4] ? 4 : -1;
  const promo = promoNamed >= 0 ? promoNamed : known && !headers[7] ? 7 : -1;
  if (skuIndex < 0 || modelIndex < 0 || base < 0 || active < 0) throw new HttpError(503, 'A estrutura da planilha de preços mudou.');
  const tierColumn = (value: string) => value === '5' ? base : headers.findIndex(h =>
    [value, 'mais' + value].includes(h.replace(/\s+/g,'')));
  const regularColumn = tierColumn(tier);
  const offerColumn = benefit.benefit_type === 'table' ? tierColumn(benefit.benefit_value) : -1;
  const bySku = new Map<string, string[]>();
  for (const row of rows) {
    const sku = row[skuIndex]?.trim();
    if (sku && row[modelIndex]?.trim() && cents(row[base]) > 0 &&
        ['', 's', 'ultimas unidades'].includes(normalize(row[active] ?? ''))) bySku.set(sku, row);
  }
  const unitPrices = new Map<string, { cents: number; promotional: boolean }>();
  let eligible = 0, subtotalCents = 0, tableSavings = 0;
  for (const { sku, quantity } of items) {
    const row = bySku.get(sku);
    if (!row) throw new HttpError(409, 'Uma peça saiu do catálogo. Atualize o orçamento.');
    // Não ignorar uma promoção se o cabeçalho de uma coluna preenchida mudou.
    if (promo < 0 && known && row[7]?.trim()) throw new HttpError(503, 'Confira a coluna de promoção da planilha.');
    const promoCell = row[promo]?.trim();
    const promotion = cents(promoCell);
    if (promoCell && !promotion && !/^(?:R\$\s*)?(?:0+(?:[,.]0+)?|[-–—])$/i.test(promoCell)) {
      throw new HttpError(503, 'Confira o valor de promoção na planilha antes de aplicar o cupom.');
    }
    const regular = cents(row[regularColumn]) || cents(row[base]);
    unitPrices.set(sku, { cents: promotion || regular, promotional: promotion > 0 });
    if (promotion) { subtotalCents += promotion * quantity; continue; }
    const offer = cents(row[offerColumn]) || cents(row[base]);
    eligible += regular * quantity;
    subtotalCents += regular * quantity;
    tableSavings += Math.max(0, regular - offer) * quantity;
  }
  const value = cents(benefit.benefit_value);
  if (!Number.isSafeInteger(subtotalCents) || subtotalCents > 1_000_000_000_000 ||
      (benefit.benefit_type === 'percent' && (value <= 0 || value > 10000)) ||
      (benefit.benefit_type === 'fixed' && value <= 0)) throw new HttpError(422, 'Confira o benefício e os valores do orçamento.');
  const discountCents = benefit.benefit_type === 'fixed' ? Math.min(value, eligible) :
    benefit.benefit_type === 'percent' ? Number((BigInt(eligible) * BigInt(value) + 5000n) / 10000n) : tableSavings;
  if (!discountCents) throw new HttpError(422, 'Este cupom não gera desconto nos itens deste orçamento. As promoções mantêm o preço da planilha.');
  return { subtotalCents, discountCents, totalCents: subtotalCents - discountCents, unitPrices };
}
