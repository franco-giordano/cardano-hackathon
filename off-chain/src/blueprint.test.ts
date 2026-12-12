import { describe, expect, it } from "vitest";

import { bundledBlueprint, findValidator, hasBundledBlueprint } from "./blueprint.js";

const blueprint = { validators: [
  { title: "wrong_campaign.mint", compiledCode: "aa" },
  { title: "relocated.campaign.mint", compiledCode: "bb" },
  { title: "campaign.spend", compiledCode: "cc" },
] };

describe("blueprint validator lookup", () => {
  it("matches a whole title or a dot-delimited suffix", () => {
    expect(findValidator(blueprint, "campaign.mint")).toBe("bb");
    expect(findValidator(blueprint, "campaign.spend")).toBe("cc");
  });

  it("reports the missing validator and the available titles", () => {
    expect(() => findValidator(blueprint, "campaign.withdraw")).toThrow(
      'Validator "campaign.withdraw" not found in blueprint. Available: wrong_campaign.mint, relocated.campaign.mint, campaign.spend',
    );
  });
});

it.runIf(hasBundledBlueprint()).each([
  ["campaign.mint", 2],
  ["campaign.spend", 2],
  ["campaign_logic.withdraw", 5],
] as const)("bundles %s with %i parameters", (purpose, parameterCount) => {
  expect(findValidator(bundledBlueprint!, purpose)).toMatch(/^(?:[0-9a-f]{2})+$/);
  const validator = bundledBlueprint!.validators.find(({ title }) => title.endsWith(`.${purpose}`));
  expect(validator?.parameters).toHaveLength(parameterCount);
});
