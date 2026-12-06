type RandomByteFiller = (values: Uint8Array) => void;

function fillWithCrypto(values: Uint8Array): void {
  if (!globalThis.crypto?.getRandomValues) {
    throw new Error("A cryptographically secure random number generator is unavailable.");
  }
  globalThis.crypto.getRandomValues(values);
}

/** Generate characters without the modulo bias introduced by value % alphabet.length. */
export function secureRandomString(
  length: number,
  alphabet: string,
  fillRandomBytes: RandomByteFiller = fillWithCrypto,
): string {
  if (!Number.isSafeInteger(length) || length < 0) {
    throw new RangeError("Length must be a non-negative safe integer.");
  }
  if (alphabet.length === 0 || alphabet.length > 256) {
    throw new RangeError("Alphabet must contain between 1 and 256 characters.");
  }
  if (new Set(alphabet).size !== alphabet.length) {
    throw new Error("Alphabet characters must be unique.");
  }

  const acceptanceLimit = Math.floor(256 / alphabet.length) * alphabet.length;
  let result = "";

  while (result.length < length) {
    const randomValues = new Uint8Array(Math.max(16, (length - result.length) * 2));
    fillRandomBytes(randomValues);
    for (const value of randomValues) {
      if (value < acceptanceLimit) result += alphabet[value % alphabet.length];
      if (result.length === length) break;
    }
  }

  return result;
}
