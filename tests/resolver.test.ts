import { describe, expect, it } from "vitest";

import { createDirectusImageResolver, isDirectusFileId } from "../src/index.js";

const UUID = "9d657d01-9a28-4f11-a7c5-1cfb28384187";

const make = (overrides = {}) =>
  createDirectusImageResolver({
    directusUrl: "https://cms.example.com",
    cdnUrl: "https://cdn.example.com",
    s3Bucket: "my-bucket",
    presetFolders: { card: "card", hero: "hero", webp70: "webp70" },
    ...overrides,
  });

describe("isDirectusFileId", () => {
  it("accepts UUIDs", () => expect(isDirectusFileId(UUID)).toBe(true));
  it("rejects non-UUIDs", () => expect(isDirectusFileId("not-a-uuid")).toBe(false));
});

describe("resolver.url", () => {
  it("returns fallback when input is empty", () => {
    expect(make().url(null, "card")).toContain("placeholder");
  });

  it("resolves a UUID string to a CDN URL", () => {
    expect(make().url(UUID, "card")).toBe(`https://cdn.example.com/optimized/card/${UUID}.webp`);
  });

  it("uses directus when useCdn is false", () => {
    expect(make({ useCdn: false }).url(UUID, "card")).toBe(
      `https://cms.example.com/assets/${UUID}?preset=card`,
    );
  });

  it("extracts UUID from existing directus URL", () => {
    expect(make().url(`https://cms.example.com/assets/${UUID}`, "hero")).toBe(
      `https://cdn.example.com/optimized/hero/${UUID}.webp`,
    );
  });

  it("passes through unrelated external URLs", () => {
    expect(make().url("https://other.com/img.jpg", "card")).toBe("https://other.com/img.jpg");
  });

  it("handles directus_files_id object", () => {
    expect(make().url({ directus_files_id: UUID }, "card")).toBe(
      `https://cdn.example.com/optimized/card/${UUID}.webp`,
    );
  });

  it("handles nested directus_files_id object", () => {
    expect(make().url({ directus_files_id: { id: UUID } }, "card")).toBe(
      `https://cdn.example.com/optimized/card/${UUID}.webp`,
    );
  });

  it("handles arrays by taking first non-null", () => {
    expect(make().url([null, UUID, "other"], "card")).toBe(
      `https://cdn.example.com/optimized/card/${UUID}.webp`,
    );
  });
});

describe("resolver.withFallback", () => {
  it("returns primary CDN + fallback directus", () => {
    const r = make().withFallback(UUID, "hero");
    expect(r.primary).toContain("cdn.example.com");
    expect(r.fallback).toContain("cms.example.com");
    expect(r.fileId).toBe(UUID);
  });
});

describe("resolver.directUrl", () => {
  it("always points at directus", () => {
    expect(make().directUrl(UUID, "card")).toBe(`https://cms.example.com/assets/${UUID}?preset=card`);
  });
});
