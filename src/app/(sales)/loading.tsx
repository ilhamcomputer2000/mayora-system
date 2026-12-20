export default function SalesLoading() {
  return (
    <div className="space-y-4 animate-pulse" aria-busy="true" aria-label="Memuat halaman">
      <div className="grid grid-cols-2 gap-2 rounded-lg border border-[#E2E8F0] bg-white p-1.5">
        <div className="h-12 rounded-md bg-[#E2E8F0]" />
        <div className="h-12 rounded-md bg-[#F1F5F9]" />
      </div>

      <div className="rounded-lg border border-[#E2E8F0] bg-white p-4 space-y-3">
        <div className="h-3.5 w-36 rounded bg-[#F1F5F9]" />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="h-11 rounded-md bg-[#F1F5F9]" />
          <div className="h-11 rounded-md bg-[#F1F5F9]" />
        </div>
      </div>

      <div className="overflow-hidden rounded-lg border border-[#E2E8F0] bg-white divide-y divide-[#E2E8F0]">
        {[0, 1, 2, 3].map((row) => (
          <div key={row} className="flex items-center justify-between gap-3 px-3.5 py-3">
            <div className="flex items-center gap-3">
              <div className="h-11 w-11 rounded-md bg-[#F1F5F9]" />
              <div className="space-y-2">
                <div className="h-3.5 w-20 rounded bg-[#E2E8F0]" />
                <div className="h-4 w-44 rounded bg-[#F1F5F9]" />
              </div>
            </div>
            <div className="h-11 w-28 rounded-md bg-[#F1F5F9]" />
          </div>
        ))}
      </div>
    </div>
  );
}
