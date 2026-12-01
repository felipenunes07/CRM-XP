import type { SupplierPriceItem } from './supplierPrices.js';

// Recognize the full signature so unrelated spreadsheets never use fixed columns.
export function parseLzhBatteryRows(rows: unknown[][]): SupplierPriceItem[] {
  const text = (value: unknown) => String(value ?? '').trim();
  if (!/MEGAFOX\s+Bateria/i.test(text(rows[0]?.[0])) ||
      text(rows[1]?.[4]) !== 'MI' || text(rows[1]?.[8]) !== 'MOTO' || text(rows[1]?.[12]) !== 'SANSUNG') return [];
  const items: SupplierPriceItem[] = [];
  let leftBrand = 'IPHONE';
  for (let r = 2; r < rows.length; r++) {
    const row = rows[r]!;
    if (/^INFINIX$/i.test(text(row[1]))) leftBrand = 'INFINIX';
    if (/^LG$/i.test(text(row[0]))) leftBrand = 'LG';
    if (/^NOKIA$/i.test(text(row[1]))) leftBrand = 'NOKIA';
    for (const [block, col] of [0, 4, 8, 12].entries()) {
      let code = text(row[col]), model = text(row[col + 1]);
      const price = row[col + 2];
      if (price === '' || price == null) continue;
      if (typeof price !== 'number' || !Number.isFinite(price) || price <= 0) throw new Error(`Preço inválido na linha ${r + 1}, coluna ${col + 3}.`);
      let brand = ['IPHONE', 'XIAOMI', 'MOTOROLA', 'SAMSUNG'][block]!;
      if (block === 0) {
        brand = leftBrand;
        if (/^BLP/i.test(code)) brand = 'REALME';
        if (/^\(BT\)/i.test(model)) brand = 'IPHONE';
        if (brand === 'IPHONE') { model ||= code; code = ''; }
      }
      if (block === 1 && /^BL-/i.test(code)) brand = '';
      if (!model) throw new Error(`Modelo vazio na linha ${r + 1}, bloco ${block + 1}.`);
      let clean = model.replace(/^\(BT\)\s*/i, '').replace(/\s+Sem mensagem$/i, ' [SEM MENSAGEM]');
      if (brand === 'IPHONE') clean = clean.replace(/\b([678])G\b/gi, '$1').replace(/\b6SP\b/gi, '6S PLUS').replace(/\b([78])P\b/gi, '$1 PLUS');
      if (brand === 'SAMSUNG') clean = clean.replace(/([A-Z0-9])\.(?=[A-Z])/gi, '$1/');
      items.push({ id: `megafox:r${r + 1}:c${col + 1}`, code, name: ['BATERIA', brand, clean].filter(Boolean).join(' '), price });
    }
  }
  return items;
}
