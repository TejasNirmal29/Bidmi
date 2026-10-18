import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ReceiveOffersDto } from "./validation.mts";

describe("RIPL offer callback validation", () => {
  it("accepts an offer without a description or custom offer name", () => {
    const result = ReceiveOffersDto.safeParse({
      offers: [{ tier: "L1", price: 12500, attachmentIds: [] }],
    });

    assert.equal(result.success, true);
    if (!result.success) return;
    assert.equal(result.data.offers[0]?.description, undefined);
    assert.equal(result.data.offers[0]?.publicName, undefined);
  });

  it("continues to accept optional descriptions for existing callbacks", () => {
    const result = ReceiveOffersDto.safeParse({
      offers: [{ tier: "L2", publicName: "L2", price: 25000, description: "Implementation and support" }],
    });

    assert.equal(result.success, true);
  });
});
