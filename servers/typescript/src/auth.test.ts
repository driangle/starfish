import { describe, it, expect } from "vitest";
import { AllowAllAuthenticator, TokenAuthenticator } from "./auth.js";

describe("TokenAuthenticator", () => {
  it("requires credentials", () => {
    expect(new TokenAuthenticator("expected").required).toBe(true);
  });

  it("accepts a matching token and honors the declared Project", () => {
    const auth = new TokenAuthenticator("expected");
    const res = auth.authenticate({ auth: { type: "token", token: "expected" }, project: "p" });
    expect(res).toEqual({ ok: true, project: "p" });
  });

  it("falls back to the default Project when none is declared", () => {
    const auth = new TokenAuthenticator("expected");
    const res = auth.authenticate({ auth: { type: "token", token: "expected" }, project: "" });
    expect(res).toEqual({ ok: true, project: "default" });
  });

  it("rejects a non-matching token with auth.failed", () => {
    const auth = new TokenAuthenticator("expected");
    expect(auth.authenticate({ auth: { type: "token", token: "nope" }, project: "p" })).toEqual({
      ok: false,
      code: "auth.failed",
    });
  });

  it("rejects a token of a different length with auth.failed", () => {
    const auth = new TokenAuthenticator("expected");
    expect(auth.authenticate({ auth: { type: "token", token: "short" }, project: "p" })).toEqual({
      ok: false,
      code: "auth.failed",
    });
  });

  it("rejects missing credentials with auth.required", () => {
    const auth = new TokenAuthenticator("expected");
    expect(auth.authenticate({ project: "p" })).toEqual({ ok: false, code: "auth.required" });
  });

  it("rejects the none scheme with auth.required", () => {
    const auth = new TokenAuthenticator("expected");
    expect(auth.authenticate({ auth: { type: "none" }, project: "p" })).toEqual({
      ok: false,
      code: "auth.required",
    });
  });

  it("rejects an envelope without a token with auth.required", () => {
    const auth = new TokenAuthenticator("expected");
    expect(auth.authenticate({ auth: { type: "token" }, project: "p" })).toEqual({
      ok: false,
      code: "auth.required",
    });
  });
});

describe("AllowAllAuthenticator", () => {
  it("does not require credentials", () => {
    expect(new AllowAllAuthenticator().required).toBe(false);
  });

  it("admits any client and honors the declared Project", () => {
    const auth = new AllowAllAuthenticator();
    expect(auth.authenticate({ project: "p" })).toEqual({ ok: true, project: "p" });
    expect(auth.authenticate({ project: "" })).toEqual({ ok: true, project: "default" });
  });
});
