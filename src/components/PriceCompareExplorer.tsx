"use client";

import Image from "next/image";
import { FormEvent, useMemo, useState } from "react";
import { SourceBadge } from "./SourceBadge";
import type { CompareSearchResponse } from "@/lib/search-types";
import type { KpListing } from "@/lib/kp-sqlite/types";
import type { OlxLiveListing } from "@/lib/search-types";

type SearchForm = {
  query: string;
  categoryId: string;
  priceFrom: string;
  priceTo: string;
  condition: "all" | "new" | "used";
  listingType: "all" | "sell" | "rent" | "buy";
  pageCount: string;
  itemLimit: string;
  hasPriceOnly: boolean;
};

const initialForm: SearchForm = {
  query: "",
  categoryId: "",
  priceFrom: "",
  priceTo: "",
  condition: "all",
  listingType: "sell",
  pageCount: "1",
  itemLimit: "24",
  hasPriceOnly: true,
};

function formatKm(value: number | null): string {
  if (value == null) return "No price";
  return `${Math.round(value).toLocaleString("bs-BA")} KM`;
}

function formatRsd(value: number | null): string {
  if (value == null) return "No price";
  return `${Math.round(value).toLocaleString("sr-RS")} RSD`;
}

function formatEur(value: number | null): string {
  if (value == null) return "n/a";
  return `~${Math.round(value).toLocaleString("de-DE")} EUR`;
}

function Metric({
  label,
  value,
  sub,
  accent,
}: {
  label: string;
  value: string;
  sub?: string;
  accent?: "olx" | "kp" | "delta";
}) {
  const border =
    accent === "olx"
      ? "border-emerald-200 dark:border-emerald-900"
      : accent === "kp"
        ? "border-sky-200 dark:border-sky-900"
        : accent === "delta"
          ? "border-amber-200 dark:border-amber-900"
          : "border-zinc-200 dark:border-zinc-800";

  return (
    <div className={`rounded-lg border bg-white p-4 shadow-sm dark:bg-zinc-950 ${border}`}>
      <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">{label}</p>
      <p className="mt-2 text-2xl font-bold tracking-tight text-zinc-950 dark:text-zinc-50">{value}</p>
      {sub && <p className="mt-1 text-xs text-zinc-500">{sub}</p>}
    </div>
  );
}

function Segmented({
  value,
  onChange,
  options,
}: {
  value: string;
  onChange: (value: string) => void;
  options: Array<{ value: string; label: string }>;
}) {
  return (
    <div className="grid grid-cols-3 rounded-lg border border-zinc-200 bg-zinc-100 p-1 dark:border-zinc-800 dark:bg-zinc-900">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          onClick={() => onChange(option.value)}
          className={`rounded-md px-3 py-2 text-sm font-medium transition ${
            value === option.value
              ? "bg-white text-zinc-950 shadow-sm dark:bg-zinc-800 dark:text-zinc-50"
              : "text-zinc-600 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-zinc-100"
          }`}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

function OlxListingCard({ item }: { item: OlxLiveListing }) {
  const image = item.imageUrls[0];
  return (
    <a
      href={item.originalUrl}
      target="_blank"
      rel="noopener noreferrer"
      className="grid gap-3 rounded-lg border border-zinc-200 bg-white p-3 shadow-sm transition hover:border-emerald-300 dark:border-zinc-800 dark:bg-zinc-950 dark:hover:border-emerald-800 sm:grid-cols-[7rem_1fr]"
    >
      <div className="relative aspect-[4/3] overflow-hidden rounded-md bg-zinc-100 dark:bg-zinc-900">
        {image ? (
          <Image src={image} alt="" fill unoptimized className="object-cover" sizes="112px" />
        ) : (
          <div className="flex h-full items-center justify-center text-xs text-zinc-400">No image</div>
        )}
      </div>
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <SourceBadge source="OLX" />
          {item.condition && (
            <span className="text-xs text-zinc-500">{item.condition === "NEW" ? "New" : "Used"}</span>
          )}
        </div>
        <h3 className="mt-1 line-clamp-2 text-sm font-semibold text-zinc-950 dark:text-zinc-50">{item.title}</h3>
        <p className="mt-2 text-lg font-bold text-zinc-950 dark:text-zinc-50">{formatKm(item.priceBam)}</p>
        {item.priceEur != null && <p className="text-xs text-zinc-500">{formatEur(item.priceEur)}</p>}
        {item.location && <p className="mt-1 text-xs text-zinc-500">{item.location}</p>}
      </div>
    </a>
  );
}

function KpListingCard({ item }: { item: KpListing }) {
  const image = item.imageUrls[0];
  const nativePrice =
    item.currency === "EUR" ? `${item.price?.toLocaleString("de-DE")} €` : formatRsd(item.price);

  return (
    <a
      href={item.originalUrl}
      target="_blank"
      rel="noopener noreferrer"
      className="grid gap-3 rounded-lg border border-zinc-200 bg-white p-3 shadow-sm transition hover:border-sky-300 dark:border-zinc-800 dark:bg-zinc-950 dark:hover:border-sky-800 sm:grid-cols-[7rem_1fr]"
    >
      <div className="relative aspect-[4/3] overflow-hidden rounded-md bg-zinc-100 dark:bg-zinc-900">
        {image ? (
          <Image src={image} alt="" fill unoptimized className="object-cover" sizes="112px" />
        ) : (
          <div className="flex h-full items-center justify-center text-xs text-zinc-400">No image</div>
        )}
      </div>
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <SourceBadge source="KP" />
          {item.condition && <span className="text-xs text-zinc-500">{item.condition}</span>}
        </div>
        <h3 className="mt-1 line-clamp-2 text-sm font-semibold text-zinc-950 dark:text-zinc-50">{item.title}</h3>
        {item.category && (
          <p className="mt-1 text-xs text-sky-700 dark:text-sky-300">{item.category.replace(/\//g, " › ")}</p>
        )}
        <p className="mt-2 text-lg font-bold text-zinc-950 dark:text-zinc-50">{nativePrice}</p>
        {item.priceEur != null && item.currency !== "EUR" && (
          <p className="text-xs text-zinc-500">{formatEur(item.priceEur)}</p>
        )}
        {item.location && <p className="mt-1 text-xs text-zinc-500">{item.location}</p>}
        {(item.postedAt || item.postedAtSource) && (
          <p className="mt-1 text-xs text-zinc-500">
            {item.postedAtSource && <span>{item.postedAtSource}</span>}
            {item.postedAt && (
              <span>
                {item.postedAtSource ? " · " : ""}
                {new Date(item.postedAt).toLocaleDateString("sr-RS")}
              </span>
            )}
          </p>
        )}
      </div>
    </a>
  );
}

export function PriceCompareExplorer() {
  const [form, setForm] = useState<SearchForm>(initialForm);
  const [result, setResult] = useState<CompareSearchResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canSearch = form.query.trim().length >= 2 && !loading;
  const kpData = result && "results" in result.kp ? result.kp : null;
  const kpError = result && "error" in result.kp ? result.kp.error : null;

  const olxResults = useMemo(() => result?.olx.results ?? [], [result]);
  const kpResults = useMemo(() => kpData?.results ?? [], [kpData]);

  function update<K extends keyof SearchForm>(key: K, value: SearchForm[K]) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSearch) return;

    setLoading(true);
    setError(null);

    const payload = {
      query: form.query.trim(),
      categoryId: form.categoryId ? Number(form.categoryId) : undefined,
      priceFrom: form.priceFrom ? Number(form.priceFrom) : undefined,
      priceTo: form.priceTo ? Number(form.priceTo) : undefined,
      condition: form.condition,
      listingType: form.listingType,
      pageCount: Number(form.pageCount),
      itemLimit: Number(form.itemLimit),
      hasPriceOnly: form.hasPriceOnly,
    };

    try {
      const res = await fetch("/api/compare-search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Search failed");
        return;
      }
      setResult(data as CompareSearchResponse);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Network error");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <section className="rounded-lg border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-950">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-zinc-950 dark:text-zinc-50">
              OLX vs KP Price Compare
            </h1>
            <p className="mt-1 text-sm text-zinc-500">
              Live OLX.ba market search (sorted by highest price) compared with pre-scraped{" "}
              <span className="font-medium text-zinc-700 dark:text-zinc-300">aleksandar-ns</span> inventory on
              KupujemProdajem.
            </p>
          </div>
          {result && (
            <div className="flex flex-wrap gap-2">
              <a
                href={result.olx.searchUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="rounded-lg border border-emerald-200 px-3 py-2 text-sm font-medium text-emerald-800 transition hover:border-emerald-300 dark:border-emerald-900 dark:text-emerald-200"
              >
                Open on OLX.ba
              </a>
              {kpData && (
                <a
                  href={kpData.sellerUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="rounded-lg border border-sky-200 px-3 py-2 text-sm font-medium text-sky-800 transition hover:border-sky-300 dark:border-sky-900 dark:text-sky-200"
                >
                  Open KP seller
                </a>
              )}
            </div>
          )}
        </div>

        <form onSubmit={onSubmit} className="mt-5 grid gap-4">
          <div className="grid gap-3 lg:grid-cols-[1.4fr_0.6fr_0.6fr_0.6fr]">
            <label className="grid gap-1 text-sm font-medium text-zinc-700 dark:text-zinc-300">
              Keywords
              <input
                value={form.query}
                onChange={(e) => update("query", e.target.value)}
                placeholder="iphone 15 pro max"
                className="h-11 rounded-lg border border-zinc-200 bg-zinc-50 px-3 text-sm text-zinc-950 outline-none transition placeholder:text-zinc-400 focus:border-emerald-500 focus:bg-white dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-50"
              />
            </label>
            <label className="grid gap-1 text-sm font-medium text-zinc-700 dark:text-zinc-300">
              Category ID
              <input
                value={form.categoryId}
                onChange={(e) => update("categoryId", e.target.value.replace(/\D/g, ""))}
                placeholder="optional"
                inputMode="numeric"
                className="h-11 rounded-lg border border-zinc-200 bg-zinc-50 px-3 text-sm text-zinc-950 outline-none transition placeholder:text-zinc-400 focus:border-emerald-500 focus:bg-white dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-50"
              />
            </label>
            <label className="grid gap-1 text-sm font-medium text-zinc-700 dark:text-zinc-300">
              Min KM
              <input
                value={form.priceFrom}
                onChange={(e) => update("priceFrom", e.target.value.replace(/\D/g, ""))}
                inputMode="numeric"
                className="h-11 rounded-lg border border-zinc-200 bg-zinc-50 px-3 text-sm text-zinc-950 outline-none transition focus:border-emerald-500 focus:bg-white dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-50"
              />
            </label>
            <label className="grid gap-1 text-sm font-medium text-zinc-700 dark:text-zinc-300">
              Max KM
              <input
                value={form.priceTo}
                onChange={(e) => update("priceTo", e.target.value.replace(/\D/g, ""))}
                inputMode="numeric"
                className="h-11 rounded-lg border border-zinc-200 bg-zinc-50 px-3 text-sm text-zinc-950 outline-none transition focus:border-emerald-500 focus:bg-white dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-50"
              />
            </label>
          </div>

          <div className="grid gap-3 lg:grid-cols-[1fr_1fr_0.8fr]">
            <label className="grid gap-1 text-sm font-medium text-zinc-700 dark:text-zinc-300">
              Condition
              <Segmented
                value={form.condition}
                onChange={(value) => update("condition", value as SearchForm["condition"])}
                options={[
                  { value: "all", label: "All" },
                  { value: "new", label: "New" },
                  { value: "used", label: "Used" },
                ]}
              />
            </label>
            <label className="grid gap-1 text-sm font-medium text-zinc-700 dark:text-zinc-300">
              Type
              <select
                value={form.listingType}
                onChange={(e) => update("listingType", e.target.value as SearchForm["listingType"])}
                className="h-11 rounded-lg border border-zinc-200 bg-zinc-50 px-3 text-sm text-zinc-950 outline-none transition focus:border-emerald-500 focus:bg-white dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-50"
              >
                <option value="all">All listings</option>
                <option value="sell">For sale</option>
                <option value="rent">For rent</option>
                <option value="buy">Buying</option>
              </select>
            </label>
            <label className="grid gap-1 text-sm font-medium text-zinc-700 dark:text-zinc-300">
              Sample
              <select
                value={`${form.pageCount}:${form.itemLimit}`}
                onChange={(e) => {
                  const [pageCount, itemLimit] = e.target.value.split(":");
                  update("pageCount", pageCount);
                  update("itemLimit", itemLimit);
                }}
                className="h-11 rounded-lg border border-zinc-200 bg-zinc-50 px-3 text-sm text-zinc-950 outline-none transition focus:border-emerald-500 focus:bg-white dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-50"
              >
                <option value="1:12">12 items</option>
                <option value="1:24">24 items</option>
                <option value="2:36">36 items</option>
                <option value="3:60">60 items</option>
              </select>
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="flex items-center gap-2 text-sm font-medium text-zinc-700 dark:text-zinc-300">
              <input
                type="checkbox"
                checked={form.hasPriceOnly}
                onChange={(e) => update("hasPriceOnly", e.target.checked)}
                className="h-4 w-4 rounded border-zinc-300 text-emerald-600 focus:ring-emerald-500"
              />
              Priced only (OLX)
            </label>
            <button
              type="submit"
              disabled={!canSearch}
              className="h-11 rounded-lg bg-zinc-950 px-5 text-sm font-semibold text-white shadow-sm transition hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-white"
            >
              {loading ? "Comparing prices..." : "Compare prices"}
            </button>
          </div>
          {error && (
            <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-200">
              {error}
            </p>
          )}
        </form>
      </section>

      {result && (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Metric
              accent="olx"
              label="OLX median"
              value={formatEur(result.comparison.olxMedianEur)}
              sub={`${olxResults.length} live results · ${formatKm(result.olx.analytics.overall.median)}`}
            />
            <Metric
              accent="kp"
              label="KP median"
              value={formatEur(result.comparison.kpMedianEur)}
              sub={
                kpData
                  ? `${kpResults.length} matches · ${kpData.inventoryCount} total inventory`
                  : (kpError ?? "No KP data")
              }
            />
            <Metric
              accent="delta"
              label="OLX − KP (EUR)"
              value={
                result.comparison.deltaEur != null
                  ? `${result.comparison.deltaEur >= 0 ? "+" : ""}${result.comparison.deltaEur} EUR`
                  : "n/a"
              }
              sub={
                result.comparison.deltaEur != null
                  ? result.comparison.deltaEur > 0
                    ? "OLX asks more on median"
                    : result.comparison.deltaEur < 0
                      ? "KP asks more on median"
                      : "Same median price"
                  : "Need priced results on both sides"
              }
            />
            <Metric
              label="Data freshness"
              value="Live vs cached"
              sub={`OLX: ${new Date(result.olx.fetchedAt).toLocaleString()}${
                kpData?.dataAge
                  ? ` · KP: ${new Date(kpData.dataAge).toLocaleString()}`
                  : ""
              }`}
            />
          </div>

          {kpError && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-100">
              <p className="font-medium">KupujemProdajem data unavailable</p>
              <p className="mt-1">{kpError}</p>
              <p className="mt-2 text-xs opacity-80">
                Run <code className="rounded bg-amber-100 px-1 dark:bg-amber-900">npm run scrape:kp-seller</code> to
                populate the SQLite database.
              </p>
            </div>
          )}

          <div className="grid gap-6 lg:grid-cols-2">
            <section className="flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-lg font-semibold text-zinc-950 dark:text-zinc-50">
                  <SourceBadge source="OLX" className="mr-2" />
                  OLX.ba results
                </h2>
                <span className="text-sm text-zinc-500">{olxResults.length} items</span>
              </div>
              <div className="flex flex-col gap-3">
                {olxResults.map((item) => (
                  <OlxListingCard key={item.id} item={item} />
                ))}
                {olxResults.length === 0 && (
                  <div className="rounded-lg border border-dashed border-zinc-300 bg-zinc-50 p-6 text-center text-sm text-zinc-500 dark:border-zinc-700 dark:bg-zinc-900">
                    No OLX.ba listings matched this search.
                  </div>
                )}
              </div>
            </section>

            <section className="flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-lg font-semibold text-zinc-950 dark:text-zinc-50">
                  <SourceBadge source="KP" className="mr-2" />
                  KupujemProdajem (aleksandar-ns)
                </h2>
                <span className="text-sm text-zinc-500">{kpResults.length} items</span>
              </div>
              <div className="flex flex-col gap-3">
                {kpResults.map((item) => (
                  <KpListingCard key={item.id} item={item} />
                ))}
                {kpData && kpResults.length === 0 && (
                  <div className="rounded-lg border border-dashed border-zinc-300 bg-zinc-50 p-6 text-center text-sm text-zinc-500 dark:border-zinc-700 dark:bg-zinc-900">
                    No KP listings matched this search in the scraped inventory.
                  </div>
                )}
              </div>
            </section>
          </div>
        </>
      )}
    </div>
  );
}
