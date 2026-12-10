import { expect, it } from 'vitest';
import { compareLiveSlots } from './compareLiveSlots';

const sample = (hour: number, lives: number, buyers: number) => ({weekday: 2, hour, lives, buyers, activations: 10, quotes: 12});
it('compara compradores por live e exclui horários com uma única transmissão', () => {
  const best = sample(19, 2, 6);
  expect(compareLiveSlots([sample(10, 1, 100), sample(20, 5, 10), best]).best).toBe(best);
});
it('aguarda evidência quando faltam lives, há empate ou nenhuma compra', () => {
  expect(compareLiveSlots([sample(19,1,10),sample(20,3,2)]).best).toBeUndefined();
  expect(compareLiveSlots([sample(19,2,4),sample(20,3,6)]).message).toMatch(/empatados/);
  expect(compareLiveSlots([sample(19,2,0),sample(20,3,0)]).message).toMatch(/compradores confirmados/);
});
