import assert from "node:assert/strict";
import test from "node:test";
import { canTransitionEnterpriseInquiry } from "./state.mts";

test("Enterprise inquiry review follows forward-only bounded transitions", () => {
  assert.equal(canTransitionEnterpriseInquiry("NEW", "CONTACTED"), true);
  assert.equal(canTransitionEnterpriseInquiry("NEW", "QUALIFIED"), true);
  assert.equal(canTransitionEnterpriseInquiry("CONTACTED", "CLOSED"), true);
  assert.equal(canTransitionEnterpriseInquiry("QUALIFIED", "CLOSED"), true);
  assert.equal(canTransitionEnterpriseInquiry("CLOSED", "CONTACTED"), false);
  assert.equal(canTransitionEnterpriseInquiry("QUALIFIED", "NEW"), false);
  assert.equal(canTransitionEnterpriseInquiry("CONTACTED", "NEW"), false);
});
