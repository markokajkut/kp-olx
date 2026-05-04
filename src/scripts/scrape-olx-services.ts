#!/usr/bin/env tsx
/**
 * Scrape OLX.ba services listings from a category (default: 2159 "Servisi i usluge").
 *
 * For each listing page it extracts:
 *   - id, url, title, location, price
 *   - phone numbers (BiH mobile/landline): from "Detaljni opis" first, then sidebar
 *     "Broj" button → modal "Broj telefona" (or hidden-number message)
 *
 * List pagination stops when:
 *   - two consecutive pages have **no** listing links, or
 *   - a non-empty page has the **same article IDs** as the previous non-empty page.
 *     (OLX repeats the last results page for any higher `page=` — there is no 404.)
 *
 * Usage:
 *   npx tsx src/scripts/scrape-olx-services.ts                    # all pages
 *   npx tsx src/scripts/scrape-olx-services.ts --end-page 5       # first 5 pages only
 *   npx tsx src/scripts/scrape-olx-services.ts --concurrency 6    # 6 parallel detail workers
 *   npx tsx src/scripts/scrape-olx-services.ts --format csv       # CSV output
 *
 * Output:
 *   - **List pages (IDs)** — appended to `...-list-pages.jsonl` after **each** list
 *     page succeeds. If the run crashes (timeout, sleep, network), you keep all
 *     pages saved before the failure. Use `--resume` with the same `--output` to
 *     continue from the last completed page.
 *   - **Detail rows** — appended to `...jsonl` (detail sidecar) per listing as
 *     before.
 *   - **Final** — full JSON/CSV to `--output` when the run finishes.
 */

import {
  chromium,
  type Browser,
  type BrowserContext,
  type Page,
} from "playwright";
import { writeFileSync, appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import * as cheerio from "cheerio";
import type { AnyNode } from "domhandler";

// ---------- CLI ----------

type Args = {
  categoryId: number;
  startPage: number;
  endPage: number | null;
  concurrency: number;
  output: string;
  format: "json" | "csv";
  headless: boolean;
  delayMs: number;
  clickReveal: boolean;
  skipExisting: boolean;
  /** Load ids from *-list-pages.jsonl and continue from the next page */
  resume: boolean;
  /** `page.goto` timeout for list pages (ms) */
  listTimeoutMs: number;
  /** Retries for a failed list `page.goto` */
  listGotoRetries: number;
};

function parseArgs(argv: string[]): Args {
  const defaults: Args = {
    categoryId: 2159,
    startPage: 1,
    endPage: null,
    concurrency: 4,
    output: "",
    format: "json",
    headless: true,
    delayMs: 250,
    clickReveal: true,
    skipExisting: true,
    resume: false,
    listTimeoutMs: 120_000,
    listGotoRetries: 3,
  };

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => argv[++i];
    switch (a) {
      case "--category-id": defaults.categoryId = Number.parseInt(next(), 10); break;
      case "--start-page": defaults.startPage = Number.parseInt(next(), 10); break;
      case "--end-page": defaults.endPage = Number.parseInt(next(), 10); break;
      case "--concurrency": defaults.concurrency = Math.max(1, Number.parseInt(next(), 10)); break;
      case "--output": defaults.output = next(); break;
      case "--format": {
        const f = next();
        if (f !== "json" && f !== "csv") throw new Error(`--format must be json|csv`);
        defaults.format = f;
        break;
      }
      case "--headed": defaults.headless = false; break;
      case "--delay-ms": defaults.delayMs = Math.max(0, Number.parseInt(next(), 10)); break;
      case "--no-click-reveal": defaults.clickReveal = false; break;
      case "--no-skip-existing": defaults.skipExisting = false; break;
      case "--resume": defaults.resume = true; break;
      case "--list-timeout-ms": defaults.listTimeoutMs = Math.max(5_000, Number.parseInt(next(), 10)); break;
      case "--list-goto-retries": defaults.listGotoRetries = Math.max(1, Number.parseInt(next(), 10)); break;
      case "-h":
      case "--help":
        printHelp();
        process.exit(0);
    }
  }

  if (!defaults.output) {
    const ts = new Date().toISOString().replace(/[:.]/g, "-");
    defaults.output = `data/olx-services-${defaults.categoryId}-${ts}.${defaults.format}`;
  }
  return defaults;
}

function printHelp() {
  console.log(`Usage: npx tsx src/scripts/scrape-olx-services.ts [options]

Options:
  --category-id <n>       OLX category id (default: 2159, "Servisi i usluge")
  --start-page <n>        Start page (default: 1)
  --end-page <n>          Last page (default: run until no results)
  --concurrency <n>       Parallel detail workers (default: 4)
  --output <path>         Output path (default: data/olx-services-<cat>-<ts>.<format>)
  --format json|csv       Output format (default: json)
  --headed                Show the browser window
  --delay-ms <n>          Polite delay between detail pages per worker (default: 250)
  --no-click-reveal       Don't open the sidebar "Broj" modal when the description has no number
  --no-skip-existing      Re-scrape IDs already in the JSONL sidecar
  --resume                After a crash, continue list crawl using *-list-pages.jsonl
  --list-timeout-ms <n>  Timeout for each list page navigation (default: 120000)
  --list-goto-retries <n> Retries for a failed list page goto (default: 3)
`);
}

// ---------- URL helpers ----------

const OLX_ORIGIN = "https://olx.ba";
const USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

function buildSearchUrl(categoryId: number, page: number): string {
  const params = new URLSearchParams({
    attr: "",
    attr_encoded: "1",
    category_id: String(categoryId),
    page: String(page),
  });
  return `${OLX_ORIGIN}/pretraga?${params.toString()}`;
}

/** Stable signature for comparing listing-ID sets across pages (order-independent). */
function listingIdsSignature(ids: string[]): string {
  return [...ids].sort().join(",");
}

/** One line per list page: { page, ids, scrapedAt } — survives crashes mid-crawl. */
function listPagesCheckpointPathFor(outputPath: string): string {
  return outputPath.replace(/\.(json|csv)$/i, "-list-pages.jsonl");
}

type ListPageLine = { page: number; ids: string[]; scrapedAt: string };

function readListPagesCheckpoint(
  filePath: string,
): {
  allIds: Set<string>;
  lastPage: number;
  lineCount: number;
  /** Sorted-ID signature of listings on `lastPage` (for OLX duplicate-page detection on `--resume`). */
  lastPageListingSig: string | null;
} {
  const allIds = new Set<string>();
  let lastPage = 0;
  let lineCount = 0;
  let idsAtLastPage: string[] | null = null;

  if (!existsSync(filePath)) {
    return { allIds, lastPage: 0, lineCount: 0, lastPageListingSig: null };
  }
  const txt = readFileSync(filePath, "utf8");
  for (const line of txt.split("\n")) {
    if (!line.trim()) continue;
    try {
      const row = JSON.parse(line) as ListPageLine;
      if (typeof row.page !== "number" || !Array.isArray(row.ids)) continue;
      lineCount++;
      if (row.page > lastPage) {
        lastPage = row.page;
        idsAtLastPage = row.ids.map(String).filter(Boolean);
      } else if (row.page === lastPage) {
        idsAtLastPage = row.ids.map(String).filter(Boolean);
      }
      for (const id of row.ids) {
        if (id) allIds.add(String(id));
      }
    } catch {
      // skip
    }
  }

  const lastPageListingSig =
    idsAtLastPage !== null && idsAtLastPage.length > 0
      ? listingIdsSignature(idsAtLastPage)
      : null;

  return { allIds, lastPage, lineCount, lastPageListingSig };
}

function appendListPageLine(filePath: string, line: ListPageLine) {
  ensureDir(filePath);
  appendFileSync(filePath, JSON.stringify(line) + "\n", "utf8");
}

// ---------- Phone extraction ----------

/**
 * BiH phone formats we want to catch:
 *   +387 62 636 064, 00 387 62 636 064, +38762636064
 *   062 636 064, 062-636-064, 062/636-064, 065/008-433, 062636064, 033 123 456
 * Mobile prefixes start with 06x; landlines with 03x/04x/05x.
 * International: +387 followed by area without the leading 0.
 *
 * Local numbers use `(?<!\d)0` instead of `\b0` so values glued to letters
 * ("Tel065/008-433") still match. Separators include common Unicode slashes/hyphens.
 */
const PHONE_SEP_CLASS =
  "[\\s\\-./\\uFF0F\\u2044\\u2010\\u2011\\u2013\\u2014\\u2212]";
const PHONE_REGEX = new RegExp(
  `(?:(?:\\+|00)\\s*387(?:${PHONE_SEP_CLASS}*\\d){7,12}|(?<!\\d)0(?:${PHONE_SEP_CLASS}*\\d){7,10})`,
  "g",
);

export function normalizePhone(raw: string): string | null {
  const hasPlus = /(\+|00)\s*387/.test(raw);
  const digits = raw.replace(/\D/g, "");

  // Local form: 0XYZZZZZZZ (8-9 digits starting with 0)
  if (!hasPlus) {
    if (digits.length < 8 || digits.length > 10) return null;
    if (!digits.startsWith("0")) return null;
    const rest = digits.slice(1);
    return `+387${rest}`;
  }

  // International: starts with 387 after stripping 00/+
  let d = digits;
  if (d.startsWith("00")) d = d.slice(2);
  if (!d.startsWith("387")) return null;
  if (d.length < 10 || d.length > 12) return null;
  const rest = d.slice(3);
  if (rest.length < 7 || rest.length > 9) return null;
  return `+387${rest}`;
}

export function extractPhones(text: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const m of text.matchAll(PHONE_REGEX)) {
    const phone = normalizePhone(m[0]);
    if (phone && !seen.has(phone)) {
      seen.add(phone);
      out.push(phone);
    }
  }
  return out;
}

// ---------- Scraping ----------

type ListingDetail = {
  id: string;
  url: string;
  title: string | null;
  price: string | null;
  location: string | null;
  category: string | null;
  description: string | null;
  phones: string[];
  scrapedAt: string;
  error?: string;
};

async function listPageGoto(
  page: Page,
  url: string,
  timeoutMs: number,
  maxRetries: number,
): Promise<void> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < maxRetries; attempt++) {
    try {
      if (attempt > 0) {
        const backoff = 3000 * attempt;
        process.stdout.write(` (retry ${attempt + 1}/${maxRetries} in ${backoff}ms)…`);
        await page.waitForTimeout(backoff);
      }
      await page.goto(url, { waitUntil: "domcontentloaded", timeout: timeoutMs });
      return;
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr;
}

/**
 * Walks all result pages, deduping article ids. After **each** successful page,
 * appends a line to `...-list-pages.jsonl` so a crash (timeout, sleep, network)
 * does not lose prior pages. Use the same `--output` and `--resume` to continue.
 */
async function collectArticleIds(
  browser: Browser,
  args: Args,
  outputPath: string,
): Promise<string[]> {
  const listCheckpoint = listPagesCheckpointPathFor(outputPath);
  const ctx = await browser.newContext({
    userAgent: USER_AGENT,
    locale: "bs-BA",
    extraHTTPHeaders: { "Accept-Language": "bs-BA,bs;q=0.9,hr;q=0.8,en;q=0.7" },
  });
  const page = await ctx.newPage();
  const allIds = new Set<string>();
  let p = args.startPage;
  let emptyInARow = 0;
  /** Signature of the last non-empty listing page (detect OLX repeating the last page). */
  let prevNonEmptyListingSig: string | null = null;

  if (args.resume && existsSync(listCheckpoint)) {
    const { allIds: prev, lastPage, lineCount, lastPageListingSig } =
      readListPagesCheckpoint(listCheckpoint);
    for (const id of prev) allIds.add(id);
    p = lastPage + 1;
    prevNonEmptyListingSig = lastPageListingSig;
    console.log(
      `[list] --resume: loaded ${lineCount} saved list page(s) → ${prev.size} unique ids, last page was ${lastPage} — continuing from page ${p}`,
    );
  }

  try {
    while (true) {
      if (args.endPage != null && p > args.endPage) break;
      const url = buildSearchUrl(args.categoryId, p);
      process.stdout.write(`[list] page ${p}…`);
      try {
        await listPageGoto(page, url, args.listTimeoutMs, args.listGotoRetries);
      } catch (e) {
        process.stdout.write(" FAILED\n");
        console.error(
          `[list] Stopping. Last successful pages are in: ${listCheckpoint}\n` +
            `  Re-run with: --resume and the same --output path, or a higher --list-timeout-ms (e.g. 180000).\n` +
            `  On macOS, \`caffeinate -i npx tsx ...\` keeps the system awake during long runs.`,
        );
        throw e;
      }
      await page
        .waitForSelector('a[href*="/artikal/"]', { timeout: 20_000 })
        .catch(() => { /* may have no results */ });
      await page.waitForTimeout(800);

      const ids = await page.$$eval('a[href*="/artikal/"]', (els) =>
        Array.from(
          new Set(
            (els as HTMLAnchorElement[])
              .map((a) => {
                const m = a.getAttribute("href")?.match(/\/artikal\/(\d+)/);
                return m ? m[1] : null;
              })
              .filter((x): x is string => !!x),
          ),
        ),
      );

      process.stdout.write(` ${ids.length} ids`);

      // OLX serves the same HTML as the real last page for any larger `page=` (no 404).
      if (ids.length > 0) {
        const sig = listingIdsSignature(ids);
        if (
          prevNonEmptyListingSig !== null &&
          sig === prevNonEmptyListingSig
        ) {
          process.stdout.write(
            " — same IDs as previous page (OLX pagination end); stopping.\n",
          );
          break;
        }
        prevNonEmptyListingSig = sig;
      }

      process.stdout.write("\n");
      for (const id of ids) allIds.add(id);
      const line: ListPageLine = {
        page: p,
        ids,
        scrapedAt: new Date().toISOString(),
      };
      appendListPageLine(listCheckpoint, line);

      if (ids.length === 0) {
        emptyInARow++;
        if (emptyInARow >= 2) break;
      } else {
        emptyInARow = 0;
      }
      p++;
      if (args.delayMs > 0) await page.waitForTimeout(args.delayMs);
    }
  } finally {
    await ctx.close();
  }
  return [...allIds];
}

const BIH_CITIES = [
  "Sarajevo", "Tuzla", "Mostar", "Banja Luka", "Zenica", "Bijeljina",
  "Bihać", "Prijedor", "Brčko", "Cazin", "Livno", "Travnik", "Kakanj",
  "Kalesija", "Gradiška", "Trebinje", "Zavidovići", "Gračanica", "Zvornik",
  "Derventa", "Bosanski Novi", "Novi Grad", "Ilidža", "Visoko", "Goražde",
  "Konjic", "Jajce", "Bugojno", "Srebrenik", "Lukavac", "Tešanj", "Maglaj",
  "Žepče", "Gradačac", "Doboj", "Prnjavor", "Čapljina", "Čitluk", "Široki Brijeg",
  "Ljubuški", "Grude", "Posušje", "Orašje", "Odžak", "Modriča", "Teslić",
  "Laktaši", "Prijedor", "Rogatica", "Foča", "Višegrad", "Pale", "Vogošća",
  "Hadžići", "Ilijaš", "Breza", "Olovo", "Kladanj", "Živinice", "Banovići",
  "Srebrenica", "Bratunac", "Milići",
];

/** When OLX shows no city pill and no known city appears in body text (legacy heuristic). */
const UNKNOWN_LOCATION = "(unknown location)";

const BLOCK_TAGS = new Set([
  "address", "article", "aside", "blockquote", "br", "div", "dd", "dl", "dt",
  "figcaption", "figure", "footer", "form", "h1", "h2", "h3", "h4", "h5", "h6",
  "header", "hr", "li", "main", "nav", "ol", "p", "pre", "section", "table",
  "tr", "ul",
]);

/**
 * Extract text from a Cheerio-selected subtree while preserving line breaks
 * around block-level elements and <br> tags.
 */
function extractTextWithBreaks(
  $: cheerio.CheerioAPI,
  subtree: cheerio.Cheerio<AnyNode>,
): string {
  const parts: string[] = [];

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const walk = (node: any): void => {
    if (!node) return;
    if (node.type === "text") {
      parts.push(String(node.data ?? "").replace(/\r\n?/g, "\n"));
      return;
    }
    if (node.type !== "tag") return;
    const tag = String(node.name ?? "").toLowerCase();
    if (tag === "br") {
      parts.push("\n");
      return;
    }
    if (tag === "script" || tag === "style" || tag === "noscript") return;

    const isBlock = BLOCK_TAGS.has(tag);
    if (isBlock) parts.push("\n");
    const children = (node.children ?? []) as unknown[];
    for (const c of children) walk(c);
    if (isBlock) parts.push("\n");
  };

  subtree.each((_, el) => walk(el));

  return parts
    .join("")
    .replace(/[ \t\u00A0]+/g, " ")
    .split("\n")
    .map((l) => l.trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * Extracts all useful fields from the detail page HTML using Cheerio.
 * Running on the Node side avoids the tsx/esbuild "__name is not defined"
 * issue that occurs when we pass compiled functions into `page.evaluate()`.
 */
function parseArticleHtml(html: string): Omit<ListingDetail, "id" | "url" | "scrapedAt" | "phones"> & {
  phonesRaw: string[];
  descriptionForPhoneScan: string;
} {
  const $ = cheerio.load(html);

  const title = $("h1").first().text().trim() || null;

  // Locate the description container. OLX renders it as
  // `<h2 class="section-title">Detaljni opis</h2>` followed by
  // `<div class="ad-description-container">…</div>`.
  let descContainer: cheerio.Cheerio<AnyNode> | null = null;

  const direct = $(".ad-description-container").first();
  if (direct.length) {
    descContainer = direct;
  } else {
    const headingEl = $("h1,h2,h3,h4,h5,h6")
      .toArray()
      .find((el) => /detaljni\s*opis/i.test($(el).text()));
    if (headingEl) {
      let sib = $(headingEl).next();
      while (sib.length && !/^H[1-6]$/i.test(sib.prop("tagName") ?? "")) {
        if (sib.text().trim()) {
          descContainer = sib;
          break;
        }
        sib = sib.next();
      }
    }
  }

  let description: string | null = null;
  if (descContainer && descContainer.length) {
    let raw = extractTextWithBreaks($, descContainer);
    // Strip the "Show more" button text that OLX appends to truncated descriptions.
    raw = raw.replace(/\s*\bPrikaži\s+više\s*$/i, "").trim();
    description = raw || null;
  }

  // Body text is only used for price / location heuristics — never for phones.
  const bodyText = $("body").text().replace(/[ \t\u00A0]+/g, " ").replace(/\s*\n\s*/g, "\n").trim();

  let price: string | null = null;
  const priceMatch = bodyText.match(/(\d[\d.,]*\s*KM)\b/);
  if (priceMatch) price = priceMatch[1];

  const seenCrumb = new Set<string>();
  const crumbTexts: string[] = [];
  $('a[href*="category_id="]').each((_, el) => {
    const t = $(el).text().trim();
    if (t && !seenCrumb.has(t)) {
      seenCrumb.add(t);
      crumbTexts.push(t);
    }
  });
  const category = crumbTexts.length > 0 ? crumbTexts.join(" / ") : null;

  let location: string | null = null;

  // Primary: OLX renders location as a pill with classes `btn-pill` + `city`.
  const pillSelectors = [
    ".btn-pill.city",
    ".city.btn-pill",
    "a.btn-pill.city",
    "button.btn-pill.city",
    "[class~=\"btn-pill\"][class~=\"city\"]",
  ];
  for (const sel of pillSelectors) {
    const el = $(sel).first();
    if (el.length) {
      const t = el.text().replace(/\s+/g, " ").trim();
      if (t) {
        location = t;
        break;
      }
    }
  }

  // Fallback: first BiH city name found in visible body text (fixed list).
  if (!location) {
    const cityRegex = new RegExp(
      "\\b(" + BIH_CITIES.map((c) => c.replace(/[-/\\^$*+?.()|[\]{}]/g, "\\$&")).join("|") + ")\\b",
      "i",
    );
    const locMatch = bodyText.match(cityRegex);
    if (locMatch) location = locMatch[1];
  }

  if (!location) location = UNKNOWN_LOCATION;

  // Phone extraction from listing HTML is limited to the "Detaljni opis" container.
  // Sidebar "Broj" modal is handled at runtime in scrapeArticle after parsing.
  const telPhones: string[] = [];
  if (descContainer && descContainer.length) {
    descContainer.find('a[href^="tel:"]').each((_, a) => {
      const href = $(a).attr("href");
      if (href) telPhones.push(href.replace(/^tel:/, "").trim());
    });
  }

  return {
    title,
    description,
    price,
    location,
    category,
    phonesRaw: telPhones,
    descriptionForPhoneScan: description ?? "",
  };
}

const OLX_PHONE_HIDDEN_MESSAGE = /Korisnik je sakrio broj telefona/i;

/**
 * Sidebar "Broj" opens a modal titled "Broj telefona" with the number as plain text,
 * or the message that the seller hid their number.
 */
async function tryExtractPhoneFromBrojModal(page: Page): Promise<string[]> {
  const inMain = page.locator("main").getByRole("button", { name: /\bBroj\b/i }).first();
  const brojBtn =
    (await inMain.count().catch(() => 0)) > 0 ? inMain : page.getByRole("button", { name: /\bBroj\b/i }).first();
  if ((await brojBtn.count().catch(() => 0)) === 0) return [];

  try {
    await brojBtn.scrollIntoViewIfNeeded({ timeout: 4_000 });
    await brojBtn.click({ timeout: 6_000 });
  } catch {
    return [];
  }

  const heading = page.getByText("Broj telefona", { exact: false }).first();
  const headingOk = await heading.waitFor({ state: "visible", timeout: 8_000 }).then(() => true).catch(() => false);
  if (!headingOk) return [];

  await page.waitForTimeout(150);

  let modalText = "";
  const dialog = page.locator('[role="dialog"]').first();
  if ((await dialog.count()) > 0 && (await dialog.isVisible().catch(() => false))) {
    modalText = (await dialog.innerText().catch(() => "")) ?? "";
  }
  if (!modalText.trim()) {
    modalText =
      (await page.evaluate(() => {
        const dialogEl = document.querySelector('[role="dialog"]') as HTMLElement | null;
        if (dialogEl?.textContent?.trim()) return dialogEl.innerText.trim();

        const headings = Array.from(document.querySelectorAll("h1,h2,h3,h4,h5,h6,p,span,div")).filter((el) =>
          /^Broj telefona\s*$/i.test((el.textContent || "").trim()),
        );
        const h = headings[0];
        if (!h) return "";
        let node: HTMLElement | null = h.parentElement;
        for (let depth = 0; depth < 12 && node; depth++, node = node.parentElement) {
          const t = node.innerText?.trim() ?? "";
          if (t.length >= 25 && (/\+387|387|Korisnik je sakrio/i.test(t) || /\d{3}\s*\d{3}\s*\d{3}/.test(t))) {
            return t;
          }
        }
        return (h.parentElement?.innerText ?? "").trim();
      })) ?? "";
  }

  if (OLX_PHONE_HIDDEN_MESSAGE.test(modalText)) {
    await dismissBrojModal(page).catch(() => {});
    return [];
  }

  const fromModal = extractPhones(modalText);
  await dismissBrojModal(page).catch(() => {});
  return fromModal;
}

async function dismissBrojModal(page: Page): Promise<void> {
  const dlg = page.locator('[role="dialog"]').first();
  const x = dlg.locator('button[aria-label*="atvori" i], button[aria-label*="lose" i]').first();
  if ((await x.count()) > 0 && (await x.isVisible().catch(() => false))) {
    await x.click({ timeout: 2_000 }).catch(() => {});
  } else {
    await page.keyboard.press("Escape");
  }
}

async function scrapeArticle(
  ctx: BrowserContext,
  id: string,
  args: Args,
): Promise<ListingDetail> {
  const url = `${OLX_ORIGIN}/artikal/${id}`;
  const page: Page = await ctx.newPage();
  const scrapedAt = new Date().toISOString();
  try {
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60_000 });

    // Wait for the SPA to render the real title (page shell renders instantly with empty h1)
    await page
      .waitForFunction(
        "!!document.querySelector('h1') && document.querySelector('h1').textContent.trim().length > 0",
        undefined,
        { timeout: 20_000 },
      )
      .catch(() => {});

    await page
      .waitForFunction(
        "Array.from(document.querySelectorAll('h2,h3,h4')).some(h => /detaljni\\s*opis/i.test(h.textContent || ''))",
        undefined,
        { timeout: 10_000 },
      )
      .catch(() => {});

    await page.waitForTimeout(500);

    const html = await page.content();
    const parsed = parseArticleHtml(html);

    const textPhones = extractPhones(parsed.descriptionForPhoneScan);
    const seen = new Set<string>();
    const phones: string[] = [];
    for (const raw of parsed.phonesRaw) {
      const n = normalizePhone(raw) ?? raw;
      if (n && !seen.has(n)) {
        seen.add(n);
        phones.push(n);
      }
    }
    for (const p of textPhones) {
      if (!seen.has(p)) {
        seen.add(p);
        phones.push(p);
      }
    }

    if (phones.length === 0 && args.clickReveal) {
      const modalPhones = await tryExtractPhoneFromBrojModal(page).catch(() => []);
      for (const p of modalPhones) {
        if (!seen.has(p)) {
          seen.add(p);
          phones.push(p);
        }
      }
    }

    return {
      id,
      url,
      title: parsed.title,
      price: parsed.price,
      location: parsed.location,
      category: parsed.category,
      description: parsed.description,
      phones,
      scrapedAt,
    };
  } catch (e) {
    return {
      id,
      url,
      title: null,
      price: null,
      location: null,
      category: null,
      description: null,
      phones: [],
      scrapedAt,
      error: e instanceof Error ? e.message : String(e),
    };
  } finally {
    await page.close().catch(() => {});
  }
}

// ---------- Concurrency pool ----------

/**
 * One BrowserContext per worker slot. Do **not** use `idx % N` to pick a context —
 * concurrent tasks can then share one context (e.g. idx 0 and 4), multiple pages
 * at once on the same context, and Playwright pipe IPC may fail with
 * `SyntaxError: Unexpected end of JSON input`.
 */
async function runPool<T, R>(
  items: T[],
  concurrency: number,
  contexts: BrowserContext[],
  worker: (ctx: BrowserContext, item: T, idx: number) => Promise<R>,
  onResult?: (result: R, idx: number) => void,
): Promise<R[]> {
  if (contexts.length < concurrency) {
    throw new Error("runPool: need at least one BrowserContext per worker slot");
  }
  const results: R[] = new Array(items.length);
  let cursor = 0;
  async function runWorker(slot: number) {
    const ctx = contexts[slot];
    while (true) {
      const idx = cursor++;
      if (idx >= items.length) return;
      const r = await worker(ctx, items[idx], idx);
      results[idx] = r;
      onResult?.(r, idx);
    }
  }
  await Promise.all(Array.from({ length: concurrency }, (_, slot) => runWorker(slot)));
  return results;
}

// ---------- CSV ----------

function toCsv(rows: ListingDetail[]): string {
  const header = ["id", "url", "title", "phones", "price", "location", "category", "scrapedAt", "error"];
  const esc = (s: string | null | undefined) => {
    if (s == null) return "";
    const str = String(s);
    if (/[",\n]/.test(str)) return `"${str.replace(/"/g, '""')}"`;
    return str;
  };
  const lines = [header.join(",")];
  for (const r of rows) {
    lines.push(
      [
        esc(r.id),
        esc(r.url),
        esc(r.title),
        esc(r.phones.join("; ")),
        esc(r.price),
        esc(r.location),
        esc(r.category),
        esc(r.scrapedAt),
        esc(r.error),
      ].join(","),
    );
  }
  return lines.join("\n");
}

// ---------- Resume from JSONL sidecar ----------

function ensureDir(path: string) {
  const d = dirname(path);
  if (d && !existsSync(d)) mkdirSync(d, { recursive: true });
}

function jsonlPathFor(outputPath: string): string {
  return outputPath.replace(/\.(json|csv)$/i, ".jsonl");
}

function readExistingIds(jsonlPath: string, successOnly = false): Set<string> {
  const done = new Set<string>();
  if (!existsSync(jsonlPath)) return done;
  try {
    const txt = readFileSync(jsonlPath, "utf8");
    for (const line of txt.split(/\n+/)) {
      if (!line.trim()) continue;
      try {
        const r = JSON.parse(line) as { id?: string; error?: string; title?: string | null };
        if (!r.id) continue;
        if (successOnly && (r.error || !r.title)) continue;
        done.add(r.id);
      } catch {
        // skip corrupt line
      }
    }
  } catch {
    // ignore
  }
  return done;
}

// ---------- Main ----------

async function main() {
  const args = parseArgs(process.argv.slice(2));
  console.log(`OLX services scraper — category ${args.categoryId}`);
  console.log(`Output: ${args.output} (format=${args.format}, concurrency=${args.concurrency})`);

  const outPath = resolve(process.cwd(), args.output);
  const jsonlPath = jsonlPathFor(outPath);
  const listCheckpoint = listPagesCheckpointPathFor(outPath);
  ensureDir(outPath);
  console.log(`List pages checkpoint (one JSON line per page, append): ${listCheckpoint}`);

  const existing = args.skipExisting
    ? readExistingIds(jsonlPath, /* successOnly */ true)
    : new Set<string>();
  if (existing.size > 0) {
    console.log(`Found ${existing.size} already-scraped ids in ${jsonlPath} — will skip.`);
  }

  const browser = await chromium.launch({ headless: args.headless });

  try {
    const allIds = await collectArticleIds(browser, args, outPath);
    console.log(`Collected ${allIds.length} unique listing ids.`);

    const toDo = allIds.filter((id) => !existing.has(id));
    console.log(`To scrape: ${toDo.length} (skipping ${allIds.length - toDo.length}).`);

    const ctxPool: BrowserContext[] = [];
    for (let i = 0; i < args.concurrency; i++) {
      ctxPool.push(
        await browser.newContext({
          userAgent: USER_AGENT,
          locale: "bs-BA",
          extraHTTPHeaders: { "Accept-Language": "bs-BA,bs;q=0.9,hr;q=0.8,en;q=0.7" },
        }),
      );
    }

    let completed = 0;
    const results: ListingDetail[] = [];
    const startedAt = Date.now();

    await runPool(
      toDo,
      args.concurrency,
      ctxPool,
      async (ctx, id, _idx) => {
        const res = await scrapeArticle(ctx, id, args);
        if (args.delayMs > 0) await new Promise((r) => setTimeout(r, args.delayMs));
        return res;
      },
      (res) => {
        completed++;
        results.push(res);
        appendFileSync(jsonlPath, JSON.stringify(res) + "\n", "utf8");
        const rate = (completed / ((Date.now() - startedAt) / 1000)).toFixed(2);
        const phones = res.phones.length;
        const statusIcon = res.error ? "✗" : phones > 0 ? "●" : "○";
        process.stdout.write(
          `\r[detail] ${statusIcon} ${completed}/${toDo.length} (${rate}/s) — ${res.id} — phones:${phones}     `,
        );
      },
    );

    process.stdout.write("\n");

    await Promise.all(ctxPool.map((c) => c.close().catch(() => {})));

    // Merge newly-scraped + previously-scraped for the final file.
    // Reload JSONL in full so we include results from earlier runs. For each id,
    // prefer successful entries over errored ones (so retries overwrite failures).
    const allResults: ListingDetail[] = (() => {
      if (!existsSync(jsonlPath)) return [...results];
      const lines = readFileSync(jsonlPath, "utf8").split(/\n+/).filter(Boolean);
      const byId = new Map<string, ListingDetail>();
      for (const line of lines) {
        try {
          const r = JSON.parse(line) as ListingDetail;
          if (!r.id) continue;
          const existingEntry = byId.get(r.id);
          const newIsBetter =
            !existingEntry ||
            (existingEntry.error && !r.error) ||
            (!existingEntry.title && r.title) ||
            (r.phones?.length > (existingEntry.phones?.length ?? 0));
          if (newIsBetter) byId.set(r.id, r);
        } catch {
          // skip corrupt line
        }
      }
      return [...byId.values()];
    })();

    if (args.format === "csv") {
      writeFileSync(outPath, toCsv(allResults), "utf8");
    } else {
      writeFileSync(outPath, JSON.stringify(allResults, null, 2), "utf8");
    }

    const withPhones = allResults.filter((r) => r.phones.length > 0).length;
    console.log(
      `\nDone. ${allResults.length} listings — ${withPhones} with phone numbers (${Math.round(
        (withPhones / Math.max(1, allResults.length)) * 100,
      )}%).`,
    );
    console.log(`Final:    ${outPath}`);
    console.log(`JSONL:    ${jsonlPath}`);
  } finally {
    await browser.close();
  }
}

const isEntry =
  typeof import.meta.url === "string" &&
  Boolean(process.argv[1]) &&
  import.meta.url === `file://${resolve(process.argv[1])}`;

if (isEntry) {
  main().catch((err) => {
    console.error("\nFatal error:", err);
    process.exit(1);
  });
}
