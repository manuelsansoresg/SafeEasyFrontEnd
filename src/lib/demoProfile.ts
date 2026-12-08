import { cache } from "react";
import { getApiBaseUrl } from "@/lib/seo";
import type { PropertyOperationType } from "@/lib/propertyOperation";
import type { ProductPropertyLocation } from "@/lib/propertyLocation";
import type { Supplier } from "@/lib/products";
import type { SupplierGalleryImage } from "@/types/supplierGallery";
import type { Menu } from "@/types/menu";

export type DemoSupplier = Partial<Supplier> & {
  id: number;
  slug: string;
  name: string;
  is_demo: true;
  agenda_enabled?: boolean;
  menu_enabled?: boolean;
  logo: string | null;
  header_image: string | null;
  short_description: string | null;
  description: string | null;
  about: string | null;
  primary_color: string | null;
  gallery_images?: SupplierGalleryImage[];
};

export type DemoProduct = ProductPropertyLocation & {
  property_operation_type?: PropertyOperationType | null;
  id?: number | string;
  slug: string;
  title: string;
  description: string;
  price: number;
  image: string | null;
  thumbnail_url: string | null;
  media?: Array<{ type: string; url: string; thumbnail_url?: string | null }>;
  sku?: string | null;
  stock?: number;
};

export type DemoService = {
  id?: string;
  title: string;
  description: string;
  price: number;
  images: string[];
};

export type DemoMenu = Menu;

async function readDemo<T>(path: string): Promise<T | null> {
  const response = await fetch(`${getApiBaseUrl()}${path}`, {
    headers: { Accept: "application/json" },
    cache: "no-store",
    signal: AbortSignal.timeout(10000),
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Demo API returned HTTP ${response.status}`);
  return response.json() as Promise<T>;
}

export const getDemoSupplier = cache(async (slug: string): Promise<DemoSupplier | null> => {
  const data = await readDemo<DemoSupplier>(`/demos/${encodeURIComponent(slug)}`);
  if (!data || data.is_demo !== true || data.slug !== slug || typeof data.id !== "number" || typeof data.name !== "string") return null;
  return data;
});

export const getDemoProduct = cache(async (supplierSlug: string, productSlug: string) => {
  const base = `/demos/${encodeURIComponent(supplierSlug)}/products`;
  const product = await readDemo<DemoProduct>(`${base}/${encodeURIComponent(productSlug)}`);
  if (product) return product;
  const products = await readDemo<DemoProduct[]>(base);
  return products?.find((item) => item.slug === productSlug) ?? null;
});

export async function getDemoContent(slug: string, menuEnabled: boolean) {
  const encoded = encodeURIComponent(slug);
  const [products, services, menuSummaries] = await Promise.all([
    readDemo<DemoProduct[]>(`/demos/${encoded}/products`),
    readDemo<DemoService[]>(`/demos/${encoded}/services`),
    menuEnabled ? readDemo<Array<Pick<DemoMenu, "id" | "name" | "description" | "price">>>(`/demos/${encoded}/menus`) : Promise.resolve([]),
  ]);
  if (!Array.isArray(products) || !Array.isArray(services) || !Array.isArray(menuSummaries)) {
    throw new Error("Demo API returned incomplete content");
  }
  const menus = await Promise.all(menuSummaries.map(async (menu) => {
    const detail = await readDemo<DemoMenu>(`/demos/${encoded}/menus/${menu.id}`);
    if (!detail) throw new Error("Demo menu disappeared while loading");
    return detail;
  }));
  return { products, services, menus };
}

export type SellDemo = {
  slug: string;
  name: string;
  header_image: string | null;
  logo?: string | null;
  plan_name: string;
  public_plan_id: number | null;
  tabs: Array<"productos" | "agenda" | "menu">;
};

export const getSellDemos = cache(async (): Promise<SellDemo[]> => {
  try {
    const demos = await readDemo<SellDemo[]>("/demos/featured/sell");
    return Array.isArray(demos) ? demos : [];
  } catch {
    return [];
  }
});
