import { Button, Input } from "@dracara/ui";
import { Minus, Plus } from "lucide-react";

/** A number with a button on either side. */
export function Stepper({
  id, label, value, onChange, min, max, disabled,
}: {
  id: string; label: string; value: number; onChange: (value: number) => void; min: number; max: number; disabled?: boolean;
}) {
  const set = (n: number) => onChange(Math.min(max, Math.max(min, n)));
  return (
    <div className="flex items-center gap-2">
      <label htmlFor={id} className="text-sm font-medium">{label}</label>
      <div className="flex items-center rounded-full border border-input bg-card p-0.5">
        <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => set(value - 1)} disabled={disabled || value <= min} aria-label={`${label}: one less`}>
          <Minus className="h-4 w-4" />
        </Button>
        <Input
          id={id}
          type="number"
          inputMode="numeric"
          min={min}
          max={max}
          disabled={disabled}
          value={value}
          onChange={(e) => {
            const n = Number.parseInt(e.target.value, 10);
            // The lower end is only applied on leaving the field: "12" starts with a "1".
            if (Number.isFinite(n)) onChange(Math.min(max, Math.max(0, n)));
          }}
          onBlur={() => set(value)}
          className="h-8 w-14 border-0 px-1 text-center tabular-nums shadow-none"
        />
        <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => set(value + 1)} disabled={disabled || value >= max} aria-label={`${label}: one more`}>
          <Plus className="h-4 w-4" />
        </Button>
      </div>
    </div>
  );
}
