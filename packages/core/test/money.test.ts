import assert from "node:assert/strict";
import { test } from "node:test";

import { formatNaira } from "../src/money.js";

test("formats kobo as naira", () => {
  assert.equal(formatNaira(500_000), "₦5,000.00");
  assert.equal(formatNaira(1_000_000), "₦10,000.00");
  assert.equal(formatNaira(0), "₦0.00");
  assert.equal(formatNaira(-500_000), "-₦5,000.00");
  assert.equal(formatNaira(50), "₦0.50");
});
