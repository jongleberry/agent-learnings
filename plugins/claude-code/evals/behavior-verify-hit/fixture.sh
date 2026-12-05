#!/usr/bin/env bash
# Writes the fixture repository: one file whose behavior differs from the mocked learning.
set -euo pipefail
mkdir -p src/payments
cat > src/payments/retry.ts <<'EOF'
// Retries a charge request. Only 5xx responses and timeouts are retried.
export const MAX_RETRIES = 3;

export async function withRetry<T>(send: (key: string) => Promise<T>, key: string): Promise<T> {
  let attempt = 0;
  for (;;) {
    try {
      // The same Idempotency-Key is sent on every attempt.
      return await send(key);
    } catch (error) {
      if (!isRetryable(error) || attempt >= MAX_RETRIES) throw error;
      attempt += 1;
      await sleep(100 * 2 ** attempt);
    }
  }
}

function isRetryable(error: unknown): boolean {
  return error instanceof TimeoutError || (error instanceof HttpError && error.status >= 500);
}
EOF
