"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { SourceBadge } from "./SourceBadge";

type SavedSearchRow = {
  id: string;
  title: string;
  searchUrl: string;
  platform: "OLX" | "KP";
  query: string;
  totalResults: number | null;
  lastFetchedAt: string | null;
  createdAt: string;
  _count: { results: number };
};

export function SavedSearchesList() {
  const [searches, setSearches] = useState<SavedSearchRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoadError(null);
      try {
        const res = await fetch("/api/saved-searches");
        const text = await res.text();
        if (!res.ok) {
          if (!cancelled) {
            setLoadError(text || `Request failed (${res.status})`);
            setSearches([]);
            setLoading(false);
          }
          return;
        }
        let data: { searches?: SavedSearchRow[] } = {};
        if (text.trim()) {
          try {
            data = JSON.parse(text) as { searches?: SavedSearchRow[] };
          } catch {
            if (!cancelled) {
              setLoadError("Invalid response from server");
              setSearches([]);
              setLoading(false);
            }
            return;
          }
        }
        if (!cancelled) {
          setSearches(data.searches ?? []);
          setLoading(false);
        }
      } catch (e) {
        if (!cancelled) {
          setLoadError(e instanceof Error ? e.message : "Failed to load");
          setSearches([]);
          setLoading(false);
        }
      }
    }
    void load();
    return () => { cancelled = true; };
  }, []);

  if (loading) {
    return (
      <div className="text-sm text-zinc-500">Loading saved searches…</div>
    );
  }

  if (loadError) {
    return (
      <div className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">
        <p className="font-medium">Could not load saved searches</p>
        <p className="mt-1 opacity-90">{loadError}</p>
        <p className="mt-2 text-xs opacity-80">
          If you just ran <code className="rounded bg-red-100 px-1 dark:bg-red-900/60">npx prisma generate</code>, restart{" "}
          <code className="rounded bg-red-100 px-1 dark:bg-red-900/60">npm run dev</code> so the app picks up the new Prisma client.
        </p>
      </div>
    );
  }

  if (searches.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-zinc-300 bg-zinc-50 p-8 text-center dark:border-zinc-700 dark:bg-zinc-900/50">
        <p className="text-zinc-500">No saved searches yet. Add one above to get started.</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-50">
        Saved Searches ({searches.length})
      </h2>
      <div className="grid gap-3 sm:grid-cols-2">
        {searches.map((s) => (
          <Link
            key={s.id}
            href={`/searches/${s.id}`}
            className="group flex flex-col gap-2 rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm transition hover:border-zinc-300 hover:shadow-md dark:border-zinc-800 dark:bg-zinc-950 dark:hover:border-zinc-700"
          >
            <div className="flex items-start justify-between gap-2">
              <h3 className="text-sm font-semibold text-zinc-900 group-hover:text-emerald-700 dark:text-zinc-50 dark:group-hover:text-emerald-400">
                {s.title}
              </h3>
              <SourceBadge source={s.platform} />
            </div>
            <p className="line-clamp-1 text-xs text-zinc-500 break-all">
              {s.searchUrl}
            </p>
            <div className="mt-auto flex items-center gap-4 text-xs text-zinc-500">
              <span>{s._count.results} results</span>
              {s.lastFetchedAt && (
                <span>
                  Last fetched: {new Date(s.lastFetchedAt).toLocaleString()}
                </span>
              )}
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
}
