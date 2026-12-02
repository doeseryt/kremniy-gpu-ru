#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Сервер сайта сравнения видеокарт (ПК и Ноутбуки, до 10 штук одновременно)
с онлайн-парсингом цен в рублях (видеокарты РФ + ноутбуки РФ + курс ЦБ РФ).
"""

import html
import json
import os
import re
import ssl
import statistics
import threading
import time
import urllib.parse
import urllib.request
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

from gpu_data import GPUS, GPU_BY_ID

STATIC_DIR = os.path.dirname(os.path.abspath(__file__))
CACHE_TTL_SECONDS = 600

_price_lock = threading.Lock()
_catalog_cache = {
    "fetched_at": 0.0,
    "items": [],
    "laptop_items": [],
    "cbr": {"usd": 83.0, "cny": 12.4, "date": ""},
    "error": None,
}

USER_AGENT = (
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)


def _http_get(url: str, timeout: float = 8.0) -> str:
    ctx = ssl.create_default_context()
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": USER_AGENT,
            "Accept": "text/html,application/json;q=0.9,*/*;q=0.8",
            "Accept-Language": "ru-RU,ru;q=0.9,en;q=0.7",
        },
    )
    with urllib.request.urlopen(req, timeout=timeout, context=ctx) as resp:
        return resp.read().decode("utf-8", "ignore")


def _parse_compday_gpus(raw_html: str) -> list[dict]:
    pattern = re.compile(
        r'<div class="item[^"]*"[^>]*>\s*'
        r'<a href="(/komplektuyuszie/videokarty/\d+\.htm)"\s+class="name"[^>]*>([^<]+)</a>.*?'
        r'src="([^"]+)".*?'
        r'<b class="actual price"[^>]*>([\d\s\xa0]+)</b>',
        re.S,
    )
    results = []
    seen = set()
    for href, raw_name, img_src, raw_price in pattern.findall(raw_html):
        if href in seen:
            continue
        seen.add(href)
        digits = re.sub(r"\D", "", raw_price)
        if not digits:
            continue
        price = int(digits)
        if price < 1500:
            continue
        results.append(
            {
                "title": html.unescape(raw_name).strip(),
                "search_text": html.unescape(raw_name).strip(),
                "price": price,
                "url": "https://www.compday.ru" + href,
            }
        )
    return results


def _parse_compday_laptops(raw_html: str) -> list[dict]:
    pattern = re.compile(
        r'<div class="item[^"]*"[^>]*>\s*'
        r'<a href="(/noutbuki-i-akssesuary/noutbuki/\d+\.htm)"\s+class="name"[^>]*>([^<]+)</a>.*?'
        r'<span class="description">(.*?)</span>.*?'
        r'<b class="actual price"[^>]*>([\d\s\xa0]+)</b>',
        re.S,
    )
    results = []
    seen = set()
    for href, raw_name, raw_desc, raw_price in pattern.findall(raw_html):
        if href in seen:
            continue
        seen.add(href)
        digits = re.sub(r"\D", "", raw_price)
        if not digits:
            continue
        price = int(digits)
        if price < 15000:
            continue
        clean_name = html.unescape(raw_name).strip()
        clean_desc = html.unescape(re.sub(r"<[^>]+>", " ", raw_desc)).strip()
        results.append(
            {
                "title": clean_name,
                "search_text": f"{clean_name} {clean_desc}",
                "price": price,
                "url": "https://www.compday.ru" + href,
            }
        )
    return results


def _fetch_cbr_rates() -> dict:
    try:
        raw = _http_get("https://www.cbr-xml-daily.ru/daily_json.js", timeout=4.5)
        data = json.loads(raw)
        return {
            "usd": round(float(data["Valute"]["USD"]["Value"]), 2),
            "cny": round(float(data["Valute"]["CNY"]["Value"]), 2),
            "date": data.get("Date", "")[:10],
        }
    except Exception:
        return {"usd": 83.04, "cny": 12.43, "date": ""}


def refresh_live_catalog(force: bool = False) -> dict:
    now = time.time()
    with _price_lock:
        if (
            not force
            and _catalog_cache["items"]
            and (now - _catalog_cache["fetched_at"] < CACHE_TTL_SECONDS)
        ):
            return _catalog_cache

    items = []
    laptop_items = []
    err_msg = None
    try:
        cat_html = _http_get("https://www.compday.ru/komplektuyuszie/videokarty/", timeout=8.0)
        items = _parse_compday_gpus(cat_html)
    except Exception as exc:
        err_msg = str(exc)

    try:
        lap_html = _http_get("https://www.compday.ru/noutbuki/", timeout=8.0)
        laptop_items = _parse_compday_laptops(lap_html)
    except Exception:
        pass

    cbr = _fetch_cbr_rates()

    with _price_lock:
        if items or not _catalog_cache["items"]:
            _catalog_cache["items"] = items
        if laptop_items or not _catalog_cache["laptop_items"]:
            _catalog_cache["laptop_items"] = laptop_items
        _catalog_cache["cbr"] = cbr
        _catalog_cache["fetched_at"] = time.time()
        _catalog_cache["error"] = err_msg
        return dict(_catalog_cache)


def _has_token(text_low: str, token: str) -> bool:
    t = token.lower().strip()
    if t == "ti":
        return bool(re.search(r"(?:\bti\b|\d{4}ti|\d{3}t[a-z])", text_low))
    if t == "super":
        return bool(re.search(r"(?:\bsuper\b|\d{4}s\b)", text_low))
    if t == "xt":
        return bool(re.search(r"(?:\bxt\b|\d{4}xt\b)", text_low))
    if t == "xtx":
        return bool(re.search(r"(?:\bxtx\b|\d{4}xtx\b)", text_low))
    if t == "gre":
        return bool(re.search(r"(?:\bgre\b|\d{4}gre)", text_low))
    if t.isdigit():
        return bool(re.search(rf"(?<![\dx×]){re.escape(t)}(?![\dx×])", text_low))
    return t in text_low


def _matches_gpu(search_text: str, rules: dict) -> bool:
    low = search_text.lower()
    form = rules.get("form", "desktop")

    if form == "desktop":
        if any(bad in low for bad in ("quadro", "radeon pro", "ai pro", "tesla", "a100", "h100")):
            return False
    else:
        # Для ноутбуков проверяем, что это не совпадение со случайным артикулом процессора без упоминания видеочипа
        if not any(gword in low for gword in ("geforce", "rtx", "gtx", "radeon", "arc ", "iris", "mx")):
            return False

    must_list = rules.get("must", [])
    if not must_list:
        return False

    for token in must_list:
        if not _has_token(low, token):
            return False

    for bad in rules.get("must_not", []):
        if _has_token(low, bad):
            return False

    vram = rules.get("vram")
    if vram is not None:
        if form == "desktop":
            vram_ok = bool(
                re.search(rf"(?<!\d){vram}\s*(?:gb|гб|g\b|гд)", low)
                or re.search(rf"[-/o]{vram}g\b", low)
            )
            if not vram_ok:
                return False
        else:
            # В ноутбуках видеопамять часто указывается в МБ (6144 МБ, 8192 МБ, 4096 МБ)
            # Для iGPU (выделяется из ОЗУ) строгий фильтр МБ не требуется
            is_igpu = any(x in must_list for x in ("8060s", "890m", "880m", "780m", "760m", "680m", "vega 8", "140v", "iris xe"))
            if not is_igpu:
                vram_mb = vram * 1024
                vram_ok = bool(
                    re.search(rf"(?<!\d){vram_mb}\s*(?:mb|мб)", low)
                    or re.search(rf"geforce[^\n,]*?(?<!\d){vram}\s*(?:gb|гб)", low)
                    or re.search(rf"radeon[^\n,]*?(?<!\d){vram}\s*(?:gb|гб)", low)
                )
                if not vram_ok:
                    return False

    return True


def build_price_info(gpu: dict, catalog: dict) -> dict:
    form = gpu.get("form_factor", "desktop")
    pool = catalog["laptop_items"] if form == "laptop" else catalog["items"]
    matched = [item for item in pool if _matches_gpu(item["search_text"], gpu["match_rules"])]
    matched.sort(key=lambda x: x["price"])

    clean_gpu_query = re.sub(r"\s*\([^)]*\)", "", gpu["name"]).replace(" Laptop", "").replace(" Mobile", "")
    if form == "laptop":
        avito_url = (
            "https://www.avito.ru/all/noutbuki?q="
            + urllib.parse.quote(f"ноутбук {clean_gpu_query}")
        )
        search_url = (
            "https://yandex.ru/search/?text="
            + urllib.parse.quote(f"купить ноутбук с {clean_gpu_query} цена руб")
        )
    else:
        avito_url = (
            "https://www.avito.ru/all/tovary_dlya_kompyutera/komplektuyuschie/videokarty?q="
            + urllib.parse.quote(clean_gpu_query)
        )
        search_url = (
            "https://yandex.ru/search/?text="
            + urllib.parse.quote(f"купить видеокарту {clean_gpu_query} цена руб")
        )

    if matched:
        prices = [m["price"] for m in matched]
        min_p = prices[0]
        med_p = int(round(statistics.median(prices)))
        clean_offers = []
        for m in matched[:4]:
            short_t = re.sub(r"^Видеокарта\s+(?:NVIDIA\s+|AMD\s+|Intel\s+)?", "", m["title"], flags=re.I)
            short_t = re.sub(r"^Ноутбук\s+", "", short_t, flags=re.I)
            clean_offers.append(
                {
                    "title": short_t,
                    "price": m["price"],
                    "url": m["url"],
                }
            )
        return {
            "live": True,
            "is_laptop_price": form == "laptop",
            "price": min_p,
            "median_price": med_p,
            "offers_count": len(matched),
            "source": "Ноутбуки РФ (онлайн)" if form == "laptop" else "Розница РФ (онлайн)",
            "offers": clean_offers,
            "avito_search": avito_url,
            "dns_search": search_url,
        }

    fb = gpu["ru_fallback"]
    return {
        "live": False,
        "is_laptop_price": form == "laptop",
        "price": fb["price"],
        "median_price": fb["price"],
        "offers_count": 0,
        "source": fb["market"],
        "offers": [],
        "avito_search": avito_url,
        "dns_search": search_url,
    }


class GPUCompareHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=STATIC_DIR, **kwargs)

    def log_message(self, fmt, *args):
        pass

    def _send_json(self, payload: dict, status: int = 200):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        qs = urllib.parse.parse_qs(parsed.query)

        if path.endswith(".py") or "/.git" in path:
            self.send_error(403)
            return

        if path == "/api/gpus":
            force = qs.get("refresh", ["0"])[0] == "1"
            cat = refresh_live_catalog(force=force)
            enriched = []
            for g in GPUS:
                item = {k: v for k, v in g.items() if k not in ("match_rules", "ru_fallback")}
                item["pricing"] = build_price_info(g, cat)
                enriched.append(item)

            live_matched_gpus = sum(1 for x in enriched if x["pricing"]["live"])
            self._send_json(
                {
                    "ok": True,
                    "max_compare": 10,
                    "fetched_at": int(cat["fetched_at"]),
                    "catalog_total_offers": len(cat["items"]) + len(cat["laptop_items"]),
                    "live_matched_models": live_matched_gpus,
                    "cbr": cat["cbr"],
                    "parser_error": cat["error"],
                    "gpus": enriched,
                }
            )
            return

        return super().do_GET()


class ReusableThreadingHTTPServer(ThreadingHTTPServer):
    allow_reuse_address = True


def main():
    port = int(os.environ.get("PORT", "8788"))
    threading.Thread(target=refresh_live_catalog, kwargs={"force": True}, daemon=True).start()
    server = ReusableThreadingHTTPServer(("127.0.0.1", port), GPUCompareHandler)
    print(f"GPU Bench RU server listening on http://127.0.0.1:{port}", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
