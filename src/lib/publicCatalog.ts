import { cache } from "react";
import { getApiBaseUrl, type SeoCategory, type SeoSupplier } from "@/lib/seo";
import type { ProductDetail } from "@/components/product/ProductDetailClient";
import type { Product } from "@/lib/products";
import type { SupplierService } from "@/types/services";

async function readPublicApi<T>(path: string): Promise<T | null> {
  const response = await fetch(`${getApiBaseUrl()}${path}`, {
    headers: { Accept: "application/json" },
    cache: "no-store",
    signal: AbortSignal.timeout(10000),
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Public catalog API returned HTTP ${response.status}`);
  return response.json() as Promise<T>;
}

// The detail endpoints enforce active products, suppliers, subscriptions, and services.
export const getPublicProduct = cache(async (slug: string) => {
  const product = await readPublicApi<ProductDetail>(`/products/${encodeURIComponent(slug)}`);
  if (!product || product.is_active === false) return null;
  if (product.supplier?.business_type !== undefined || product.supplier_business_type || !product.supplier_id) return product;

  const supplier = await readPublicApi<SeoSupplier>(`/suppliers/${product.supplier_id}`).catch(() => null);
  return supplier?.business_type ? { ...product, supplier_business_type: supplier.business_type } : product;
});

export const getPublicService = cache(async (id: string) => {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return null;
  const service = await readPublicApi<SupplierService>(`/services/${encodeURIComponent(id)}`);
  if (!service || service.is_active === false || service.is_agenda_only === true) return null;
  const supplier = await readPublicApi<SeoSupplier>(`/suppliers/${service.supplier_id}`);
  // Public services also belong to stores and Negocio Plus suppliers. Directory
  // membership is not required; the service endpoint enforces public access.
  return supplier?.is_active === true ? service : null;
});

// FastAPI exposes categories through its paginated list, without a slug detail route.
export const getPublicCategory = cache(async (slug: string): Promise<SeoCategory | null> => {
  const pageSize = 1000;
  for (let skip = 0; ; skip += pageSize) {
    const categories = await readPublicApi<SeoCategory[]>(`/categories/?skip=${skip}&limit=${pageSize}`);
    if (!Array.isArray(categories)) throw new Error("Invalid public category response");
    const category = categories.find((item) => item.slug === slug);
    if (category) return category.is_active === true ? category : null;
    if (categories.length < pageSize) return null;
  }
});

export const getPublicCategoryProducts = cache(async (slug: string): Promise<Product[]> => {
  const products = await readPublicApi<Product[]>(
    `/products/?category=${encodeURIComponent(slug)}&skip=0&limit=20`,
  );
  if (!Array.isArray(products)) throw new Error("Invalid public product list response");
  return products.filter((product) => product.is_active !== false && Boolean(product.slug));
});
