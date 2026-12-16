import { describe, it, expect } from "vitest";
import { computeProgress } from "../progress";
import { businessScope, type SessionUser } from "../scope";

describe("computeProgress", () => {
  it("ignores optional, N/A and counselor-review items", () => {
    const p = computeProgress([
      { status: "CONFIRMED", optional: false },
      { status: "MISSING", optional: false },
      { status: "MISSING", optional: true },
      { status: "NOT_APPLICABLE", optional: false },
      { status: "MISSING", optional: false, output: "review" },
      { status: "MISSING", optional: false, automatic: true },
    ]);
    expect(p).toEqual({ total: 2, confirmed: 1, drafted: 0, missing: 1, percent: 50 });
  });
  it("counts drafted as half", () => {
    expect(computeProgress([{ status: "DRAFTED", optional: false }, { status: "MISSING", optional: false }]).percent).toBe(25);
  });
  it("is 100% when nothing is required", () => {
    expect(computeProgress([]).percent).toBe(100);
  });
});

describe("businessScope", () => {
  const u = (role: SessionUser["role"]): SessionUser => ({ id: "u1", role, orgId: "org1" });
  it("always restricts to the user's organization", () => {
    for (const r of ["OWNER", "COUNSELOR", "ADMIN"] as const) expect(businessScope(u(r)).orgId).toBe("org1");
  });
  it("owners see only businesses they belong to", () => {
    expect(businessScope(u("OWNER"))).toEqual({ orgId: "org1", members: { some: { userId: "u1" } } });
  });
  it("counselors see only assigned businesses", () => {
    expect(businessScope(u("COUNSELOR"))).toEqual({ orgId: "org1", counselors: { some: { counselorId: "u1" } } });
  });
});
