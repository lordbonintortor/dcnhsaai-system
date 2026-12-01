import { test } from "node:test";
import assert from "node:assert/strict";
import { api } from "../src/lib/account-api.ts";

function untilAborted(signal) {
  return new Promise((_, reject) => {
    if (signal.aborted) reject(signal.reason);
    else signal.addEventListener("abort", () => reject(signal.reason), { once: true });
  });
}

test("a stalled like request times out without automatically retrying the mutation", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let calls = 0;
  t.mock.method(globalThis, "fetch", (_path, options) => {
    calls++;
    return untilAborted(options.signal);
  });
  const result = assert.rejects(api("/api/activity-reactions/example", "POST", { reaction: "like", liked: true }), /timed out.*check whether your change was saved/);
  t.mock.timers.tick(20_000);
  await result;
  assert.equal(calls, 1);
});

test("the deadline also covers a response whose headers arrive but JSON body stalls", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let readingBody = false;
  t.mock.method(globalThis, "fetch", async (_path, options) => ({
    ok: true,
    json() { readingBody = true; return untilAborted(options.signal); },
  }));
  const result = assert.rejects(api("/api/account/session"), /request timed out/);
  await Promise.resolve();
  assert.equal(readingBody, true);
  t.mock.timers.tick(20_000);
  await result;
});

test("navigation cancellation stays an AbortError rather than an unexpected-response error", async t => {
  t.mock.method(globalThis, "fetch", (_path, options) => untilAborted(options.signal));
  const controller = new AbortController();
  const result = assert.rejects(api("/api/account/session", "GET", undefined, controller.signal), { name: "AbortError" });
  controller.abort();
  await result;
});

test("completed requests release their deadline and preserve returned reaction state", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let requestSignal;
  t.mock.method(globalThis, "fetch", async (_path, options) => {
    requestSignal = options.signal;
    assert.equal(options.credentials, "same-origin");
    return Response.json({ count: 3, liked: true });
  });
  assert.deepEqual(await api("/api/activity-reactions/example"), { count: 3, liked: true });
  t.mock.timers.tick(20_000);
  assert.equal(requestSignal.aborted, false);
});

test("server errors remain visible and non-JSON failures get a readable message", async t => {
  const fetchMock = t.mock.method(globalThis, "fetch", async () => Response.json({ error: "Please sign in to continue." }, { status: 401 }));
  await assert.rejects(api("/api/activity-reactions/example", "POST", { reaction: "like" }), /Please sign in/);
  fetchMock.mock.mockImplementation(async () => new Response("Gateway error", { status: 502 }));
  await assert.rejects(api("/api/activity-reactions/example"), /unexpected response/);
});
