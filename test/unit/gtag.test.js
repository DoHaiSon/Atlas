import { describe, expect, it } from "vitest";
import { GTAG_ID, LIVE_HOST, TAG_CONFIG, startTag } from "../../src/gtag.js";

/**
 * A fake window and document that record what the tag does.
 *
 * Parameters
 * ----------
 * hostname
 *     Host name the fake page is served from.
 * readyState
 *     Document ready state.
 * idle
 *     Whether the fake window has requestIdleCallback.
 *
 * Returns
 * -------
 * Object with win, doc, the added scripts, listeners, and the recorded timers.
 */
function fakePage(hostname, readyState = "complete", idle = true) {
  const added = [];
  const listeners = {};
  const timers = { idle: [], timeout: [] };
  const doc = {
    readyState,
    head: { appendChild: (node) => added.push(node) },
    createElement: (tag) => ({ tag, remove() { this.removed = true; } }),
  };
  const win = {
    location: { hostname },
    setTimeout: (job, ms) => timers.timeout.push({ job, ms }),
    addEventListener: (type, job, options) => {
      listeners[type] = { job, options };
    },
  };
  if (idle) win.requestIdleCallback = (job, options) => timers.idle.push({ job, options });
  return { win, doc, added, listeners, timers };
}

describe("google tag", () => {
  it("uses the measurement ID shared with the author's other sites, the live host, and frozen privacy config", () => {
    expect(GTAG_ID).toBe("G-F4TYWWTYBS");
    expect(LIVE_HOST).toBe("dohaison.github.io");
    expect(Object.isFrozen(TAG_CONFIG)).toBe(true);
    expect(TAG_CONFIG).toEqual({
      allow_google_signals: false,
      allow_ad_personalization_signals: false,
    });
  });

  it("is off when the measurement ID is empty or malformed", () => {
    for (const id of ["", "UA-1234-1", "G-abc", "G-", "g-ABC123"]) {
      const page = fakePage(LIVE_HOST);
      expect(startTag(page.win, page.doc, id)).toBe(false);
      expect(page.win.gtag).toBeUndefined();
      expect(page.timers.idle).toHaveLength(0);
    }
  });

  it("sends nothing outside the live site", () => {
    for (const host of ["localhost", "127.0.0.1", "dohaison.github.io.evil.test", "example.github.io"]) {
      const page = fakePage(host);
      expect(startTag(page.win, page.doc, "G-TEST123")).toBe(false);
      expect(page.win.dataLayer).toBeUndefined();
    }
  });

  it("waits for the load event, then for an idle moment", () => {
    const page = fakePage(LIVE_HOST, "loading");
    expect(startTag(page.win, page.doc, "G-TEST123")).toBe(true);
    expect(page.timers.idle).toHaveLength(0);
    expect(page.listeners.load.options).toEqual({ once: true });
    page.listeners.load.job();
    expect(page.added).toHaveLength(0);
    expect(page.timers.idle).toHaveLength(1);
    expect(page.timers.idle[0].options).toEqual({ timeout: 4000 });
    page.timers.idle[0].job();
    expect(page.added).toHaveLength(1);
    expect(page.added[0].async).toBe(true);
    expect(page.added[0].src).toBe("https://www.googletagmanager.com/gtag/js?id=G-TEST123");
  });

  it("falls back to a 1.5 second timer without requestIdleCallback", () => {
    const page = fakePage(LIVE_HOST, "complete", false);
    expect(startTag(page.win, page.doc, "G-TEST123")).toBe(true);
    expect(page.timers.timeout).toHaveLength(1);
    expect(page.timers.timeout[0].ms).toBe(1500);
    page.timers.timeout[0].job();
    expect(page.added).toHaveLength(1);
  });

  it("queues js and config with Google signals off and sends no profile data", () => {
    const page = fakePage(LIVE_HOST);
    startTag(page.win, page.doc, "G-TEST123");
    const calls = page.win.dataLayer.map((args) => Array.from(args));
    expect(calls).toHaveLength(2);
    expect(calls[0][0]).toBe("js");
    expect(calls[0][1]).toBeInstanceOf(Date);
    expect(calls[1]).toEqual(["config", "G-TEST123", TAG_CONFIG]);
    const serialized = JSON.stringify(calls);
    expect(serialized).not.toMatch(/username|repo|cluster|token/i);
  });

  it("a failed load only removes the script", () => {
    const page = fakePage(LIVE_HOST);
    startTag(page.win, page.doc, "G-TEST123");
    page.timers.idle[0].job();
    expect(() => page.added[0].onerror()).not.toThrow();
    expect(page.added[0].removed).toBe(true);
  });

  it("never throws when the page is odd", () => {
    expect(startTag({}, {}, "G-TEST123")).toBe(false);
  });
});
