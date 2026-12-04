import {describe,it,expect} from 'vitest';
import type {ReturnCatalogProduct} from '@olist-crm/shared';
import {identificationPatch,itemFields} from './returnWorksheet';
describe('catalogue selection',()=>{
 it('fills identification without inventing tests, quantity, seals or financial decisions',()=>{
  const current=itemFields({model:'a20',quantity:17,manufacturer:'Conferida manualmente',seal:'S',outcome:'pending',testNotes:'Observação já digitada'});
  const product={model:'SM-A20 ORI',sku:'SKU-A20',frame:'C/ARO',color:'Preto',quality:'ORI',manufacturer:'',purchasedByCustomer:true,quantity:999,seal:'Y',outcome:'approved'} as unknown as ReturnCatalogProduct;
  expect({...current,...identificationPatch(product,current)}).toEqual({...current,model:'SM-A20 ORI',sku:'SKU-A20',frame:'C/ARO',color:'Preto'});
 });
 it('keeps physical identification when only the purchased SKU is known',()=>{
  const current=itemFields({model:'Modelo conferido',frame:'S/A',color:'Azul',manufacturer:'VV'});
  const product={model:'',sku:'OLD-SKU',frame:'',color:'',quality:'',manufacturer:'',purchasedByCustomer:true};
  expect(identificationPatch(product,current)).toEqual({sku:'OLD-SKU'});
 });
});
