/** Esqueleto do Dashboard de marketing. */
export default function Loading() {
  const block = "animate-pulse rounded-2xl bg-admin-card";
  return (
    <div role="status" aria-live="polite" className="flex min-h-screen w-full flex-col gap-8 p-8">
      <span className="sr-only">Carregando o dashboard de marketing...</span>
      <div className="flex flex-col gap-4">
        <div className={`${block} h-4 w-24`} />
        <div className={`${block} h-8 w-72`} />
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 8 }, (_, i) => (
          <div key={i} className={`${block} h-[112px] rounded-xl`} />
        ))}
      </div>
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className={`${block} h-[300px]`} />
        ))}
      </div>
    </div>
  );
}
