'use client';

/** Ticks every checkbox called `name` in the surrounding form. */
export function CheckAll({ name, label }: { name: string; label: string }) {
  return (
    <input
      type="checkbox"
      className="h-4 w-4 accent-[#231f20]"
      aria-label={label}
      onChange={(e) => {
        const on = e.target.checked;
        e.target.form?.querySelectorAll<HTMLInputElement>(`input[name="${name}"]`).forEach((box) => (box.checked = on));
      }}
    />
  );
}
