import Link from "next/link";
import { SavedSearchesList } from "@/components/SavedSearchesList";
import { AddSearchForm } from "@/components/AddSearchForm";

export default function Home() {
  return (
    <div className="flex flex-1 flex-col">
      <header className="border-b border-zinc-200 bg-white/80 backdrop-blur dark:border-zinc-800 dark:bg-zinc-950/80">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-4">
          <Link href="/" className="text-lg font-bold tracking-tight">
            KP-OLX
          </Link>
          <nav className="flex gap-4 text-sm font-medium text-zinc-600 dark:text-zinc-400">
            <Link href="/" className="hover:text-zinc-900 dark:hover:text-zinc-100">
              Dashboard
            </Link>
          </nav>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-10 px-4 py-10">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50 sm:text-3xl">
            Compare prices across{" "}
            <span className="text-emerald-600 dark:text-emerald-400">OLX.ba</span>{" "}
            &amp;{" "}
            <span className="text-sky-600 dark:text-sky-400">KupujemProdajem</span>
          </h1>
          <p className="mt-2 text-zinc-600 dark:text-zinc-400">
            Add search URLs from either platform. All results are scraped, stored, and tracked over time.
          </p>
        </div>

        <AddSearchForm />

        <SavedSearchesList />
      </main>
    </div>
  );
}
