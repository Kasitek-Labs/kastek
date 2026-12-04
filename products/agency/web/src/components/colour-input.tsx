import { cn } from "@/lib/utils";

export function ColourInput({
  id,
  value,
  onChange,
  disabled,
  className,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <div className={cn(
      "relative flex h-10 items-center gap-2.5 rounded-md border border-input px-3 text-sm focus-within:ring-1 focus-within:ring-ring",
      disabled && "opacity-50",
      className,
    )}>
      <span
        aria-hidden="true"
        className="size-5 shrink-0 rounded border border-black/15 dark:border-white/25"
        style={{ backgroundColor: value }}
      />
      <span aria-hidden="true" className="tabular-nums">{value.toUpperCase()}</span>
      <input
        id={id}
        type="color"
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
        className="absolute inset-0 size-full cursor-pointer opacity-0 disabled:cursor-default"
      />
    </div>
  );
}
