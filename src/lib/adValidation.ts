import { validateImageUpload } from "@/lib/mediaUpload";

export function validateAdImages(desktop: File | null, mobile: File | null): string | null {
  for (const file of [desktop, mobile]) {
    if (!file) continue;
    const error = validateImageUpload(file);
    if (error) return error;
  }
  return null;
}
