import assert from "node:assert/strict";
import test from "node:test";
import { validatePasswordStrength } from "../password-policy";

test("custom passwords must meet the displayed length and character requirements", () => {
  assert.equal(validatePasswordStrength("StrongPass123!"), null);
  assert.match(validatePasswordStrength("Short1!") ?? "", /12 characters/);
  assert.match(validatePasswordStrength("longpassword123!") ?? "", /uppercase/);
  assert.match(validatePasswordStrength("LONGPASSWORD123!") ?? "", /lowercase/);
  assert.match(validatePasswordStrength("LongPassword!!!") ?? "", /number/);
  assert.match(validatePasswordStrength("LongPassword123") ?? "", /symbol/);
});
