import { NextRequest, NextResponse } from 'next/server';

const sanitizeBaseUrl = (value: string | undefined) => {
  const trimmed = String(value || "").trim();
  const unwrapped = trimmed.replace(/^['"`]+/, "").replace(/['"`]+$/, "").trim();
  return unwrapped.replace(/\/+$/, "");
};

const getBaseUrl = () => {
  const internal = sanitizeBaseUrl(process.env.API_INTERNAL_URL);
  if (internal) return internal;
  
  const publicUrl = sanitizeBaseUrl(process.env.NEXT_PUBLIC_API_BASE_URL);
  if (publicUrl && !publicUrl.includes('localhost') && !publicUrl.startsWith('/')) {
      return publicUrl;
  }
  
  return process.env.NEXT_PUBLIC_API_BASE_URL || '/api';
};

const BASE_URL = getBaseUrl();

// Fallback: Fetch real products from the supplier if recommendations are not available
const fetchFallbackProducts = async (supplierId: string, limit: number, token?: string) => {
    try {
        const backendUrl = BASE_URL.replace(/\/+$/, '');
        const headers = {
            'Content-Type': 'application/json',
            ...(token ? { 'Authorization': token } : {})
        };
        // The products endpoint accepts the supplier slug; an ID may return an
        // empty list even when the supplier has published products.
        const supplierResponse = await fetch(`${backendUrl}/suppliers/${encodeURIComponent(supplierId)}`, {
            headers,
            cache: 'no-store'
        });
        const supplier = supplierResponse.ok ? await supplierResponse.json() : null;
        const identifier = typeof supplier?.slug === 'string' && supplier.slug
            ? supplier.slug
            : supplierId;
        const targetUrl = `${backendUrl}/products/by-supplier/${encodeURIComponent(identifier)}?limit=${limit}&skip=0`;
        
        if (process.env.NODE_ENV === "development") console.log(`[API Proxy] Fetching fallback products: ${targetUrl}`);
        
        const res = await fetch(targetUrl, {
            headers,
            cache: 'no-store'
        });

        if (res.ok) {
            const data = await res.json();
            // Handle different response structures (list or paginated object)
            let items = [];
            if (Array.isArray(data)) {
                items = data;
            } else if (data && Array.isArray(data.items)) {
                items = data.items;
            } else if (data && Array.isArray(data.results)) {
                items = data.results;
            }
            
            // Return only the requested number of items
            return items.filter((item: { supplier_id?: number | string; is_active?: boolean }) =>
                String(item.supplier_id) === supplierId && item.is_active !== false
            ).slice(0, limit);
        } else {
            console.warn(`[API Proxy] Fallback fetch failed: ${res.status}`);
            return [];
        }
    } catch (error) {
        console.error(`[API Proxy] Fallback fetch error:`, error);
        return [];
    }
};

export async function GET(
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) {
    const searchParams = request.nextUrl.searchParams;
    const kind = searchParams.get('kind') || 'most_searched';
    const limit = parseInt(searchParams.get('limit') || '5');
    const { id: supplierId } = await params;
    const token = request.headers.get('Authorization') || undefined;

    // 1. Try to fetch from real backend first (Recommended Endpoint)
    const backendUrl = BASE_URL.replace(/\/+$/, '');
    const targetUrl = `${backendUrl}/products/recommended/supplier/${supplierId}?kind=${kind}&limit=${limit}`;
    
    try {
        if (process.env.NODE_ENV === "development") console.log(`[API Proxy] Trying backend recommended: ${targetUrl}`);
        const res = await fetch(targetUrl, {
            headers: {
                'Content-Type': 'application/json',
                ...(token ? { 'Authorization': token } : {})
            },
            cache: 'no-store'
        });

        if (res.ok) {
            const data = await res.json();
            
            // An empty result is valid: do not invent a ranking from other products.
            if (Array.isArray(data)) return NextResponse.json(data);
            if (Array.isArray(data?.items)) return NextResponse.json(data.items);
        } else {
            console.warn(`[API Proxy] Recommended endpoint failed with ${res.status}, trying fallback.`);
        }
    } catch (error) {
        console.error(`[API Proxy] Recommended fetch error:`, error);
    }

    // 2. Fall back to this supplier's products only when recommendations fail.
    const fallbackProducts = await fetchFallbackProducts(supplierId, limit, token);
    
    if (fallbackProducts.length > 0) {
        return NextResponse.json(fallbackProducts);
    }

    // Keep supplier recommendations empty when this supplier has no products.
    return NextResponse.json([]);
}
