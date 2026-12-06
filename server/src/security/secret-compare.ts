/**
 * Compare two strings without leaking, through response time, how many leading
 * characters matched. Both sides are hashed to a fixed length first so the
 * length of the secret is not leaked either.
 *
 * Strings are encoded as UTF-16 code units rather than UTF-8: TextEncoder
 * collapses lone surrogates into U+FFFD, which would make distinct strings
 * (e.g. "\uD800" and "\uFFFD") compare equal. Code units are a bijection of
 * JavaScript strings, so distinct strings always produce distinct bytes.
 */
export async function secretEquals(a: string, b: string): Promise<boolean> {
  const encodeCodeUnits = (value: string): Uint16Array => {
    const units = new Uint16Array(value.length);
    for (let i = 0; i < value.length; i += 1) units[i] = value.charCodeAt(i);
    return units;
  };

  const [da, db] = await Promise.all([
    crypto.subtle.digest("SHA-256", encodeCodeUnits(a)),
    crypto.subtle.digest("SHA-256", encodeCodeUnits(b)),
  ]);
  const va = new Uint8Array(da);
  const vb = new Uint8Array(db);
  let diff = 0;
  for (let i = 0; i < va.length; i += 1) diff |= va[i] ^ vb[i];
  return diff === 0;
}
