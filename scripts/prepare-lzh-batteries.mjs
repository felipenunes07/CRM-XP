import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import XLSX from 'xlsx';
import { parseLzhBatteryRows } from '../packages/shared/src/lzhBatteryPrices.ts';

const [input, destination] = process.argv.slice(2);
assert(input && destination, 'Uso: node scripts/prepare-lzh-batteries.mjs arquivo.xlsx diretório');
const bytes = await fs.readFile(input);
const book = XLSX.read(bytes, { type: 'buffer', raw: true });
assert.equal(book.SheetNames.length, 1);
const sheet = book.Sheets[book.SheetNames[0]];
const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, raw: true, defval: '' });
const items = parseLzhBatteryRows(rows);
assert(items.length > 0);
assert.equal(new Set(items.map(item => item.id)).size, items.length);

// Independently reconcile every priced cell, including conflicting offers.
const cells = Object.entries(sheet).filter(([key, cell]) => !key.startsWith('!') && cell.t === 'n' && [2, 6, 10, 14].includes(XLSX.utils.decode_cell(key).c));
assert.equal(items.length, cells.length);
assert.equal(items.reduce((sum, item) => sum + item.price, 0), cells.reduce((sum, [, cell]) => sum + cell.v, 0));
const provenance = items.map(item => {
  const [, row, column] = item.id.match(/^megafox:r(\d+):c(\d+)$/);
  const r = Number(row) - 1, c = Number(column) - 1;
  const priceCell = XLSX.utils.encode_cell({ r, c: c + 2 });
  assert.equal(sheet[priceCell]?.v, item.price);
  return { id: item.id, codeCell: XLSX.utils.encode_cell({ r, c }), modelCell: XLSX.utils.encode_cell({ r, c: c + 1 }), priceCell, originalCode: rows[r][c], originalModel: rows[r][c + 1] };
});
const skipped = [];
for (let r = 2; r < rows.length; r++) for (const c of [0, 4, 8, 12]) {
  const [code, model, price] = rows[r].slice(c, c + 3);
  if ((price === '' || price == null) && /\d/.test(String(code ?? '') + String(model ?? ''))) skipped.push({ row: r + 1, column: c + 1, code, model, reason: 'Sem preço' });
}
const conflicts = [...new Set(items.map(item => item.code).filter(Boolean))].flatMap(code => {
  const offers = items.filter(item => item.code === code);
  return new Set(offers.map(item => item.price)).size > 1 ? [{ code, offers }] : [];
});
const totals = [2, 6, 10, 14].map(col => cells.filter(([key]) => XLSX.utils.decode_cell(key).c === col).reduce((sum, [, cell]) => sum + cell.v, 0));
const sourceSha256 = createHash('sha256').update(bytes).digest('hex');
await fs.mkdir(destination, { recursive: true });
await fs.writeFile(path.join(destination, 'import-private.json'), JSON.stringify({ supplierName: 'LZH', fileName: path.basename(input), sourceSha256, sourceBase64: bytes.toString('base64'), items }));
await fs.writeFile(path.join(destination, 'source-audit.json'), JSON.stringify({ source: input, sheet: book.SheetNames[0], sourceSha256, items, provenance, skipped, conflicts, totals }, null, 2));
console.log(JSON.stringify({ count: items.length, sum: totals.reduce((a, b) => a + b, 0), totals, conflicts: conflicts.map(x => ({ code: x.code, prices: x.offers.map(item => item.price) })), skipped }));
