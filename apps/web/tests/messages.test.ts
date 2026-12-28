import { describe, expect, it } from "vitest";
import { matchSender } from "@/components/leads/lead-from-message";
import { addTo, morningIn } from "@/components/leads/read-message";

describe("who a message is from", () => {
  const companies = [{ id: "co-1", name: "Acme Robotics Pvt. Ltd." }, { id: "co-2", name: "Fern & Sons" }];
  const contacts = [
    { id: "c-1", company_id: "co-1", full_name: "Priya Rao", email: "priya@acme.example" },
    { id: "c-2", company_id: "co-2", full_name: "Priya Rao", email: null },
  ];
  const from = (fields: object) => matchSender({ name: "", role: "", email: "", phone: "", company: "", website: "", ...fields }, companies, contacts);

  it("goes by the email address before anything else", () => {
    expect(from({ name: "P. Rao", email: "Priya@Acme.example", company: "Something new" })).toMatchObject({ company: { id: "co-1" }, contact: { id: "c-1" } });
  });
  it("knows a company however it is written, and a person only within it", () => {
    expect(from({ name: "priya rao", company: "ACME ROBOTICS" })).toMatchObject({ company: { id: "co-1" }, contact: { id: "c-1" } });
    expect(from({ name: "Priya Rao", company: "Fern and Sons" }).company).toBeUndefined();
    expect(from({ name: "Priya Rao" })).toEqual({ company: undefined, contact: undefined });
  });
});

describe("what is kept of a message", () => {
  it("goes below what was noted, and never twice", () => {
    expect(addTo(null, "Slow sign-in")).toBe("Slow sign-in");
    expect(addTo("Old forms", "Slow sign-in")).toBe("Old forms\nSlow sign-in");
    expect(addTo("Has a slow sign-in", "Slow sign-in")).toBe("Has a slow sign-in");
  });
  it("makes no task that is late at once", () => {
    const evening = new Date(2026, 11, 28, 18, 30);
    expect(morningIn(3, evening)).toEqual(new Date(2026, 11, 31, 9));
    expect(morningIn(0, evening)).toEqual(new Date(2026, 11, 28, 19, 30));
  });
});
