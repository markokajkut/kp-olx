import { cn } from "@/lib/utils";

export function SourceBadge({
  source,
  className,
}: {
  source: "OLX" | "KP";
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium",
        source === "OLX"
          ? "bg-emerald-100 text-emerald-900 dark:bg-emerald-900/40 dark:text-emerald-100"
          : "bg-sky-100 text-sky-900 dark:bg-sky-900/40 dark:text-sky-100",
        className,
      )}
    >
      {source === "OLX" ? "OLX.ba" : "KP"}
    </span>
  );
}
