import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { indexCatalog, compareCatalogItem, modelKeys } from '../apps/web/src/pages/priceComparison.helpers.ts';

const [auditPath, catalogPath, outputPath] = process.argv.slice(2);
const source = JSON.parse(await fs.readFile(auditPath, 'utf8'));
const line = (await fs.readFile(catalogPath, 'utf8')).split(/\r?\n/).find(line => line.startsWith('LZH_CATALOG_JSON:'));
assert(line, 'Catálogo real não retornou');
const catalog = JSON.parse(line.slice('LZH_CATALOG_JSON:'.length));
assert(catalog.items.length > 0);
const available = indexCatalog(catalog.items), full = indexCatalog(catalog.items, false);
const rows = source.items.map(item => ({ ...compareCatalogItem(item, available, full), models: modelKeys(item.name) }));
assert(rows.every(row => row.kind === 'Bateria'));
const summary = { sourceItems: rows.length, catalogSnapshot: catalog.snapshot, catalogItems: catalog.items.length, withStock: rows.filter(row => row.candidates.length).length, onlyOutOfStock: rows.filter(row => row.totalCandidates && !row.candidates.length).length, withoutMatch: rows.filter(row => !row.totalCandidates).length };
await fs.writeFile(outputPath, JSON.stringify({ summary, rows }, null, 2));
console.log(JSON.stringify(summary));
console.log('BATTERY_CATALOG_SAMPLE', JSON.stringify(catalog.items.filter(item => /bateria|battery|\[bat\]/i.test(item.model)).slice(0, 12)));
console.log('MATCH_SAMPLE', JSON.stringify(rows.filter(row => row.candidates.length).slice(0, 6)));
console.log('UNMATCHED_SAMPLE', JSON.stringify(rows.filter(row => !row.totalCandidates).slice(0, 15).map(row => ({ name: row.item.name, models: row.models }))));
