import { createHash } from 'node:crypto';

/** Same key + different request = client bug; the hash lets us say so (422). */
export function hashRequest(
  method: string,
  path: string,
  body: unknown,
): string {
  return createHash('sha256')
    .update(`${method.toUpperCase()} ${path}\n${JSON.stringify(body ?? null)}`)
    .digest('hex');
}
