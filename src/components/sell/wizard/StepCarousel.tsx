'use client';

import { IMAGE_ACCEPT, VIDEO_ACCEPT, validateImageUpload, validateVideoUpload } from "@/lib/mediaUpload";
import MediaVideo from "@/components/ui/MediaVideo";
import { translateMediaError } from "@/lib/errorMessages";
import { useState, useEffect, useRef } from 'react';
import { Trash2, Edit2, X, Video, Image as ImageIcon, Loader2, Monitor, Smartphone, Lightbulb, Camera, Scan, Type, ChevronDown } from 'lucide-react';
import FileUpload from '@/components/ui/FileUpload';
import { fetchWithAuth } from '@/lib/api';

interface StepCarouselProps {
  supplierId: number;
  slug?: string;
  token: string;
  onNext: () => void;
  onSaved?: () => void;
  compact?: boolean;
  autoSaveMedia?: boolean;
}

interface CarouselItem {
  id: number;
  title: string;
  description: string;
  image_url?: string;
  url?: string;
  path?: string;
  image?: string;
  thumbnail?: string;
  image_movil?: string;
  thumbnail_movil?: string;
}

const carouselSubmissionsInFlight = new Set<string>();
const recentCarouselSubmissions = new Map<string, number>();
const DUPLICATE_SUBMISSION_WINDOW_MS = 15_000;

const getCarouselSubmissionKey = (supplierId: number, editingId: number | null, file: File) =>
  `${supplierId}:${editingId ?? "new"}:${file.size}:${file.lastModified}:${file.name}`;

const isRecentCarouselSubmission = (key: string) => {
  const now = Date.now();
  for (const [storedKey, expiresAt] of recentCarouselSubmissions) {
    if (expiresAt <= now) recentCarouselSubmissions.delete(storedKey);
  }
  return carouselSubmissionsInFlight.has(key) || (recentCarouselSubmissions.get(key) ?? 0) > now;
};

export default function StepCarousel({ supplierId, slug, token, onSaved, compact = false, autoSaveMedia = false }: StepCarouselProps) {
  const submitInFlightRef = useRef(false);
  const [items, setItems] = useState<CarouselItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [fetching, setFetching] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // New State for Media Type Toggle
  const [activeTab, setActiveTab] = useState<'image' | 'video'>('image');
  const [headerVideo, setHeaderVideo] = useState<File | null>(null);
  const [savedVideoPoster, setSavedVideoPoster] = useState<string | null>(null);
  const [savedVideoUrl, setSavedVideoUrl] = useState<string | null>(null);
  const [isVideoLoading, setIsVideoLoading] = useState(false);
  const [isDeletingVideo, setIsDeletingVideo] = useState(false);

  // Form State (Carousel)
  const [editingId, setEditingId] = useState<number | null>(null);
  const [image, setImage] = useState<File | null>(null);
  const [currentImageUrl, setCurrentImageUrl] = useState<string | null>(null);

  const toRecord = (value: unknown) =>
    value && typeof value === "object" ? (value as Record<string, unknown>) : null;

  const pickCarouselImageUrl = (item: CarouselItem) =>
    item.thumbnail || item.image_url || item.url || item.path || item.image || null;

  const normalizeCarouselItem = (value: unknown): CarouselItem | null => {
    const rec = toRecord(value);
    if (!rec) return null;

    const imageValue =
      rec.image_url ??
      rec.imageUrl ??
      rec.image ??
      rec.url ??
      rec.path ??
      rec.thumbnail ??
      rec.file_url ??
      rec.fileUrl;
    if (typeof imageValue !== "string" || !imageValue.trim()) return null;

    return {
      id: Number(rec.id ?? rec.carousel_id ?? rec.carouselId ?? Date.now()),
      title: typeof rec.title === "string" ? rec.title : "",
      description: typeof rec.description === "string" ? rec.description : "",
      image_url: typeof rec.image_url === "string" ? rec.image_url : undefined,
      url: typeof rec.url === "string" ? rec.url : undefined,
      path: typeof rec.path === "string" ? rec.path : undefined,
      image: typeof rec.image === "string" ? rec.image : undefined,
      thumbnail: typeof rec.thumbnail === "string" ? rec.thumbnail : undefined,
      image_movil:
        typeof rec.image_movil === "string"
          ? rec.image_movil
          : typeof rec.image_mobile === "string"
            ? rec.image_mobile
            : undefined,
      thumbnail_movil:
        typeof rec.thumbnail_movil === "string"
          ? rec.thumbnail_movil
          : typeof rec.mobile_thumbnail === "string"
            ? rec.mobile_thumbnail
            : undefined,
    };
  };

  const parseCarouselItems = (payload: unknown, depth = 0): CarouselItem[] => {
    if (depth > 4 || payload == null) return [];

    if (Array.isArray(payload)) {
      return payload
        .map(normalizeCarouselItem)
        .filter((item): item is CarouselItem => item !== null);
    }

    const root = toRecord(payload);
    if (!root) return [];

    const keys = [
      "carousel_images",
      "carouselImages",
      "carousel",
      "images",
      "items",
      "results",
      "data",
      "result",
      "supplier",
    ];

    for (const key of keys) {
      const found = parseCarouselItems(root[key], depth + 1);
      if (found.length > 0) return found;
    }

    const single = normalizeCarouselItem(root);
    return single ? [single] : [];
  };

  const parseSupplierHeader = (payload: unknown) => {
    const root = toRecord(payload);
    const data = toRecord(root?.data) ?? toRecord(root?.supplier) ?? root;
    return {
      headerMediaType: typeof data?.header_media_type === "string" ? data.header_media_type : null,
      videoPoster: typeof data?.header_video_thumbnail === "string" ? data.header_video_thumbnail : null,
      headerVideo: typeof data?.header_video === "string" ? data.header_video : null,
    };
  };

  const fetchItems = async () => {
    setFetching(true);
    try {
      const urls = [
        `/api/suppliers/me`,
        `/api/suppliers/${supplierId}`,
        `/api/suppliers/${supplierId}/`,
        `/api/backend/suppliers/${supplierId}`,
        `/api/backend/suppliers/${supplierId}/`,
        ...(slug
          ? [
              `/api/suppliers/${encodeURIComponent(slug)}`,
              `/api/suppliers/${encodeURIComponent(slug)}/`,
              `/api/backend/suppliers/${encodeURIComponent(slug)}`,
              `/api/backend/suppliers/${encodeURIComponent(slug)}/`,
            ]
          : []),
      ];

      for (const url of urls) {
        const res = await fetchWithAuth(url);
        if (!res.ok) continue;

        const data: unknown = await res.json().catch(() => null);
        if (url === "/api/suppliers/me" && Number(toRecord(data)?.id) !== supplierId) continue;
        const carouselItems = parseCarouselItems(data);
        setItems(carouselItems);

        const { headerMediaType, headerVideo, videoPoster } = parseSupplierHeader(data);
        if (headerMediaType === 'video') {
          setActiveTab('video');
        } else if (headerMediaType === 'image') {
          setActiveTab('image');
        }
        setSavedVideoUrl(headerVideo);
        setSavedVideoPoster(videoPoster);
        return;
      }
    } catch (e) {
      console.warn("Error fetching carousel items", e);
    } finally {
      setFetching(false);
    }
  };

  useEffect(() => {
    if (slug || supplierId) {
      fetchItems();
    }
  }, [slug, supplierId]);

  const getImageUrl = (path: string | null) => {
    if (!path) return '/placeholder.png';
    if (path.startsWith('http') || path.startsWith('data:')) return path;
    
    // Use the env var or fallback
    const baseUrl = (process.env.NEXT_PUBLIC_API_BASE_URL || '/api').replace(/\/$/, '');
    
    // Remove leading slash for consistency
    let cleanPath = path.startsWith('/') ? path.substring(1) : path;
    
    // If path doesn't start with static, assume it needs it (common in FastAPI/backend setups)
    // Also check if it's already a full URL or if it's a relative path from static
    if (!cleanPath.startsWith('static/') && !cleanPath.startsWith('http')) {
        cleanPath = `static/${cleanPath}`;
    }
    
    return `${baseUrl}/${cleanPath}`;
  };

  const handleTabChange = async (tab: 'image' | 'video') => {
    if (tab === activeTab) return;
    const previousTab = activeTab;
    setActiveTab(tab);
    setError(null);
    try {
        const formData = new FormData();
        formData.append('header_media_type', tab);
        
        const response = await fetchWithAuth(`/api/suppliers/${supplierId}`, {
            method: 'PUT',
            body: formData
        });
        if (!response.ok) throw new Error('No se pudo cambiar el tipo de encabezado.');
        onSaved?.();
    } catch (e) {
        setActiveTab(previousTab);
        setError(e instanceof Error ? e.message : 'No se pudo cambiar el tipo de encabezado.');
        console.warn("Error updating media type preference", e);
    }
  };

  const saveVideo = async (file: File) => {
    if (submitInFlightRef.current) return;

    submitInFlightRef.current = true;
    
    setIsVideoLoading(true);
    setError(null);
    try {
        const formData = new FormData();
        formData.append('header_media_type', 'video');
        formData.append('header_video', file);
        const res = await fetchWithAuth(`/api/suppliers/${supplierId}`, {
            method: 'PUT',
            body: formData
        });
        
        if (res.ok) {
            const data = await res.json().catch(() => null);
            const { headerVideo, videoPoster } = parseSupplierHeader(data);
            setSavedVideoUrl(headerVideo);
            setSavedVideoPoster(videoPoster);
            setHeaderVideo(null); // Clear file input
            // Optionally fetchItems to refresh everything
            await fetchItems();
            onSaved?.();
        } else {
            const errorData = await res.json().catch(() => ({}));
            console.warn("Video upload error data:", errorData);
            
            let errorMessage = 'Error al subir video';

            // Check for proxy debug info first
            if (errorData.backend_response) {
                try {
                    // backend_response might be a JSON string or object
                    const backendError = typeof errorData.backend_response === 'string' 
                        ? JSON.parse(errorData.backend_response) 
                        : errorData.backend_response;
                    
                    if (backendError.detail) {
                         errorMessage = typeof backendError.detail === 'string' 
                            ? backendError.detail 
                            : JSON.stringify(backendError.detail);
                    } else if (backendError.message) {
                        errorMessage = backendError.message;
                    } else {
                        errorMessage = typeof errorData.backend_response === 'string' 
                            ? errorData.backend_response 
                            : JSON.stringify(errorData.backend_response);
                    }
                } catch (e) {
                    // If parsing backend_response fails, just use it as string
                    errorMessage = String(errorData.backend_response);
                }
            } 
            // Fallback to standard error fields
            else if (errorData.detail) {
                errorMessage = typeof errorData.detail === 'string' ? errorData.detail : JSON.stringify(errorData.detail);
            } else if (errorData.message) {
                errorMessage = errorData.message;
            }

            throw new Error(translateMediaError(errorMessage));
        }
    } catch (e: unknown) {
        setError(e instanceof Error ? e.message : "Error al subir video");
    } finally {
        submitInFlightRef.current = false;
        setIsVideoLoading(false);
    }
  };

  const handleVideoSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (headerVideo) void saveVideo(headerVideo);
  };

  const handleVideoChange = (file: File | null) => {
    setHeaderVideo(file);
    if (file && autoSaveMedia) void saveVideo(file);
  };

  const handleDeleteHeaderVideo = async () => {
    if (!savedVideoUrl) return;
    if (!window.confirm("¿Deseas eliminar el video de encabezado actual?")) return;

    setIsDeletingVideo(true);
    setError(null);
    try {
      const res = await fetchWithAuth(`/api/suppliers/${supplierId}/header-video`, {
        method: "DELETE",
        headers: { Accept: "application/json" },
      });

      if (!res.ok) {
        const data: unknown = await res.json().catch(() => ({}));
        const rec = data && typeof data === "object" ? (data as Record<string, unknown>) : {};
        const message =
          (typeof rec.detail === "string" && rec.detail) ||
          (typeof rec.message === "string" && rec.message) ||
          `Error al eliminar video (${res.status})`;
        throw new Error(message);
      }

      setSavedVideoUrl(null);
      setSavedVideoPoster(null);
      setHeaderVideo(null);
      await fetchItems();
      onSaved?.();
    } catch (err: unknown) {
      const message =
        err && typeof err === "object" && "message" in err && typeof (err as Record<string, unknown>).message === "string"
          ? String((err as Record<string, unknown>).message)
          : "No se pudo eliminar el video.";
      setError(message);
    } finally {
      setIsDeletingVideo(false);
    }
  };

  const handleEdit = (item: CarouselItem) => {
    setEditingId(item.id);
    setCurrentImageUrl(getImageUrl(pickCarouselImageUrl(item)));
    setImage(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleCancelEdit = () => {
    setEditingId(null);
    setImage(null);
    setCurrentImageUrl(null);
  };

  const handleImageChange = (file: File | null) => {
    setImage(file);
    if (file) {
      setError(null);
      if (autoSaveMedia) void saveImage(file, editingId);
    }
  };

  const saveImage = async (file: File, itemId: number | null) => {
    if (!itemId && items.length >= 3) {
      setError("Solo puedes subir hasta 3 imágenes.");
      return;
    }

    const submissionKey = getCarouselSubmissionKey(supplierId, itemId, file);
    if (isRecentCarouselSubmission(submissionKey)) {
      setError("Esta imagen ya se está procesando. Espera un momento antes de volver a intentarlo.");
      return;
    }
    if (submitInFlightRef.current) return;

    submitInFlightRef.current = true;
    carouselSubmissionsInFlight.add(submissionKey);
    recentCarouselSubmissions.set(submissionKey, Date.now() + DUPLICATE_SUBMISSION_WINDOW_MS);
    
    setLoading(true);
    setError(null);

    try {
      const formData = new FormData();
      formData.append('image', file);

      const url = itemId
        ? `/api/suppliers/carousel/${itemId}`
        : `/api/suppliers/${supplierId}/carousel`;
      
      const method = itemId ? 'PUT' : 'POST';

      const res = await fetchWithAuth(url, {
        method: method,
        body: formData,
        headers: {
          "X-Idempotency-Key": `carousel-${supplierId}-${itemId ?? "new"}-${file.size}-${file.lastModified}`,
        },
        retryOnAuthFailure: false,
      });

      if (!res.ok) {
        let errorMessage = `Error al ${itemId ? 'actualizar' : 'crear'} elemento`;
        try {
          const errorData = await res.json();
          console.warn("Error response data:", errorData);

          // Check for proxy debug info first
          if (errorData.backend_response) {
            try {
                // backend_response might be a JSON string or object
                const backendError = typeof errorData.backend_response === 'string' 
                    ? JSON.parse(errorData.backend_response) 
                    : errorData.backend_response;
                
                if (backendError.detail) {
                     errorMessage = typeof backendError.detail === 'string' 
                        ? backendError.detail 
                        : JSON.stringify(backendError.detail);
                } else if (backendError.message) {
                    errorMessage = backendError.message;
                } else {
                    errorMessage = typeof errorData.backend_response === 'string' 
                        ? errorData.backend_response 
                        : JSON.stringify(errorData.backend_response);
                }
            } catch (e) {
                // If parsing backend_response fails, just use it as string
                errorMessage = String(errorData.backend_response);
            }
          } 
          // Fallback to standard error fields
          else if (errorData.detail) {
            errorMessage = typeof errorData.detail === 'string' ? errorData.detail : JSON.stringify(errorData.detail);
          } else if (errorData.message) {
            errorMessage = errorData.message;
          }
        } catch (e) {
          // If not JSON, try text
          const textError = await res.text().catch(() => null);
          if (textError) errorMessage = textError;
        }
        throw new Error(translateMediaError(errorMessage));
      }

      const savedPayload: unknown = await res.json().catch(() => null);
      const savedItems = parseCarouselItems(savedPayload);
      if (savedItems.length > 0) {
        setItems((prev) => {
          if (itemId) {
            return prev.map((item) => (item.id === itemId ? { ...item, ...savedItems[0] } : item));
          }
          const exists = prev.some((item) => item.id === savedItems[0].id);
          return exists ? prev : [...prev, savedItems[0]].slice(0, 3);
        });
      }

      // Siempre refrescamos desde el backend para tener lo mismo que /suppliers/{id}
      await fetchItems();
      onSaved?.();
      
      // Reset formulario y salir de edición para permitir seguir editando otros
      handleCancelEdit();
      
    } catch (err: unknown) {
      recentCarouselSubmissions.delete(submissionKey);
      const message = err instanceof Error ? err.message : "Ocurrió un error al guardar";
      setError(
        /abort|timeout|timed out/i.test(message)
          ? "La imagen está tardando más de lo esperado. Inténtalo nuevamente en un momento."
          : message,
      );
    } finally {
      carouselSubmissionsInFlight.delete(submissionKey);
      submitInFlightRef.current = false;
      setLoading(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (image) void saveImage(image, editingId);
    else setError("Selecciona una imagen para continuar.");
  };

  const handleDelete = async (itemId: number) => {
    if (!confirm('¿Eliminar esta imagen? Esta acción no se puede deshacer.')) return;
    
    try {
      // Updated to match the requested endpoint structure: DELETE /suppliers/carousel/{carousel_id}
      const res = await fetchWithAuth(`/api/suppliers/carousel/${itemId}`, {
        method: 'DELETE',
      });
      
      if (!res.ok) {
        throw new Error(`No se pudo eliminar la imagen (${res.status}).`);
      }

      await fetchItems();
      onSaved?.();
      if (editingId === itemId) {
        handleCancelEdit();
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "No se pudo eliminar la imagen.");
    }
  };

  return (
    <div className={compact ? "w-full min-w-0" : "mx-auto w-full min-w-0 max-w-4xl"}>
      <div className="mb-6 text-center">
        <h2 className={`font-[family-name:var(--font-varela-round)] text-[#004e28] ${compact ? "text-xl" : "text-2xl"}`}>Encabezado de la empresa</h2>
        <p className="mt-2 text-sm text-gray-500">Selecciona el tipo de contenido que quieres mostrar en la parte superior de tu perfil.</p>
      </div>
      
      {/* Type Toggle */}
      {autoSaveMedia && (loading || isVideoLoading) && <p role="status" className="mb-3 flex items-center gap-2 text-sm font-medium text-[#004e28]"><Loader2 size={16} className="animate-spin" />{isVideoLoading ? "Guardando video…" : "Guardando imagen…"}</p>}
      <div className="mb-8 flex justify-center">
        <div className={`rounded-xl bg-gray-100 p-1 ${compact ? "grid w-full grid-cols-2" : "grid w-full grid-cols-2 sm:inline-flex sm:w-auto"}`}>
            <button
                onClick={() => void handleTabChange('video')}
                disabled={loading || isVideoLoading}
                className={`flex min-h-11 min-w-0 items-center justify-center gap-2 rounded-lg py-2.5 text-sm font-medium transition-all ${compact ? "px-2" : "px-2 sm:px-6"} ${
                    activeTab === 'video'
                        ? 'bg-white text-primary shadow-sm'
                        : 'text-gray-500 hover:text-gray-700'
                }`}
            >
                <Video size={18} />
                {compact ? "Video" : "Usar video"}
            </button>
            <button
                onClick={() => void handleTabChange('image')}
                disabled={loading || isVideoLoading}
                className={`flex min-h-11 min-w-0 items-center justify-center gap-2 rounded-lg py-2.5 text-sm font-medium transition-all ${compact ? "px-2" : "px-2 sm:px-6"} ${
                    activeTab === 'image'
                        ? 'bg-white text-primary shadow-sm'
                        : 'text-gray-500 hover:text-gray-700'
                }`}
            >
                <ImageIcon size={18} />
                {compact ? "Imágenes" : "Usar imágenes (carrusel)"}
            </button>
        </div>
      </div>

      {activeTab === 'video' ? (
        /* Video Section */
        <div className={`mb-8 rounded-xl border border-gray-200 bg-gray-50 transition-all ${compact ? "p-4" : "p-6"}`}>
             <h3 className="font-bold text-lg text-primary mb-4">
                Video de Encabezado
             </h3>
             <p className="text-gray-600 mb-6 text-sm">
                Sube un video corto y claro para presentar tu negocio.
             </p>

             {error && <div className="text-red-500 mb-4 bg-red-50 p-3 rounded-lg border border-red-100">{error}</div>}

             <form id="video-form" onSubmit={handleVideoSubmit} className="space-y-6">
                <FileUpload
                    label={savedVideoUrl ? "Cambiar Video Actual" : "Subir Video"}
                    value={headerVideo}
                    onChange={handleVideoChange}
                    disabled={isVideoLoading}
                    accept={VIDEO_ACCEPT}
                    validateFile={(file) => validateVideoUpload(file, 20)}
                    helperText="MP4, MOV o WebM. Máximo 20 MB. Duración sugerida: 8 a 15 segundos."
                />
                
                {savedVideoUrl && !headerVideo && (
                    <div className="mt-4 rounded-lg border border-blue-100 bg-blue-50 p-4">
                        <div className={`mb-3 flex flex-col gap-3 ${compact ? "" : "sm:flex-row sm:items-center sm:justify-between"}`}>
                          <div>
                            <p className="text-sm text-blue-800 font-medium">Video Actual:</p>
                            <p className="text-xs text-blue-700/70">Procura que sea breve y que el elemento principal se vea claramente.</p>
                          </div>
                          <button
                            type="button"
                            onClick={handleDeleteHeaderVideo}
                            disabled={isDeletingVideo}
                            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-red-200 bg-white px-3 py-2 text-sm font-semibold text-red-600 transition-colors hover:bg-red-50 disabled:opacity-60"
                          >
                            {isDeletingVideo ? <Loader2 size={16} className="animate-spin" /> : <Trash2 size={16} />}
                            Eliminar video
                          </button>
                        </div>
                        <MediaVideo
                            key={savedVideoUrl}
                            src={getImageUrl(savedVideoUrl)}
                            poster={savedVideoPoster ? getImageUrl(savedVideoPoster) : undefined}
                            className="w-full max-h-64 rounded-lg bg-black object-contain"
                        />
                    </div>
                )}
             </form>
        </div>
      ) : (
        /* Carousel Section (Existing) */
        <>
            {/* Upload Form */}
            <div className={`mb-8 rounded-xl border border-gray-200 bg-gray-50 transition-all ${compact ? "p-4" : "p-6"}`}>
                <div className={`mb-4 flex gap-3 ${compact ? "flex-col items-start" : "flex-col items-start sm:flex-row sm:items-center sm:justify-between"}`}>
                <h3 className="font-bold text-lg text-primary">
                    {editingId ? 'Editar Imagen' : 'Agregar Nueva Imagen'}
                </h3>
                {editingId && (
                    <button 
                    onClick={handleCancelEdit}
                    className="text-sm text-gray-500 hover:text-gray-700 flex items-center gap-1"
                    >
                    <X size={16} /> Cancelar Edición
                    </button>
                )}
                </div>

                <p className="text-gray-600 mb-6 text-sm">
                    Destaca tu negocio con fotografías de calidad. Puedes subir hasta 3 imágenes que se mostrarán automáticamente en la portada de tu perfil.
                </p>
                
                {error && <div className="text-red-500 mb-4 bg-red-50 p-3 rounded-lg border border-red-100">{error}</div>}
                
                <form id="image-form" onSubmit={handleSubmit} className="grid grid-cols-1 gap-5">
                <div className="mx-auto w-full max-w-2xl">
                    <div className="mb-5 rounded-xl border border-[#004e28]/10 bg-[#f0f7f1] p-4 text-sm leading-relaxed text-black">
                        <h4 className="mb-3 flex items-start gap-2 font-semibold text-[#004e28]">
                            <Lightbulb size={18} className="mt-0.5 shrink-0 text-[#168e00]" aria-hidden="true" />
                            Recomendaciones para tus imágenes
                        </h4>
                        <div className={`flex flex-col gap-3 ${compact ? "" : "sm:flex-row sm:items-start sm:justify-between"}`}>
                            <p className="flex min-w-0 items-start gap-2">
                                <Monitor size={18} className="mt-0.5 shrink-0 text-[#168e00]" aria-hidden="true" />
                                <span><strong className="font-semibold text-[#004e28]">Tamaño recomendado:</strong> 2100 × 740 píxeles para una mejor presentación en computadora.</span>
                            </p>
                            <span className="shrink-0 self-start rounded-md bg-white px-2.5 py-1 text-xs font-medium text-[#004e28]">
                                Máximo 5 MB por imagen
                            </span>
                        </div>
                        <details open className="group mt-3 border-t border-[#004e28]/10 pt-1">
                            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded-md font-medium text-[#004e28] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#168e00] focus-visible:ring-offset-2 [&::-webkit-details-marker]:hidden">
                                Consejos para tus imágenes
                                <ChevronDown size={16} className="shrink-0 transition-transform group-open:rotate-180" aria-hidden="true" />
                            </summary>
                            <ul className="mt-1 space-y-3 pb-1">
                                <li className="flex items-start gap-2">
                                    <Smartphone size={18} className="mt-0.5 shrink-0 text-[#168e00]" aria-hidden="true" />
                                    <span><strong className="font-semibold text-[#004e28]">Adaptación a celular:</strong> Drooopy genera automáticamente una versión vertical de la imagen, de hasta 1080 × 1350 píxeles, según la resolución original.</span>
                                </li>
                                <li className="flex items-start gap-2">
                                    <Camera size={18} className="mt-0.5 shrink-0 text-[#168e00]" aria-hidden="true" />
                                    <span><strong className="font-semibold text-[#004e28]">Fotografías de calidad:</strong> utiliza imágenes nítidas, bien iluminadas y relacionadas con los productos, servicios o instalaciones de tu negocio.</span>
                                </li>
                                <li className="flex items-start gap-2">
                                    <Type size={18} className="mt-0.5 shrink-0 text-[#168e00]" aria-hidden="true" />
                                    <span><strong className="font-semibold text-[#004e28]">Evita textos y logotipos:</strong> el nombre, logotipo y descripción de tu empresa ya aparecen automáticamente sobre las fotografías.</span>
                                </li>
                                <li className="flex items-start gap-2">
                                    <Scan size={18} className="mt-0.5 shrink-0 text-[#168e00]" aria-hidden="true" />
                                    <span><strong className="font-semibold text-[#004e28]">Cuida los elementos importantes:</strong> evita colocar rostros u objetos relevantes cerca de los extremos, ya que las imágenes pueden recortarse al adaptarse a diferentes pantallas.</span>
                                </li>
                            </ul>
                        </details>
                    </div>
                    <FileUpload
                        key={`cover-${editingId ?? 'new'}`}
                        label={currentImageUrl ? "Cambiar imagen (opcional)" : "Agregar imagen"}
                        value={image}
                        onChange={handleImageChange}
                        accept={IMAGE_ACCEPT}
                        validateFile={validateImageUpload}
                        currentImageUrl={currentImageUrl}
                        removeBehavior="clear_selection"
                        disabled={loading || (!editingId && items.length >= 3)}
                        helperText=""
                    />
                    <p className="mt-3 text-xs leading-relaxed text-gray-600">
                        Formatos permitidos: JPG, PNG o WebP. Tamaño máximo: 5 MB por imagen.
                    </p>
                    <p className="mt-2 flex items-start gap-2 text-xs leading-relaxed text-gray-600">
                        <Smartphone size={16} className="mt-0.5 shrink-0 text-[#168e00]" aria-hidden="true" />
                        <span>No necesitas subir una imagen adicional para celular. Drooopy se encarga de adaptarla automáticamente.</span>
                    </p>
                </div>
                {!editingId && items.length >= 3 && (
                    <div className="md:col-span-2 text-center mt-2">
                    <span className="text-sm text-amber-600 bg-amber-50 px-3 py-1 rounded-full">
                        Máximo 3 imágenes alcanzado.
                    </span>
                    </div>
                )}
                </form>
            </div>

            {/* List */}
            <div className="space-y-4 mb-8">
                {fetching ? (
                <div className="flex justify-center py-8">
                    <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div>
                </div>
                ) : items.length === 0 ? (
                <div className="text-center py-12 bg-gray-50 rounded-xl border border-dashed border-gray-300">
                    <p className="text-gray-400">No hay imágenes subidas aún.</p>
                </div>
                ) : (
                <div className={`grid grid-cols-1 gap-6 ${compact ? "" : "lg:grid-cols-2"}`}>
                    {items.map((item) => (
                    <div 
                        key={item.id} 
                        className={`relative border rounded-2xl overflow-hidden flex flex-col shadow-sm hover:shadow-md transition-all bg-white ${
                        editingId === item.id ? 'ring-2 ring-primary border-primary' : 'border-gray-200'
                        }`}
                    >
                        <div className="bg-gray-100 p-2">
                          <figure className="min-w-0">
                            <div className="relative h-44 overflow-hidden rounded-xl bg-gray-200">
                              <img
                                src={getImageUrl(pickCarouselImageUrl(item))}
                                alt={item.title ? `Imagen de ${item.title}` : "Imagen destacada del negocio"}
                                className="h-full w-full object-cover"
                              />
                            </div>
                          </figure>
                        </div>
                        
                        <div className="p-5 flex-grow">
                        {item.title && item.title.trim() !== '' && item.title.trim().toLowerCase() !== 'string' && (
                            <h4 className="font-bold text-gray-800 text-lg mb-1">{item.title}</h4>
                        )}
                        {item.description && item.description.trim() !== '' && item.description.trim().toLowerCase() !== 'string' && (
                            <p className="text-sm text-gray-600 line-clamp-2">{item.description}</p>
                        )}
                        </div>
                        
                        <div className="grid grid-cols-2 gap-2 border-t border-gray-100 px-4 py-3">
                        <button 
                            type="button"
                            onClick={() => handleEdit(item)}
                            className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-lg border border-gray-200 px-3 py-2 text-sm font-semibold text-[#004e28] transition-colors hover:bg-gray-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#168e00] focus-visible:ring-offset-2"
                        >
                            <Edit2 size={16} aria-hidden="true" />
                            Editar
                        </button>
                        <button 
                            type="button"
                            onClick={() => handleDelete(item.id)}
                            className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-lg border border-red-200 px-3 py-2 text-sm font-semibold text-red-600 transition-colors hover:bg-red-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 focus-visible:ring-offset-2"
                        >
                            <Trash2 size={16} aria-hidden="true" />
                            Eliminar
                        </button>
                        </div>
                    </div>
                    ))}
                </div>
                )}
            </div>
        </>
      )}

      {!autoSaveMedia && <div className={`gap-3 border-t border-gray-100 pt-4 ${compact ? "grid grid-cols-1" : "flex flex-col sm:flex-row sm:justify-end"}`}>
        {activeTab === 'image' && editingId && (
            <button 
                type="button"
                onClick={handleCancelEdit}
                className={`${compact ? "w-full" : "w-full sm:w-auto"} min-h-11 rounded-xl border border-gray-200 bg-white px-6 py-2 text-gray-600 transition-colors hover:bg-gray-50`}
            >
                Cancelar
            </button>
        )}
        <button
          type="submit"
          form={activeTab === 'video' ? 'video-form' : 'image-form'}
          aria-busy={activeTab === 'video' ? isVideoLoading : loading}
          disabled={activeTab === 'video' ? (isVideoLoading || !headerVideo) : (loading || (!editingId && items.length >= 3))}
          className={`${compact ? "w-full justify-center" : "w-full justify-center sm:w-auto"} flex min-h-11 items-center gap-2 rounded-lg bg-primary px-8 py-3 font-bold text-white shadow-md transition-all hover:bg-primary/90 disabled:opacity-50`}
        >
          {(activeTab === 'video' ? isVideoLoading : loading) ? (
            <>
              <Loader2 className="animate-spin" size={20} />
              {activeTab === 'video' ? 'Procesando video...' : 'Procesando imagen...'}
            </>
          ) : (
            "Guardar"
          )}
        </button>
      </div>}
    </div>
  );
}
