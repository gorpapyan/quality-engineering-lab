/** Derives an expected USD display value from independently arranged integer-cent test data. */
export function expectedUsd(cents: number): string {
  if (!Number.isSafeInteger(cents) || cents < 0) {
    throw new Error('Expected a nonnegative integer-cent scenario amount');
  }
  const dollars = String(Math.floor(cents / 100)).replace(/\B(?=(\d{3})+(?!\d))/gu, ',');
  const remainder = String(cents % 100).padStart(2, '0');
  return '$' + dollars + '.' + remainder;
}
