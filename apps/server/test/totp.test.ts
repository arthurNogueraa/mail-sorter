import { describe, expect, test } from "bun:test";
import { base32Encode, totpAt, verifyTotp } from "../src/auth/totp";

// Vecteurs de la RFC 6238, annexe B (SHA-1, secret ASCII « 12345678901234567890 »), réduits à 6 chiffres.
const SECRET = base32Encode(Buffer.from("12345678901234567890"));

describe("TOTP (RFC 6238)", () => {
  test.each([
    [59, "287082"],
    [1111111109, "081804"],
    [1111111111, "050471"],
    [1234567890, "005924"],
    [2000000000, "279037"],
  ])("à t=%p s, le code vaut %p", (t, code) => {
    expect(totpAt(SECRET, t * 1000)).toBe(code);
  });

  test("accepte le code du pas précédent ou suivant, refuse au-delà", () => {
    const now = 1111111111 * 1000;
    expect(verifyTotp(SECRET, totpAt(SECRET, now - 30_000), now)).toBe(true);
    expect(verifyTotp(SECRET, totpAt(SECRET, now + 30_000), now)).toBe(true);
    expect(verifyTotp(SECRET, totpAt(SECRET, now - 90_000), now)).toBe(false);
    expect(verifyTotp(SECRET, "000000", now)).toBe(false);
  });
});
