"use client";

import { useEffect, useState } from "react";
import { menuOrderService } from "@/services/menuOrderService";
import { supplierHasDirectorySubscription } from "@/lib/subscriptionAccess";
import { menuCartKey, useMenuCartHydrated, useMenuCartStore } from "@/store/useMenuCartStore";

type Permission = "enabled" | "catalog" | "unavailable";

export function useMenuCartPermissions() {
  const hydrated = useMenuCartHydrated();
  const carts = useMenuCartStore((state) => state.carts);
  const [permissions, setPermissions] = useState<Record<string, Permission>>({});
  const identityKey = Object.values(carts).map((cart) => `${menuCartKey(cart.supplierId, cart.menuId)}:${cart.supplierSlug}`).sort().join("|");

  useEffect(() => {
    if (!hydrated) return;
    let active = true;
    let revision = 0;
    const refresh = async () => {
      const currentRevision = ++revision;
      const identities = Object.values(useMenuCartStore.getState().carts).map((cart) => ({
        key: menuCartKey(cart.supplierId, cart.menuId),
        supplierId: cart.supplierId,
        slug: cart.supplierSlug,
        menuId: cart.menuId,
      }));
      setPermissions({});
      const result = await Promise.all(identities.map(async ({ key, supplierId, slug, menuId }) => {
        try {
          const supplierResponse = await fetch(`/api/suppliers/?id=${supplierId}&limit=1`, {
            cache: "no-store",
          });
          if (!supplierResponse.ok) return [key, "unavailable"] as const;
          const suppliers: unknown = await supplierResponse.json();
          if (!Array.isArray(suppliers)) return [key, "unavailable"] as const;
          const supplier = suppliers.find((candidate) =>
            candidate && typeof candidate === "object" &&
            Number(candidate.id) === supplierId && candidate.slug === slug,
          );
          if (!supplier) {
            useMenuCartStore.getState().clearCart(key);
            return [key, "unavailable"] as const;
          }
          const isDirectory = supplierHasDirectorySubscription(supplier);
          if (isDirectory) return [key, "catalog"] as const;
          const settings = await menuOrderService.publicSettings(slug, menuId);
          return [key, settings.orders_enabled_by_plan && settings.accepts_orders
            ? "enabled" : settings.orders_enabled_by_plan ? "unavailable" : "catalog"] as const;
        } catch {
          return [key, "unavailable"] as const;
        }
      }));
      if (active && currentRevision === revision) setPermissions(Object.fromEntries(result));
    };
    void refresh();
    window.addEventListener("focus", refresh);
    return () => { active = false; window.removeEventListener("focus", refresh); };
  }, [hydrated, identityKey]);

  return permissions;
}
