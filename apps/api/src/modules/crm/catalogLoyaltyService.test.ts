import { describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({ query: vi.fn() }));
vi.mock('../../db/client.js', () => ({ pool: db }));
import { catalogLoyaltyRules, qualifyingCatalogTier, setCatalogLoyaltySettings } from './catalogLoyaltyService.js';

const rules = catalogLoyaltyRules.parse({ enabled: true, periodDays: null, thresholds: [
  { tier: 4, minimumCents: 100_000 }, { tier: 2, minimumCents: 250_000 },
] });

describe('regras de fidelidade', () => {
  it('usa centavos exatos e aplica a melhor faixa atingida', () => {
    expect([99_999, 100_000, 249_999, 250_000].map(cents => qualifyingCatalogTier(rules, cents))).toEqual([5, 4, 4, 2]);
    expect(qualifyingCatalogTier({ ...rules, enabled: false }, 500_000)).toBe(5);
  });
  it('rejeita configuração ativa vazia, valores inválidos e faixas ambíguas', () => {
    for (const thresholds of [
      [], [{ tier: 4, minimumCents: 12.5 }], [{ tier: 4, minimumCents: 0 }],
      [{ tier: 4, minimumCents: 100 }, { tier: 4, minimumCents: 200 }],
      [{ tier: 4, minimumCents: 200 }, { tier: 3, minimumCents: 100 }],
    ]) expect(catalogLoyaltyRules.safeParse({ ...rules, thresholds }).success).toBe(false);
  });
  it('exige a revisão que o operador editou e informa conflito de versão', async () => {
    db.query.mockResolvedValueOnce({ rows: [{ revision: 4 }] }).mockResolvedValueOnce({ rows: [] });
    await expect(setCatalogLoyaltySettings(rules, 3, 'staff')).resolves.toMatchObject({ revision: 4 });
    await expect(setCatalogLoyaltySettings(rules, 3, 'staff')).rejects.toMatchObject({ statusCode: 409 });
    expect(db.query).toHaveBeenCalledWith(expect.stringContaining('AND revision = $2'), [JSON.stringify(rules), 3, 'staff']);
  });
});
