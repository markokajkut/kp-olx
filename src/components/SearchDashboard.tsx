"use client";

import { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import Image from "next/image";
import { SourceBadge } from "./SourceBadge";
import { PriceDistributionChart } from "./PriceDistributionChart";
import { PriceTrendChart } from "./PriceTrendChart";

type SavedSearch = {
  id: string;
  title: string;
  searchUrl: string;
  platform: "OLX" | "KP";
  query: string;
  totalResults: number | null;
  lastFetchedAt: string | null;
};

type SearchResultRow = {
  id: string;
  externalId: string;
  platform: "OLX" | "KP";
  title: string;
  price: number | null;
  currency: string;
  priceEur: number | null;
  condition: string | null;
  location: string | null;
  imageUrls: string[];
  originalUrl: string;
  lastSeenAt: string;
  isActive: boolean;
};

type PriceStats = {
  count: number;
  min: number | null;
  max: number | null;
  avg: number | null;
  median: number | null;
  p25: number | null;
  p75: number | null;
  stdDev: number | null;
};

type Analytics = {
  totalActive: number;
  overall: PriceStats;
  byPlatform: { OLX: PriceStats; KP: PriceStats };
  distribution: Array<{ min: number; max: number; count: number }>;
  topLocations: Array<{ location: string; count: number }>;
  dailyAvgPriceEur: Array<{ date: string; avgPriceEur: number; count: number }>;
};

type ResultsResponse = {
  results: SearchResultRow[];
  total: number;
  page: number;
  totalPages: number;
};

function formatPrice(price: number | null, currency: string): string {
  if (price == null) return "—";
  if (currency === "BAM") return `${price.toLocaleString("bs-BA")} KM`;
  if (currency === "EUR") return `${price.toLocaleString("de-DE")} €`;
  return `${price.toLocaleString("sr-RS")} RSD`;
}

function StatCard({
  label,
  value,
  sub,
}: {
  label: string;
  value: string;
  sub?: string;
}) {
  return (
    <div className="flex flex-col gap-1 rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950">
      <span className="text-xs font-medium uppercase tracking-wider text-zinc-500">
        {label}
      </span>
      <span className="text-xl font-bold text-zinc-900 dark:text-zinc-50">
        {value}
      </span>
      {sub && <span className="text-xs text-zinc-500">{sub}</span>}
    </div>
  );
}

export function SearchDashboard({ searchId }: { searchId: string }) {
  const [search, setSearch] = useState<SavedSearch | null>(null);
  const [analytics, setAnalytics] = useState<Analytics | null>(null);
  const [results, setResults] = useState<ResultsResponse | null>(null);
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState("priceEur");
  const [order, setOrder] = useState<"asc" | "desc">("asc");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    const [searchRes, analyticsRes, resultsRes] = await Promise.all([
      fetch(`/api/saved-searches/${searchId}`),
      fetch(`/api/saved-searches/${searchId}/analytics`),
      fetch(
        `/api/saved-searches/${searchId}/results?page=${page}&sort=${sort}&order=${order}&limit=50`,
      ),
    ]);

    const searchData = await searchRes.json();
    const analyticsData = await analyticsRes.json();
    const resultsData = await resultsRes.json();

    setSearch(searchData.search);
    setAnalytics(analyticsData);
    setResults(resultsData);
    setLoading(false);
  }, [searchId, page, sort, order]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  async function handleRefresh() {
    setRefreshing(true);
    await fetch(`/api/saved-searches/${searchId}/refresh`, { method: "POST" });
    setRefreshing(false);
    void loadData();
  }

  if (loading && !search) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <p className="text-zinc-500">Loading dashboard…</p>
      </div>
    );
  }

  if (!search) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <p className="text-red-600">Search not found.</p>
      </div>
    );
  }

  const stats = analytics?.overall;

  return (
    <div className="flex flex-1 flex-col">
      <header className="border-b border-zinc-200 bg-white/80 backdrop-blur dark:border-zinc-800 dark:bg-zinc-950/80">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-4">
          <Link href="/" className="text-lg font-bold tracking-tight">
            KP-OLX
          </Link>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-8 px-4 py-8">
        <div className="flex items-start justify-between gap-4">
          <div>
            <Link
              href="/"
              className="text-sm font-medium text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100"
            >
              ← All Searches
            </Link>
            <h1 className="mt-1 text-2xl font-bold text-zinc-900 dark:text-zinc-50">
              {search.title}
            </h1>
            <div className="mt-2 flex items-center gap-3">
              <SourceBadge source={search.platform} />
              <a
                href={search.searchUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-xs text-zinc-500 underline underline-offset-2 hover:text-zinc-700 break-all"
              >
                {search.searchUrl}
              </a>
            </div>
            {search.lastFetchedAt && (
              <p className="mt-1 text-xs text-zinc-500">
                Last fetched: {new Date(search.lastFetchedAt).toLocaleString()}
              </p>
            )}
          </div>
          <button
            onClick={handleRefresh}
            disabled={refreshing}
            className="rounded-xl border border-zinc-300 px-4 py-2 text-sm font-medium transition hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:hover:bg-zinc-800"
          >
            {refreshing ? "Refreshing…" : "Refresh Now"}
          </button>
        </div>

        {stats && (
          <>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-6">
              <StatCard
                label="Total Listings"
                value={String(analytics.totalActive)}
              />
              <StatCard
                label="Avg Price"
                value={stats.avg != null ? `€${stats.avg.toFixed(0)}` : "—"}
              />
              <StatCard
                label="Median Price"
                value={stats.median != null ? `€${stats.median.toFixed(0)}` : "—"}
              />
              <StatCard
                label="Min"
                value={stats.min != null ? `€${stats.min.toFixed(0)}` : "—"}
              />
              <StatCard
                label="Max"
                value={stats.max != null ? `€${stats.max.toFixed(0)}` : "—"}
              />
              <StatCard
                label="Std Dev"
                value={stats.stdDev != null ? `€${stats.stdDev.toFixed(0)}` : "—"}
              />
            </div>

            {analytics.byPlatform.OLX.count > 0 &&
              analytics.byPlatform.KP.count > 0 && (
                <div className="rounded-2xl border border-zinc-200 bg-white p-6 dark:border-zinc-800 dark:bg-zinc-950">
                  <h2 className="mb-4 text-sm font-semibold uppercase tracking-wider text-zinc-500">
                    Platform Comparison (EUR)
                  </h2>
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b border-zinc-200 text-left text-xs uppercase tracking-wider text-zinc-500 dark:border-zinc-700">
                          <th className="pb-2 pr-4">Platform</th>
                          <th className="pb-2 pr-4">Count</th>
                          <th className="pb-2 pr-4">Avg</th>
                          <th className="pb-2 pr-4">Median</th>
                          <th className="pb-2 pr-4">Min</th>
                          <th className="pb-2 pr-4">Max</th>
                          <th className="pb-2">P25–P75</th>
                        </tr>
                      </thead>
                      <tbody className="text-zinc-900 dark:text-zinc-100">
                        {(["OLX", "KP"] as const).map((p) => {
                          const s = analytics.byPlatform[p];
                          return (
                            <tr key={p} className="border-b border-zinc-100 dark:border-zinc-800">
                              <td className="py-2 pr-4 font-medium">
                                <SourceBadge source={p} />
                              </td>
                              <td className="py-2 pr-4">{s.count}</td>
                              <td className="py-2 pr-4">{s.avg != null ? `€${s.avg.toFixed(0)}` : "—"}</td>
                              <td className="py-2 pr-4">{s.median != null ? `€${s.median.toFixed(0)}` : "—"}</td>
                              <td className="py-2 pr-4">{s.min != null ? `€${s.min.toFixed(0)}` : "—"}</td>
                              <td className="py-2 pr-4">{s.max != null ? `€${s.max.toFixed(0)}` : "—"}</td>
                              <td className="py-2">
                                {s.p25 != null && s.p75 != null
                                  ? `€${s.p25.toFixed(0)} – €${s.p75.toFixed(0)}`
                                  : "—"}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

            <div className="grid gap-6 lg:grid-cols-2">
              {analytics.distribution.length > 0 && (
                <div className="rounded-2xl border border-zinc-200 bg-white p-6 dark:border-zinc-800 dark:bg-zinc-950">
                  <h2 className="mb-4 text-sm font-semibold uppercase tracking-wider text-zinc-500">
                    Price Distribution (EUR)
                  </h2>
                  <PriceDistributionChart data={analytics.distribution} />
                </div>
              )}

              {analytics.topLocations.length > 0 && (
                <div className="rounded-2xl border border-zinc-200 bg-white p-6 dark:border-zinc-800 dark:bg-zinc-950">
                  <h2 className="mb-4 text-sm font-semibold uppercase tracking-wider text-zinc-500">
                    Top Locations
                  </h2>
                  <div className="flex flex-col gap-2">
                    {analytics.topLocations.map((l) => (
                      <div key={l.location} className="flex items-center gap-2">
                        <div
                          className="h-5 rounded bg-emerald-500/80"
                          style={{
                            width: `${Math.max(
                              8,
                              (l.count / Math.max(1, analytics.topLocations[0]?.count ?? 1)) * 100,
                            )}%`,
                          }}
                        />
                        <span className="whitespace-nowrap text-xs text-zinc-700 dark:text-zinc-300">
                          {l.location} ({l.count})
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {analytics.dailyAvgPriceEur.length > 1 && (
              <div className="rounded-2xl border border-zinc-200 bg-white p-6 dark:border-zinc-800 dark:bg-zinc-950">
                <h2 className="mb-4 text-sm font-semibold uppercase tracking-wider text-zinc-500">
                  Avg Price Trend Over Time (EUR)
                </h2>
                <PriceTrendChart data={analytics.dailyAvgPriceEur} />
              </div>
            )}
          </>
        )}

        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-50">
              Results ({results?.total ?? 0})
            </h2>
            <div className="flex items-center gap-2">
              <label className="text-xs text-zinc-500">Sort:</label>
              <select
                value={sort}
                onChange={(e) => { setSort(e.target.value); setPage(1); }}
                className="rounded-lg border border-zinc-200 bg-white px-2 py-1 text-xs dark:border-zinc-700 dark:bg-zinc-900"
              >
                <option value="priceEur">Price (EUR)</option>
                <option value="title">Title</option>
                <option value="lastSeenAt">Last Seen</option>
              </select>
              <select
                value={order}
                onChange={(e) => { setOrder(e.target.value as "asc" | "desc"); setPage(1); }}
                className="rounded-lg border border-zinc-200 bg-white px-2 py-1 text-xs dark:border-zinc-700 dark:bg-zinc-900"
              >
                <option value="asc">Ascending</option>
                <option value="desc">Descending</option>
              </select>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {(results?.results ?? []).map((r) => (
              <a
                key={r.id}
                href={r.originalUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="group flex flex-col overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-sm transition hover:border-zinc-300 hover:shadow-md dark:border-zinc-800 dark:bg-zinc-950 dark:hover:border-zinc-700"
              >
                <div className="relative aspect-[4/3] w-full bg-zinc-100 dark:bg-zinc-900">
                  {r.imageUrls[0] ? (
                    <Image
                      src={r.imageUrls[0]}
                      alt=""
                      fill
                      className="object-cover transition group-hover:scale-[1.02]"
                      sizes="(max-width: 768px) 100vw, 33vw"
                    />
                  ) : (
                    <div className="flex h-full items-center justify-center text-sm text-zinc-400">
                      No image
                    </div>
                  )}
                  <div className="absolute left-2 top-2 flex flex-wrap gap-1">
                    <SourceBadge source={r.platform} />
                    {r.condition && (
                      <span className="rounded-full bg-black/60 px-2 py-0.5 text-xs text-white backdrop-blur">
                        {r.condition === "NEW" ? "New" : "Used"}
                      </span>
                    )}
                  </div>
                </div>
                <div className="flex flex-1 flex-col gap-2 p-4">
                  <h3 className="line-clamp-2 text-sm font-semibold leading-snug text-zinc-900 dark:text-zinc-50">
                    {r.title}
                  </h3>
                  <div className="mt-auto flex flex-wrap items-end justify-between gap-2">
                    <div>
                      <div className="text-lg font-bold text-zinc-900 dark:text-zinc-50">
                        {formatPrice(r.price, r.currency)}
                      </div>
                      {r.priceEur != null && (
                        <div className="text-xs text-zinc-500">
                          ≈ €{r.priceEur.toFixed(0)}
                        </div>
                      )}
                    </div>
                    {r.location && (
                      <div className="text-right text-xs text-zinc-500">
                        <div className="line-clamp-1 max-w-[10rem]">{r.location}</div>
                      </div>
                    )}
                  </div>
                </div>
              </a>
            ))}
          </div>

          {results && results.totalPages > 1 && (
            <div className="flex justify-center gap-4 pt-4">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="rounded-lg border border-zinc-300 px-4 py-2 text-sm disabled:opacity-40 dark:border-zinc-700"
              >
                Previous
              </button>
              <span className="py-2 text-sm text-zinc-500">
                Page {results.page} of {results.totalPages}
              </span>
              <button
                type="button"
                disabled={page >= results.totalPages}
                onClick={() => setPage((p) => p + 1)}
                className="rounded-lg border border-zinc-300 px-4 py-2 text-sm disabled:opacity-40 dark:border-zinc-700"
              >
                Next
              </button>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
