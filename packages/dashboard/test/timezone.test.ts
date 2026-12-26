import assert from "node:assert/strict";
import test from "node:test";
import {
  availableTimeZones,
  detectBrowserTimeZone,
  formatZonedDateTime,
  isValidTimeZone,
  localInstantInZone,
  resolveCreationTimeZone,
  resolveTimeZone,
  wallTimeInZone,
  zonedDateKey,
} from "../src/shared/lib/timezone";
import {
  addAgencyClient,
  createOrganizationWorkspace,
  createPersonalWorkspace,
  signUp,
  updateAgencyClient,
  updateWorkspace,
} from "../src/shared/simulation/actions";
import { createInitialSimState } from "../src/shared/simulation/fixtures";

const NOW = Date.parse("2026-12-07T10:45:00+02:00");

test("timezone resolution preserves saved zones and falls back safely to UTC", () => {
  assert.equal(resolveTimeZone("America/New_York"), "America/New_York");
  assert.equal(resolveTimeZone("  Europe/Berlin  "), "Europe/Berlin");
  assert.equal(resolveTimeZone("Not/AZone"), "UTC");
  assert.equal(resolveTimeZone(undefined), "UTC");
  assert.equal(resolveTimeZone("invalid", "Asia/Tokyo"), "Asia/Tokyo");
  assert.equal(resolveCreationTimeZone("America/Chicago"), "America/Chicago");
  assert.equal(isValidTimeZone("Africa/Johannesburg"), true);
  assert.equal(isValidTimeZone("SAST (UTC+2)"), false);
});

test("browser detection returns a valid IANA zone and falls back to UTC when Intl fails", () => {
  assert.equal(isValidTimeZone(detectBrowserTimeZone()), true);
  const original = Intl.DateTimeFormat;
  try {
    Object.defineProperty(Intl, "DateTimeFormat", {
      configurable: true,
      value: function FailingDateTimeFormat() {
        throw new Error("Intl unavailable");
      },
    });
    assert.equal(detectBrowserTimeZone(), "UTC");
  } finally {
    Object.defineProperty(Intl, "DateTimeFormat", {
      configurable: true,
      value: original,
    });
  }
});

test("timezone choices are comprehensive and include UTC and saved zones", () => {
  const zones = availableTimeZones("America/New_York");
  assert.ok(zones.length > 100);
  assert.ok(zones.includes("UTC"));
  assert.ok(zones.includes("Africa/Johannesburg"));
  assert.ok(zones.includes("Asia/Tokyo"));
  assert.ok(zones.includes("Europe/Berlin"));
  assert.ok(zones.includes("America/New_York"));
  assert.equal(new Set(zones).size, zones.length);
});

test("wall time conversion, date bucketing and formatting use the requested zone", () => {
  const instant = localInstantInZone("2027-02-01T12:15", "Africa/Johannesburg");
  assert.equal(wallTimeInZone(instant, "UTC"), "2027-02-01T10:15");
  assert.ok(Number.isNaN(localInstantInZone("2027-03-14T02:30", "America/New_York")));
  const lateUtc = Date.parse("2026-12-07T03:30:00Z");
  assert.equal(zonedDateKey(lateUtc, "America/Los_Angeles"), "2026-12-06");
  assert.equal(zonedDateKey(lateUtc, "Africa/Johannesburg"), "2026-12-07");
  assert.equal(
    formatZonedDateTime(lateUtc, "America/Los_Angeles", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }),
    "2026/12/06, 19:30",
  );
});

test("workspace and client creation auto-detect or preserve explicit zones without changing existing records", () => {
  const state = createInitialSimState(NOW);
  const signedUp = signUp(
    state,
    { product: "growth", name: "Zone Owner", email: "zone@example.com", password: "demo-password-123" },
    NOW,
  );
  const personal = createPersonalWorkspace(
    signedUp.state,
    signedUp.userId!,
    { name: "Personal" },
    NOW + 1,
  );
  assert.equal(isValidTimeZone(personal.workspace?.timezone), true);
  assert.equal(personal.workspace?.timezone, detectBrowserTimeZone());

  const explicit = createOrganizationWorkspace(
    signedUp.state,
    signedUp.userId!,
    { product: "growth", name: "Explicit Org", timezone: "Europe/London" },
    NOW + 2,
  );
  assert.equal(explicit.workspace?.timezone, "Europe/London");
  const untouched = updateWorkspace(
    explicit.state,
    signedUp.userId!,
    explicit.workspace!.id,
    { name: "Renamed Org" },
  );
  assert.equal(untouched.state.workspaces.find((item) => item.id === explicit.workspace!.id)?.timezone, "Europe/London");
  const changed = updateWorkspace(
    explicit.state,
    signedUp.userId!,
    explicit.workspace!.id,
    { timezone: "Asia/Tokyo" },
  );
  assert.equal(changed.state.workspaces.find((item) => item.id === explicit.workspace!.id)?.timezone, "Asia/Tokyo");

  const agency = createOrganizationWorkspace(
    signedUp.state,
    signedUp.userId!,
    { product: "agency", name: "Explicit Agency", timezone: "America/New_York" },
    NOW + 3,
  );
  const client = addAgencyClient(
    agency.state,
    signedUp.userId!,
    agency.workspace!.id,
    { name: "Client One" },
    NOW + 4,
  );
  assert.equal(client.client?.timezone, detectBrowserTimeZone());
  const updatedClient = updateAgencyClient(
    client.state,
    signedUp.userId!,
    agency.workspace!.id,
    client.client!.id,
    { timezone: "Europe/Berlin" },
  );
  assert.equal(
    updatedClient.state.clients.find((item) => item.id === client.client!.id)?.timezone,
    "Europe/Berlin",
  );
  assert.equal(
    updateAgencyClient(
      client.state,
      signedUp.userId!,
      agency.workspace!.id,
      client.client!.id,
      { timezone: "Not/AZone" },
    ).error,
    "invalid_timezone",
  );
});
