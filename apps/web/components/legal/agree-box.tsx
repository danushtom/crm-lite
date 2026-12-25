"use client";

/** The line people tick. The links open beside the page, so nothing they typed gets lost. */
export function AgreeBox({ checked, onChange }: { checked: boolean; onChange: (yes: boolean) => void }) {
  const link = "font-medium text-foreground underline underline-offset-4 hover:opacity-80";
  return (
    <label className="flex items-start gap-2 text-sm text-muted-foreground">
      <input
        type="checkbox"
        required
        className="mt-0.5 h-4 w-4 shrink-0 accent-[#0A1128]"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span>
        I am at least 18 years old, agree to the{" "}
        <a href="/legal/terms" target="_blank" rel="noreferrer" className={link}>terms</a>, and have read the{" "}
        <a href="/legal/privacy" target="_blank" rel="noreferrer" className={link}>privacy policy</a>.
      </span>
    </label>
  );
}
