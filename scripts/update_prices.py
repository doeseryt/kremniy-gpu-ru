#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Генератор свежего снимка живых цен РФ (gpus-live.json) для GitHub Pages.
Запускается локально и автоматически по расписанию через GitHub Actions.
"""

import json
import os
import sys

ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT_DIR)

from gpu_data import GPUS
from server import build_price_info, refresh_live_catalog


def main():
    cat = refresh_live_catalog(force=True)
    enriched = []
    for g in GPUS:
        item = dict(g)
        item["pricing"] = build_price_info(g, cat)
        enriched.append(item)

    live_matched_gpus = sum(1 for x in enriched if x["pricing"]["live"])
    payload = {
        "ok": True,
        "max_compare": 10,
        "fetched_at": int(cat["fetched_at"]),
        "catalog_total_offers": len(cat["items"]),
        "live_matched_models": live_matched_gpus,
        "cbr": cat["cbr"],
        "parser_error": cat["error"],
        "gpus": enriched,
    }

    out_path = os.path.join(ROOT_DIR, "gpus-live.json")
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, indent=2)

    print(
        f"Saved {out_path}: {len(enriched)} GPUs, "
        f"{len(cat['items'])} live RU offers, "
        f"{live_matched_gpus} live matched models, "
        f"USD={cat['cbr']['usd']} RUB"
    )


if __name__ == "__main__":
    main()
