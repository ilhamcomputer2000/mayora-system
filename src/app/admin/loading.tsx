export default function AdminLoading() {
  return (
    <div className="space-y-5 animate-pulse" aria-busy="true" aria-label="Memuat halaman">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-2">
          <div className="h-6 w-44 rounded bg-[#E2E8F0]" />
          <div className="h-3.5 w-64 rounded bg-[#F1F5F9]" />
        </div>
        <div className="flex gap-2">
          <div className="h-10 w-28 rounded-md bg-[#F1F5F9]" />
          <div className="h-10 w-36 rounded-md bg-[#E2E8F0]" />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div
            key={i}
            className="rounded-lg border border-[#E2E8F0] bg-white p-4 space-y-2.5"
          >
            <div className="h-3 w-28 rounded bg-[#F1F5F9]" />
            <div className="h-7 w-16 rounded bg-[#E2E8F0]" />
          </div>
        ))}
      </div>

      <div className="rounded-lg border border-[#E2E8F0] bg-white p-3.5">
        <div className="h-10 w-full rounded-md bg-[#F1F5F9]" />
      </div>

      <div className="overflow-hidden rounded-lg border border-[#E2E8F0] bg-white">
        <div className="h-10 border-b border-[#E2E8F0] bg-[#F8FAFC]" />
        <div className="divide-y divide-[#E2E8F0]">
          {[0, 1, 2, 3, 4].map((row) => (
            <div key={row} className="flex items-center justify-between gap-4 px-4 py-3.5">
              <div className="h-4 w-36 rounded bg-[#F1F5F9]" />
              <div className="h-4 w-24 rounded bg-[#F1F5F9]" />
              <div className="h-4 w-20 rounded bg-[#E2E8F0]" />
              <div className="h-4 w-16 rounded bg-[#F1F5F9]" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
