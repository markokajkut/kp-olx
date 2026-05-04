#!/usr/bin/env python3
"""
Gradi hijerarhijski JSON pregled OLX kategorija i tema iz naslova (bs).
Pokretanje:
  python3 src/scripts/build-services-taxonomy-json.py \\
    -i data/olx-services-....json \\
    -o data/analytics/olx-servisi-pregled.json
"""
from __future__ import annotations

import argparse
import json
import re
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List

# Riječi koje ne donose semantiku u naslovima oglasa
_STOP = {
    "i", "za", "na", "od", "sa", "po", "uz", "do", "kao", "ili", "bez", "jer", "kad",
    "ali", "još", "više", "sve", "sam", "sms", "gsm", "tel", "viber", "whatsapp", "km",
    "bih", "usa", "eu", "hd", "tv", "full", "wifi", "the", "and", "www", "com", "ba",
    "non", "off", "pro", "max", "top", "new", "all", "set", "one", "two", "any",
}


def _title_tokens(title: str) -> List[str]:
    t = (title or "").lower()
    t = re.sub(r"[\d_/+.\-]{2,}", " ", t)
    t = re.sub(r"[^\w\sćčđšž]", " ", t, flags=re.UNICODE)
    out: List[str] = []
    for w in t.split():
        w = w.strip()
        if len(w) < 3 or w in _STOP:
            continue
        out.append(w)
    return out


def _insert_category_path(tree: Dict[str, Any], parts: List[str], cnt: int) -> None:
    """Drvo: čvor ima leaf_broj (oglasi koji završavaju tu) i djeca."""
    if not parts:
        return
    head, *rest = parts
    if head not in tree:
        tree[head] = {"leaf_broj": 0, "djeca": {}}
    if not rest:
        tree[head]["leaf_broj"] += cnt
        return
    _insert_category_path(tree[head]["djeca"], rest, cnt)


def _tree_to_nested_json(tree: Dict[str, Any]) -> Dict[str, Any]:
    """Rekurzija: broj_oglasa = direktni na čvoru + suma iz djeca."""
    out: Dict[str, Any] = {}
    for naziv, cvor in sorted(tree.items()):
        djeca_src = cvor.get("djeca") or {}
        pod = _tree_to_nested_json(djeca_src) if djeca_src else {}
        leaf = int(cvor.get("leaf_broj", 0))
        pod_sum = sum(
            int(v.get("broj_oglasa_ukupno_sa_podkategorijama", 0))
            for v in pod.values()
            if isinstance(v, dict)
        )
        ukupno = leaf + pod_sum
        blok: Dict[str, Any] = {
            "broj_oglasa_direktno_na_ovoj_razini": leaf,
            "broj_oglasa_ukupno_sa_podkategorijama": ukupno,
        }
        if pod:
            blok["podkategorije"] = pod
        out[naziv] = blok
    return out


def build_category_tree(paths: Counter) -> Dict[str, Any]:
    korijen: Dict[str, Any] = {}
    for path, cnt in paths.items():
        parts = [p.strip() for p in path.split(" / ") if p.strip()]
        if not parts:
            continue
        if parts[0] == "Servisi i usluge":
            parts = parts[1:]
        if parts:
            _insert_category_path(korijen, parts, cnt)
    if not korijen:
        return {}
    nested = _tree_to_nested_json(korijen)
    ukupno = sum(
        x["broj_oglasa_ukupno_sa_podkategorijama"]
        for x in nested.values()
        if isinstance(x, dict)
    )
    return {
        "Servisi i usluge": {
            "broj_oglasa_direktno_na_ovoj_razini": 0,
            "broj_oglasa_ukupno_sa_podkategorijama": ukupno,
            "podkategorije": nested,
        },
    }


def thematic_groups_from_keywords(top: List[tuple[str, int]]) -> List[Dict[str, Any]]:
    """Grupiše najčešće riječi iz naslova u smislene bosanske kategorije (heuristika)."""
    top_dict = dict(top)
    grupa_def: List[tuple[str, str, set[str]]] = [
        (
            "Transport, prijevoz i logistika",
            "Selidbe, prevoz robe, kombi, kamion, šlep, taksi i slične usluge kretanja tereta i putnika.",
            {
                "prevoz", "prevoza", "transport", "kombi", "kamion", "selidbe", "odvoz", "robe",
                "putnika", "sluzba", "služba", "slep", "šlep", "vucna", "vuča", "vozila",
            },
        ),
        (
            "Iznajmljivanje vozila i rent-a-car",
            "Renta vozila, iznajmljivanje auta i slične kratkoročne najma voznog parka.",
            {"rent", "renta", "iznajmljivanje", "najam"},
        ),
        (
            "Automobilski servis i njega vozila",
            "Servis, poliranje, DPF, farovi, autostaklo, limarija i mehanika u širem smislu.",
            {
                "servis", "reparacija", "popravka", "popravak", "poliranje", "farova", "dpf",
                "stakla", "automobila", "auto", "car",
            },
        ),
        (
            "Građevina, adaptacija i enterijer",
            "Ograde, PVC, vrata, rigips, moleraj, krečenje, tapaciranje, kuhinje po mjeri.",
            {
                "ograde", "radovi", "izrada", "ugradnja", "pvc", "vrata", "moleraj", "moler",
                "krecenje", "krečenje", "rigips", "tapaciranje", "namjestaja", "namještaja",
                "mjeri", "kuhinje",
            },
        ),
        (
            "Elektrika, klima i instalacije",
            "Električar, klima-uređaji, vodoinstalater i srodne instalaterske usluge.",
            {
                "električar", "klima", "klime", "vodoinstalater", "montaža", "montaza", "uređaja",
                "uredaja",
            },
        ),
        (
            "Digitalne usluge, TV i štampa",
            "IPTV, TV kanali, dizajn, reklame, naljepnice, print.",
            {"iptv", "kanali", "dizajn", "reklame", "naljepnice", "instrukcije"},
        ),
        (
            "Čišćenje i održavanje prostora",
            "Dubinsko čišćenje, pranje, održavanje dvorišta i sl.",
            {"čišćenje", "ciscenje", "dubinsko", "pranje", "održavanje", "dvorista"},
        ),
        (
            "Zelenilo, košnja i vanjski radovi",
            "Košenje trave, održavanje zelenih površina i slično.",
            {"košenje", "kosenje", "trave"},
        ),
    ]
    out: List[Dict[str, Any]] = []
    used: set[str] = set()
    for naziv, opis, kljucni in grupa_def:
        pogodci = [w for w, _c in top if w in kljucni and w not in used]
        for w in pogodci:
            used.add(w)
        if not pogodci:
            continue
        out.append(
            {
                "naziv_grupe": naziv,
                "opis": opis,
                "povezane_rijeci_iz_naslova": sorted(
                    [{"rijec": w, "broj_pojavljivanja": top_dict[w]} for w in pogodci],
                    key=lambda x: -x["broj_pojavljivanja"],
                ),
            }
        )
    # ostatak riječi
    ostale = [{"rijec": w, "broj_pojavljivanja": c} for w, c in top if w not in used]
    if ostale:
        out.append(
            {
                "naziv_grupe": "Ostale teme u naslovima",
                "opis": "Riječi koje nisu ušle u gornje grupe ili su specifične (npr. lokacije).",
                "povezane_rijeci_iz_naslova": ostale[:120],
            }
        )
    return out


def run(input_path: Path, output_path: Path) -> None:
    with input_path.open(encoding="utf-8") as f:
        listings: List[Dict[str, Any]] = json.load(f)

    paths = Counter()
    for row in listings:
        c = (row.get("category") or "").strip()
        if c:
            paths[c] += 1

    token_ctr: Counter[str] = Counter()
    for row in listings:
        for tok in _title_tokens(row.get("title") or ""):
            token_ctr[tok] += 1

    top_kw = token_ctr.most_common(250)

    # Statistika po drugom segmentu OLX putanje (glavna podgrupa)
    po_glavnoj = Counter()
    for path, cnt in paths.items():
        parts = [p.strip() for p in path.split(" / ") if p.strip()]
        if len(parts) >= 2 and parts[0] == "Servisi i usluge":
            po_glavnoj[parts[1]] += cnt

    tree = build_category_tree(paths)

    dokument: Dict[str, Any] = {
        "dokument": {
            "naslov": "Pregled kategorija usluga i tema iz OLX oglasa",
            "jezik": "bs",
            "napomena": (
                "Struktura OLX polja »category« odražava službenu taksonomiju portala. "
                "Naslovi oglasa analizirani su pojednostavljeno (tokenizacija i frekvencije riječi). "
                "Tematske grupe iz naslova su heurističke i služe kao pregled tržišnih tema, "
                "nisu strogo vezane uz OLX šeme."
            ),
            "izvor": str(input_path.resolve()),
            "broj_oglasa_u_uzorku": len(listings),
            "oglasa_bez_polja_category": sum(
                1 for row in listings if not (row.get("category") or "").strip()
            ),
            "datum_generisanja": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "jedinstvenih_putanja_kategorija": len(paths),
        },
        "olx_kategorije": {
            "hijerarhija": tree,
            "pregled_po_glavnim_podgrupama": [
                {"naziv": naziv, "broj_oglasa": broj}
                for naziv, broj in po_glavnoj.most_common()
            ],
            "lista_jedinstvenih_putanja_sa_brojem_oglasa": [
                {"putanja": p, "broj_oglasa": n} for p, n in sorted(paths.items(), key=lambda x: (-x[1], x[0]))
            ],
        },
        "naslovi_oglasa": {
            "najcesce_rijeci": [
                {"rijec": w, "broj_pojavljivanja": c} for w, c in top_kw[:200]
            ],
            "tematske_grupe_iz_naslova_heuristika": thematic_groups_from_keywords(top_kw),
        },
    }

    output_path.parent.mkdir(parents=True, exist_ok=True)
    with output_path.open("w", encoding="utf-8") as f:
        json.dump(dokument, f, ensure_ascii=False, indent=2)
    print(f"Wrote {output_path}")


def main() -> int:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("-i", "--input", type=Path, required=True, help="OLX JSON (niz listinga)")
    p.add_argument(
        "-o",
        "--output",
        type=Path,
        default=None,
        help="Izlazni JSON (default: data/analytics/<stem>-pregled-usluga.json)",
    )
    args = p.parse_args()
    out = args.output
    if out is None:
        out = Path("data/analytics") / f"{args.input.stem}-pregled-usluga.json"
    run(args.input, out)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
