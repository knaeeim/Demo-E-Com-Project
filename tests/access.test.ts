import { describe, expect, it } from "vitest";
import { requireLocation, requireOwner, scopeLocation } from "@/lib/access";

const owner = { role: "OWNER" as const, locationId: null };
const manager = { role: "MANAGER" as const, locationId: "dhanmondi" };

describe("location scoping", () => {
  it("owner sees all by default, or the location asked for", () => {
    expect(scopeLocation(owner)).toBeUndefined();
    expect(scopeLocation(owner, "gulshan")).toBe("gulshan");
  });

  it("manager is pinned to their own location", () => {
    expect(scopeLocation(manager)).toBe("dhanmondi");
    expect(scopeLocation(manager, "dhanmondi")).toBe("dhanmondi");
  });

  it("manager asking for another location gets 403", () => {
    expect(() => scopeLocation(manager, "gulshan")).toThrow(expect.objectContaining({ status: 403 }));
  });

  it("actions need a location: owner must name one", () => {
    expect(() => requireLocation(owner)).toThrow(expect.objectContaining({ status: 400 }));
    expect(requireLocation(owner, "uttara")).toBe("uttara");
    expect(requireLocation(manager)).toBe("dhanmondi");
  });

  it("owner-only actions reject managers", () => {
    expect(() => requireOwner(manager)).toThrow(expect.objectContaining({ status: 403 }));
    expect(() => requireOwner(owner)).not.toThrow();
  });
});
