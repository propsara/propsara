import test from "node:test";
import assert from "node:assert/strict";
import { FACINGS, normalizeFacing } from "./filters.js";

test("normalizeFacing writes sides as North, South, East, West", () => {
  assert.equal(normalizeFacing("EAST"), "East");
  assert.equal(normalizeFacing("EAST-SOUTH"), "South-East");
  assert.equal(normalizeFacing("WEST-SOUTH"), "South-West");
  assert.equal(normalizeFacing("NORTH-EAST"), "North-East");
  assert.equal(normalizeFacing("EAST-WEST"), "East-West");
  assert.equal(normalizeFacing("NORTH-SOUTH"), "North-South");
  assert.equal(normalizeFacing("EAST-NORTH-SOUTH"), "North-South-East");
  assert.equal(normalizeFacing("E-W-S"), "South-East-West");
  assert.equal(normalizeFacing("East, North"), "North-East");
});

test("normalizeFacing refuses what it cannot read", () => {
  assert.equal(normalizeFacing(""), null);
  assert.equal(normalizeFacing("UP"), null);
  assert.equal(normalizeFacing("EAST-SOMEWHERE"), null);
});

test("every facing is already in its normal form", () => {
  for (const f of FACINGS) assert.equal(normalizeFacing(f), f);
  assert.equal(new Set(FACINGS).size, FACINGS.length);
});
