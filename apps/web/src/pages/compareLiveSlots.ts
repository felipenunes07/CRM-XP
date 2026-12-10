import type { LiveSlot } from '@olist-crm/shared';

export function compareLiveSlots(slots: LiveSlot[]) {
  const [first, second] = slots.filter(slot => slot.lives >= 2)
    .sort((a, b) => b.buyers / b.lives - a.buyers / a.lives);
  if (!first || !second) return { message: 'Aguardando duas lives em cada um de pelo menos dois horários para comparar.' };
  if (!first.buyers) return { message: 'Ainda não há compradores confirmados nos horários com histórico suficiente.' };
  if (first.buyers * second.lives === second.buyers * first.lives)
    return { message: 'Os melhores horários estão empatados na média de compradores.' };
  return { best: first };
}
