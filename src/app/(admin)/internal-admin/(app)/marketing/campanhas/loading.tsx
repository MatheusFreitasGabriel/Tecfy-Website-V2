/** Esqueleto da tela Campanhas: cabeçalho, 5 indicadores, filtros e tabela. */
export default function Loading() {
  const block = "animate-pulse rounded-2xl bg-admin-card";
  return (
    <div role="status" aria-live="polite" className="flex min-h-screen w-full flex-col gap-8 p-8">
      <span className="sr-only">Carregando campanhas...</span>
      <div className="flex items-end justify-between gap-6">
        <div className="flex flex-col gap-4">
          <div className={`${block} h-4 w-24`} />
          <div className={`${block} h-8 w-64`} />
          <div className={`${block} h-4 w-[420px] max-w-full`} />
        </div>
        <div className={`${block} h-11 w-44 rounded-lg`} />
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
        {Array.from({ length: 5 }, (_, i) => (
          <div key={i} className={`${block} h-[112px] rounded-xl`} />
        ))}
      </div>
      <div className={`${block} h-11 w-full rounded-lg`} />
      <div className={`${block} h-[420px] rounded-xl`} />
    </div>
  );
}
