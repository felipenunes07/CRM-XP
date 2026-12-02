import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import XLSX from 'xlsx';

const runtime = process.env.CODEX_NODE_MODULES ?? 'C:/Users/Felipe/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules';
const { chromium } = createRequire(import.meta.url)(path.join(runtime, 'playwright'));
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const output = path.resolve(process.argv[2] ?? 'output/price-comparison-controls');
await fs.mkdir(output, { recursive: true });
const bundle = await build({
  stdin: { contents: `import React from 'react'; import {createRoot} from 'react-dom/client'; import {QueryClient, QueryClientProvider} from '@tanstack/react-query'; import {PriceComparisonPage} from './apps/web/src/pages/PriceComparisonPage'; createRoot(document.getElementById('root')).render(<QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false}}})}><PriceComparisonPage /></QueryClientProvider>);`, resolveDir: root, sourcefile: 'comparison-test.tsx', loader: 'tsx' },
  bundle: true, write: false, format: 'esm', platform: 'browser', jsx: 'automatic',
  define: { 'import.meta.env': JSON.stringify({ VITE_API_BASE_URL: '', DEV: false }) },
  plugins: [{ name: 'isolated-auth', setup(b) {
    b.onResolve({ filter: /\/hooks\/useAuth$/ }, () => ({ path: 'test-auth', namespace: 'fixture' }));
    b.onLoad({ filter: /.*/, namespace: 'fixture' }, () => ({ contents: `export const useAuth=()=>({token:'fixture-token'});` }));
  } }],
});
const css = await fs.readFile(path.join(root, 'apps/web/src/styles.css'), 'utf8');
const supplier = { id: 'uuf', name: 'Fornecedor teste', sourceKind: 'upload', autoSync: false, latestSnapshotId: 'recent', itemCount: 3 };
const snapshots = [
  { id: 'recent', supplierId: 'uuf', capturedAt: '2026-12-01T12:00:00Z', fileName: 'recente.xlsx', itemCount: 3 },
  { id: 'old', supplierId: 'uuf', capturedAt: '2026-10-01T12:00:00Z', fileName: 'antiga.xlsx', itemCount: 3 },
];
const offers = [
  { id: 'screen', code: '', name: 'FRONTAL SAMSUNG A05 COM ARO', price: 35 },
  { id: 'battery', code: 'BL270', name: 'BATERIA MOTOROLA G6PLAY/E5', price: 38 },
  { id: 'dock', code: '', name: 'DOCK DE CARGA SAMSUNG A05', price: 12 },
];
let xpBattery = 46, failCatalog = false, catalogRequests = 0;
const writes = [], errors = [];
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (req.method !== 'GET') writes.push({ method: req.method, path: url.pathname });
  if (url.pathname === '/') { res.setHeader('content-type', 'text/html'); res.end('<html><head><link rel="stylesheet" href="/styles.css"></head><body><main style="padding:16px"><div id="root"></div></main><script type="module" src="/app.js"></script></body></html>'); return; }
  if (url.pathname === '/app.js') { res.setHeader('content-type', 'text/javascript'); res.end(bundle.outputFiles[0].text); return; }
  if (url.pathname === '/styles.css') { res.setHeader('content-type', 'text/css'); res.end(css); return; }
  let data;
  if (url.pathname === '/api/price-suppliers') data = { suppliers: [supplier] };
  else if (url.pathname === '/api/inventory/price-catalog') {
    catalogRequests++;
    await new Promise(resolve => setTimeout(resolve, 250));
    if (failCatalog) { res.statusCode = 503; data = { message: 'Fonte XP indisponível no teste' }; }
    else data = { snapshot: { importedAt: new Date().toISOString() }, items: [
      { sku: 'screen-xp', model: 'SM-A05 COM ARO', quality: 'PREMIER', price: 42, stockQuantity: 10 },
      { sku: 'B-0037', model: '[BATERIA] MOTOROLA BL270 G6 PLAY/E5', quality: 'CONECTOR', price: xpBattery, stockQuantity: 815 },
      { sku: 'dock-xp', model: '[DOC DE CARGA] SAMSUNG A05', quality: 'PREMIER', price: 15, stockQuantity: 10 },
    ] };
  } else if (url.pathname === '/api/price-suppliers/uuf/snapshots') data = { snapshots };
  else if (/\/snapshots\/(old|recent)$/.test(url.pathname)) {
    const id = url.pathname.split('/').at(-1);
    data = { ...snapshots.find(snapshot => snapshot.id === id), items: offers.map(item => ({ ...item, price: id === 'old' && item.id === 'battery' ? 36 : item.price })) };
  } else { res.statusCode = 404; data = { message: 'Rota não prevista no teste: ' + url.pathname }; }
  res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(data));
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1050 }, acceptDownloads: true });
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('http://127.0.0.1:' + server.address().port);
  await page.locator('.comparison-group-start').nth(2).waitFor();
  const kinds = page.getByRole('group', { name: 'Tipo de peça', exact: true });
  const visibleNames = () => page.locator('.comparison-competitor strong').allTextContents();
  await kinds.getByRole('button', { name: /^Telas/ }).click();
  assert.deepEqual(await visibleNames(), [offers[0].name]);
  assert.equal(await page.locator('.comparison-filter.all b').textContent(), '1');
  await kinds.getByRole('button', { name: /^Baterias/ }).click();
  assert.deepEqual(await visibleNames(), [offers[1].name]);
  await kinds.getByRole('button', { name: /^Dock de carga/ }).click();
  assert.deepEqual(await visibleNames(), [offers[2].name]);
  await kinds.getByRole('button', { name: /^Todas/ }).click();
  assert.equal((await visibleNames()).length, 3);
  await page.getByLabel('Versão da tabela').selectOption('old');
  await kinds.getByRole('button', { name: /^Baterias/ }).click();
  await page.getByRole('cell', { name: /R\$\s*36,00/, exact: true }).waitFor();
  const before = catalogRequests;
  xpBattery = 50;
  await page.getByRole('button', { name: 'Atualizar preços XP', exact: true }).click();
  assert(await page.getByRole('button', { name: 'Atualizando XP…', exact: true }).isDisabled());
  assert(await page.getByRole('button', { name: 'Exportar comparação Excel', exact: true }).isDisabled());
  await page.getByRole('cell', { name: /R\$\s*45,00/, exact: true }).waitFor();
  assert(catalogRequests > before);
  assert.equal(await page.getByLabel('Versão da tabela').inputValue(), 'old');
  assert.equal(await page.locator('.comparison-filter.above b').textContent(), '1');
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Exportar comparação Excel', exact: true }).click();
  const download = await downloadPromise;
  const file = path.join(output, 'filtered-current.xlsx');
  await download.saveAs(file);
  const workbook = XLSX.read(await fs.readFile(file), { type: 'buffer' });
  const exported = XLSX.utils.sheet_to_json(workbook.Sheets['Comparação']);
  assert.equal(exported.length, 1);
  assert.equal(exported[0]['Preço fornecedor'], 36);
  assert.equal(exported[0]['Preço XP (+0)'], 45);
  assert.equal(exported[0]['Diferença XP (+0) - fornecedor'], 9);
  assert(exported[0]['Consulta dos preços XP']);
  await page.screenshot({ path: path.join(output, 'desktop.png'), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  await page.screenshot({ path: path.join(output, 'mobile.png'), fullPage: true });
  failCatalog = true;
  await page.getByRole('button', { name: 'Atualizar preços XP', exact: true }).click();
  await page.getByRole('alert').filter({ hasText: 'Não foi possível carregar o estoque XP' }).waitFor();
  assert(await page.getByRole('button', { name: 'Exportar comparação Excel', exact: true }).isDisabled());
  failCatalog = false; xpBattery = 52;
  await page.getByRole('button', { name: 'Atualizar preços XP', exact: true }).click();
  await page.getByRole('cell', { name: /R\$\s*47,00/, exact: true }).waitFor();
  assert.equal(await page.getByLabel('Versão da tabela').inputValue(), 'old');
  assert.deepEqual(writes, []); assert.deepEqual(errors, []);
  const result = { categoryFilters: true, scopedCounts: true, historicalSupplierPricePreserved: true, currentXpPriceRefetched: true, exportedFilteredCurrentPrices: true, errorAndRetry: true, mobileNoOverflow: true, catalogRequests, businessWrites: writes.length };
  await fs.writeFile(path.join(output, 'result.json'), JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result));
} finally { await browser.close(); await new Promise(resolve => server.close(resolve)); }
