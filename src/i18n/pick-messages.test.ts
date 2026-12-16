import { describe, it, expect } from "vitest";
import { pickMessages } from "./pick-messages";

const catalogue = {
  LoginPage: { title: "Sign in" },
  Settings: { roles: { admin: "Admin" }, other: { x: 1 } },
  Big: { a: 1 },
};

describe("pickMessages", () => {
  it("keeps only the requested namespaces, preserving nesting", () => {
    expect(pickMessages(catalogue, ["LoginPage", "Settings.roles"])).toEqual({
      LoginPage: { title: "Sign in" },
      Settings: { roles: { admin: "Admin" } },
    });
  });
  it("ignores missing paths", () => {
    expect(pickMessages(catalogue, ["Nope", "Settings.nope"])).toEqual({});
  });
});
