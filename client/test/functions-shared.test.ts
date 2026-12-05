import { afterEach, test, vi } from "vitest";
import assert from "node:assert/strict";
import { fetchBackend, type ApiEnv } from "../functions/_shared.ts";

afterEach(() => {
  vi.unstubAllGlobals();
});

test("fetchBackend preserves public request origin when using Service Binding", async () => {
  const seenUrls: string[] = [];
  const fakeBinding = {
    async fetch(input: RequestInfo | URL) {
      seenUrls.push(typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url);
      return new Response("ok", { status: 200 });
    },
  } as unknown as ApiEnv["API"];

  await fetchBackend(
    { API: fakeBinding },
    "https://blog.example.com/sitemap.xml?page=1",
    "/sitemap.xml?page=1",
  );
  await fetchBackend(
    { API: fakeBinding },
    new URL("https://blog.example.com/posts/hello"),
    "//evil.example/steal",
  );

  assert.deepEqual(seenUrls, [
    "https://blog.example.com/sitemap.xml?page=1",
    "https://blog.example.com//evil.example/steal",
  ]);
  for (const url of seenUrls) {
    assert.equal(url.includes("monolith.internal"), false);
  }
});

test("fetchBackend falls back to trimmed API_BASE when Service Binding is absent", async () => {
  const seenUrls: string[] = [];
  vi.stubGlobal("fetch", async (input: unknown) => {
    seenUrls.push(String(input));
    return new Response("ok", { status: 200 });
  });

  await fetchBackend(
    { API_BASE: "https://worker.example.com///" },
    "https://blog.example.com/rss.xml",
    "rss.xml",
  );

  assert.deepEqual(seenUrls, ["https://worker.example.com/rss.xml"]);
});

test("fetchBackend throws when neither Service Binding nor API_BASE is configured", async () => {
  await assert.rejects(
    () => fetchBackend({}, "https://blog.example.com/robots.txt", "/robots.txt"),
    /Missing API binding and API_BASE/,
  );
});
