// Real browser + API + isolated PostgreSQL. Refuses production URLs.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto');
const front=process.env.RETURN_E2E_FRONT||'http://127.0.0.1:5189',backend=process.env.RETURN_E2E_API||'http://127.0.0.1:15441';
for(const url of [front,backend])assert(['localhost','127.0.0.1'].includes(new URL(url).hostname),'Local fixtures only');
const headers={Authorization:'Bearer local-dev-token','Content-Type':'application/json'},uuid=()=>crypto.randomUUID();
async function call(route,input,method=input?'POST':'GET'){const r=await fetch(backend+'/api/returns'+route,{headers,method,body:input?JSON.stringify(input):undefined}),d=await r.json();assert(r.ok,JSON.stringify(d));return d;}
(async()=>{
 const output=process.env.RETURN_SCREENSHOT_DIR||path.resolve('artifacts/returns-command-rows');await fs.mkdir(output,{recursive:true});
 const browser=await chromium.launch({channel:'chrome',headless:true}),page=await browser.newPage({viewport:{width:1500,height:1000}}),errors=[];
 page.setDefaultTimeout(20000);async function openStep(name){const button=page.getByRole('button',{name:'Abrir: '+name,exact:true});if(!await button.isVisible())await page.getByText('Consultar outras etapas',{exact:true}).click();await button.click();}page.on('pageerror',e=>errors.push(e.message));
 const open=async()=>{await openStep('Trabalhos e resolução');await page.getByRole('tab',{name:'Solução para o cliente',exact:true}).click();await page.getByRole('button',{name:'Definir atendimento',exact:true}).click();};
 const forms=()=>page.locator('.returns-command-editor form:visible');
 const fill=async(form,pool,reason)=>{await form.getByLabel('Quantidade com decisão disponível').selectOption(pool);await form.getByLabel('Como resolver para o cliente').selectOption('return_original');await form.getByLabel('Motivo / conferência').fill(reason);};
 try{
  let d=await call('',{requestId:uuid(),customerId:'20000000-0000-4000-8000-000000000001',receivedAt:new Date().toISOString(),declaredQuantity:3,receivedQuantity:3,volumes:1,location:'FICTÍCIO — TESTE DAS LINHAS',notes:'Teste local sem mercadoria real'});
  d=await call('/'+d.id,{version:d.version,assigneeId:'00000000-0000-0000-0000-000000000001',dueAt:'2026-12-10T12:00:00Z',nextAction:'Teste fictício',location:d.location,receivedQuantity:3,correctionReason:''},'PATCH');
  d=await call('/'+d.id+'/actions',{version:d.version,action:'start_triage'});
  for(let n=1;n<=3;n++)d=await call('/'+d.id+'/items',{version:d.version,model:'LINHA '+n+' — TESTE',sku:'CX156-1',quantity:1,frame:'S/A',color:'Preto',manufacturer:'XP',outcome:'no_defect',reason:'Sem falha no teste fictício',testNotes:'Imagem e touch conferidos no teste local'});
  d=await call('/'+d.id+'/actions',{version:d.version,action:'complete_triage'});const pools=d.execution.pools.map(p=>p.key);
  await page.goto(front+'/trocas?protocolo='+d.id);await open();await fill(forms().nth(0),pools[0],'Primeira linha de teste');
  await page.getByRole('button',{name:'Adicionar outro registro',exact:true}).click();await fill(forms().nth(1),pools[1],'Segunda linha preservada');
  await page.screenshot({path:path.join(output,'01-varias-linhas.png'),fullPage:false});
  let sent;
  await page.route('**/api/returns/*/execution/resolution',async route=>{sent=route.request().postDataJSON();assert.equal((await route.fetch()).status(),200);await route.abort('failed');},{times:1});
  await forms().nth(0).getByRole('button',{name:'Salvar linha',exact:true}).click();await page.getByRole('alert').filter({hasText:'Resposta não confirmada'}).waitFor();
  assert(await page.getByRole('button',{name:'Adicionar outro registro',exact:true}).isDisabled());await page.reload();await open();
  assert.equal(await forms().first().getByLabel('Motivo / conferência').inputValue(),'Segunda linha preservada');
  const replay=page.waitForResponse(r=>r.url().endsWith('/execution/resolution')&&r.request().method()==='POST');await page.getByRole('button',{name:'Verificar registro',exact:true}).click();const response=await replay;assert.equal(response.status(),200);assert.deepEqual(response.request().postDataJSON(),sent);
  await page.getByText('Linha salva no protocolo',{exact:true}).first().waitFor();
  await forms().first().getByRole('button',{name:'Salvar linha',exact:true}).click();await page.locator('[data-saved=true]').nth(1).waitFor();
  d=await call('/'+d.id);assert.equal(d.execution.resolutions.length,2);await page.getByRole('button',{name:'Adicionar outro registro',exact:true}).click();await fill(forms().first(),pools[2],'Terceira linha após concorrência');
  await call('/'+d.id+'/execution/notice',{requestId:uuid(),version:d.version,channel:'in_person',recipient:'Pessoa fictícia',summary:'Atualização concorrente no teste local',reference:'TESTE-'+uuid(),occurredAt:new Date().toISOString()});
  await forms().first().getByRole('button',{name:'Salvar linha',exact:true}).click();await page.getByRole('alert').filter({hasText:'Confira a linha'}).waitFor();
  assert.equal(await forms().first().getByLabel('Motivo / conferência').inputValue(),'Terceira linha após concorrência');
  await page.getByRole('button',{name:'Atualizar protocolo mantendo rascunhos',exact:true}).click();
  await forms().first().getByRole('button',{name:'Salvar linha',exact:true}).click();await page.locator('[data-saved=true]').nth(2).waitFor();
  d=await call('/'+d.id);assert.equal(d.execution.resolutions.length,3);assert.equal(new Set(d.execution.resolutions.map(r=>r.itemId)).size,3);
  await page.screenshot({path:path.join(output,'02-linhas-confirmadas.png'),fullPage:false});
  await page.setViewportSize({width:390,height:844});
  for(const view of ['fabricas','saldos','transicao']){await page.goto(front+'/trocas?visao='+view);await page.getByRole('table',{name:view==='fabricas'?'Envios por fábrica':view==='saldos'?'Carteira de créditos':'Pendências para conferir',exact:true}).waitFor();assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Overflow in '+view);}
  assert.deepEqual(errors,[]);const result={checkedAt:new Date().toISOString(),caseId:d.id,multipleCommandRows:true,lostReplyReplayedAfterReload:true,unchangedRequestIdAndPayload:true,unsavedSecondRowPreserved:true,concurrentChangeRejected:true,explicitRefreshPreservedDraft:true,noDuplicateFacts:true,factoryWalletMigrationMobileNoOverflow:true,errors};await fs.writeFile(path.join(output,'result.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result,null,2));
 }catch(error){await page.screenshot({path:path.join(output,'failure.png'),fullPage:true});throw error;}finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
