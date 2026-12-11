import { z } from 'zod';

const money = z.int().nonnegative().max(1_000_000_000_000);

export const monetaryApprovalSchema = z.strictObject({
  model: z.string().regex(/^[A-Za-z0-9._-]{1,96}$/u),
  priceDate: z.iso.date(),
  maxSpendMicros: money.min(1),
  inputMicrosPerMillionTokens: money.min(1),
  outputMicrosPerMillionTokens: money.min(1),
  preflightMicrosPerCall: money,
});

type MoneyApproval = z.infer<typeof monetaryApprovalSchema>;

/** Round each billable category up to whole USD microdollars, using integer arithmetic. */
export function generationCostMicros(
  budget: MoneyApproval,
  inputTokens: number,
  outputTokens: number,
): number {
  const denominator = 1_000_000n;
  const estimate = (tokens: number, rate: number): bigint =>
    (BigInt(tokens) * BigInt(rate) + denominator - 1n) / denominator;
  return Number(
    estimate(inputTokens, budget.inputMicrosPerMillionTokens) +
      estimate(outputTokens, budget.outputMicrosPerMillionTokens),
  );
}
