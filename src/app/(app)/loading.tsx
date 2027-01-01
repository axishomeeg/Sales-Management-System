export default function Loading() {
  return (
    <div role="status" aria-label="جارٍ التحميل" className="space-y-4">
      <div className="skeleton h-9 w-56" />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => <div key={i} className="skeleton h-32" />)}
      </div>
      <div className="skeleton h-80" />
    </div>
  );
}
