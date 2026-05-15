import { useState, type ImgHTMLAttributes } from "react";

import type { DirectusImageResolver, ImageInput } from "./index.js";

export interface DirectusImageProps extends Omit<ImgHTMLAttributes<HTMLImageElement>, "src"> {
  resolver: DirectusImageResolver;
  image: ImageInput;
  preset?: string;
  /** When the optimized URL 404s, automatically swap to the Directus URL. */
  withFallback?: boolean;
}

/**
 * Drop-in `<img>` wrapper that resolves a Directus file (string ID, object, or array)
 * to a preset URL. With `withFallback`, it falls back to the Directus origin if the
 * CDN derivative is missing.
 */
export function DirectusImage({
  resolver,
  image,
  preset = "webp70",
  withFallback = true,
  onError,
  ...rest
}: DirectusImageProps): JSX.Element {
  const { primary, fallback } = withFallback
    ? resolver.withFallback(image, preset)
    : { primary: resolver.url(image, preset), fallback: resolver.url(image, preset) };
  const [src, setSrc] = useState(primary);

  return (
    <img
      {...rest}
      src={src}
      onError={(e) => {
        if (withFallback && src !== fallback) setSrc(fallback);
        onError?.(e);
      }}
    />
  );
}
