/**
 * directus-image-presets — resolve Directus file IDs to optimized URLs.
 *
 * Supports three layouts:
 *   1. Directus assets endpoint with `?preset=name` (always available)
 *   2. Pre-rendered S3 objects at `s3://bucket/{prefix}/{preset}/{id}.{ext}` (faster, free)
 *   3. CloudFront in front of (2) for global delivery
 *
 * Configure once via `createDirectusImageResolver()` and call `.url(image, preset)` everywhere.
 */

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isDirectusFileId(value: string): boolean {
  return UUID_REGEX.test(value);
}

export interface DirectusFileObject {
  id?: string;
  directus_files_id?: string | { id: string; [key: string]: unknown };
  filename_disk?: string;
  [key: string]: unknown;
}

export type ImageInput =
  | string
  | DirectusFileObject
  | Array<string | DirectusFileObject | null | undefined>
  | null
  | undefined;

export interface ResolverOptions {
  /** Public Directus URL, e.g. `https://cms.example.com`. Required. */
  directusUrl: string;
  /** CDN/CloudFront URL serving optimized derivatives. Omit to always use Directus. */
  cdnUrl?: string;
  /** S3 bucket name (used to recognize raw S3 URLs in inputs and rewrite them). */
  s3Bucket?: string;
  /** Region of the S3 bucket. Defaults to `eu-central-1`. */
  s3Region?: string;
  /** Key prefix for optimized derivatives. Defaults to `optimized`. */
  optimizedPrefix?: string;
  /** Output extension for derivatives. Defaults to `webp`. */
  derivativeExtension?: string;
  /** Map of preset alias → S3 folder name. Lets you alias presets without breaking URLs. */
  presetFolders?: Record<string, string>;
  /** Folder to use if a preset isn't in `presetFolders`. Defaults to the preset name itself. */
  defaultFolder?: string;
  /** When false, the resolver always uses Directus (skip CDN). Useful for admin previews. */
  useCdn?: boolean;
  /** Fallback URL when input is empty/unrecognized. Defaults to `/images/placeholder.jpg`. */
  fallback?: string;
}

export interface DirectusImageResolver {
  url(image: ImageInput, preset?: string, fallback?: string): string;
  urlList(images: ImageInput[], preset?: string, max?: number): string[];
  withFallback(image: ImageInput, preset?: string): { primary: string; fallback: string; fileId: string | null };
  isOptimizedUrl(url: string): boolean;
  /** Convenience: same as `url` but always returns the Directus URL (no CDN). */
  directUrl(image: ImageInput, preset?: string, fallback?: string): string;
}

export function createDirectusImageResolver(options: ResolverOptions): DirectusImageResolver {
  const directusUrl = options.directusUrl.replace(/\/$/, "");
  const cdnUrl = options.cdnUrl?.replace(/\/$/, "");
  const s3Bucket = options.s3Bucket;
  const s3Region = options.s3Region ?? "eu-central-1";
  const optimizedPrefix = (options.optimizedPrefix ?? "optimized").replace(/^\/|\/$/g, "");
  const derivativeExtension = options.derivativeExtension ?? "webp";
  const presetFolders = options.presetFolders ?? {};
  const defaultFallback = options.fallback ?? "/images/placeholder.jpg";
  const useCdn = options.useCdn !== false && !!cdnUrl;

  const folderForPreset = (preset: string): string =>
    presetFolders[preset] ?? options.defaultFolder ?? preset;

  const buildDirectusUrl = (fileId: string, preset: string): string =>
    `${directusUrl}/assets/${fileId}?preset=${preset}`;

  const buildOptimizedUrl = (fileId: string, preset: string): string => {
    if (!useCdn || !cdnUrl) return buildDirectusUrl(fileId, preset);
    return `${cdnUrl}/${optimizedPrefix}/${folderForPreset(preset)}/${fileId}.${derivativeExtension}`;
  };

  const isS3Url = (url: string): boolean => {
    if (!s3Bucket) return false;
    return (
      url.includes(`${s3Bucket}.s3`) ||
      url.includes(`s3.amazonaws.com/${s3Bucket}`) ||
      url.includes(`s3.${s3Region}.amazonaws.com`)
    );
  };

  const extractFileIdFromString = (s: string): string | null => {
    const trimmed = s.trim();
    if (!trimmed) return null;
    if (isDirectusFileId(trimmed)) return trimmed;
    const inAssets = trimmed.match(/\/assets\/([0-9a-f-]{36})/i);
    if (inAssets?.[1]) return inAssets[1];
    if (trimmed.startsWith("assets/")) {
      const id = trimmed.replace(/^assets\//, "").split("?")[0] ?? "";
      if (isDirectusFileId(id)) return id;
    }
    const inOptimized = trimmed.match(/\/optimized\/[^/]+\/([0-9a-f-]{36})\./i);
    if (inOptimized?.[1]) return inOptimized[1];
    return null;
  };

  const extractFileIdFromObject = (o: DirectusFileObject): string | null => {
    if (o.directus_files_id) {
      const id = typeof o.directus_files_id === "string" ? o.directus_files_id : o.directus_files_id.id;
      if (id && isDirectusFileId(id)) return id;
    }
    if (o.id && isDirectusFileId(o.id)) return o.id;
    if (o.filename_disk) {
      const id = o.filename_disk.split(".")[0] ?? "";
      if (isDirectusFileId(id)) return id;
    }
    return null;
  };

  const normalize = (input: ImageInput): string | DirectusFileObject | null => {
    if (Array.isArray(input)) {
      const first = input.find((x) => x != null);
      return (first ?? null) as string | DirectusFileObject | null;
    }
    return input ?? null;
  };

  const resolveString = (s: string, preset: string, fallback: string): string => {
    const trimmed = s.trim();
    if (!trimmed) return fallback;

    if (isS3Url(trimmed)) {
      const fileId = extractFileIdFromString(trimmed);
      if (fileId) return buildOptimizedUrl(fileId, preset);
      return trimmed;
    }

    if (trimmed.startsWith("http") && !trimmed.includes(directusUrl)) return trimmed;

    if (trimmed.includes(directusUrl)) {
      const fileId = extractFileIdFromString(trimmed);
      if (fileId) return buildOptimizedUrl(fileId, preset);
      if (trimmed.includes("?preset=")) return trimmed;
      return `${trimmed}?preset=${preset}`;
    }

    if (trimmed.startsWith("//")) return `https:${trimmed}`;

    const fileId = extractFileIdFromString(trimmed);
    if (fileId) return buildOptimizedUrl(fileId, preset);

    return `${directusUrl}/assets/${trimmed}?preset=${preset}`;
  };

  const resolveObject = (o: DirectusFileObject, preset: string, fallback: string): string => {
    const fileId = extractFileIdFromObject(o);
    if (fileId) return buildOptimizedUrl(fileId, preset);
    if (o.filename_disk) return `${directusUrl}/assets/${o.filename_disk}?preset=${preset}`;
    return fallback;
  };

  const resolver: DirectusImageResolver = {
    url(image, preset = "webp70", fallback) {
      const fb = fallback ?? defaultFallback;
      const normalized = normalize(image);
      if (!normalized) return fb;
      if (typeof normalized === "string") return resolveString(normalized, preset, fb);
      return resolveObject(normalized, preset, fb);
    },

    urlList(images, preset = "webp70", max) {
      if (!Array.isArray(images) || images.length === 0) return [];
      const slice = max ? images.slice(0, max) : images;
      return slice
        .map((img) => resolver.url(img, preset))
        .filter((u) => !u.endsWith(defaultFallback));
    },

    withFallback(image, preset = "webp70") {
      const normalized = normalize(image);
      let fileId: string | null = null;
      if (typeof normalized === "string") fileId = extractFileIdFromString(normalized);
      else if (normalized) fileId = extractFileIdFromObject(normalized);
      if (!fileId) {
        const url = resolver.url(image, preset);
        return { primary: url, fallback: url, fileId: null };
      }
      return {
        primary: buildOptimizedUrl(fileId, preset),
        fallback: buildDirectusUrl(fileId, preset),
        fileId,
      };
    },

    isOptimizedUrl(url) {
      if (cdnUrl && url.includes(cdnUrl)) return true;
      return url.includes(`/${optimizedPrefix}/`);
    },

    directUrl(image, preset = "webp70", fallback) {
      const fb = fallback ?? defaultFallback;
      const normalized = normalize(image);
      if (!normalized) return fb;
      if (typeof normalized === "string") {
        const fileId = extractFileIdFromString(normalized);
        if (fileId) return buildDirectusUrl(fileId, preset);
        if (normalized.startsWith("http")) return normalized;
        return `${directusUrl}/assets/${normalized}?preset=${preset}`;
      }
      const fileId = extractFileIdFromObject(normalized);
      if (fileId) return buildDirectusUrl(fileId, preset);
      return fb;
    },
  };

  return resolver;
}
