export type SeparationStage = 'new' | 'picking' | 'done';
export interface SeparationCard {
  id: string;
  number: string;
  customer: string;
  receivedAt: string;
  requestedDate: string | null;
  stage: SeparationStage;
  revision: number;
  items: {name: string; quantity: number; unitPrice: string; subtotal: string}[];
  total: string;
}
export interface SeparationBoard {
  cards: SeparationCard[];
  counts: Record<SeparationStage, number>;
}
