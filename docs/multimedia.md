# Multimedia en el frontend de Drooopy

Contrato revisado en el checkout local de `safeEasyBackEnd` con la optimización en desarrollo. Las rutas de la tabla son públicas en FastAPI y los componentes usan los adaptadores Next existentes.

| Pantalla y componentes | FastAPI y campos multipart | Respuesta y uso | Ciclo de carga, compatibilidad y ajuste |
| --- | --- | --- | --- |
| Alta y edición de productos y propiedades, ProductForm | POST `/api/products/`, PUT `/api/products/{product_id}` con `image` para alta o reemplazo. POST `/api/products/{product_id}/media` con `file` y campos opcionales `position`, `is_primary`. GET en esa ruta y DELETE `/api/products/media/{media_id}` | Portada `image` + `thumbnail_url`. Medios `type`, `url`, `thumbnail_url`, `position`, `is_primary` | JPEG/PNG/WebP ≤5 MiB. MP4/MOV/WebM ≤10 MiB en galería. El formulario conserva los pendientes si una carga falla y aplica los cupos de plan. El backend permite indicar posición y principal al subir. La portada admite reemplazo. Quitar la portada o reordenar medios ya subidos requiere ampliar el contrato. |
| Catálogo, similares, recomendaciones, búsqueda, portal y carrito | GET `/api/products/`, `/api/products/results`, `/api/products/{slug}/similar`, `/api/products/recommended`, `/api/search/`, `/api/products/by-supplier/{supplier_slug}`, `/api/cart/` | Miniatura de producto con fallback `image` si el payload lo incluye | Carga diferida en tarjetas. Mantiene precios, disponibilidad, planes y clasificación. |
| Destacados, HomeFeaturedProducts | GET `/api/products/featured` | ProductFeatured expone `image` | Se conserva la optimización Next y los tamaños responsivos. Productos y logos destacados recurren a la imagen original si el optimizador falla. |
| Detalle y galería de productos, ProductDetailClient y demos | GET `/api/products/{slug}`, `/api/demos/{slug}/products/{product_slug}` | `image` principal y `media[].url`. `media[].thumbnail_url` es miniatura de foto o póster JPEG del MP4 H.264 procesado | Los registros sin miniatura usan la URL anterior si son imágenes y un icono si son videos. Mantiene selección, ampliación y transición entre medios. |
| Perfil, SupplierForm, StepSupplier y editor público | POST `/api/suppliers/`, PUT `/api/suppliers/{supplier_id}` con `logo`, `about_media`, `intro_image`, `header_image`, `header_video`. DELETE `/api/suppliers/{supplier_id}/header-video` | `logo`, `about_media`, `about_media_thumbnail`, `intro_image_url`, `header_image`, `header_video`, `header_video_thumbnail` | Fotos ≤5 MiB, video de portada ≤20 MiB. Envía una vez cada binario. Usa póster si está disponible y conserva reproducción de la portada visible. |
| Carrusel de proveedores, StepCarousel y SupplierPageClient | POST `/api/suppliers/{supplier_id}/carousel`, PUT/DELETE `/api/suppliers/carousel/{carousel_id}` con `image` al subir | `image`, `image_movil`, `thumbnail`, `thumbnail_movil` | JPEG/PNG/WebP ≤5 MiB. Miniatura en panel. La portada pública usa un `picture` con arte móvil y de escritorio y conserva el fundido. El fondo difuminado reutiliza la URL de la diapositiva. |
| Galería de proveedores, DirectoryGallerySection y panel de galería | GET/POST `/api/suppliers/{supplier_id}/gallery` con `images` repetido. DELETE `/api/suppliers/{supplier_id}/gallery/{image_id}` | `image_url`, `thumbnail_url`, `position` | JPEG/PNG/WebP ≤5 MiB; cupos del plan. Usa miniaturas en grilla y foto completa al abrir, con fallback histórico. |
| Menú, catálogo de platos y vista pública, MenuWizard/MenuForm/MenuSectionForm/MenuItemForm/PublicSupplierMenu | PUT/DELETE `/api/menus/{menu_id}/image`, `/api/menus/{menu_id}/sections/{section_id}/items/{item_id}/image` y `/api/menus/catalog/items/{item_id}/image`; campo `image` | `image_url`, `image_thumbnail_url` | JPEG/PNG/WebP ≤8 MiB. El menú conserva miniaturas en lista, tamaño completo en detalle y guardado de cada recurso. |
| Servicios y agenda, ServiceForm y portal | POST `/api/services/` y `/api/services/{service_id}/images` con `images` | Imágenes con `url`, `thumbnail_url` y portada `cover_image_url`, `cover_thumbnail_url` | JPEG/PNG/WebP ≤5 MiB; el cupo permanece en la API. Mantiene los selectores de agenda. |
| Publicidad, AdsCarousel y SupplierAdUpload | GET `/api/ads/public`, POST/PUT `/api/suppliers/me/ads[/{ad_id}]`, POST/PUT `/api/admin/ads[/{ad_id}]` con `image`, `image_mobile` | `image_desktop`, `image_mobile` | JPEG/PNG/WebP ≤5 MiB. El carrusel ya usa un `picture` por anuncio. Las consultas del panel se invalidan al cambiar la publicidad. |
| Pasos de alta, íconos y adjuntos | Proveedores y certificados, `/api/admin/business-types/{business_type_id}/icon`, `/api/subcategories/`, `/api/chat/conversations/{conversation_id}/messages`, recibos y reembolsos bajo `/api/orders` | Contratos específicos por flujo | Se mantienen las rutas y campos. Adjuntos y PDF tienen sus propias reglas y no pasan por el procesamiento de fotos de catálogo en el frontend. |

## Compatibilidad y despliegue

- Los lectores conservan los campos existentes y toleran miniaturas ausentes o nulas. Los encuadres de las tarjetas y las variantes vertical y horizontal de las portadas siguen vigentes.
- El procesamiento de imágenes y videos es síncrono en el contrato inspeccionado. La interfaz muestra actividad mientras espera la respuesta. El frontend reutiliza la URL que devuelve el servidor y deja que el navegador aplique el caché HTTP. Los precios, el stock y las consultas privadas conservan su política de frescura.
- Desplegar el frontend y el backend de manera gradual. Comprobar primero el flujo con el backend actualizado en un ambiente de pruebas y comparar contra un catálogo con registros previos. Si se revierte el frontend, las rutas y los campos existentes siguen disponibles.
- En staging, probar alta y edición de productos y propiedades con Venta/Renta, límites por plan, archivos de formatos y tamaños incorrectos, video principal y secundario, zoom, eliminación de un medio de galería, portada de proveedor, fotos de menú, publicidad y demos. Verificar en pantalla móvil, tablet y escritorio y con una cuenta con y sin el módulo correspondiente. Probar una carga parcial y reintentar desde el mismo formulario.
- Capturar en Network una visita fría y una repetida para catálogo, detalle y perfil. Filtrar por el host de S3 y por `/_next/image`, registrar bytes, solicitudes y LCP. Abrir y cerrar el zoom, reproducir un video y verificar que se pause al salir del área visible. Medir CPU y caché del optimizador de Next donde esté alojado el frontend.

## Medición local de peso

Se ejecutó el procesador de imágenes actualizado sobre las cuatro fotografías `public/marketing/moderno*`. La comparación aísla la elección que hace la cuadrícula de galería con el mismo backend en ambos escenarios. Los bytes corresponden a los archivos reales codificados y excluyen encabezados HTTP.

| Fotografía | URL de tamaño completo antes | URL de miniatura después |
| --- | ---: | ---: |
| moderno-buffet-valencia.jpeg | 47,368 B | 8,932 B |
| moderno-mesa-alicia.jpeg | 10,530 B | 8,734 B |
| moderno-mesa-hannia.jpeg | 29,562 B | 24,346 B |
| moderno-mesa-nala.jpg | 11,542 B | 9,636 B |
| **Total** | **99,002 B** | **51,648 B** |

El ahorro observado en esta muestra fue de **47,354 B**. Para reproducirlo, importar `process_image` desde `safeEasyBackEnd/app/services/image_processor.py`, con Pillow y FastAPI instalados, llamar a `process_image(path.read_bytes())` para cada uno de los cuatro archivos y sumar `len(main.content)` y `len(thumbnail.content)`. El número de fotos de la grilla es el mismo. El carrusel de portada monta la primera diapositiva y añade las siguientes al rotar. Las cantidades de solicitudes efectivas, la precarga de video por navegador, el LCP y la caché entre visitas están pendientes de medición en navegador.

## Flutter

- En tarjetas y resultados, usar `thumbnail_url` cuando el endpoint lo expone y recurrir a `image` si falta. En el detalle usar el tamaño completo.
- Para `ProductMedia`, usar `url` como fuente del video, `thumbnail_url` opcional como póster o miniatura según `type`, y respetar `position` e `is_primary`. El backend conserva la extensión y el tipo de los archivos históricos.
- Para la portada del proveedor, usar `header_video_thumbnail` como póster si está presente. El endpoint de demos puede omitir ese valor. Conservar `image`, `image_movil`, `thumbnail` y `thumbnail_movil` del carrusel.
- Galería `image_url` y `thumbnail_url`. Menú `image_url` e `image_thumbnail_url`. Publicidad `image_desktop` e `image_mobile`.
- Mantener los campos multipart actuales y entregar el archivo original. Aplicar formatos, límites por módulo y estados de carga mientras termina la petición. El contrato inspeccionado carece de estado de procesamiento consultable.

## Verificación

- `git diff --check` y `tsc --noEmit --incremental false` terminaron sin errores.
- `npm run lint` terminó sin errores. ESLint reportó advertencias del proyecto y de algunas áreas modificadas, incluidas etiquetas de imagen directa.
- La compilación de producción con Webpack se verificó con respuestas locales de prueba para Google Fonts. La compilación que usa Google Fonts en red quedó bloqueada por DNS. Los ajustes de compilación se usaron solo en la verificación local.
- El entorno restringe la apertura de un servidor local y la resolución DNS de Drooopy. Quedó pendiente comprobar los flujos funcionales autenticados, la compatibilidad visual en navegador y las métricas de transferencia de la aplicación completa.

## Archivos modificados

- `docs/multimedia.md`
- `next.config.ts`
- `src/app/admin/products/page.tsx`
- `src/app/client/favorites/page.tsx`
- `src/app/demos/[slug]/productos/[productSlug]/page.tsx`
- `src/app/empresas/[slug]/SupplierPageClient.tsx`
- `src/app/product/[slug]/similar/page.tsx`
- `src/components/AdsCarousel.tsx`
- `src/components/HomeRecommendedRow.tsx`
- `src/components/ProductCard.tsx`
- `src/components/RecommendedExplorer.tsx`
- `src/components/RecommendedProducts.tsx`
- `src/components/SimilarProductsModal.tsx`
- `src/components/admin/ProductForm.tsx`
- `src/components/admin/SupplierForm.tsx`
- `src/components/admin/menu/MenuWizard.tsx`
- `src/components/cart/ProductCartSection.tsx`
- `src/components/home/HomeFeaturedProducts.tsx`
- `src/components/product/ProductDetailClient.tsx`
- `src/components/recommendations/RecommendationsSection.tsx`
- `src/components/sell/wizard/StepCarousel.tsx`
- `src/components/sell/wizard/StepSupplier.tsx`
- `src/components/supplier/DirectoryGallerySection.tsx`
- `src/components/supplier/SupplierProductCarousel.tsx`
- `src/components/ui/FileUpload.tsx`
- `src/components/ui/MediaVideo.tsx`
- `src/components/ui/MultiFileUpload.tsx`
- `src/lib/adValidation.ts`
- `src/lib/demoProfile.ts`
- `src/lib/errorMessages.ts`
- `src/lib/mediaUpload.ts`
- `src/lib/products.ts`
- `src/services/menuService.ts`
- `src/services/supplierGalleryService.ts`
- `src/types/supplierGallery.ts`
