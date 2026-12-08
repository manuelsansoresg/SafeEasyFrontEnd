"use client";

import { useEffect, useRef, useState, type ComponentPropsWithoutRef } from "react";

type MediaVideoProps = Pick<ComponentPropsWithoutRef<"video">, "className" | "poster" | "onClick"> & {
  src: string;
};

export default function MediaVideo({ src, poster, className, onClick }: MediaVideoProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) video.pause();
    });
    observer.observe(video);
    return () => {
      observer.disconnect();
      video.pause();
    };
  }, []);

  if (failed) {
    return <p role="status" className="p-4 text-center text-sm text-white">Este video no está disponible o el navegador no puede reproducirlo.</p>;
  }

  return (
    <video
      ref={videoRef}
      src={src}
      poster={poster}
      className={className}
      onClick={onClick}
      onError={() => setFailed(true)}
      controls
      playsInline
      preload="none"
    />
  );
}
