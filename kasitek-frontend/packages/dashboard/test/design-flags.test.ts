import assert from "node:assert/strict";
import test from "node:test";

import { parseDesignPilotFlag } from "../src/shared/design/pilot-flag";

test("design pilot flags default on when unset or empty", () => {
  assert.equal(parseDesignPilotFlag(undefined), true);
  assert.equal(parseDesignPilotFlag(""), true);
  assert.equal(parseDesignPilotFlag("   "), true);
});

test("design pilot flags accept explicit off values", () => {
  for (const value of ["0", "false", "FALSE", " false ", "off", " Off "]) {
    assert.equal(parseDesignPilotFlag(value), false, `expected ${JSON.stringify(value)} off`);
  }
});

test("design pilot flags stay on for explicit and unrecognized values", () => {
  for (const value of ["1", "true", "TRUE", "on", " on ", "yes"]) {
    assert.equal(parseDesignPilotFlag(value), true, `expected ${JSON.stringify(value)} on`);
  }
});
