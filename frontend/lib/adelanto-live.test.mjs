import assert from "node:assert/strict";
import { test } from "node:test";

import { formatAda, formatCredits, parseUnits, scheduleLength, vestedBy } from "./adelanto-live.ts";

test("parses contributions with Argentine separators without rounding lovelace", () => {
  assert.equal(parseUnits(" 1.234,500001 "), 1_234_500_001n);
  assert.equal(formatAda("1234500001"), "1.234,500001 ADA");
  assert.equal(formatCredits(1_234_500_000n), "1.234,5");
});

test("rejects negative contributions, more than six decimals or amounts too large", () => {
  for (const invalid of ["", "-1", "1,0000001", "1.000.000.000", "2 ADA", "0.5", "1.5", "0.500", "1..000", "1,2.3"]) {
    assert.equal(parseUnits(invalid), 0n, invalid);
  }
  assert.equal(parseUnits("999.999.999,999999"), 999_999_999_999_999n);
});

test("states the length of devnet and network vesting schedules exactly", () => {
  assert.equal(scheduleLength({ start: 0, end: 45_000 }), null);
  assert.equal(scheduleLength({ start: 0, end: 86_400_000 }), "1 día");
  assert.equal(scheduleLength({ start: 0, end: 4_838_400_000 }), "8 semanas");
});

test("estimates the activation payout per receipt using the original vesting schedule", () => {
  const schedule = { start: 10_000, end: 20_000 };
  const receipts = ["5", "7"];
  assert.equal(vestedBy(receipts, schedule, schedule.start), 0n);
  assert.equal(vestedBy(receipts, schedule, 15_000), 5n);
  assert.equal(vestedBy(receipts, schedule, schedule.end), 12n);
});
