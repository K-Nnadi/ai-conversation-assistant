import { describe, expect, test } from "bun:test";
import { fetchReferenceUrl, PRIVATE_PAGE_MESSAGE } from "./url-fetch";

describe("reference URL fetch", () => {
  test("rejects local and private URLs", async () => {
    await expect(fetchReferenceUrl("http://127.0.0.1/secret")).rejects.toThrow(
      "not allowed",
    );
    await expect(fetchReferenceUrl("file:///etc/passwd")).rejects.toThrow(
      "Only http and https reference URLs are allowed.",
    );
    await expect(fetchReferenceUrl("http://169.254.169.254/latest")).rejects.toThrow(
      "not allowed",
    );
  });

  test("rejects a redirect to a private destination", async () => {
    const fetchImpl = (async () =>
      new Response(null, {
        status: 302,
        headers: { location: "http://127.0.0.1/internal" },
      })) as unknown as typeof fetch;
    await expect(
      fetchReferenceUrl("https://example.com/docs", fetchImpl),
    ).rejects.toThrow("not allowed");
  });

  test("asks for an authorised upload when a page is private", async () => {
    const fetchImpl = (async () =>
      new Response("login required", { status: 403 })) as unknown as typeof fetch;
    await expect(
      fetchReferenceUrl("https://example.com/private", fetchImpl),
    ).rejects.toThrow(PRIVATE_PAGE_MESSAGE);
  });
});
