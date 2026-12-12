import assert from "node:assert/strict";
import { test } from "node:test";

import { levelForExtra, levelOf, missingChecks, reaches } from "./reputation.ts";

test("trust requires the full identity and the full track record", () => {
  const identity = ["taxId", "owner", "contact", "premises", "socials"];
  const trackRecord = ["reviews", "tenure", "fulfilled"];
  assert.equal(levelOf([...identity.slice(1), ...trackRecord]), "new");
  assert.equal(levelOf([...identity, ...trackRecord.slice(1)]), "verified");
  assert.equal(levelOf([...identity, ...trackRecord]), "trusted");
  assert.deepEqual(missingChecks("trusted", identity).map(({ key }) => key), trackRecord);
  assert.equal(reaches("trusted", "verified"), true);
  assert.equal(reaches("verified", "trusted"), false);
});

test("each minimum bonus unlocks its level", () => {
  assert.equal(levelForExtra(999n), undefined);
  assert.equal(levelForExtra(1_000n), "trusted");
  assert.equal(levelForExtra(1_499n), "trusted");
  assert.equal(levelForExtra(1_500n), "verified");
  assert.equal(levelForExtra(2_499n), "verified");
  assert.equal(levelForExtra(2_500n), "new");
});
