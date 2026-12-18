"use client";

import Image from "next/image";
import { useCallback, useEffect, useRef, useState } from "react";
import { Edit2, Images, Loader2, Plus, Trash2, Upload } from "lucide-react";
import { ServiceForm } from "@/components/admin/ServiceForm";
import { supplierGalleryService } from "@/services/supplierGalleryService";
import { servicesService } from "@/services/servicesService";
import { subscriptionsService } from "@/services/subscriptionsService";
import type { SupplierGalleryImage } from "@/types/supplierGallery";
import type { SupplierService } from "@/types/services";

const acceptedTypes = new Set(["image/jpeg", "image/png", "image/webp"]);
const maxImageSize = 8 * 1024 * 1024;

export function DirectoryGalleryEditor({ supplierId, ownSupplier, onChanged }: { supplierId: number; ownSupplier: boolean; onChanged: () => void }) {
  const [images, setImages] = useState<SupplierGalleryImage[]>([]);
  const [limit, setLimit] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await supplierGalleryService.listMine(supplierId);
      setImages([...list].sort((a, b) => a.position - b.position));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudo cargar la galería.");
    } finally {
      setLoading(false);
    }
  }, [supplierId]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (!ownSupplier) return;
    let cancelled = false;
    void subscriptionsService.getMySubscription().then((subscription) => {
      if (!cancelled) setLimit(subscription?.plan?.max_gallery_images ?? null);
    }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [ownSupplier]);

  const remaining = limit === null ? null : Math.max(0, limit - images.length);
  const busy = loading || uploading || deletingId !== null;

  const upload = async (files: File[]) => {
    if (busy || files.length === 0) return;
    setMessage(null);
    const invalid = files.find((file) => !acceptedTypes.has(file.type) || file.size > maxImageSize);
    if (invalid) {
      setError("Usa imágenes JPG, PNG o WebP de hasta 8 MB cada una.");
      return;
    }
    if (files.length > 10 || (remaining !== null && files.length > remaining)) {
      setError(remaining !== null ? `Tu plan tiene ${remaining} espacios disponibles.` : "Puedes subir hasta 10 imágenes a la vez.");
      return;
    }
    setUploading(true);
    setError(null);
    try {
      const result = await supplierGalleryService.upload(supplierId, files);
      if (result.limit !== null) setLimit(result.limit);
      await load();
      setMessage(`${files.length} imagen${files.length === 1 ? "" : "es"} subida${files.length === 1 ? "" : "s"}.`);
      onChanged();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudieron subir las imágenes.");
    } finally {
      setUploading(false);
    }
  };

  const remove = async (image: SupplierGalleryImage) => {
    if (!window.confirm("¿Eliminar esta imagen de la galería?")) return;
    setDeletingId(image.id);
    setError(null);
    try {
      await supplierGalleryService.remove(supplierId, image.id);
      setImages((current) => current.filter((item) => item.id !== image.id));
      setMessage("Imagen eliminada.");
      onChanged();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudo eliminar la imagen.");
    } finally {
      setDeletingId(null);
    }
  };

  return <div className="space-y-4">
    <div><h2 className="font-[family-name:var(--font-varela-round)] text-xl text-[#004e28]">Galería</h2><p className="mt-1 text-xs leading-5 text-gray-500">Las imágenes se guardan al seleccionarlas o arrastrarlas. JPG, PNG o WebP; máximo 8 MB cada una.</p></div>
    <p className="text-xs font-semibold text-[#004e28]">{images.length}{limit !== null ? ` / ${limit}` : ""} imágenes</p>
    <button type="button" disabled={busy || remaining === 0} onClick={() => inputRef.current?.click()} onDragOver={(event) => { event.preventDefault(); if (!busy) setDragging(true); }} onDragLeave={(event) => { event.preventDefault(); setDragging(false); }} onDrop={(event) => { event.preventDefault(); setDragging(false); void upload(Array.from(event.dataTransfer.files)); }} className={`flex min-h-36 w-full flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed p-4 text-center text-sm transition disabled:cursor-not-allowed disabled:opacity-50 ${dragging ? "border-[#168e00] bg-[#168e00]/10" : "border-gray-300 hover:border-[#168e00] hover:bg-[#f2f3f4]"}`}>
      {uploading ? <Loader2 size={25} className="animate-spin text-[#004e28]" /> : <Upload size={25} className="text-[#004e28]" />}
      <span className="font-semibold text-gray-800">{uploading ? "Subiendo imágenes…" : remaining === 0 ? "Galería completa" : "Haz clic o arrastra imágenes"}</span>
      <span className="text-xs text-gray-500">Hasta 10 a la vez</span>
    </button>
    <input ref={inputRef} type="file" accept="image/jpeg,image/png,image/webp" multiple className="sr-only" disabled={busy || remaining === 0} onChange={(event) => { void upload(Array.from(event.target.files ?? [])); event.target.value = ""; }} />
    {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-xs text-red-700">{error} <button type="button" onClick={() => void load()} className="font-semibold underline">Reintentar</button></p>}
    {message && <p role="status" className="rounded-lg bg-green-50 p-3 text-xs text-[#004e28]">{message}</p>}
    {loading ? <Loader2 size={23} className="mx-auto animate-spin text-[#168e00]" /> : images.length === 0 ? <p className="rounded-xl bg-[#f2f3f4] p-6 text-center text-xs text-gray-500">Aún no hay imágenes en la galería.</p> : <div className="grid grid-cols-2 gap-3">{images.map((image, index) => <div key={image.id} className="overflow-hidden rounded-xl border border-gray-200 bg-white"><div className="relative aspect-[4/3]"><Image src={image.thumbnail_url || image.image_url} alt={`Imagen ${index + 1} de la galería`} fill unoptimized sizes="180px" className="object-cover" /></div><div className="flex items-center justify-between px-2 py-1"><span className="text-[11px] text-gray-500">{index === 0 ? "Principal" : `Imagen ${index + 1}`}</span><button type="button" disabled={busy} onClick={() => void remove(image)} aria-label={`Eliminar imagen ${index + 1}`} className="rounded-lg p-2 text-red-600 hover:bg-red-50 disabled:opacity-50">{deletingId === image.id ? <Loader2 size={16} className="animate-spin" /> : <Trash2 size={16} />}</button></div></div>)}</div>}
  </div>;
}

export function DirectoryServicesEditor({ onChanged }: { onChanged: () => void }) {
  const [services, setServices] = useState<SupplierService[]>([]);
  const [selected, setSelected] = useState<SupplierService | "new" | null>(null);
  const [loading, setLoading] = useState(true);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try { setServices(await servicesService.listMine({ skip: 0, limit: 100 })); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "No se pudieron cargar los servicios."); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const handleSaved = () => {
    setSelected(null);
    void load();
    onChanged();
  };

  const remove = async (service: SupplierService) => {
    if (!window.confirm(`¿Eliminar “${service.title}”? También se borrarán sus imágenes.`)) return;
    setDeletingId(service.id);
    setError(null);
    try {
      await servicesService.delete(service.id);
      setServices((current) => current.filter((item) => item.id !== service.id));
      onChanged();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudo eliminar el servicio.");
    } finally {
      setDeletingId(null);
    }
  };

  if (selected) return <div className="space-y-4"><div><h2 className="font-[family-name:var(--font-varela-round)] text-xl text-[#004e28]">{selected === "new" ? "Nuevo servicio" : "Editar servicio"}</h2><p className="mt-1 text-xs text-gray-500">Completa los datos que aparecerán en tu portal.</p></div><ServiceForm key={selected === "new" ? "new" : selected.id} compact initialService={selected === "new" ? undefined : selected} onSaved={handleSaved} onCancel={() => setSelected(null)} /></div>;

  return <div className="space-y-4"><div><h2 className="font-[family-name:var(--font-varela-round)] text-xl text-[#004e28]">Mis servicios</h2><p className="mt-1 text-xs leading-5 text-gray-500">Agrega los servicios que ofreces y edita los que ya aparecen en tu portal.</p></div><button type="button" onClick={() => setSelected("new")} className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#004e28] px-4 text-sm font-semibold text-white hover:bg-[#168e00]"><Plus size={17} />Agregar servicio</button>{error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-xs text-red-700">{error} <button type="button" onClick={() => void load()} className="font-semibold underline">Reintentar</button></p>}{loading ? <Loader2 size={23} className="mx-auto animate-spin text-[#168e00]" /> : services.length === 0 ? <p className="rounded-xl bg-[#f2f3f4] p-6 text-center text-xs text-gray-500">Aún no has agregado servicios.</p> : <div className="space-y-2">{services.map((service) => <div key={service.id} className="flex min-h-16 items-center gap-2 rounded-xl border border-gray-200 bg-white p-2"><button type="button" onClick={() => setSelected(service)} className="flex min-w-0 flex-1 items-center gap-3 text-left"><span className="relative h-12 w-12 shrink-0 overflow-hidden rounded-lg bg-[#f2f3f4]">{service.cover_thumbnail_url || service.cover_image_url ? <Image src={service.cover_thumbnail_url || service.cover_image_url || ""} alt="" fill unoptimized sizes="48px" className="object-cover" /> : <Images size={20} className="m-3 text-gray-400" />}</span><span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold text-gray-800">{service.title}</span><span className="text-xs text-gray-500">{service.is_active ? "Publicado" : "Oculto"}</span></span><Edit2 size={16} className="shrink-0 text-[#004e28]" /></button><button type="button" onClick={() => void remove(service)} disabled={deletingId !== null} aria-label={`Eliminar ${service.title}`} className="rounded-lg p-2 text-red-600 hover:bg-red-50 disabled:opacity-50">{deletingId === service.id ? <Loader2 size={16} className="animate-spin" /> : <Trash2 size={16} />}</button></div>)}</div>}</div>;
}
