import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { compareCatalogItem, comparisonCatalog, indexCatalog, modelKeys, normalise, partKind } from '../apps/web/src/pages/priceComparison.helpers.ts';

const [input, output, baselinePath] = process.argv.slice(2);
assert(input && output, 'Uso: node scripts/review-price-equivalences.mjs captura.json relatorio.json');
const data = JSON.parse(await fs.readFile(input, 'utf8'));
const catalog = comparisonCatalog(data.catalog.items);
const available = indexCatalog(catalog), full = indexCatalog(catalog, false);
const rows = data.snapshots.flatMap(({ supplier, snapshot }) => snapshot.items.map(item => {
  const match = compareCatalogItem(item, available, full);
  assert(match.candidates.every(candidate => partKind(candidate.model, true) === match.kind));
  const code = normalise(item.code).replace(/ /g, '');
  const literalCodeCandidates = code.length >= 4 ? catalog.filter(candidate => partKind(candidate.model, true) === match.kind && normalise(candidate.model).replace(/ /g, '').includes(code)) : [];
  return { supplier: supplier.name, supplierId: supplier.id, snapshotId: snapshot.id, ...match, modelKeys: modelKeys(item.name), literalCodeCandidates };
}));
const summary = data.snapshots.map(({ supplier, snapshot }) => {
  const group = rows.filter(row => row.supplierId === supplier.id);
  return { supplier: supplier.name, snapshotId: snapshot.id, total: group.length, available: group.filter(row => row.candidates.length).length, onlyOutOfStock: group.filter(row => row.totalCandidates && !row.candidates.length).length, missing: group.filter(row => !row.totalCandidates).length, byKind: Object.fromEntries([...new Set(group.map(row => row.kind))].map(kind => [kind, { total: group.filter(row => row.kind === kind).length, missing: group.filter(row => row.kind === kind && !row.totalCandidates).length }])) };
});
assert.equal(rows.length, data.snapshots.reduce((sum, value) => sum + value.snapshot.items.length, 0));
await fs.mkdir(path.dirname(output), { recursive: true });
let changes;
if (baselinePath) {
  const baseline = JSON.parse(await fs.readFile(baselinePath, 'utf8'));
  assert.equal(baseline.capturedAt, data.capturedAt, 'Compare a mesma captura antes e depois');
  const previous = new Map(baseline.rows.map(row => [row.supplierId + '|' + row.item.id, row]));
  assert.equal(previous.size, rows.length);
  changes = rows.map(row => {
    const before = previous.get(row.supplierId + '|' + row.item.id);
    assert(before && before.snapshotId === row.snapshotId);
    return { supplier: row.supplier, item: row.item, recovered: !before.totalCandidates && row.totalCandidates > 0, newlyMissing: before.totalCandidates > 0 && !row.totalCandidates,
      added: row.candidates.filter(item => !before.candidates.some(old => old.sku === item.sku)), removed: before.candidates.filter(item => !row.candidates.some(current => current.sku === item.sku)),
      missingReason: row.missingReason };
  }).filter(row => row.recovered || row.newlyMissing || row.added.length || row.removed.length);
  console.log(JSON.stringify({ recovered: changes.filter(row => row.recovered).length, newlyMissing: changes.filter(row => row.newlyMissing).length }));
}
await fs.writeFile(output, JSON.stringify({ capturedAt: data.capturedAt, catalogSnapshot: data.catalog.snapshot, priceBasis: 'XP +0', summary, changes, rows }, null, 2));
console.log(JSON.stringify(summary));
