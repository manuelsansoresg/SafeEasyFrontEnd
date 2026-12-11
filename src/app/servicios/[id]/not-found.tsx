import Link from "next/link";

export default function ServiceNotFound() {
  return (
    <main className="min-h-screen bg-[#f2f3f4] px-5 pb-20 pt-32">
      <section className="mx-auto max-w-xl rounded-3xl bg-white p-8 text-center shadow-sm sm:p-12">
        <h1 className="font-[family-name:var(--font-varela-round)] text-3xl font-bold text-[#004e28]">
          Servicio no disponible
        </h1>
        <p className="mt-4 text-gray-600">
          Este servicio ya no está disponible o el enlace es incorrecto.
        </p>
        <Link
          href="/"
          className="mt-8 inline-flex min-h-12 items-center justify-center rounded-xl bg-[#004e28] px-6 py-3 font-semibold text-white transition hover:bg-[#168e00]"
        >
          Volver al inicio
        </Link>
      </section>
    </main>
  );
}
