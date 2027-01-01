/** Phone number with one-tap call and WhatsApp (numbers are stored as 01XXXXXXXXX). */
export function Contact({ phone, secondary }: { phone?: string | null; secondary?: string | null }) {
  if (!phone) return null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span dir="ltr" className="font-bold tabular-nums">
        {phone}
      </span>
      <a href={`tel:${phone}`} className="btn btn-sm hover:no-underline">
        اتصال
      </a>
      <a href={`https://wa.me/2${phone}`} target="_blank" rel="noopener noreferrer" className="btn btn-sm hover:no-underline">
        واتساب
      </a>
      {secondary && (
        <a href={`tel:${secondary}`} dir="ltr" className="text-xs">
          {secondary}
        </a>
      )}
    </div>
  );
}
