const imageExtensions: Record<string, string[]> = {
  "image/jpeg": ["jpg", "jpeg"],
  "image/png": ["png"],
  "image/webp": ["webp"],
};

const videoExtensions: Record<string, string[]> = {
  "video/mp4": ["mp4"],
  "video/webm": ["webm"],
  "video/quicktime": ["mov"],
};

export const IMAGE_ACCEPT = Object.keys(imageExtensions).join(",");
export const VIDEO_ACCEPT = Object.keys(videoExtensions).join(",");

function validateFile(file: File, formats: Record<string, string[]>, label: string, limit: number): string | null {
  const extension = /\.([^.]+)$/.exec(file.name.toLowerCase())?.[1];
  const allowedExtensions = formats[file.type.toLowerCase()];
  if (!Array.isArray(allowedExtensions) || (extension && !allowedExtensions.includes(extension))) {
    return `${file.name}: formato no admitido. Usa ${label}.`;
  }
  if (file.size === 0) return `${file.name}: el archivo está vacío.`;
  if (file.size > limit * 1024 * 1024) return `${file.name}: el archivo no puede superar ${limit} MB.`;
  return null;
}

export function validateImageUpload(file: File, limit = 5) {
  return validateFile(file, imageExtensions, "JPG, PNG o WebP", limit);
}

export function validateVideoUpload(file: File, limit: number) {
  return validateFile(file, videoExtensions, "MP4, MOV o WebM", limit);
}
