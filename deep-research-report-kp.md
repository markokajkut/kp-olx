# Search Acquisition and Dashboard Analytics for OLX.ba and KupujemProdajem

## Executive summary

The practical answer is asymmetric. **OLX.ba does have an official API**, but the publicly documented surface is an authenticated account/listings/categories/locations API on `api.olx.ba`; the docs show bearer-token login, token refresh, listing-by-ID, user listing lists, categories, brands/models, and location endpoints. What the docs do **not** document is a public anonymous search endpoint equivalent to the website’s `/pretraga` UI, and the docs also say unauthenticated API requests fail. In other words: if you have an approved tokenized integration or your own account-based auth flow, OLX can be partly API-driven; if you need broad anonymous marketplace discovery, you will still be relying on the public HTML search pages. citeturn7view1turn6view0turn6view1turn6view2turn25view1turn8view0turn9view0

**KupujemProdajem is the opposite case.** In the public material reviewed here, I found rich HTML search surfaces, listing pages, seller corpus pages, and a `robots.txt` that explicitly disallows `/api/`, but I did **not** find public API documentation, a partner developer portal, or publicly documented JSON search contracts. That makes KP a scrape-first integration unless you obtain a private commercial arrangement directly with the platform. citeturn2view1turn13view0turn15view0turn18view0turn42view0

For a serious analytics dashboard, the strongest architecture is therefore **hybrid**: use OLX’s official API where it clearly helps with taxonomy and authenticated listing metadata, scrape OLX’s public search HTML for anonymous discovery, and treat KP as HTML-first scraping with seller-page enrichment. In both cases, store raw HTML snapshots, normalize listing fields into structured tables, detect deltas over time, and build dashboards around inventory, pricing, geography, seller concentration, and change alerts. citeturn8view0turn8view1turn8view2turn9view0turn28view0turn29view0

| Dimension | OLX.ba | KupujemProdajem |
|---|---|---|
| Official API | Yes, publicly documented on `api.olx.ba`, but auth-gated and focused on accounts/listings/categories/locations rather than anonymous public search. citeturn7view1turn25view1turn8view0turn9view0 | No public API docs verified in this review; public evidence points to HTML pages plus a robots-disallowed `/api/` namespace. citeturn2view1turn42view0 |
| Public search URL maturity | Strong and expressive: category, keyword, price, state, location, brand/model, dynamic attribute grammar, map toggle, pagination, sorting. citeturn20search1turn20search3turn20search5turn20search8turn41search13turn41search15 | Strong and expressive: keywords, category/group, price, condition, location, period, description-scope, pagination, plus large families of category-specific params. citeturn15view0turn17search14turn27search4turn39search3 |
| Public response formats | HTML for website search pages; JSON for documented API resources. citeturn22view1turn24view0turn25view1turn8view0 | HTML for search, listing, and seller pages; no public JSON contract verified. citeturn13view0turn28view0turn29view0 |
| Scraping difficulty | Medium. Search URLs are good, but attribute grammar is id/value based and some useful taxonomy data is behind auth. citeturn22view1turn25view1turn8view1turn8view2 | Medium to high. HTML is accessible and rich, but public API docs are absent, some query codes are opaque, and `/api/` is disallowed in robots. citeturn18view0turn2view1turn42view0 |
| Best integration strategy | Hybrid: scrape public search HTML; enrich with authenticated categories/brands/models/locations API if you have tokens. citeturn7view1turn8view1turn8view2turn9view0 | Scrape-first: search HTML → detail HTML → seller corpus pages; avoid assuming any internal `/api/` contract is stable or permitted. citeturn13view0turn28view0turn29view0turn2view1 |

## Source basis and what is publicly verifiable

This report is grounded in four kinds of primary evidence: the official OLX API documentation and auth examples; publicly accessible OLX and KP search/listing/seller pages; both sites’ terms/privacy pages; and the two publicly retrievable `robots.txt` files. Where a detail could not be verified from those materials—most importantly **exact CORS behavior, undocumented XHR endpoints, hidden client-side payloads, and exact anti-bot thresholds**—I mark it as **unspecified** rather than guessing. citeturn7view1turn25view1turn2view0turn2view1turn43view0turn42view0

That limitation matters most for KP. The site clearly has richer internals than what it publishes, because `robots.txt` explicitly disallows `/api/`, but a disallowed path is **not** the same as a supported public API contract. By contrast, OLX’s public evidence is more concrete: there is an official documented API, but it is structured around authenticated operations and metadata resources rather than a public unauthenticated search feed. citeturn2view1turn7view1turn25view1

## OLX.ba

OLX’s website search surface is centered on `/pretraga`, and the indexed URLs show a mature query grammar. Public examples include pure category search (`/pretraga?category_id=18`), legacy keyword search using `trazilica`, newer category-scoped keyword search using `q`, scoped vehicle taxonomy using `brand`, `brands`, and `models`, real-estate geography using `canton` and `cities`, sort controls using `sort_by` and `sort_order`, map toggles using `show_map=1`, and dynamic category filters serialized into `attr`, sometimes with `attr_encoded=1`. The search pages themselves are anonymous HTML and expose the same visible filter families seen in the UI: price, date, condition, location, brand/model, and category-specific facets such as fuel, mileage, room count, furnishing, heating type, and delivery/shop filters. citeturn19search1turn19search5turn19search7turn20search1turn20search3turn20search5turn20search8turn20search10turn20search12turn20search15turn24view0turn40view0turn41search12turn41search13turn41search15

The official API exists at `api.olx.ba`, and the docs show three important facts. First, auth is token-based and the login flows return bearer tokens plus refresh tokens. Second, the documented resources cover listing-by-ID, categories, brands/models, locations, and user listing lists. Third, the docs do **not** show a website-equivalent public search/list endpoint, and the intro explicitly says to assume auth for API access. That means the strongest OLX integration is not “API only”; it is “API where official, scraping where public search is only HTML.” citeturn6view0turn6view1turn6view2turn25view1turn8view0turn8view1turn8view2turn9view0turn10view0turn7view1

The parameter surface below is the reliable publicly observed subset. The key design insight is that `category_id` defines the vocabulary, and then **either** simple scalar params (`price_from`, `state`, `page`) **or** dynamic `attr` payloads narrow the result set. For OLX, “all parameters” cannot realistically mean every facet in every category, because categories dynamically define their own attribute sets; the durable mechanism is the `attr` grammar plus the category metadata endpoints. citeturn8view1turn24view0turn40view0

| Param | Meaning | Observed values or defaults | Example | Evidence |
|---|---|---|---|---|
| `category_id` | Core category selector | Integer; omitted for broad/global search | `category_id=18` | citeturn19search1turn24view0 |
| `q` | Newer keyword query style | Text; observed mostly on category-scoped searches | `q=Volkswagen+Golf+6` | citeturn20search15turn41search7 |
| `trazilica` | Legacy/general keyword query style | Text; often used on broader searches | `trazilica=banja+luka` | citeturn19search7turn20search13 |
| `page` | Pagination | Observed `1`, `2`; omitted appears to mean first page | `page=2` | citeturn20search5turn41search10 |
| `price_from` / `price_to` | Price bounds, in KM on observed pages | Numeric; omitted means open bound | `price_from=12500&price_to=15500` | citeturn20search5turn24view0 |
| `state` | Listing condition | `1` = Novo, `2` = Korišteno | `state=2` | citeturn22view0turn40view0 |
| `sort_by` | Sort field | Observed `price`, `date`; vehicle UI also exposes mileage/year sorts, but their query values were not directly captured | `sort_by=price` | citeturn20search1turn20search15turn23view0 |
| `sort_order` | Sort direction | Observed `desc`; opposite direction is implied by UI but not directly captured in a URL sample | `sort_order=desc` | citeturn20search1turn20search15turn23view1 |
| `canton` | Regional filter | Integer region ID | `canton=9` | citeturn20search8turn41search13 |
| `cities` | City filter | Single city ID, comma-delimited IDs, or blank | `cities=133,130,131` | citeturn20search12turn41search0turn41search13turn41search15 |
| `listing_type` | Listing intent/type | Publicly observed `rent`; API vocabulary also includes `sell`, `buy`, `rent` | `listing_type=rent` | citeturn41search13turn25view1 |
| `show_map` | Map toggle | Observed boolean-like `1` | `show_map=1` | citeturn41search12 |
| `brand` / `brands` | Vehicle brand taxonomy | Both singular and plural forms were observed together on the same URL; keep them aligned if you generate URLs | `brand=76&brands=76` | citeturn19search5 |
| `models` | Vehicle model taxonomy | Integer model ID(s) | `models=1833` | citeturn19search5 |
| `attr` | Dynamic category-attribute grammar | Either plain text like `7(Dizel)` or structured text like `2302(12 GB):2270(512 GB)` | `attr=7(Dizel)` | citeturn20search1turn22view1turn41search10 |
| `attr_encoded` | Signals encoded `attr` payload | Observed `1`; often present even when `attr` is empty | `attr_encoded=1` | citeturn20search5turn20search10turn20search12 |
| `ka` | Legacy empty search-form param | Observed blank; semantic role not publicly documented | `ka=` | citeturn19search9 |

A particularly important OLX detail is the `attr` grammar. In one public mobile-device search, `attr=2302(12 GB):2270(512 GB)` corresponds to visible chips for `RAM: 12+GB` and `Interna memorija: 512+GB`. In one vehicle search, the hex-like `attr` plus `attr_encoded=1` matches visible chips for year, mileage, and fuel; the URL payload can be decoded into the same human-readable id/value grammar. This is the core trick for “strong search” on OLX: **discover the category’s attribute IDs and option values first, then synthesize `attr`** rather than trying to guess labels. citeturn22view0turn20search5turn23view0

The official category endpoints are exactly what make that synthesis manageable. The docs expose `/categories/:id/attributes` with attribute IDs, names, input types, and option sets; `/categories/:id/brands`; and `/categories/:id/brands/:brand_id/models`. The location docs similarly expose `/cities`, `/countries`, `/country-states`, `/cities/:id`, and `/cantons/:id/cities`. If you have auth, those endpoints are the clean way to turn a free-text dashboard filter like “Audi + Diesel + up to 100,000 km + Canton 9” into the required numeric IDs and `attr` payload. citeturn8view0turn8view1turn8view2turn9view0turn9view1turn9view2

For anonymous search construction, the most robust OLX pattern is: start with `category_id`, add geography (`canton`, then `cities` where appropriate), add scalar constraints (`price_from`, `price_to`, `state`, `page`), add keyword (`q` or `trazilica` depending on the page family you want to mimic), and only then apply dynamic `attr`. In vehicle searches, keep `brand` and `brands` aligned and append `models`; in real-estate searches, use location plus `listing_type` and category-defined `attr` values. If you need reproducibility across jobs, prefer generating `attr` from IDs rather than scraping the human-visible chip text. citeturn19search5turn20search8turn41search9turn41search13turn41search15

Public response format on the search side is HTML, whereas the documented API is JSON over HTTPS. A listing detail page exposes analytically useful fields directly in the HTML: title, price, condition, a posted-time string, listing ID, seller name, seller city, seller badges/verification signals, image count, and a long description; user profile pages expose OLX ID, registration date, “online before” recency, and tabs for active/finished listings. For dashboard extraction, that means you can scrape the search page for listing URLs, then scrape detail pages for the durable structured fields. citeturn1search4turn1search8turn33view0

No public OLX rate-limit or quota documentation for search requests was found in the materials reviewed, and the accessible `robots.txt` response did not expose a standard allow/disallow policy in the retrieved text. The official API docs also did not publish public quotas; they only document business limits around listing publication and refresh. Legal risk is real: the terms characterize the site design, text, and trademarks as protected intellectual property, say unauthorized copying/use is an IP infringement, and emphasize that OLX acts as a virtual classifieds space rather than the seller in the underlying transaction. For governance, assume that aggressive scraping without permission can create both contractual and operational risk. citeturn35view2turn2view0turn43view0

**Observed request captures**

```http
GET /pretraga?canton=9&category_id=23&cities=133,130,131&listing_type=rent HTTP/2
Host: olx.ba
```

```http
GET /pretraga?attr=2302(12+GB):2270(512+GB)&category_id=31&price_from=700&price_to=850&sort_by=price&sort_order=desc&state=1 HTTP/2
Host: olx.ba
```

```http
POST /auth/login HTTP/1.1
Host: api.olx.ba
Content-Type: application/json

{"username":"user@example.com","password":"..."}
```

The first two request shapes come from publicly indexed search URLs; the third comes from the official auth documentation. citeturn41search13turn20search1turn6view0

**Example cURL and Python**

```bash
curl -L --compressed \
  'https://olx.ba/pretraga?category_id=18&price_from=12500&price_to=15500&state=2&page=1'
```

```bash
curl -X POST 'https://api.olx.ba/auth/login' \
  -H 'Content-Type: application/json' \
  -d '{"username":"YOUR_EMAIL","password":"YOUR_PASSWORD"}'
```

```bash
curl 'https://api.olx.ba/categories/18/attributes' \
  -H 'Authorization: Bearer YOUR_TOKEN' \
  -H 'Content-Type: application/json'
```

```python
import re
import time
from dataclasses import dataclass
from typing import Iterator, Optional
from urllib.parse import urlencode, urljoin

import requests
from bs4 import BeautifulSoup

BASE = "https://olx.ba"

HEADERS = {
    "User-Agent": "Mozilla/5.0 (compatible; dashboard-research-bot/1.0)",
    "Accept-Language": "en-US,en;q=0.9,bs;q=0.8",
}

@dataclass
class OlxListing:
    url: str
    listing_id: Optional[str]
    title: Optional[str]
    price_text: Optional[str]

def build_search_url(params: dict) -> str:
    return f"{BASE}/pretraga?{urlencode(params, doseq=True)}"

def fetch(url: str) -> requests.Response:
    r = requests.get(url, headers=HEADERS, timeout=30)
    r.raise_for_status()
    return r

def iter_result_links(search_url: str) -> Iterator[str]:
    html = fetch(search_url).text
    soup = BeautifulSoup(html, "html.parser")
    seen = set()
    for a in soup.find_all("a", href=True):
        href = a["href"]
        if re.search(r"/artikal/\d+$", href):
            full = urljoin(BASE, href)
            if full not in seen:
                seen.add(full)
                yield full

def parse_listing(url: str) -> OlxListing:
    html = fetch(url).text
    soup = BeautifulSoup(html, "html.parser")
    text = soup.get_text("\n", strip=True)

    title = None
    h1 = soup.find(["h1", "h2"])
    if h1:
        title = h1.get_text(" ", strip=True)

    price_text = None
    m_price = re.search(r"(\d[\d\.\, ]+\s*KM)", text)
    if m_price:
        price_text = m_price.group(1)

    m_id = re.search(r"OLX ID[:\s]+(\d+)|Artikal[:\s]+(\d+)", text, re.IGNORECASE)
    listing_id = next((g for g in m_id.groups() if g), None) if m_id else None

    return OlxListing(url=url, listing_id=listing_id, title=title, price_text=price_text)

if __name__ == "__main__":
    url = build_search_url({
        "category_id": 18,
        "price_from": 12500,
        "price_to": 15500,
        "state": 2,
        "page": 1,
    })
    for link in iter_result_links(url):
        rec = parse_listing(link)
        print(rec)
        time.sleep(2.0)  # respectful pacing
```

If search markup shifts or results hydrate after the first paint in your own browser environment, add a Playwright fallback for collection while keeping the same parsing pipeline downstream. The important design point is that OLX search URL construction is stable enough to be parameter-driven, while taxonomy lookup is best delegated to the authenticated category/location API. citeturn20search5turn8view1turn8view2turn9view2

## KupujemProdajem

KupujemProdajem’s public search surface is entirely viable for dashboard collection, but it is **HTML-first rather than API-first**. The evidence shows several URL families: general search on `/pretraga`, category/group-scoped search on path-based URLs ending in `/pretraga?...`, seller corpus pages on `/USERNAME/svi-oglasi/USERID/PAGE`, latest-listings pages on `/najnoviji/PAGE`, and detail pages ending in `/oglas/AD_ID`. Search pages are anonymous and expose filters for category, group, location, radius, availability, price, condition, delivery, whether the ad is selling or buying, period, search-in-description, image-only, priced-only, swap-possible, free, and contact-price-only. citeturn13view0turn15view0turn12view0turn29view0turn30search5

The single most useful publicly observed KP URL is a fully expanded `/pretraga` request that leaks the platform’s parameter vocabulary, including both generic and automotive filters: `action`, `adKind`, `adKindType`, `adType`, `carBodyType`, `carDoors`, `carFuelType`, `carGearbox`, `carModel`, `categoryId`, `condition`, `follow`, `hasPhoto`, `keywords`, `locationId`, `locationRadius`, `period`, `priceFrom`, `priceTo`, `returnUrl`, `tipOglasa`, and multiple `vehicle*` range filters. On top of that, other observed URLs add `groupId`, `page`, `prevKeywords`, `keywordsScope=description`, `listType`, and form-submit artifacts such as `search=Traži`, `submit[search]=Traži`, or `search=1`. citeturn18view0turn15view0turn17search2turn17search6turn17search14turn17search18turn17search26turn27search4turn39search3

The important implication is that KP has a very strong **URL-based search language**, but many of the actual code values remain opaque unless you inspect the live DOM in your own browser. That is why a rigorous implementation should distinguish between **verified query contract** and **verified value vocabulary**. For some params, both are public. For others, only the name and blank/default behavior are public, while the concrete enumerations are only visible as UI labels. citeturn18view0turn14view0turn15view0

| Param | Meaning | Observed values or defaults | Example | Evidence |
|---|---|---|---|---|
| `action` | Search-mode/form action | Observed `list` | `action=list` | citeturn16search2turn17search14 |
| `keywords` | Keyword query | Text; omitted or blank allowed | `keywords=NEVE` | citeturn13view0turn15view0 |
| `prevKeywords` | Prior keyword state | Text; appears to preserve previous query in form flows | `prevKeywords=prodajem` | citeturn17search12turn17search18 |
| `keywordsScope` | Search scope | Observed `description` in addition to default omission | `keywordsScope=description` | citeturn27search4turn39search16 |
| `categoryId` | Category ID | Integer | `categoryId=22` | citeturn15view0turn16search2 |
| `groupId` | Group/subcategory ID | Integer | `groupId=564` | citeturn15view0turn17search18 |
| `listType` | Search context/view | Observed `group`, `search`; additional values may exist but were not verified | `listType=group` | citeturn15view0turn39search3 |
| `locationId` | City/location | Integer or blank; `0` also observed | `locationId=169` | citeturn17search0turn17search8 |
| `locationRadius` | Nearby/radius search | Blank/default observed; actual numeric values not captured publicly | `locationRadius=` | citeturn17search14turn14view0 |
| `page` | Pagination | Observed `1` and multi-page result navigation | `page=1` | citeturn17search0turn17search2 |
| `so` | Sort order code | `1` repeatedly observed; other numeric codes were not publicly captured | `so=1` | citeturn13view0turn30search0 |
| `priceFrom` / `priceTo` | Price bounds | Present in expanded param grammar; public examples did not expose many nonblank values, but UI clearly supports ranges | `priceFrom=&priceTo=` | citeturn17search14turn14view0 |
| `condition` | Condition filter | Observed blank and `all`; UI labels show New / Unused used / Used / Damaged, but code mapping was not publicly captured | `condition=all` | citeturn17search6turn14view0 |
| `period` | Date window | Blank/default observed; UI labels show today / 3 days / 7 days / other | `period=` | citeturn17search17turn14view0 |
| `tipOglasa` | Sell vs buy ad type | Blank/default observed; UI labels show Prodaje se / Kupuje se; code mapping not publicly captured | `tipOglasa=` | citeturn17search12turn14view0 |
| `hasPhoto` | Photo-only filter | Blank/default observed; UI exposes “Samo oglasi sa slikama” | `hasPhoto=` | citeturn17search14turn14view0 |
| `follow` | Followed/saved state | Blank/default observed; semantic contract not publicly documented | `follow=` | citeturn17search14 |
| `search`, `submit[search]` | Form-submit artifacts | Observed `Traži`, `1`, and nested submit key | `submit[search]=Traži` | citeturn16search2turn17search26turn17search9 |
| `returnUrl` | Form-state/return routing | Base64-like value observed | `returnUrl=aW5kZXgucGhw` | citeturn17search0turn17search14 |

For vehicle-centric KP searches, the platform leaks a second layer of range and facet params that is ideal for dashboards because it already encodes a schema: `carBodyType`, `carDoors`, `carFuelType`, `carGearbox`, `carModel`, `vehicleAircondition`, `vehicleCcMin`, `vehicleCcMax`, `vehicleDrive`, `vehicleKmMin`, `vehicleKmMax`, `vehicleMakeYearMin`, `vehicleMakeYearMax`, `vehiclePowerMin`, and `vehiclePowerMax`. Those names are highly valuable even when blank, because they tell you what dimension tables and filter widgets your own dashboard should support. citeturn17search14

KP also reveals a useful path-based taxonomy. A category landing page like `/mobilni-telefoni/kategorija/23` is not yet a filtered search, but clicking a scoped category suggestion produces a path like `/muzicki-instrumenti/prof-studijska-oprema/pretraga?categoryId=22&groupId=564&keywords=NEVE&so=1`. Seller corpus pages have a different structure—`/toni-ns/svi-oglasi/28469/1`—which is analytically important because they provide a clean way to enrich seller entities and enumerate a seller’s active inventory separately from keyword search. citeturn12view0turn15view0turn29view0

Public response format on KP is HTML. Detail pages include title, price, seller name, seller city, join date, a “verified bank account” badge when present, item condition, availability, delivery options, description, and listing ID. Seller pages include seller location, join date, total-ad count, and a paginated corpus of the seller’s current listings. The search results themselves clearly expose title, short description, city, relative date, and the keyword/category context. KP therefore lends itself to a classic three-step crawler: search page → detail page → seller page. citeturn28view0turn28view1turn29view0turn14view0

What is **not** publicly verified is a supported KP API. The strongest evidence on that point is negative: `robots.txt` disallows `/api/`, the official public pages reviewed here document website/mobile terms and privacy but not developer endpoints, and no public API reference surfaced. That does not prove there is no internal API; it proves only that no public contract was verifiable from accessible primary sources. Operationally, you should plan as if public acquisition is HTML scraping. citeturn2view1turn42view0turn38view3

Legal and operational constraints are more explicit than any rate-limit documentation. The KP terms cover both the website and mobile app, say IP addresses are collected as a statutory requirement, note that some parts of posted ads become public on the internet, and reserve the right to warn, temporarily block, or permanently block accounts for rule violations or conduct that makes KP’s operations harder. The robots file also disallows several account and utility paths besides `/api/`, including `/$`, `/najnoviji`, `/l`, and message/following/account-like areas. No public CORS or request-quota documentation was found in the reviewed materials. citeturn42view0turn38view4turn2view1

**Observed request captures**

```http
GET /pretraga?keywords=NEVE&so=1 HTTP/2
Host: www.kupujemprodajem.com
```

```http
GET /muzicki-instrumenti/prof-studijska-oprema/pretraga?categoryId=22&groupId=564&keywords=NEVE&so=1 HTTP/2
Host: www.kupujemprodajem.com
```

```http
GET /pretraga?action=list&adKind=&adKindType=&adType=&carBodyType=&carDoors=&carFuelType=&carGearbox=&carModel=&categoryId=&condition=&follow=&groupId=&hasPhoto=&keywords=vertikalni+mis&locationId=&locationRadius=&period=&priceFrom=&priceTo=&returnUrl=aW5kZXgucGhw&tipOglasa=&vehicleAircondition=&vehicleCcMax=&vehicleCcMin=&vehicleDrive=&vehicleKmMax=&vehicleKmMin=&vehicleMakeYearMax=&vehicleMakeYearMin=&vehiclePowerMax=&vehiclePowerMin= HTTP/2
Host: www.kupujemprodajem.com
```

These captures are taken from publicly observable indexed URLs rather than private browser instrumentation. citeturn13view0turn15view0turn18view0

**Example cURL and Python**

```bash
curl -L --compressed \
  'https://www.kupujemprodajem.com/pretraga?keywords=NEVE&so=1'
```

```bash
curl -L --compressed \
  'https://www.kupujemprodajem.com/muzicki-instrumenti/prof-studijska-oprema/pretraga?categoryId=22&groupId=564&keywords=NEVE&so=1'
```

```python
import re
import time
from dataclasses import dataclass
from typing import Iterator, Optional
from urllib.parse import urlencode, urljoin

import requests
from bs4 import BeautifulSoup

BASE = "https://www.kupujemprodajem.com"

HEADERS = {
    "User-Agent": "Mozilla/5.0 (compatible; dashboard-research-bot/1.0)",
    "Accept-Language": "en-US,en;q=0.9,sr;q=0.8",
}

@dataclass
class KpListing:
    url: str
    ad_id: Optional[str]
    title: Optional[str]
    price_text: Optional[str]
    seller_name: Optional[str]
    seller_city: Optional[str]

def fetch(url: str) -> requests.Response:
    r = requests.get(url, headers=HEADERS, timeout=30)
    r.raise_for_status()
    return r

def build_search_url(params: dict) -> str:
    return f"{BASE}/pretraga?{urlencode(params, doseq=True)}"

def iter_listing_urls(search_url: str) -> Iterator[str]:
    html = fetch(search_url).text
    soup = BeautifulSoup(html, "html.parser")
    seen = set()
    for a in soup.find_all("a", href=True):
        href = a["href"]
        if re.search(r"/oglas/\d+$", href):
            full = urljoin(BASE, href)
            if full not in seen:
                seen.add(full)
                yield full

def parse_detail(url: str) -> KpListing:
    html = fetch(url).text
    soup = BeautifulSoup(html, "html.parser")
    text = soup.get_text("\n", strip=True)

    title = None
    h1 = soup.find("h1")
    if h1:
        title = h1.get_text(" ", strip=True)

    m_price = re.search(r"(\d[\d\.\, ]+\s*(?:din|€))", text)
    price_text = m_price.group(1) if m_price else None

    m_id = re.search(r"ID Oglasa:\s*#?(\d+)", text, re.IGNORECASE)
    ad_id = m_id.group(1) if m_id else None

    seller_name = None
    seller_city = None

    # Robust text-fallback extraction. In production, replace with DOM-specific selectors.
    lines = [ln.strip() for ln in text.splitlines() if ln.strip()]
    if "Pošaljite poruku" in lines:
        idx = lines.index("Pošaljite poruku")
        if idx + 2 < len(lines):
            seller_name = lines[idx + 2]
        if idx + 3 < len(lines):
            seller_city = lines[idx + 3]

    return KpListing(
        url=url,
        ad_id=ad_id,
        title=title,
        price_text=price_text,
        seller_name=seller_name,
        seller_city=seller_city,
    )

if __name__ == "__main__":
    url = build_search_url({
        "action": "list",
        "categoryId": 22,
        "groupId": 564,
        "keywords": "NEVE",
        "so": 1,
    })

    for listing_url in iter_listing_urls(url):
        row = parse_detail(listing_url)
        print(row)
        time.sleep(2.0)  # respectful pacing
```

For KP specifically, I would keep a small Playwright fallback available for pages where you need the exact current form-value encodings for `condition`, `tipOglasa`, `period`, or automotive facet values, because the public URLs expose parameter names more clearly than they expose every codebook. citeturn18view0turn14view0

## Dashboard data model and ETL design

Both platforms expose enough public structure to support a serious analytics warehouse. The minimum high-value entities are **listing**, **seller**, **image**, **attribute**, **crawl event/snapshot**, and **search query**. That is justified by the source surfaces themselves: OLX provides listing details, seller profile metadata, category attributes, brands/models, and locations; KP provides listing details and seller corpus pages with stable IDs and seller-level inventory. citeturn25view1turn8view1turn8view2turn9view0turn28view0turn29view0

A recommended normalized schema is shown below. Use a platform-qualified natural key for the ad (`platform`, `ad_id`) because both sites expose stable numeric IDs in public detail pages or API responses. Keep raw HTML and parsed structured snapshots separately so you can re-parse old pages after selector changes. If a field’s meaning is not publicly labeled—such as KP’s pair of engagement-like counters beside a listing—store it first as `metric_1_raw` and `metric_2_raw`, and only promote it to a semantic column after DOM/icon verification in your own browser. citeturn25view1turn28view0turn28view1

```mermaid
flowchart LR
    A[Query Builder] --> B[Scheduler]
    B --> C[Fetcher]
    C --> D[Raw HTML or JSON Store]
    D --> E[Parser]
    E --> F[Canonicalizer]
    F --> G[Deduplication]
    F --> H[Change Detection]
    G --> I[Warehouse Tables]
    H --> I
    I --> J[Dashboard]
    I --> K[Alerts]
```

```mermaid
erDiagram
    SEARCH_QUERY ||--o{ CRAWL_EVENT : generates
    SEARCH_QUERY ||--o{ LISTING_SNAPSHOT : seeds
    SELLER ||--o{ LISTING : owns
    LISTING ||--o{ LISTING_SNAPSHOT : has
    LISTING ||--o{ LISTING_ATTRIBUTE : has
    LISTING ||--o{ LISTING_IMAGE : has

    SEARCH_QUERY {
      string query_id
      string platform
      string canonical_url
      string params_json
      datetime scheduled_at
    }

    SELLER {
      string platform
      string seller_id
      string seller_name
      string seller_url
      string location_name
      date member_since
      string verification_flags
    }

    LISTING {
      string platform
      string ad_id
      string seller_id
      string canonical_url
      string title
      string category_id
      string group_or_subcategory_id
      string listing_type
    }

    LISTING_SNAPSHOT {
      string platform
      string ad_id
      datetime observed_at
      numeric price_amount
      string currency
      string price_text
      string location_name
      string condition_text
      string availability_text
      string raw_hash
      boolean is_active
    }

    LISTING_ATTRIBUTE {
      string platform
      string ad_id
      string attr_key
      string attr_value
      string attr_id
    }

    LISTING_IMAGE {
      string platform
      string ad_id
      string image_url
      int ordinal
    }

    CRAWL_EVENT {
      string event_id
      string query_id
      datetime fetched_at
      int http_status
      int bytes
      string fetch_mode
    }
```

An example wide reporting table for downstream BI might look like this:

| platform | ad_id | title | price_amount | currency | location_name | seller_name | member_since | category_id | group_id | condition_text | listing_type | first_seen_at | last_seen_at | is_active |
|---|---:|---|---:|---|---|---|---|---|---|---|---|---|---|---|
| kp | 167128208 | Logitech MX Vertical Bluetooth Vertikalni miš | 9500 | RSD | Novi Sad | Toni Ns | 2009-08-27 | desktop_mice | mice_and_pads | used | sell | 2026-05-04 08:00 | 2026-05-04 08:00 | true |

For incremental ETL, the most reliable policy is **search-page discovery + detail-page confirmation + snapshotting**. Run a narrow high-priority search set frequently for hot categories, then a broader refresh set daily. Deduplicate by `(platform, ad_id)` first, then by normalized canonical URL as a secondary key. For change detection, compute a `raw_hash` over a normalized subset such as title, price, location, condition, availability, seller, and expanded attributes. Emit an event whenever price changes, listing text changes materially, or a listing disappears from the search corpus for more than a grace period. That gives you price-drop alerts, relist detection, and stale-inventory analytics without over-fetching.  

Recommended storage tiers are straightforward: a transactional relational store such as PostgreSQL for normalized entities and history, object storage for raw HTML/JSON snapshots, and either PostgreSQL itself, DuckDB, or ClickHouse for heavier analytical aggregation. That combination is usually enough for a BI stack such as Metabase, Superset, Grafana, or a custom React dashboard.  

The dashboard should start with five visual families: inventory over time, price distributions, geography, seller concentration, and change alerts. A strong default landing page is: KPI tiles for new listings / active listings / median price / price-drop count; a daily time series of first-seen listings; a histogram or box plot of prices by category; a geographic map at city or region granularity; a seller leaderboard by active inventory and median price; and an alert panel for new matching items or significant price changes. OLX is especially strong for structured facet analytics because of category attributes and documented location resources; KP is especially strong for seller-centric analytics because seller inventory pages are public and easy to paginate. citeturn8view1turn9view2turn28view0turn29view0

**Illustrative dashboard mockups**

```text
Price histogram
0–100        ████
100–250      ██████████
250–500      ███████
500–1000     █████
1000+        ███
```

```text
New listings per day
Mon  ▂
Tue  ▅
Wed  ▇
Thu  ▆
Fri  ▃
Sat  ▅
Sun  ▄
```

```sql
-- Price histogram by platform and category
SELECT
  platform,
  category_id,
  width_bucket(price_amount, 0, 5000, 20) AS bucket,
  COUNT(*) AS listings
FROM listing_snapshot
WHERE observed_at >= now() - interval '30 days'
  AND currency IN ('KM', 'RSD', 'EUR')
GROUP BY 1, 2, 3
ORDER BY 1, 2, 3;
```

```sql
-- Daily inflow of newly seen listings
SELECT
  platform,
  date_trunc('day', first_seen_at) AS day,
  COUNT(*) AS new_listings
FROM listing
WHERE first_seen_at >= now() - interval '90 days'
GROUP BY 1, 2
ORDER BY 2, 1;
```

```sql
-- Median price by week for a tracked query cohort
SELECT
  platform,
  date_trunc('week', observed_at) AS week,
  percentile_cont(0.5) WITHIN GROUP (ORDER BY price_amount) AS median_price
FROM listing_snapshot
WHERE category_id = '18'   -- example
  AND currency = 'KM'
  AND is_active = true
GROUP BY 1, 2
ORDER BY 2, 1;
```

```sql
-- Price-drop alerts
WITH ranked AS (
  SELECT
    platform,
    ad_id,
    observed_at,
    price_amount,
    ROW_NUMBER() OVER (
      PARTITION BY platform, ad_id
      ORDER BY observed_at DESC
    ) AS rn
  FROM listing_snapshot
)
SELECT
  cur.platform,
  cur.ad_id,
  prev.price_amount AS old_price,
  cur.price_amount  AS new_price,
  prev.price_amount - cur.price_amount AS delta
FROM ranked cur
JOIN ranked prev
  ON cur.platform = prev.platform
 AND cur.ad_id = prev.ad_id
 AND cur.rn = 1
 AND prev.rn = 2
WHERE cur.price_amount < prev.price_amount
  AND (prev.price_amount - cur.price_amount) >= 50;
```

For scraping operations themselves, the safest pipeline is a restrained one. Send normal browser-like headers, preserve cookies within a session, use low concurrency, cap request rates per host, and introduce jittered sleeps. Prefer delta refreshes over full recrawls. Do **not** design around CAPTCHA solving or aggressive proxy rotation as a first resort; if you hit access controls, the right response is usually to slow down, reduce scope, or seek permission. If you genuinely need multi-worker reliability, use a small pool of owned or contractually authorized egress IPs with sticky sessions and explicit per-IP rate caps rather than “residential stealth” tactics aimed at bypassing controls.  

## Compliance, security, and bottom-line recommendation

On the legal side, OLX’s terms tie use to the laws of entity["country","Bosnia and Herzegovina","balkan state"], describe the site as a virtual classifieds space, place responsibility for ad content on users, and say unauthorized copying/use of protected site materials can infringe intellectual-property rights. KP’s terms tie the service to the laws of entity["country","Serbia","balkan state"], say some ad-related personal data becomes public on the internet, reserve rights to block users for conduct that disrupts operations, and document privacy/contact procedures for personal-data issues. In both cases, scraping may be technically possible while still carrying contractual, privacy, or operational constraints. citeturn43view0turn38view0turn42view0turn38view4

From a data-protection perspective, the right analytical posture is minimization. Do not collect platform messages, login-only content, or private contact revelations that are not analytically necessary. If seller phone numbers or email addresses appear publicly, either suppress them entirely or hash them immediately if your use case only needs entity resolution. Keep a versioned archive of the terms, privacy pages, and robots files you relied on when designing the collector, and implement a kill switch for 403/429 spikes or visible anti-bot challenges. citeturn38view0turn38view4turn2view0turn2view1

The bottom-line platform recommendation is straightforward. **For OLX.ba, use a hybrid acquisition stack:** generate robust `/pretraga` URLs for public search discovery, scrape HTML result/detail pages, and—if you can lawfully authenticate—use the documented API for categories, brands/models, locations, and listing-detail enrichment. **For KupujemProdajem, assume scraping is necessary:** the public search language is strong, the HTML pages are rich, but no public official API contract was verified. If you later obtain a private commercial API arrangement from either platform, keep your warehouse contract the same and swap only the acquisition layer. citeturn7view1turn25view1turn13view0turn15view0turn18view0turn42view0