/**
 * Release the resource after success or failure. When both operations fail, preserve both
 * errors in an AggregateError with the primary failure first.
 */
export async function releaseAfter<T>(
  use: () => T | Promise<T>,
  release: () => Promise<void>,
  releaseError: () => Error,
): Promise<T> {
  let outcome: { ok: true; value: T } | { ok: false; error: unknown };
  try {
    outcome = { ok: true, value: await use() };
  } catch (error) {
    outcome = { ok: false, error };
  }

  try {
    await release();
  } catch {
    const error = releaseError();
    if (!outcome.ok) {
      throw new AggregateError([outcome.error, error], 'Operation and resource cleanup failed');
    }
    throw error;
  }

  if (!outcome.ok) {
    throw outcome.error;
  }
  return outcome.value;
}
