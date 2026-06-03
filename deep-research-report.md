# OLX.ba search URL engineering for analytics dashboards

## Executive summary

OLX.ba does have an official first-party API surface, but it is not a public, anonymous marketplace-search API. The official documentation at `api-documentation.olx.ba` documents authenticated resources for listings, users, categories, locations and sponsored features; authentication is via `POST /auth/login` to obtain a bearer token, or via legacy `OLX-CLIENT-ID` and `OLX-CLIENT-TOKEN` headers. I did not find a separate self-serve API-key registration flow or a documented unauthenticated search endpoint, and I did not find documented HTTP rate limits. For practical market analysis, that means the cleanest path is: use the official API only when you have valid account credentials, especially for reference data such as categories, brands, models and locations; otherwise use the public web search URLs and extract listing/detail pages conservatively. citeturn37view0turn36view0turn31view0turn31view1turn22search1turn16search0

Public web search is strongly URL-driven and appears to support two coexisting parameter “dialects”. A newer observed form uses `q`, `category_id`, `page`, `price_from`, `price_to`, `state`, `sort_by`, `sort_order`, `listing_type`, `canton`, `cities`, `brand`, `brands`, `models`, `attr` and `attr_encoded`; a legacy/localised form uses `trazilica`, `kategorija`, `stranica`, `od`, `do`, `stanje`, `sort_po`, `sort_order`, `vrsta`, `kanton`, `mjesto`, plus category-specific keys ending in `_select`, `_text`, `_min`, `_max` and `_checkbox`. It is reasonable to treat the `q`/`category_id` form as the nearer-current syntax because it aligns with current category pages and indexed result pages, but the older syntax still resolves and matters for compatibility. citeturn24search6turn28search0turn24search10turn23search12turn24search0turn27search9turn24search2turn33search12

The most important precision filter is `attr`. In observed live URLs it serialises category-attribute filters as `attributeId(value):attributeId(value)`. When `attr_encoded=1` is present, the `attr` value correlates with a UTF-8 hex encoding of that same mini-language. For example, an observed encoded value decodes to `1848(Ljetne,All season (Cjelogodišnje))`, while another decodes to `2(2008-2012):7(Dizel)`. The cleanest way to create these reliably is to query the official categories resource for attribute IDs and allowed options, then generate the `attr` string programmatically. citeturn23search8turn24search0turn24search12turn32view0

For extraction, OLX.ba is feasible but should be treated as a dynamic, policy-sensitive target rather than a static HTML catalogue. In the sampled pages, result snippets clearly contained listing-card data, but the simplified page parse did not expose stable search-card DOM nodes, whereas item pages consistently exposed stable anchors such as title, price, breadcrumbs, location, condition, “Obnovljen”, “ID”, “Pregledi”, and seller/shop badges. An undocumented `json=da` search parameter was observed in indexed URLs, but opening those URLs via ordinary GET still returned HTML rather than a usable public JSON document. That points to a robust pipeline design: search URL builder → listing-link extractor → detail-page normaliser → warehouse/dashboards. citeturn27search4turn10view4turn29view0turn30view0turn5view0turn12search2

Legally and operationally, the caution flags are clear. OLX.ba’s terms say personal data are protected, site data are protected by copyright, and copying, redistribution or other reuse without authorisation can be unlawful; the cookie notice confirms that the platform uses necessary, performance and functional cookies; and regulators such as the French privacy regulator and the UK privacy regulator emphasise that scraping publicly accessible data still requires safeguards, transparency and minimisation when personal data are involved. In short: keep the scope narrow, avoid collecting contact data unless strictly necessary, do not scrape private-message flows, cache slowly, and re-check first-party policy surfaces before production. citeturn8view1turn8view2turn34view0turn34view1

## Official interfaces and access model

The official first-party API reference documents the following resource groups: Listings, Users, Categories, Locations and Sponsored. The authentication guide says every API request needs authentication, that tokenless or insufficiently authorised requests can return `404 Not Found` or `403 Forbidden`, and that requests must use HTTPS. Token acquisition is documented via `POST /auth/login` with `username`, `password` and `device_name`; legacy token auth is also documented via `OLX-CLIENT-ID` and `OLX-CLIENT-TOKEN` headers. The reference also includes a partners page stating that OLX does not itself provide API integration services and instead lists external integration partners. citeturn37view0turn36view0turn16search0

The official help centre also explicitly says that an OLX Shop can connect a website “putem API integracije”, which is useful as a policy signal: API integration is a real supported commercial workflow, but the public documentation and help content point towards authenticated shop/account use rather than anonymous market-wide search. That distinction is important for dashboard design: if you have a shop/account token, lean on the API for your own listings and all reference tables; if you do not, treat the public site as a web-source rather than an API source. citeturn35view0turn37view0turn36view0

The most useful official endpoints for search construction are the reference-data endpoints, not the listing-mutation endpoints. `GET /categories` returns category objects with flags such as `show_price`, `show_brand`, `has_models`, `show_condition` and `show_map`; `GET /categories/:id/attributes` returns attribute IDs, internal names, display names, input types and allowed options; `GET /categories/:id/brands` and `GET /categories/:id/brands/:brand_id/models` provide brand/model IDs; and the locations resource provides countries, states, cantons and cities, including city coordinates. That is enough to build a reference warehouse for query generation and geospatial analysis. citeturn31view0turn32view0turn31view1turn31view2

The users resource is similarly useful for dashboards when you control the authenticated account. `GET /users/:username/listings` exposes a paginated response with `data` and `meta`, including fields such as `id`, `category_id`, `title`, `price`, `display_price`, `date`, `sponsored`, `available`, `shipping`, `user_type`, `user_id`, `state`, `status`, `location`, `listing_type`, `refresh_available`, and pagination metadata including `current_page`, `last_page` and `per_page: 20`. This is enough for an authenticated “my listings” dashboard without scraping the public search pages at all. citeturn22search1

No HTTP request-rate policy, `429` contract, or documented burst/concurrency limits were visible in the official API documentation pages reviewed here. The “listing limits” and “listing refresh limits” endpoints refer to posting/refresh quotas and promotional allowances rather than network-level rate limiting. Treat HTTP rate limits as unspecified and validate them conservatively in a test environment. citeturn13search3turn14search0

The table below summarises the first-party surfaces that matter most for a search-analysis project. citeturn37view0turn36view0turn31view0turn31view1turn35view0turn16search0

| Surface | What it gives you | Auth | Practical use |
|---|---|---:|---|
| API reference | Listings, users, categories, locations, sponsored resources | Required | Best source for IDs, schemas and owned-listing analytics |
| `POST /auth/login` | Bearer token from account credentials | Required | Official token flow; no separate API-key flow found |
| Legacy token headers | `OLX-CLIENT-ID`, `OLX-CLIENT-TOKEN` | Required | Backward-compatible auth path |
| Help centre | Terms, privacy, cookies, OLX Shop/API-integration note | Not for reading | Policy and integration context |
| Partners page | External integration vendors | Not for reading | Useful if you want supported implementation help |
| Public site search | Search URL grammar and live market results | Anonymous browsing | Needed for public marketplace analysis without a token |

## Search URL grammar and parameter mapping

OLX.ba search URLs are built around `/pretraga` with ordinary query-string parameters. In current-looking URLs, free-text search is typically `q=...`; in legacy/localised URLs it is `trazilica=...`. Category selection appears as `category_id=...` in the newer form and `kategorija=...` in the older form. Pagination is `page=...` in the newer form and `stranica=...` in the older form. Spaces are encoded as `+`, comma-separated multi-selections are URL-encoded as `%2C`, and the platform appears tolerant of both upper- and lower-case sort directions in legacy URLs. citeturn24search6turn27search10turn26search2turn9search0turn24search2

The newer observed parameter set is the one to target first. It maps naturally to the current UI, to the official API’s naming, and to indexed result pages for mobile phones, cars, apartments and broader catalogue searches. `state=1` correlated with “Novo”; `state=2` correlated with “Polovno”. `sort_by=date&sort_order=desc` clearly maps to “Najnoviji”, and `sort_by=price&sort_order=asc` to “Najjeftiniji”. `listing_type=rent` is used on rental property pages; `listing_type=sell` appears on commerce pages; the API also documents `buy` as an allowed value. `price_from` and `price_to` are straightforward numeric bounds. `available=1`, `has_price=1`, `has_discount=1` and `sponsored=1` are consistent with the visible toggles for immediate availability, explicit price, discount/offer and promoted listings. `shipping=1` is observed, but the exact distinction between “OLX brza dostava” and “Besplatna OLX dostava” could not be pinned down from first-party documentation alone, so its exact semantic meaning should be treated as unspecified. citeturn23search1turn23search2turn24search0turn24search7turn28search0turn24search10turn14search0turn10view1turn10view3turn27search1

The newer location/taxonomy parameters are also workable. `canton=...` is used for broad regional filtering, while `cities=...` accepts one or more comma-separated city IDs. The official locations resource shows that city objects carry `id`, `name`, `lat`, `lon`, `country_id`, `canton_id` and `state_id`, and that `/cantons/:id/cities` returns usable city IDs such as `133` for Centar and `132` for Novi Grad under canton `9`. That makes it practical to build a reusable location dictionary and then generate search URLs from canonical IDs rather than hand-maintained strings. `brand`, `brands` and `models` are similarly ID-based and line up with the official brand/model resources. citeturn28search0turn28search2turn28search4turn24search0turn27search5turn31view1turn32view0

The following table consolidates the most useful newer parameters that were actually observed in live URLs or explicitly documented by the API. Items marked “unspecified” were visible but not formally documented for public search. citeturn24search6turn23search12turn24search0turn28search0turn31view1turn32view0

| Parameter | Observed role | Observed values / format | Status |
|---|---|---|---|
| `q` | Free-text search | URL-encoded text, spaces as `+` | Observed |
| `category_id` | Category selector | Numeric ID | Observed |
| `page` | Pagination | Integer | Observed |
| `price_from`, `price_to` | Price bounds | Numeric | Observed |
| `state` | Condition | `1` = new, `2` = used | Observed |
| `sort_by` | Sort dimension | `date`, `price` | Observed |
| `sort_order` | Sort direction | `asc`, `desc` | Observed |
| `listing_type` | Marketplace intent | `sell`, `rent`; `buy` documented by API | Observed + documented |
| `canton` | Region/canton/state filter | Numeric ID | Observed |
| `cities` | One or more city IDs | CSV list, URL-encoded | Observed |
| `brand`, `brands` | Brand filter | Numeric ID(s) | Observed |
| `models` | Model filter | CSV list of numeric IDs | Observed |
| `available` | Immediately available | `1` | Observed |
| `has_price` | Explicit price only | `1` | Observed |
| `has_discount` | Discount offers | `1` | Observed |
| `sponsored` | Promoted listings only | `1` | Observed |
| `shipping` | Shipping-related filter | `1` | Observed, exact label mapping unspecified |
| `attr` | Attribute filter payload | Mini-language described below | Observed |
| `attr_encoded` | Encoding mode for `attr` | `1` | Observed |
| `cbid` | Internal/category-related selector | Numeric | Observed, meaning unspecified |

The older syntax still matters because it continues to resolve and because search engines still surface it widely. The legacy pattern uses `trazilica`, `kategorija`, `stranica`, `od`, `do`, `stanje`, `sort_po`, `sort_order`, `vrsta`, `kanton`, `mjesto`, and many category attributes exposed directly as individual query keys: for example `_select`, `_text`, `_min`, `_max`, and `_checkbox=on`. This form is especially common on older vehicle and property URLs. It is more verbose, but it can still be useful for reconnaissance because each attribute name is human-readable. citeturn27search9turn24search2turn33search12turn27search12turn25search1

| Legacy pattern | Likely role | Example |
|---|---|---|
| `trazilica` | Free-text query | `trazilica=vw` |
| `kategorija` | Category ID | `kategorija=38` |
| `stranica` | Pagination | `stranica=2` |
| `od`, `do` | Price min/max | `od=1000&do=1600` |
| `stanje` | Condition | `stanje=1`, `stanje=2` |
| `sort_po` | Sort field | `cijena`, `datum`, `godiste` observed |
| `sort_order` | Sort direction | `ASC`, `DESC`, `desc` observed |
| `vrsta` | Listing/seller-style filter | `sve`, `samoprodaja` observed |
| `kanton`, `mjesto` | Region/place IDs | Numeric |
| `*_select` | Enumerated attribute | `transmisija_select=Manuelni` |
| `*_text` | Text attribute | `model_text=80+jaje` |
| `*_min`, `*_max` | Numeric ranges | `kilovata-kw_min=83` |
| `*_checkbox=on` | Boolean flag | `registrovan-ocarinjen_checkbox=on` |
| `vrstapregleda` | View mode | `vrstapregleda=tabela` |
| `v_b`, `v_m`, `t`, `id`, `p1`, `novapretraga` | Internal/legacy UI state | Observed, semantics unspecified |

The `attr` payload is where precision becomes powerful. In plain form, observed URLs use a colon-delimited mini-language such as `1842(5x112):1843(5):1839(16)` or `2302(12+GB):2270(512+GB)`. In encoded form, observed `attr` values decode cleanly from UTF-8 hex to the same structure, for example `31383438...` → `1848(Ljetne,All season (Cjelogodišnje))` and `32283230...` → `2(2008-2012):7(Dizel)`. That is an inference from observed live URLs, but it is a strong and actionable one. citeturn24search12turn23search12turn23search8turn24search0

```text
Observed plain attr examples
  1842(5x112):1843(5):1839(16)
  2302(12+GB):2270(512+GB)

Observed encoded attr examples
  31383438284c6a65746e652c416c6c20736561736f6e2028436a656c6f676f6469c5a16e6a652929
    -> 1848(Ljetne,All season (Cjelogodišnje))

  3228323030382d32303132293a372844697a656c29
    -> 2(2008-2012):7(Dizel)
```

The most reliable way to construct such filters is this sequence: choose the category; fetch its official attribute definitions, brands and models from the authenticated API; turn the chosen options into the `attr` mini-language; hex-encode only if you want to mirror `attr_encoded=1` URLs; then add the broad search controls such as `q`, `price_from`, `state`, `listing_type`, `canton`, `cities`, `sort_by` and `page`. citeturn32view0turn31view1

The sample query patterns below are the most practically useful combinations for analytics. All are based on live observed URL forms. citeturn24search6turn28search0turn24search0turn27search9

| Goal | Query string pattern | Expected response cues |
|---|---|---|
| Newest iPhone 15 listings | ``/pretraga?q=iphone+15&category_id=31&page=1&sort_by=date&sort_order=desc`` | Mobile-phone listing cards ordered by newest |
| Rental flats in selected Sarajevo municipalities | ``/pretraga?canton=9&category_id=23&cities=133,130,131&listing_type=rent`` | Property filters for room count, area, furnishing, heating; rental-result cards |
| Cars filtered by brand, models, price, year and fuel | ``/pretraga?category_id=18&brand=77&brands=77&models=7895,1450,1897,7910&price_from=8000&price_to=10000&sort_by=date&sort_order=desc&attr=<hex>&attr_encoded=1`` | Vehicle filters plus chips such as year/fuel; newest car cards |
| Legacy graphics-card search by price and seller style | ``/pretraga?kategorija=38&od=1000&do=1600&stanje=1&sort_po=cijena&sort_order=desc&vrsta=samoprodaja&grafi-ka-karta_text=gtx+970`` | Older localised result page that still resolves |

## Extraction feasibility and code patterns

From an extractor’s point of view, OLX.ba sits in a middle ground. Public result pages are browsable without logging in, and listing detail pages expose rich public metadata, but the search-result markup is not as conveniently static as a simple server-rendered catalogue. In this research environment, the simplified open-page parse did not surface stable result-card nodes even though the search snippets clearly showed listing-card fields such as title, condition, vehicle specs, price, relative time and badges. By contrast, item pages consistently exposed `ID`, `Obnovljen`, `Pregledi`, category breadcrumbs, location, condition, and seller/shop labels such as `OLX shop` and `Registrovani Trgovac`. That makes a two-step crawler materially safer than trying to rely on brittle search-card CSS classes. citeturn27search4turn27search7turn10view4turn29view0turn30view0

An undocumented `json=da` flag was observed on public `/pretraga` URLs, but opening those URLs still returned HTML rather than a clean public JSON response. I therefore would not build a production extractor around `json=da` unless a live browser-network inspection confirms a stable contract in your own environment. Likewise, I did not find a documented public search API route in the official API reference. citeturn5view0turn12search2turn37view0

The fetched `robots.txt` is unusual. The retrieved text exposed only a content-signals preamble describing `search`, `ai-input` and `ai-train` meanings, and stating that restrictions expressed via those signals are rights reservations under Article 4 of Directive (EU) 2019/790; the retrieved text did not expose conventional `Allow`/`Disallow` lines. Because the retrieval may be partial or the file may be served dynamically, treat crawl directives as not fully verified and re-check the file directly before production. In parallel, OLX.ba’s terms explicitly state that site data are protected by copyright and that copying, redistribution or other reuse without permission is unlawful. citeturn1view0turn21search10turn8view1

The cookie policy confirms that necessary cookies support browsing and essential functions, while performance and functional cookies remember user choices and can be read when users revisit the site. That means a session-aware HTTP client is prudent, especially for multi-page browsing and for keeping location/filter state stable, even if anonymous browsing works for basic pages. The item pages also show that user-contact interaction is gated behind login, which is another reason to keep your dashboard focused on public listing metadata rather than any attempt to access communications data. citeturn8view2turn29view0turn30view0

Legality is not “yes/no” in the abstract. OLX.ba’s own terms and privacy text, plus official privacy-regulator guidance, point towards a narrow compliance posture: collect only what you need, avoid personal contact data and sensitive data, do not republish raw scraped content, and build minimisation and deletion pathways into your warehouse. citeturn8view1turn34view0turn34view1

The expected page structures, based on sampled pages, look roughly like this. The markup skeleton is simplified intentionally; exact class names were not recoverable from the sampled parser output. citeturn27search4turn29view0turn30view0

```html
<!-- Result-card shape as exposed in search snippets -->
<a href="/artikal/55873279">GIGA.BA OPEL VIVARO ANDROID MULTIMEDIJA EKRAN NAVI</a>
<div>OLX SHOP</div>
<div>Dostupno odmah</div>
<div>Novo / Polovno</div>
<div>260 KM</div>
<div>za 6 dana</div>

<!-- Detail-page shape as exposed on item pages -->
<h1>GIGA.BA OPEL VIVARO ANDROID MULTIMEDIJA EKRAN NAVI</h1>
<div>260 KM</div>
<nav>Dijelovi za vozila › Za automobile › CD/DVD/MC/Radio player za automobile</nav>
<div>Sarajevo - Novi Grad</div>
<div>Novo</div>
<div>Obnovljen: 01.05.2024 u 01:12</div>
<div>ID: 55873279</div>
<div>Pregledi: 120</div>
<section>
  <h3>OLX shop</h3>
  <a>GIGAdoo</a>
  <div>Registrovani Trgovac</div>
</section>
```

Because class names are unspecified, use semantic selectors and label-driven parsing rather than brittle CSS. The following extraction anchors are the most robust starting points. The search-link rules are intentionally permissive because both root-domain and shop-subdomain article paths are visible. citeturn29view0turn30view0

| Field | Suggested extractor |
|---|---|
| Listing URL from search page | `//a[contains(@href,'/artikal/')]` or regex on `href` |
| Listing ID | regex on full text: `ID:\s*(\d+)` |
| Updated timestamp | regex on full text: `Obnovljen:\s*(.+)` |
| Views | regex on full text: `Pregledi:\s*(\d+)` |
| Condition | text search for `Novo` / `Korišteno` near summary block |
| Seller/shop name | text immediately after `OLX shop` block |
| Seller type | text search for labels such as `OLX shop`, `Registrovani Trgovac` |
| Location | summary block between breadcrumbs and condition |

The Python snippet below shows the minimum viable pattern: build a URL, encode `attr`, fetch a page conservatively, extract item URLs, and normalise details by stable text labels rather than DOM classes.

```python
from urllib.parse import urlencode, urljoin
import re
import requests
from bs4 import BeautifulSoup

BASE = "https://olx.ba"

HEADERS = {
    "User-Agent": "Mozilla/5.0 (compatible; analytics-research/1.0)",
    "Accept-Language": "en-GB,en;q=0.9,bs;q=0.8",
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
}

def encode_attr(filters: dict[int, list[str]], hex_encode: bool = True) -> tuple[str, int | None]:
    """
    filters example:
      {
        2: ["2008-2012"],   # Godište
        7: ["Dizel"],       # Gorivo
      }
    """
    attr_text = ":".join(f"{attr_id}({','.join(values)})" for attr_id, values in filters.items())
    return (attr_text.encode("utf-8").hex(), 1) if hex_encode else (attr_text, None)

def build_search_url(**params) -> str:
    params = {k: v for k, v in params.items() if v not in (None, "", [], False)}
    return f"{BASE}/pretraga?{urlencode(params, doseq=True)}"

def extract_listing_links(html: str) -> list[str]:
    soup = BeautifulSoup(html, "html.parser")
    out = set()
    for a in soup.select("a[href]"):
        href = a.get("href", "")
        if re.search(r"(/artikal/\d+)|(\.olx\.ba/artikal/\d+)", href):
            out.add(urljoin(BASE, href))
    return sorted(out)

def parse_detail_page(html: str) -> dict:
    text = BeautifulSoup(html, "html.parser").get_text("\n", strip=True)

    def grab(pattern: str):
        m = re.search(pattern, text, flags=re.IGNORECASE)
        return m.group(1).strip() if m else None

    state = None
    if re.search(r"\bNovo\b", text):
        state = "new"
    elif re.search(r"\bKorišteno\b", text):
        state = "used"

    return {
        "listing_id": grab(r"ID:\s*(\d+)"),
        "updated_at_source": grab(r"Obnovljen:\s*([^\n]+)"),
        "views": grab(r"Pregledi:\s*(\d+)"),
        "state": state,
    }

session = requests.Session()
session.headers.update(HEADERS)

attr, attr_encoded = encode_attr({2: ["2008-2012"], 7: ["Dizel"]}, hex_encode=True)
url = build_search_url(
    q="Volkswagen Golf 6",
    category_id=18,
    page=1,
    price_from=9000,
    price_to=10000,
    sort_by="date",
    sort_order="desc",
    attr=attr,
    attr_encoded=attr_encoded,
)

resp = session.get(url, timeout=20)
resp.raise_for_status()
listing_urls = extract_listing_links(resp.text)
print(url)
print(listing_urls[:10])
```

The equivalent Node.js pattern is similar. Again, it avoids brittle classes and treats item pages as the normalisation source of truth.

```javascript
const axios = require("axios");
const cheerio = require("cheerio");

const BASE = "https://olx.ba";
const client = axios.create({
  headers: {
    "User-Agent": "Mozilla/5.0 (compatible; analytics-research/1.0)",
    "Accept-Language": "en-GB,en;q=0.9,bs;q=0.8",
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8"
  },
  timeout: 20000
});

function encodeAttr(filters, hexEncode = true) {
  const text = Object.entries(filters)
    .map(([id, values]) => `${id}(${values.join(",")})`)
    .join(":");
  return {
    attr: hexEncode ? Buffer.from(text, "utf8").toString("hex") : text,
    attr_encoded: hexEncode ? 1 : undefined
  };
}

function listingLinks(html) {
  const $ = cheerio.load(html);
  const out = new Set();
  $("a[href]").each((_, el) => {
    const href = $(el).attr("href") || "";
    if (/\/artikal\/\d+/.test(href) || /\.olx\.ba\/artikal\/\d+/.test(href)) {
      out.add(new URL(href, BASE).toString());
    }
  });
  return [...out].sort();
}

function parseDetail(html) {
  const $ = cheerio.load(html);
  const text = $.text().replace(/\s+/g, " ");

  const pick = (re) => {
    const m = text.match(re);
    return m ? m[1].trim() : null;
  };

  return {
    listing_id: pick(/ID:\s*(\d+)/i),
    updated_at_source: pick(/Obnovljen:\s*([^]+?)\s*ID:/i),
    views: pick(/Pregledi:\s*(\d+)/i)
  };
}

(async () => {
  const { attr, attr_encoded } = encodeAttr({ 2: ["2008-2012"], 7: ["Dizel"] }, true);
  const qs = new URLSearchParams({
    q: "Volkswagen Golf 6",
    category_id: "18",
    page: "1",
    price_from: "9000",
    price_to: "10000",
    sort_by: "date",
    sort_order: "desc",
    attr,
    attr_encoded: String(attr_encoded)
  });

  const searchUrl = `${BASE}/pretraga?${qs.toString()}`;
  const searchResp = await client.get(searchUrl);
  const urls = listingLinks(searchResp.data);
  console.log(searchUrl, urls.slice(0, 10));
})();
```

## Dashboard data model and visual design

The natural primary key is the listing ID, because it is exposed both on item pages (`ID: 55873279`, `ID: 75331002`) and in the official API (`id`). Price, condition/state, availability, shipping, sponsorship, listing type, category, user type, location and status are also explicit in the official API examples, while item pages add seller labels such as `OLX shop` and `Registrovani Trgovac`, plus public-facing “Obnovljen” timestamps and views. That combination is sufficient for a useful analytical warehouse. citeturn29view0turn30view0turn22search1turn14search0

A practical warehouse schema is shown below. It separates source fields from operational fields so that you can update the normaliser without re-crawling everything.

| Field | Type | Notes |
|---|---|---|
| `listing_id` | bigint PK | From page `ID:` or API `id` |
| `canonical_url` | text | Final article URL |
| `title` | text | Item title |
| `category_id` | int | Search/API category ID |
| `category_path` | text | Breadcrumb path as text |
| `brand_id` | int nullable | From URL/API where present |
| `model_ids` | text / jsonb | CSV or array of model IDs |
| `price_value` | numeric nullable | Normalised number |
| `price_display` | text | Public price string |
| `state` | text enum | `new`, `used`, `unspecified` |
| `listing_type` | text enum | `sell`, `buy`, `rent`, `unspecified` |
| `available` | boolean nullable | From API or filter inference |
| `shipping` | boolean/enum nullable | Store raw value if unsure |
| `sponsored` | boolean nullable | Promoted or not |
| `has_discount` | boolean nullable | Discounted offer |
| `seller_name` | text nullable | Shop/profile name |
| `seller_profile_type` | text enum | `shop`, `registered_trader`, `private`, `unspecified` |
| `seller_user_id` | int nullable | From API when available |
| `city_id` | int nullable | From official locations/API when available |
| `city_name` | text nullable | From page or lookup |
| `canton_id` | int nullable | From API lookup |
| `lat`, `lon` | numeric nullable | From official locations API or resolved city centroid |
| `updated_at_source` | timestamp nullable | Parsed from `Obnovljen` or API date |
| `views_count` | int nullable | Parsed from page |
| `first_seen_at` | timestamp | ETL insertion time |
| `last_seen_at` | timestamp | Latest successful observation |
| `crawl_url` | text | Exact search URL that found the item |
| `raw_payload_ref` | text | Pointer to raw HTML/JSON blob |
| `content_hash` | text | For change detection |
| `status` | text enum | `active`, `missing`, `finished`, `inactive`, etc. |

If you have authenticated API access, cache categories, category attributes, brands, models, cities and cantons as slowly changing dimensions. If you do not, you can still hydrate a lot of that reference data by periodically observing live URLs, but the API is far better because it gives canonical IDs, display names and coordinates. citeturn31view0turn32view0turn31view1

An ETL design that works well here is a three-layer model. In **bronze**, store raw HTML pages, raw API JSON and the exact query URL. In **silver**, normalise to one row per listing observation with typed fields, decoded `attr` filters and lookup joins for location/category metadata. In **gold**, materialise dashboard facts such as day-level listing counts, median/percentile asking prices, price-change events, seller concentration and stock aging. This layered design is especially useful because OLX.ba appears to support multiple URL dialects and some dynamic rendering, so raw-source retention will help you recover when query semantics drift. citeturn24search0turn27search9turn10view4

The most useful dashboard layout is not a generic BI board, but a market-monitoring board with one analytical panel per business question:

| Panel | Recommended visual | Why it matters |
|---|---|---|
| Market size | KPI cards for active listings, new listings, removed listings | Daily pulse |
| Price movement | Time series for median, p10, p90 asking price | Detect repricing and market drift |
| Price shape | Histogram + box plot by city/category/brand | Show spread, skew and outliers |
| Stock aging | Stacked bars by age bucket since `updated_at_source` | Spot stale versus fresh inventory |
| New versus used | Stacked area by `state` | Read supply mix |
| Delivery/promotions | Share of `shipping`, `sponsored`, `has_discount` over time | Commercial tactics |
| Seller structure | Pareto or leaderboard by seller/shop | Concentration and competition |
| Geography | Bubble or choropleth map from city centroids | Regional demand/supply pockets |
| Listing detail audit | Drill-through table | QA and case review |

A visually balanced dashboard usually works best in a three-row layout: first row KPI cards; second row price time series and price distribution; third row map, seller concentration and raw drill-through table. If you need one “decision chart”, make it **median price and listing count over time segmented by city and condition**, because it combines direction, liquidity and inventory mix in one place.

```mermaid
flowchart LR
    A[Reference tables<br/>categories attributes brands models cities] --> B[Search URL builder]
    B --> C[Public search fetcher]
    C --> D[Listing URL extractor]
    D --> E[Detail page fetcher]
    A --> F[Normaliser and lookups]
    E --> F
    F --> G[(Warehouse)]
    G --> H[Aggregates and materialised views]
    H --> I[Dashboard]
```

## Operations, compliance, and source priority

Pagination and incrementality need slightly different rules for API and web. For the authenticated users endpoint, pagination is explicit and carries `current_page`, `last_page` and `per_page`; on public search, `page` and `stranica` are observed, but total result counts can change quickly, so a crawler should stop on repeated IDs or empty deltas rather than trusting a fixed page ceiling. Re-fetch page one of your most important queries frequently, then crawl deeper pages more slowly. citeturn22search1turn24search10turn24search11turn9search0

For deduplication, use `listing_id` as the primary identity and `canonical_url` as a secondary check. For change detection, keep a `content_hash` over title, price, state, seller label, location and update date. For incremental updates, prioritise items whose `updated_at_source` changed, and maintain a tombstone path for items that disappear from monitored searches for several runs in a row. Storage-wise, a good small-to-medium stack is Postgres for normalised facts plus Parquet or DuckDB snapshots for offline analysis; for very light workloads, SQLite plus Parquet is enough.

Error handling should assume ordinary web volatility rather than malicious failure: transient 4xx/5xx pages, slower rendering, missing cards, or temporarily inconsistent result counts. Retry idempotent fetches with exponential backoff, track the exact query URL that generated each observation, and log which parameter dialect produced the successful result. Where a search page yields no links but still shows visible query chips, queue it for manual inspection rather than discarding it silently.

Security and privacy should be designed in from the start. If you use authenticated API access, store tokens in a proper secret manager, scope access to the minimum account necessary, and rotate if you suspect compromise, exactly as the authentication guide recommends. At the data layer, default to excluding phone numbers, emails, private message content and any other personal-contact fields; treat seller/badge text as a public classification signal, not as a reason to ingest broader profile data. OLX.ba’s terms and privacy text are explicit that personal data are protected and that site data are not free for unrestricted copying and redistribution. The first-party privacy text also gives users deletion/access rights, which is a good reason to retain raw-source references and deletion workflows in your warehouse. citeturn36view0turn8view1

The highest-confidence source stack for this project is: official API documentation and help-centre policy pages first; live first-party search, item and robots surfaces second; external regulatory guidance third. I did not capture a browser-network trace in this environment, so undocumented XHR endpoints, exact DOM class names, the true meaning of some internal parameters such as `cbid`, `v_b`, `v_m`, and any production CAPTCHA/WAF thresholds remain unspecified. Those are the first things to validate interactively before building a scraper you intend to run continuously. citeturn37view0turn31view0turn31view1turn35view0turn1view0turn29view0turn30view0turn34view0

| Priority | Source set | Why it should drive decisions |
|---|---|---|
| Highest | Official API docs, auth guide, categories, locations, users, listings | Canonical schemas, auth model, reference IDs |
| High | Help-centre terms, privacy, cookies, OLX Shop/API-integration article | Platform policy and commercial support context |
| High | Live first-party search and item pages | Real URL grammar and public field visibility |
| Medium | `robots.txt` | Policy signal, but fetched output was incomplete/atypical |
| Medium | Regulator guidance from entity["organization","CNIL","france privacy regulator"] and the entity["organization","Information Commissioner's Office","uk privacy regulator"] | Privacy and compliance baseline for scraping public personal data |

A sensible sample implementation plan is shown below.

```mermaid
gantt
    title Sample implementation timeline
    dateFormat  YYYY-MM-DD

    section Discovery
    Validate active URL dialects         :a1, 2026-05-05, 2d
    Build category/location dimensions   :a2, after a1, 1d

    section Extraction
    Prototype search and detail fetcher  :b1, after a2, 2d
    Add dedup and incremental refresh    :b2, after b1, 2d

    section Analytics
    Create warehouse tables              :c1, after b2, 1d
    Build dashboard and QA checks        :c2, after c1, 2d
```

The bottom line is straightforward: if you have credentials, use the official API for schema discovery, reference tables and owned-listing analytics; if you do not, build precise public `/pretraga` URLs using `category_id`, `q`, `listing_type`, location IDs and `attr`, then normalise item pages into a warehouse. Treat the current newer parameter set as primary, keep a compatibility path for the older one, and mark anything not officially documented as **observed, not guaranteed**. citeturn37view0turn32view0turn31view1turn24search6turn28search0turn27search9