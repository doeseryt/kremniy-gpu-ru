#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Сервер сайта сравнения видеокарт (до 10 штук одновременно)
с онлайн-парсингом цен в рублях (розница РФ + курс ЦБ РФ + ориентиры вторички РФ).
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
CACHE_TTL_SECONDS = 600  # 10 минут кэша живого каталога

_price_lock = threading.Lock()
_catalog_cache = {
    "fetched_at": 0.0,
    "items": [],
    "cbr": {"usd": 83.0, "cny": 12.4, "date": ""},
    "error": None,
}

USER_AGENT = (
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)


def _http_get(url: str, timeout: float = 7.0) -> str:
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


def _parse_compday_items(raw_html: str) -> list[dict]:
    """Извлекает реальные карточки видеокарт из каталога/поиска CompDay (РФ)."""
    pattern = re.compile(
        r'<div class="item[^"]*"[^>]*>\s*'
        r'<a href="(/komplektuyuszie/videokarty/\d+\.htm)"\s+class="name"[^>]*>([^<]+)</a>.*?'
        r'src="([^"]+)".*?'
        r'<b class="actual price"[^>]*>([\d\s\xa0]+)</b>',
        re.S,
    )
    results = []
    seen_urls = set()
    for href, raw_name, img_src, raw_price in pattern.findall(raw_html):
        if href in seen_urls:
            continue
        seen_urls.add(href)
        digits = re.sub(r"\D", "", raw_price)
        if not digits:
            continue
        price = int(digits)
        if price < 1500:
            continue
        clean_name = html.unescape(raw_name).strip()
        full_url = "https://www.compday.ru" + href
        full_img = (
            img_src
            if img_src.startswith("http")
            else "https://www.compday.ru" + img_src
        )
        results.append(
            {
                "title": clean_name,
                "price": price,
                "url": full_url,
                "image": full_img,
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
    err_msg = None
    try:
        cat_html = _http_get("https://www.compday.ru/komplektuyuszie/videokarty/", timeout=8.0)
        items = _parse_compday_items(cat_html)
    except Exception as exc:
        err_msg = str(exc)

    cbr = _fetch_cbr_rates()

    with _price_lock:
        if items or not _catalog_cache["items"]:
            _catalog_cache["items"] = items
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
        return bool(re.search(rf"(?<!\d){re.escape(t)}(?!\d)", text_low))
    return t in text_low


def _matches_gpu(title: str, rules: dict) -> bool:
    low = title.lower()
    # Отсекаем серверные/проф карты Quadro / Radeon PRO / Tesla
    if any(bad in low for bad in ("quadro", "radeon pro", "ai pro", "tesla", "a100", "h100")):
        return False

    for token in rules.get("must", []):
        if not _has_token(low, token):
            return False

    for bad in rules.get("must_not", []):
        if _has_token(low, bad):
            return False

    vram = rules.get("vram")
    if vram is not None:
        vram_ok = bool(
            re.search(
                rf"(?<!\d){vram}\s*(?:gb|гб|g\b|гд)",
                low,
            )
            or re.search(rf"[-/o]{vram}g\b", low)
        )
        if not vram_ok:
            return False

    return True


def build_price_info(gpu: dict, catalog: dict) -> dict:
    matched = [
        item for item in catalog["items"] if _matches_gpu(item["title"], gpu["match_rules"])
    ]
    matched.sort(key=lambda x: x["price"])

    usd_rate = catalog["cbr"]["usd"]
    msrp_rub_raw = round(gpu["msrp_usd"] * usd_rate)

    if matched:
        prices = [m["price"] for m in matched]
        min_p = prices[0]
        med_p = int(round(statistics.median(prices)))
        max_p = prices[-1]
        clean_offers = []
        for m in matched[:6]:
            short_title = re.sub(r"^Видеокарта\s+(?:NVIDIA\s+|AMD\s+|Intel\s+)?", "", m["title"], flags=re.I)
            clean_offers.append(
                {
                    "title": short_title,
                    "price": m["price"],
                    "url": m["url"],
                    "image": m["image"],
                }
            )
        return {
            "live": True,
            "price": min_p,
            "min_price": min_p,
            "median_price": med_p,
            "max_price": max_p,
            "offers_count": len(matched),
            "source": "Розница РФ • CompDay (онлайн)",
            "msrp_rub": msrp_rub_raw,
            "markup_pct": round(((min_p - msrp_rub_raw) / msrp_rub_raw) * 100, 1) if msrp_rub_raw else 0,
            "offers": clean_offers,
            "avito_search": "https://www.avito.ru/all/tovary_dlya_kompyutera/komplektuyuschie/videokarty?q="
            + urllib.parse.quote(gpu["name"]),
            "dns_search": "https://yandex.ru/search/?text="
            + urllib.parse.quote(f"купить видеокарту {gpu['name']} цена руб"),
        }

    fb = gpu["ru_fallback"]
    fb_price = fb["price"]
    return {
        "live": False,
        "price": fb_price,
        "min_price": fb_price,
        "median_price": fb_price,
        "max_price": fb_price,
        "offers_count": 0,
        "source": fb["market"],
        "msrp_rub": msrp_rub_raw,
        "markup_pct": round(((fb_price - msrp_rub_raw) / msrp_rub_raw) * 100, 1) if msrp_rub_raw else 0,
        "offers": [],
        "avito_search": "https://www.avito.ru/all/tovary_dlya_kompyutera/komplektuyuschie/videokarty?q="
        + urllib.parse.quote(gpu["name"]),
        "dns_search": "https://yandex.ru/search/?text="
        + urllib.parse.quote(f"купить видеокарту {gpu['name']} цена руб"),
    }


class GPUCompareHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=STATIC_DIR, **kwargs)

    def log_message(self, fmt, *args):
        # Лаконичные логи без мусора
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
                    "catalog_total_offers": len(cat["items"]),
                    "live_matched_models": live_matched_gpus,
                    "cbr": cat["cbr"],
                    "parser_error": cat["error"],
                    "gpus": enriched,
                }
            )
            return

        if path == "/api/compare":
            raw_ids = qs.get("ids", [""])[0]
            ids = [x.strip() for x in raw_ids.split(",") if x.strip()][:10]
            mode = qs.get("mode", ["1440p"])[0]
            if mode not in ("1080p", "1440p", "4k", "rt", "work"):
                mode = "1440p"

            selected = [GPU_BY_ID[i] for i in ids if i in GPU_BY_ID]
            if not selected:
                self._send_json({"ok": False, "error": "Выберите хотя бы одну видеокарту"}, 400)
                return

            cat = refresh_live_catalog(force=False)
            base_gpu = selected[0]
            base_score = base_gpu["perf"][mode]

            cards = []
            for idx, g in enumerate(selected):
                score = g["perf"][mode]
                diff_vs_first_pct = round(((score - base_score) / base_score) * 100, 1)
                first_vs_this_pct = round(((base_score - score) / score) * 100, 1)
                pricing = build_price_info(g, cat)
                rub_per_perf = round(pricing["price"] / score) if score > 0 else 0
                cards.append(
                    {
                        "slot": idx + 1,
                        "id": g["id"],
                        "name": g["name"],
                        "score": score,
                        "diff_vs_first_pct": diff_vs_first_pct,
                        "first_vs_this_pct": first_vs_this_pct,
                        "rub_per_perf": rub_per_perf,
                        "pricing": pricing,
                    }
                )

            self._send_json(
                {
                    "ok": True,
                    "mode": mode,
                    "baseline": {"id": base_gpu["id"], "name": base_gpu["name"], "score": base_score},
                    "cards": cards,
                }
            )
            return

        return super().do_GET()


class ReusableThreadingHTTPServer(ThreadingHTTPServer):
    allow_reuse_address = True


def main():
    port = int(os.environ.get("PORT", "8788"))
    # Прогреваем живой каталог при старте в фоне, чтобы первый ответ был быстрым
    threading.Thread(target=refresh_live_catalog, kwargs={"force": True}, daemon=True).start()
    server = ReusableThreadingHTTPServer(("127.0.0.1", port), GPUCompareHandler)
    print(f"GPU Bench RU server listening on http://127.0.0.1:{port}", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
