import assert from "node:assert/strict";
import test from "node:test";
import { profiles, workspaces, type Session } from "../src/shared/simulation/identity";
import { simulationClock, subscriptionFor } from "../src/shared/simulation/subscription";

const owner: Session = { status: "signed-in", user: profiles.owner };
const labs = workspaces.find(w => w.id === "labs")!;
const agency = workspaces.find(w => w.product === "agency")!;
const free = workspaces.find(w => w.id === "e2e")!;

test("billing fixtures have separate payers with no invoices for free plans", () => {
  const now = simulationClock().now();
  assert.equal(subscriptionFor(owner, labs, now)?.plan.id, "growth");
  assert.equal(subscriptionFor(owner, agency, now)?.plan.id, "studio");
  assert.equal(subscriptionFor(owner, free, now)?.renewsAt, null);
  assert.deepEqual(subscriptionFor(owner, free, now)?.invoices, []);
  assert.equal(subscriptionFor({ status: "signed-out" }, labs, now), undefined);
  assert.equal(subscriptionFor({ status: "signed-in", user: profiles.reviewer }, agency, now), undefined);
  const member = subscriptionFor({ status: "signed-in", user: profiles.member }, labs, now);
  assert.equal(member?.permissions.manageBilling, false);
  assert.deepEqual(member?.invoices, []);
});

test("renewals use an isolated clock and resetting repeats the fixture", () => {
  const clock = simulationClock();
  const other = simulationClock();
  const read = () => subscriptionFor(owner, labs, clock.now())!;
  const initial = read();
  assert.equal(initial.renewsAt, Date.parse("2027-01-07T10:45:00+02:00"));
  clock.advance(31 * 86400000);
  assert.equal(read().invoices[0].date, initial.renewsAt);
  assert.equal(read().renewsAt, Date.parse("2027-02-07T10:45:00+02:00"));
  assert.throws(() => clock.advance(-1));
  clock.reset();
  assert.equal(other.now(), clock.now());
  assert.deepEqual(read(), initial);
});
