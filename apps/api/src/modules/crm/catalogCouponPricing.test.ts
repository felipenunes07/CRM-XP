import { describe, expect, it } from 'vitest';
import { priceCoupon } from './catalogCouponPricing.js';
import type { CatalogCampaignTable } from '@olist-crm/shared';

const header = '"SKU","MODELO","COR","QUALIDADE","","","Ativo","","0","4","3%","5%"';
const sheet = [header,
  '"REG","Tela","Preto","A","50,00","","S","","45,00","49,00","43,65","42,75"',
  '"PROMO","Cabo","Branco","A","50,00","","Últimas unidades","40,00","45,00","49,00","43,65","42,75"',
  '"FORA","Sem estoque","Preto","A","50,00","","N","","45,00","49,00","43,65","42,75"',
].join('\n');
const cart = [{ sku: 'REG', quantity: 2 }, { sku: 'PROMO', quantity: 3 }];
const calc = (column: CatalogCampaignTable, tier = '5') => priceCoupon(sheet, cart, tier, column);

describe('cupom sobre linhas elegíveis da planilha', () => {
  it('concede +4 a partir da +5 e mantém o preço promocional nas outras três peças', () => {
    expect(calc('4')).toMatchObject({ subtotalCents: 22000, discountCents: 200, totalCents: 21800 });
    expect(() => calc('4','4')).toThrow(/não gera desconto/);
  });
  it('usa a coluna percentual publicada para o benefício de tabela', () => {
    expect(calc('3%')).toMatchObject({ subtotalCents: 22000, discountCents: 1270, totalCents: 20730 });
    expect(() => calc('3%','5%')).toThrow(/não gera desconto/);
    const override = sheet.replace('43,65','43,62');
    expect(priceCoupon(override, cart, '5', '3%').discountCents).toBe(1276);
  });
  it('reconhece o cabeçalho Promoção das baterias e recusa um carrinho só com promoções', () => {
    const batteries = sheet.replace('"Ativo","","0"', '"Ativo","Promoção","0"');
    expect(() => priceCoupon(batteries, [cart[1]!], '5', '4')).toThrow(/não gera desconto/);
  });
  it('rejeita SKU retirado do estoque', () => {
    expect(() => priceCoupon(sheet,[{sku:'FORA',quantity:1}],'5','4')).toThrow(/saiu do catálogo/);
  });
  it('coluna de cupom vazia preserva a condição habitual da peça', () => {
    expect(() => priceCoupon(sheet.replace('49,00',''), cart, '5', '4')).toThrow(/não gera desconto/);
  });
});
