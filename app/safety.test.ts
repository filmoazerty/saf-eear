import { describe, expect, it } from "vitest";
import { createSOSMessage, isValidPhone, mapLink, normalizePhone, parseClickDelay, parseClickTarget, parseContacts } from "./safety";

describe("SAFEear local data validation", () => {
  it("keeps valid contacts and skips malformed saved rows", () => {
    expect(parseContacts(JSON.stringify([
      { id: "1", name: "Amélie", phone: "+33 6 12 34 56 78" },
      { id: 2, name: "Invalid", phone: "123" },
      null,
    ]))).toEqual([{ id: "1", name: "Amélie", phone: "+33 6 12 34 56 78" }]);
  });

  it("does not crash on malformed JSON or a non-array value", () => {
    expect(parseContacts("{bad json")).toEqual([]);
    expect(parseContacts(JSON.stringify({ contacts: [] }))).toEqual([]);
    expect(parseContacts(null)).toEqual([]);
  });

  it("bounds click count and timing to supported values", () => {
    expect(parseClickTarget("8")).toBe(8);
    expect(parseClickTarget("0")).toBe(3);
    expect(parseClickTarget("2.5")).toBe(3);
    expect(parseClickDelay("2500")).toBe(2500);
    expect(parseClickDelay("4200")).toBe(1600);
  });
});

describe("SAFEear SOS message preparation", () => {
  it("validates and normalizes phone numbers", () => {
    expect(isValidPhone("+33 (0)6 12 34 56 78")).toBe(true);
    expect(isValidPhone("abc")).toBe(false);
    expect(normalizePhone("+33 (0)6 12-34")).toBe("+33061234");
  });

  it("creates a maps link only from valid coordinates", () => {
    expect(mapLink({ latitude: 48.8566, longitude: 2.3522 })).toBe("https://maps.google.com/?q=48.8566,2.3522");
    expect(mapLink(null)).toBeNull();
    expect(mapLink({ latitude: 91, longitude: 0 })).toBeNull();
    expect(mapLink({ latitude: 0, longitude: Number.NaN })).toBeNull();
  });

  it("keeps the message usable when location is missing", () => {
    expect(createSOSMessage("J’ai besoin d’aide", null)).toBe("J’ai besoin d’aide (position indisponible)");
    expect(createSOSMessage("J’ai besoin d’aide", { latitude: 1, longitude: 2 })).toContain("https://maps.google.com/?q=1,2");
  });
});
