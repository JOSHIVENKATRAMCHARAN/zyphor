import assert from "node:assert/strict";
import test from "node:test";
import { secureRandomString } from "../secure-random";

test("secure random strings use the requested length and alphabet", () => {
  const key = secureRandomString(16, "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!@#$%^&*()_+");

  assert.equal(key.length, 16);
  assert.match(key, /^[A-Za-z0-9!@#$%^&*()_+]{16}$/);
});

test("secure random strings reject out-of-range bytes instead of reducing them with modulo", () => {
  const key = secureRandomString(1, "abcdefghij", (values) => {
    values.fill(255);
    values[0] = 255;
    values[1] = 10;
  });

  assert.equal(key, "a");
});

test("secure random strings reject invalid alphabets and lengths", () => {
  assert.throws(() => secureRandomString(-1, "abc"), RangeError);
  assert.throws(() => secureRandomString(1, ""), RangeError);
  assert.throws(() => secureRandomString(1, "aba"), /unique/);
});
