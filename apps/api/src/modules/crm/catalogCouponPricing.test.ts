import { describe, expect, it } from 'vitest';
import { priceCoupon, type CouponBenefit } from './catalogCouponPricing.js';

const header = '"SKU","MODELO","COR","QUALIDADE","","","Ativo","","0","4","3%","5%"';
const sheet = [header,
  '"REG","Tela","Preto","A","50,00","","S","","45,00","49,00","43,65","42,75"',
  '"PROMO","Cabo","Branco","A","50,00","","Últimas unidades","40,00","45,00","49,00","43,65","42,75"',
  '"FORA","Sem estoque","Preto","A","50,00","","N","","45,00","49,00","43,65","42,75"',
].join('\n');
const cart = [{ sku: 'REG', quantity: 2 }, { sku: 'PROMO', quantity: 3 }];
const calc = (type: CouponBenefit['benefit_type'], value: string, tier = '5') =>
  priceCoupon(sheet, cart, tier, { benefit_type: type, benefit_value: value });

describe('cupom sobre linhas elegíveis da planilha', () => {
  it('mantém R$ 120 em promoção, inclusive para um bônus maior que o subtotal elegível', () => {
    expect(calc('fixed','200')).toMatchObject({ subtotalCents: 22000, discountCents: 10000, totalCents: 12000 });
  });
  it('calcula o percentual só nas peças sem promoção, depois da tabela do cliente', () => {
    expect(calc('percent','10','4')).toMatchObject({ subtotalCents: 21800, discountCents: 980, totalCents: 20820 });
  });
  it('usa a coluna percentual publicada para o benefício de tabela', () => {
    expect(calc('table','3%')).toMatchObject({ subtotalCents: 22000, discountCents: 1270, totalCents: 20730 });
    expect(() => calc('table','3%','5%')).toThrow(/não gera desconto/);
  });
  it('reconhece o cabeçalho Promoção das baterias e recusa um carrinho só com promoções', () => {
    const batteries = sheet.replace('"Ativo","","0"', '"Ativo","Promoção","0"');
    expect(() => priceCoupon(batteries, [cart[1]!], '5', { benefit_type:'fixed',benefit_value:'50' })).toThrow(/não gera desconto/);
  });
  it('rejeita SKU retirado do estoque', () => {
    expect(() => priceCoupon(sheet,[{sku:'FORA',quantity:1}],'5',{benefit_type:'fixed',benefit_value:'10'})).toThrow(/saiu do catálogo/);
  });
});
