import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { OFFLINE_CACHE_VERSION } from "../src/lib/offline/shell";

const worker = readFileSync("public/sw.js", "utf8");

test("worker uses a versioned cache and credential-free precache", () => {
  assert.ok(worker.includes('const CACHE_VERSION = "' + OFFLINE_CACHE_VERSION + '"'));
  assert.ok(worker.includes('credentials: "omit"'));
  assert.ok(worker.includes('url.pathname.startsWith("/_next/static/")'));
  assert.ok(worker.includes('const SHELL_URL = "/offline"'));
  assert.ok(worker.includes('const LOGO_URL = "/happy-feet-home-logo.png"'));
});

test("worker never caches API or authentication responses or navigation responses", () => {
  const staticBranch = worker.slice(worker.indexOf("async function staticResponse"), worker.indexOf("async function navigationResponse"));
  assert.ok(staticBranch.includes("cache.put("));
  assert.ok(!staticBranch.includes("/api"));
  const navigation = worker.slice(worker.indexOf("async function navigationResponse"), worker.indexOf('self.addEventListener("fetch"'));
  assert.ok(navigation.includes("fetch(request)"));
  assert.ok(navigation.includes("catch"));
  assert.ok(navigation.includes("caches.match(SHELL_URL"));
  assert.ok(!navigation.includes("cache.put("));
  const handler = worker.slice(worker.indexOf('self.addEventListener("fetch"'));
  assert.ok(handler.includes("api|auth|login|reset-password"));
  assert.ok(!handler.includes("cache.put("));
});
