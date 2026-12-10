// Real UI and API, exclusively against the disposable returns preview.
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { Pool } = require('pg');
const { chromium, devices } = require(
  process.env.PLAYWRIGHT_MODULE || 'playwright',
);
const front = 'http://127.0.0.1:5189',
  api = 'http://127.0.0.1:15441/api';
const url = new URL(process.env.RETURN_WORKFLOW_TEST_DATABASE_URL);
assert.equal(url.hostname, '127.0.0.1');
assert.equal(url.pathname, '/crm_returns_test');
const head = {
  Authorization: 'Bearer local-dev-token',
  'Content-Type': 'application/json',
};
const technician = '10000000-0000-4000-8000-000000000002';
async function call(path, body, method = body ? 'POST' : 'GET') {
  const r = await fetch(api + path, {
    method,
    headers: head,
    body: body ? JSON.stringify(body) : undefined,
  });
  const result = await r.json();
  assert(r.ok, JSON.stringify(result));
  return result;
}
(async () => {
  const pool = new Pool({ connectionString: url.toString() }),
    db = await pool.connect();
  const schemas = (
    await db.query(
      "SELECT table_schema FROM information_schema.tables WHERE table_name='return_customer_shipments'",
    )
  ).rows;
  assert.equal(schemas.length, 1);
  assert.match(schemas[0].table_schema, /^returns_preview_[a-f0-9]+$/);
  await db.query('SET search_path TO ' + schemas[0].table_schema);
  const id = randomUUID(),
    run = id.slice(0, 8),
    code = 'CL-PILOTO-' + run,
    name = 'Vinicel (piloto local) ' + run;
  await db.query(
    "UPDATE profiles SET full_name='Lorenzo (piloto local)' WHERE id=$1",
    [technician],
  );
  const today = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'America/Sao_Paulo',
  }).format(new Date());
  const prior = new Date(Date.parse(today + 'T12:00Z') - 86400000)
    .toISOString()
    .slice(0, 10);
  await db.query(
    'INSERT INTO customers(id,customer_code,display_name) VALUES($1,$2,$3)',
    [id, code, name],
  );
  for (const [cust, order] of [
    [code, 'VENDA-' + run],
    ['CL-TESTE', 'OUTRO-' + run],
  ]) {
    await db.query(
      "INSERT INTO resolved_sales_raw(source_customer_code,customer_code,sku,quantity,unit_price,source_system,sale_date,order_number,order_status,item_description) VALUES($1,$1,'VV-A20',3,100,'supabase_2026',$2,$3,'VALID','A20 VV')",
      [cust, prior, order],
    );
  }
  const browser = await chromium.launch({ channel: 'chrome' }),
    opts = { ...devices['Pixel 7'], timezoneId: 'America/Sao_Paulo' };
  const staff = await browser.newPage(opts),
    client = await browser.newPage(opts);
  const errors = [];
  for (const page of [staff, client]) {
    page.setDefaultTimeout(13000);
    page.on('pageerror', (e) => errors.push(e.message));
  }
  const oldRules = await call('/returns/shipments/rules');
  try {
    await staff.goto(front + '/trocas?visao=remessas');
    await staff.getByText('Configurar prazos', { exact: true }).click();
    await staff.getByLabel('Triagem após o recebimento (dias)').fill('3');
    await staff.getByLabel('Retorno VV após a saída física (dias)').fill('5');
    await staff.getByLabel('Garantia após a compra (dias)').fill('60');
    await staff
      .getByLabel('Contagem', { exact: true })
      .selectOption('calendar');
    await staff.getByRole('button', { name: 'Salvar prazos' }).click();
    await staff.getByText('Prazos salvos.').waitFor();
    await staff.goto(front + '/links-de-troca');
    await staff.getByLabel('Buscar cliente por nome ou CL').fill(code);
    await staff.getByLabel('Cliente da remessa').selectOption(id);
    const used = [];
    for (const [day, quantity] of [
      [prior, 3],
      [today, 1],
    ]) {
      const response = staff.waitForResponse(
        (r) =>
          r.url().endsWith('/api/return-invitations') &&
          r.request().method() === 'POST',
      );
      await staff
        .getByRole('button', { name: 'Gerar link', exact: true })
        .click();
      const key = (await (await response).json()).token;
      assert(key && !used.includes(key));
      used.push(key);
      const link = await staff
        .getByLabel('Link exclusivo desta remessa')
        .inputValue();
      assert.equal(link, front + '/declarar-troca#' + key);
      await client.goto('about:blank');
      await client.goto(link);
      await client.getByLabel('Data do envio').fill(day);
      await client.getByLabel('Modelo', { exact: true }).fill('A20');
      await client
        .getByLabel('Quantidade', { exact: true })
        .fill(String(quantity));
      await client
        .getByLabel('Defeito apresentado')
        .fill('Imagem intermitente');
      await client
        .getByLabel('Lote indicado na peça (opcional)')
        .fill('Lote informado A');
      await client
        .getByPlaceholder('Busque pelo modelo, SKU ou pedido')
        .fill('A20');
      await client
        .getByRole('button', { name: new RegExp('VENDA-' + run) })
        .waitFor();
      assert.equal(
        await client
          .getByRole('button', { name: new RegExp('OUTRO-' + run) })
          .count(),
        0,
      );
      await client
        .getByRole('button', { name: new RegExp('VENDA-' + run) })
        .click();
      assert(
        await client.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
        'Public form overflows',
      );
      await client.getByRole('button', { name: 'Enviar declaração' }).click();
      await client
        .getByRole('heading', { name: 'Declaração recebida' })
        .waitFor();
      await client.reload();
      await client
        .getByRole('heading', { name: 'Declaração recebida' })
        .waitFor();
    }
    await staff.goto(front + '/trocas?visao=remessas');
    await staff.getByLabel('Filtrar por cliente ou CL').fill(code);
    const shipments = staff
      .locator('.shipment-record')
      .filter({ hasText: name });
    await shipments.nth(1).waitFor();
    assert.equal(await shipments.count(), 2);
    const first = shipments.filter({ hasText: '3 peças' });
    await first.getByText('Receber esta caixa').click();
    await first.getByLabel('Peças contadas').fill('2');
    await first.getByLabel('Localização da caixa').fill('Recepção piloto');
    await first.getByLabel('Técnico responsável').selectOption(technician);
    await first.getByRole('button', { name: 'Confirmar recebimento' }).click();
    await staff.waitForURL(/protocolo=/);
    const caseId = new URL(staff.url()).searchParams.get('protocolo');
    let detail = await call('/returns/' + caseId);
    assert.equal(detail.receivedQuantity, 2);
    assert.equal(detail.declaredQuantity, 3);
    assert.equal(detail.assignee.id, technician);
    const plusDays = (day, n) =>
      new Date(Date.parse(day + 'T12:00Z') + n * 86400000)
        .toISOString()
        .slice(0, 10);
    const localDay = (value) =>
      new Intl.DateTimeFormat('sv-SE', {
        timeZone: 'America/Sao_Paulo',
      }).format(new Date(value));
    assert.equal(
      localDay(detail.dueAt),
      plusDays(localDay(detail.receivedAt), 3),
    );
    await staff.getByRole('button', { name: 'Começar testes' }).click();
    await staff.getByLabel('Quantidade encontrada').fill('2');
    await staff
      .getByLabel('Motivo da divergência')
      .fill('Uma peça ausente na caixa');
    await staff.getByLabel('Identificada como VV').check();
    await staff
      .getByRole('button', { name: 'Salvar conferência e preencher a folha' })
      .click();
    await staff
      .getByText('Conferido: 2 × A20 VV · VV · Uma peça ausente na caixa')
      .waitFor();
    assert.equal(
      await staff
        .getByLabel('Quantidade da linha 1', { exact: true })
        .inputValue(),
      '2',
    );
    await staff
      .getByLabel('Resultado da linha 1')
      .selectOption('external_analysis');
    await staff
      .getByLabel('Teste realizado da linha 1')
      .fill('Inspeção visual concluída. Encaminhar à VV.');
    await staff.getByRole('button', { name: /^Salvar alterações/ }).click();
    await staff.getByRole('button', { name: 'Finalizar testes' }).click();
    await staff
      .getByText('Testes concluídos. A tabela fica disponível para consulta.')
      .waitFor({ state: 'attached' });
    detail = await call('/returns/' + caseId);
    assert.equal(detail.stage, 'triage_completed');
    await staff.goto(front + '/trocas?visao=fabricas');
    await staff
      .getByRole('button', { name: 'Novo envio', exact: true })
      .click();
    const form = staff.getByRole('form', { name: 'Novo envio de fábrica' });
    await form.getByLabel('Fábrica do envio').fill('VV');
    await form.getByLabel('Situação', { exact: true }).selectOption('sent');
    await form
      .getByLabel('Identificação do lote / agrupamento')
      .fill('VV-' + run);
    assert(
      (await form.getByLabel('Prazo interno de retorno').inputValue()).endsWith(
        '23:59',
      ),
    );
    await form.getByLabel('Local de saída').fill('Recepção');
    await form
      .getByLabel('Transportadora / entregue por')
      .fill('Transporte piloto');
    await form.getByLabel('Comprovante único do envio').fill('SAIDA-' + run);
    await form
      .getByLabel('Buscar itens por cliente ou fábrica')
      .fill(detail.protocol);
    await form
      .getByRole('checkbox', { name: new RegExp(detail.protocol) })
      .check();
    await form
      .getByRole('button', { name: 'Registrar encaminhamento' })
      .click();
    await staff.getByText(/2 aguardando parecer.*Acompanhamento/).waitFor();
    const batch = (
      await call(
        '/returns/factory-batches?search=' + encodeURIComponent('SAIDA-' + run),
      )
    ).items[0];
    assert.equal(localDay(batch.dueAt), plusDays(localDay(batch.sentAt), 5));
    assert.equal(batch.lines.length, 1);
    assert.equal(batch.lines[0].quantity, 2);
    await call('/returns/' + caseId + '/execution/factory_result', {
      requestId: randomUUID(),
      version: batch.lines[0].version,
      lineId: batch.lines[0].id,
      quantity: 1,
      decision: 'approved',
      compensation: 'replacement',
      reason: 'Aprovada pela VV',
      originalReport: 'Parecer piloto',
      translation: 'Aprovada',
      reference: 'DOC-' + run,
      occurredAt: new Date().toISOString(),
      approvalReference: '',
    });
    await staff.goto(front + '/trocas?visao=fabricas&envio=' + batch.id);
    await staff.getByText(/1 aguardando parecer.*Acompanhamento/).waitFor();
    const snapshot = await call('/returns/shipments/case/' + caseId);
    assert.equal(snapshot.lines[0].quantity, 3);
    assert.equal(snapshot.checked[0].quantity, 2);
    assert.equal(snapshot.lines[0].purchase.order, 'VENDA-' + run);
    assert.equal(
      (await call('/returns/shipments?search=' + code)).filter(
        (s) => s.caseId === null,
      ).length,
      1,
    );
    assert.deepEqual(errors, []);
    console.log(
      'OK: two mobile declarations, purchase, receipt, discrepancy, triage, VV shipment, partial report and independent pending box.',
    );
  } catch (error) {
    console.error((await staff.locator('body').innerText()).slice(-2500));
    throw error;
  } finally {
    const latest = await call('/returns/shipments/rules');
    await call(
      '/returns/shipments/rules',
      { ...oldRules, version: latest.version },
      'PUT',
    );
    await browser.close();
    db.release();
    await pool.end();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
