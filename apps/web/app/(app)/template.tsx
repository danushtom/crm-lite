/** A template is made anew for every section, so each one comes in with a short rise. */
export default function SectionTemplate({ children }: { children: React.ReactNode }) {
  return <div className="animate-in fade-in slide-in-from-bottom-1 duration-200 ease-out">{children}</div>;
}
