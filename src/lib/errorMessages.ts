const FIELD_LABELS: Record<string, string> = {
  category_id: "categoría",
  description: "descripción",
  image: "imagen",
  is_active: "estado",
  price: "precio",
  sku: "SKU",
  slug: "slug",
  stock: "stock",
  subcategory_id: "subcategoría",
  supplier_id: "proveedor",
  title: "título",
};

const getFieldLabel = (loc: unknown): string | null => {
  if (!Array.isArray(loc)) return null;

  const field = loc
    .map((item) => String(item))
    .filter((item) => item !== "body" && item !== "query" && item !== "path")
    .at(-1);

  if (!field) return null;
  return FIELD_LABELS[field] || field.replaceAll("_", " ");
};

const translateValidationMessage = (message: string, fieldLabel: string | null) => {
  const normalized = message.trim().toLowerCase();
  const field = fieldLabel ? `El campo ${fieldLabel}` : "Este campo";

  if (normalized === "field required" || normalized.includes("field required")) {
    return `${field} es obligatorio.`;
  }

  if (normalized.includes("input should be a valid number")) {
    return `${field} debe ser un número válido.`;
  }

  if (normalized.includes("input should be a valid integer")) {
    return `${field} debe ser un número entero válido.`;
  }

  if (normalized.includes("input should be a valid string")) {
    return `${field} debe ser texto válido.`;
  }

  if (normalized.includes("input should be a valid boolean")) {
    return `${field} debe tener un valor válido.`;
  }

  if (normalized.includes("string should have at least")) {
    return `${field} es demasiado corto.`;
  }

  if (normalized.includes("string should have at most")) {
    return `${field} es demasiado largo.`;
  }

  if (normalized.includes("input should be greater than or equal to")) {
    return `${field} debe ser mayor o igual al mínimo permitido.`;
  }

  if (normalized.includes("input should be less than or equal to")) {
    return `${field} debe ser menor o igual al máximo permitido.`;
  }

  return fieldLabel ? `${field}: ${message}` : message;
};

export const translateStockErrorMessage = (message: string) => {
  const normalized = message.trim().toLowerCase();

  if (
    normalized.includes("not enough stock") ||
    normalized.includes("insufficient stock") ||
    normalized.includes("stock available") ||
    normalized.includes("stock insuficiente") ||
    normalized.includes("inventario insuficiente") ||
    normalized.includes("sin suficiente stock")
  ) {
    return "No tenemos suficientes unidades disponibles para agregar esa cantidad.";
  }

  return message;
};

const MEDIA_ERRORS: Record<string, string> = {
  "file type not allowed": "El tipo de archivo no está permitido.",
  "file extension not allowed": "La extensión del archivo no está permitida.",
  "file content does not match declared type": "El contenido del archivo no coincide con su tipo.",
  "file is empty": "El archivo está vacío.",
  "invalid webp signature": "El archivo WebP no es válido.",
  "invalid or oversized image": "La imagen no es válida o supera las dimensiones permitidas.",
  "invalid, animated or oversized image": "La imagen no es válida, es animada o supera las dimensiones permitidas.",
  "image extension, mime and decoded format must match": "La extensión de la imagen no coincide con su formato.",
  "invalid video container signature": "El contenedor de video no es válido.",
  "video mime and extension must match": "La extensión del video no coincide con su formato.",
  "invalid video or video conversion failed": "El video es inválido o el servidor no pudo convertirlo.",
  "video processing timed out": "El servidor tardó demasiado en procesar el video.",
};

export function translateMediaError(message: string) {
  const key = message.trim().toLowerCase();
  const maxSize = /^file too large\. max size is ([\d.]+)mb$/.exec(key)?.[1];
  if (maxSize) return `El archivo supera el límite de ${Number(maxSize)} MB.`;
  return MEDIA_ERRORS[key] ?? message;
}

const getDetailMessages = (detail: unknown): string[] => {
  if (Array.isArray(detail)) {
    return detail
      .map((item) => {
        const row = item && typeof item === "object" ? (item as Record<string, unknown>) : {};
        const message = typeof row.msg === "string" ? row.msg : "";
        const fieldLabel = getFieldLabel(row.loc);
        return message ? translateStockErrorMessage(translateValidationMessage(message, fieldLabel)) : "";
      })
      .filter(Boolean);
  }

  if (typeof detail === "string" && detail.trim()) {
    return [translateMediaError(translateStockErrorMessage(detail.trim()))];
  }

  return [];
};

export const getSpanishErrorMessage = (
  payload: unknown,
  fallback = "Ocurrió un error. Intenta nuevamente."
) => {
  if (!payload || typeof payload !== "object") {
    return fallback;
  }

  const record = payload as Record<string, unknown>;
  const detailMessages = getDetailMessages(record.detail);
  if (detailMessages.length > 0) {
    return detailMessages.join(" ");
  }

  if (typeof record.message === "string" && record.message.trim()) {
    return translateMediaError(translateStockErrorMessage(record.message.trim()));
  }

  if (typeof record.error === "string" && record.error.trim()) {
    return translateMediaError(translateStockErrorMessage(record.error.trim()));
  }

  return fallback;
};
