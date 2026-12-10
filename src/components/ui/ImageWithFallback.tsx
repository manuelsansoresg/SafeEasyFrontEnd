"use client";

import Image, { type ImageProps } from "next/image";
import { useState } from "react";

// Keep Next's responsive optimization, but recover using the original media
// when the image optimizer is unavailable on the deployed server.
export function ImageWithFallback({ src, alt, unoptimized, onError, ...props }: ImageProps) {
  const source = typeof src === "string" ? src : "default" in src ? src.default.src : src.src;
  const [failedSource, setFailedSource] = useState<string | null>(null);
  const useOriginal = unoptimized || failedSource === source;

  return (
    <Image
      {...props}
      src={src}
      alt={alt}
      unoptimized={useOriginal}
      onError={(event) => {
        if (!useOriginal) {
          setFailedSource(source);
        } else {
          onError?.(event);
        }
      }}
    />
  );
}
