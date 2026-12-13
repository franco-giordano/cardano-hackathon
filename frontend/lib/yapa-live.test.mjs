import assert from "node:assert/strict";
import { test } from "node:test";

import {
  creditsByDay, describePace, formatAda, formatCredits, parseUnits, readyToSettle, scheduleLength,
  splitCampaigns, sumReceipts, vestedBy, yapaApi,
} from "./yapa-live.ts";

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

test("uses local calendar days and rounds vested credits separately for each receipt", () => {
  const october3 = new Date(2026, 9, 3).getTime();
  const october4 = new Date(2026, 9, 4).getTime();
  const october5 = new Date(2026, 9, 5).getTime();
  const october6 = new Date(2026, 9, 6).getTime();
  const schedule = { start: new Date(2026, 9, 4, 12).getTime(), end: new Date(2026, 9, 5, 12).getTime() };
  assert.deepEqual(creditsByDay([5n, "7"], schedule), [
    { from: october3, to: october4, credits: 0n },
    { from: october4, to: october5, credits: 5n },
    { from: october5, to: october6, credits: 12n },
  ]);
  assert.deepEqual(creditsByDay([5n], { ...schedule, end: new Date(2030, 9, 5).getTime() }), []);
});

test("describes same-day vesting and caps the daily pace at the total for a short overnight schedule", () => {
  const start = new Date(2026, 9, 4, 23).getTime();
  assert.equal(describePace(1_500_000n, { start, end: start + 60_000 }), "Todo se habilita el 4/10/2026.");
  assert.equal(describePace(1_500_000n, { start, end: start + 7_200_000 }),
    "Unos 1,5 créditos por día, del 4/10/2026 al 5/10/2026.");
});

test("sums wallet receipts without losing precision and handles an empty wallet", () => {
  const receipts = [
    { available: "9007199254740993", pending: "10" },
    { available: "12", pending: "7" },
  ];
  assert.equal(sumReceipts(receipts, "available"), 9_007_199_254_741_005n);
  assert.equal(sumReceipts(receipts, "pending"), 17n);
  assert.equal(sumReceipts([], "available"), 0n);
});

test("keeps campaigns open until settlement and sorts closed campaigns by their effective close", () => {
  const due = { id: "due", status: "fundraising", deadline: 20, now: 20, settledAt: null };
  const future = { ...due, id: "future", deadline: 21 };
  const cancelled = { ...due, id: "cancelled", status: "cancelled", deadline: 40 };
  const settled = { ...due, id: "settled", status: "settled", settledAt: 50 };
  assert.equal(readyToSettle(due), true);
  assert.equal(readyToSettle(future), false);
  assert.equal(readyToSettle(settled), false);
  assert.deepEqual(splitCampaigns([cancelled, due, settled, future]), {
    open: [due, future], closed: [settled, cancelled],
  });
});

test("sends JSON only for mutations and passes through the cancellation signal", async t => {
  const fetch = t.mock.method(globalThis, "fetch", async () => Response.json({ status: "ok" }));
  const signal = new AbortController().signal;
  assert.deepEqual(await yapaApi("?view=catalog", undefined, signal), { status: "ok" });
  assert.deepEqual(await yapaApi("?action=claim", { campaign: "cafe" }, signal), { status: "ok" });
  assert.deepEqual(fetch.mock.calls.map(call => call.arguments), [
    ["/api/yapa?view=catalog", { cache: "no-store", signal }],
    ["/api/yapa?action=claim", {
      cache: "no-store", signal, method: "POST", headers: { "Content-Type": "application/json" },
      body: '{"campaign":"cafe"}',
    }],
  ]);
});

test("shows the API error or falls back to a Spanish message if there is no error field", async t => {
  const fetch = t.mock.method(globalThis, "fetch", async () => Response.json({}, { status: 503 }));
  fetch.mock.mockImplementationOnce(async () => Response.json({ error: "El plazo venció." }, { status: 409 }));
  await assert.rejects(yapaApi(), { message: "El plazo venció." });
  await assert.rejects(yapaApi(), { message: "No se pudo consultar la red." });
});
