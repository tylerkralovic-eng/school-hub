/** List prices, US$ per million tokens [input, output]. Cache writes 1.25× input, reads 0.1×. */
export const AI_PRICES: Record<string, [number, number]> = {
  "claude-opus-5-5": [4, 20],
  "claude-opus-5": [4, 20],
  "claude-sonnet-5-5": [2, 10],
  "claude-haiku-5-5": [0.1, 0.5],
};

export interface UsageRow { model: string; input_tokens: number; output_tokens: number; cache_write_tokens: number; cache_read_tokens: number }

/** Dollar cost of one call (unknown models priced as Opus, so cost is never under-stated). */
export function usageCost(u: UsageRow): number {
  const [i, o] = AI_PRICES[u.model] ?? AI_PRICES["claude-opus-5-5"];
  return (u.input_tokens * i + u.cache_write_tokens * i * 1.25 + u.cache_read_tokens * i * 0.1 + u.output_tokens * o) / 1e6;
}
