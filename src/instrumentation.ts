export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.CRON_INGEST_ENABLED !== "true") return;

  const cron = (await import("node-cron")).default;
  const { refreshAllSavedSearches } = await import("@/lib/saved-search");

  cron.schedule("0 */4 * * *", async () => {
    console.log("[cron] Starting refresh of all saved searches…");
    try {
      const { total, results } = await refreshAllSavedSearches();
      const ok = results.filter((r) => !r.error).length;
      console.log(`[cron] Refreshed ${ok}/${total} saved searches`);
    } catch (err) {
      console.error("[cron] refresh failed", err);
    }
  });

  console.log("[cron] Saved-search refresh scheduled every 4 hours");
}
