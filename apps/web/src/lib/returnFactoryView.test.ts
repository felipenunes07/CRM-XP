import {describe,it,expect} from 'vitest';
import type {ReturnDetail} from '@olist-crm/shared';
import {returnFactoryView} from './returnFactoryView';
const detail=(extra:Record<string,unknown>={})=>({execution:{factoryLines:[],results:[],receipts:[],resolutions:[],...extra}} as unknown as ReturnDetail);
const line={id:'line',batchId:'batch',quantity:2,state:'sent',voidedAt:null};
describe('next factory action',()=>{
 it('does not offer a response or receipt before any physical shipment',()=>{
  expect(returnFactoryView(detail())).toMatchObject({awaitingResult:false,canReceive:false,historyCount:0});
  expect(returnFactoryView(detail({factoryLines:[{...line,state:'assembling'}]}))).toMatchObject({awaitingResult:false,canReceive:false,drafts:[{id:'line'}]});
 });
 it('allows original returns before the factory decision and tracks partial movements',()=>{
  const d=detail({factoryLines:[line]});expect(returnFactoryView(d)).toMatchObject({awaitingResult:true,canReceive:true});
  d.execution.receipts=[{lineId:'line',kind:'original_returned',quantity:1,voidedAt:null}] as any;
  expect(returnFactoryView(d).canReceive).toBe(true);
  d.execution.receipts.push({lineId:'line',kind:'factory_retained',quantity:1,voidedAt:null} as any);
  expect(returnFactoryView(d)).toMatchObject({awaitingResult:true,canReceive:false});
 });
 it('keeps replacements from stock possible without a factory shipment',()=>{
  const d=detail({resolutions:[{itemId:'item',resultId:null,kind:'replacement',quantity:1,voidedAt:null},{itemId:'item',resultId:null,kind:'replacement',quantity:1,voidedAt:null}],receipts:[{itemId:'item',kind:'stock_replacement',quantity:1,voidedAt:null}]});
  expect(returnFactoryView(d).canReceive).toBe(true);d.execution.receipts[0]!.quantity=2;expect(returnFactoryView(d).canReceive).toBe(false);
 });
 it('waits for the replacement actually approved by the factory and preserves corrected history',()=>{
  const d=detail({factoryLines:[line],results:[{id:'result',lineId:'line',itemId:'item',quantity:2,compensation:'replacement',voidedAt:null}],receipts:[{lineId:'line',kind:'factory_retained',quantity:2,voidedAt:null}]});
  expect(returnFactoryView(d)).toMatchObject({awaitingResult:false,canReceive:true});
  d.execution.receipts.push({itemId:'item',resultId:'result',kind:'supplier_replacement',quantity:2,voidedAt:null} as any);expect(returnFactoryView(d).canReceive).toBe(false);
  d.execution.results[0]!.voidedAt='2026-12-04';expect(returnFactoryView(d).historyCount).toBe(4);
 });
});
