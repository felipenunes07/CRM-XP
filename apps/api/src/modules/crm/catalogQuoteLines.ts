import { z } from 'zod';

export const storedItems = z.array(z.object({
  product: z.object({ modelo: z.string().nullish(), qualidade: z.string().nullish(), cor: z.string().nullish(), sku: z.string(), valor: z.number().finite().positive(), promocao: z.number().finite().nonnegative().nullish() }),
  quantity: z.number().int().positive(),
  couponCode: z.string().optional(), couponProof: z.string().optional(),
}));
export function describeQuoteLines(lines: z.infer<typeof storedItems>) {
  return lines.map(({ product, quantity }) => ({
    sku: product.sku, description: [product.modelo, product.cor, product.qualidade].filter(Boolean).join(' · ') || product.sku,
    quantity, unitCents: Math.round((product.promocao || product.valor) * 100), promotional: Boolean(product.promocao),
  }));
}
