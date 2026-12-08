/** Esqueleto do Operacional: cabeçalho, indicadores e cards dos canais. */
export default function Loading() {
  const block = "animate-pulse rounded-2xl bg-admin-card";
  return (
    <div role="status" aria-live="polite" className="flex min-h-screen w-full flex-col gap-8 p-8">
      <span className="sr-only">Carregando o operacional...</span>
      <div className="flex flex-col gap-4">
        <div className={`${block} h-4 w-24`} />
        <div className={`${block} h-8 w-64`} />
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className={`${block} h-[112px] rounded-xl`} />
        ))}
      </div>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 2xl:grid-cols-3">
        {Array.from({ length: 3 }, (_, i) => (
          <div key={i} className={`${block} h-[170px] rounded-xl`} />
        ))}
      </div>
    </div>
  );
}
