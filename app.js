/* ==========================================================================
   КРЕМНИЙ — Ручной выбор видеокарт (без пресетов, до 10 штук одновременно)
   ========================================================================== */

(() => {
  const MAX_COMPARE = 10;

  const state = {
    allGpus: [],
    gpuMap: new Map(),
    selectedIds: [], // пусто по умолчанию — пользователь сам тыкает нужные карты
    mode: '1440p',
    refMode: 'first', // 'first' | 'weakest'
    formFilter: 'ALL',
    vendorFilter: 'ALL',
    searchQuery: '',
    catalogExpanded: false,
    onlyDiff: false,
    cbr: { usd: 83.04 },
    catalogOffers: 0,
  };

  const el = {
    dbCountSub: document.getElementById('dbCountSub'),
    liveStatusText: document.getElementById('liveStatusText'),
    refreshPricesBtn: document.getElementById('refreshPricesBtn'),
    copyLinkBtn: document.getElementById('copyLinkBtn'),
    themeToggleBtn: document.getElementById('themeToggleBtn'),
    gpuSearchInput: document.getElementById('gpuSearchInput'),
    clearSearchBtn: document.getElementById('clearSearchBtn'),
    slotCounterTop: document.getElementById('slotCounterTop'),
    clearAllBtn: document.getElementById('clearAllBtn'),
    formFilters: document.getElementById('formFilters'),
    vendorFilters: document.getElementById('vendorFilters'),
    toggleCatalogSizeBtn: document.getElementById('toggleCatalogSizeBtn'),
    catalogGrid: document.getElementById('catalogGrid'),
    selectedStrip: document.getElementById('selectedStrip'),
    chipsRow: document.getElementById('chipsRow'),
    limitHint: document.getElementById('limitHint'),
    emptyState: document.getElementById('emptyState'),
    resultsWrap: document.getElementById('resultsWrap'),
    verdictHeadline: document.getElementById('verdictHeadline'),
    modeGroup: document.getElementById('modeGroup'),
    refModeGroup: document.getElementById('refModeGroup'),
    barsList: document.getElementById('barsList'),
    bestValueSummary: document.getElementById('bestValueSummary'),
    pricesGrid: document.getElementById('pricesGrid'),
    specTable: document.getElementById('specTable'),
    onlyDiffToggle: document.getElementById('onlyDiffToggle'),
  };

  const fmtRub = (n) => new Intl.NumberFormat('ru-RU').format(Math.round(n)) + ' ₽';

  const fmtNum = (n, d = 0) =>
    new Intl.NumberFormat('ru-RU', {
      minimumFractionDigits: d,
      maximumFractionDigits: d,
    }).format(n);

  const esc = (s) =>
    String(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  const shortName = (name) =>
    name.replace(/^GeForce /, '').replace(/^Radeon /, '').replace(/^Intel /, '');

  function readUrlState() {
    const params = new URLSearchParams(window.location.search);
    const raw = params.get('gpus');
    if (raw) {
      state.selectedIds = raw
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean)
        .slice(0, MAX_COMPARE);
    }
    const m = params.get('mode');
    if (m && ['1080p', '1440p', '4k', 'rt'].includes(m)) state.mode = m;
  }

  function syncUrlState() {
    const params = new URLSearchParams();
    if (state.selectedIds.length > 0) {
      params.set('gpus', state.selectedIds.join(','));
      params.set('mode', state.mode);
    }
    const qs = params.toString();
    window.history.replaceState({}, '', qs ? `${window.location.pathname}?${qs}` : window.location.pathname);
  }

  async function fetchStaticData(forceRefresh) {
    const bust = forceRefresh ? `?t=${Date.now()}` : '';
    const resp = await fetch(`./gpus-live.json${bust}`, {
      cache: forceRefresh ? 'no-store' : 'default',
    });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const data = await resp.json();

    try {
      const cbrResp = await fetch('https://www.cbr-xml-daily.ru/daily_json.js', { cache: 'no-store' });
      if (cbrResp.ok) {
        const cj = await cbrResp.json();
        const usd = Number(cj?.Valute?.USD?.Value);
        if (usd > 0) data.cbr = { usd: Math.round(usd * 100) / 100 };
      }
    } catch (_) {}

    return data;
  }

  async function loadGpus(forceRefresh = false) {
    if (forceRefresh) {
      el.refreshPricesBtn.disabled = true;
      el.refreshPricesBtn.textContent = '⟳ Обновляем...';
    }
    try {
      let data = null;
      const isLocal =
        window.location.hostname === '127.0.0.1' || window.location.hostname === 'localhost';

      if (isLocal) {
        try {
          const r = await fetch(`./api/gpus${forceRefresh ? '?refresh=1' : ''}`);
          if (r.ok) data = await r.json();
        } catch (_) {}
      }
      if (!data) data = await fetchStaticData(forceRefresh);

      state.allGpus = data.gpus || [];
      state.gpuMap.clear();
      for (const g of state.allGpus) state.gpuMap.set(g.id, g);

      const valid = [];
      for (const id of state.selectedIds) {
        if (state.gpuMap.has(id) && !valid.includes(id) && valid.length < MAX_COMPARE) {
          valid.push(id);
        }
      }
      state.selectedIds = valid;
      state.cbr = data.cbr || state.cbr;
      state.catalogOffers = data.catalog_total_offers || 0;

      updateFilterCounts();
      renderHeader();
      renderAll();
    } catch (_) {
      el.liveStatusText.textContent = 'Ошибка загрузки базы';
    } finally {
      el.refreshPricesBtn.disabled = false;
      el.refreshPricesBtn.textContent = '↻ Цены РФ';
    }
  }

  function updateFilterCounts() {
    const total = state.allGpus.length;
    const desk = state.allGpus.filter((g) => g.form_factor === 'desktop').length;
    const lap = state.allGpus.filter((g) => g.form_factor === 'laptop').length;
    el.dbCountSub.textContent = `${total} видеокарт (ПК: ${desk}, Ноутбуки: ${lap}) • до 10 шт.`;

    el.formFilters.querySelectorAll('[data-form]').forEach((b) => {
      if (b.dataset.form === 'ALL') b.textContent = `Все (${total})`;
      if (b.dataset.form === 'desktop') b.textContent = `ПК (${desk})`;
      if (b.dataset.form === 'laptop') b.textContent = `Ноутбуки (${lap})`;
    });
  }

  function renderHeader() {
    const usdStr = state.cbr?.usd ? ` • ${fmtNum(state.cbr.usd, 1)} ₽/$` : '';
    el.liveStatusText.textContent =
      state.catalogOffers > 0 ? `Онлайн РФ: ${state.catalogOffers} лотов${usdStr}` : `Рынок РФ${usdStr}`;
  }

  const getSelected = () => state.selectedIds.map((id) => state.gpuMap.get(id)).filter(Boolean);

  function toggleGpu(id) {
    const idx = state.selectedIds.indexOf(id);
    if (idx !== -1) {
      state.selectedIds.splice(idx, 1);
      resetHint();
      renderAll();
      return;
    }
    if (state.selectedIds.length >= MAX_COMPARE) {
      el.limitHint.style.color = 'var(--neg)';
      el.limitHint.textContent = 'Выбрано максимум 10 из 10 видеокарт! Ткни по любой выбранной ещё раз, чтобы убрать.';
      return;
    }
    state.selectedIds.push(id);
    resetHint();
    renderAll();
  }

  function setBaseline(id) {
    const idx = state.selectedIds.indexOf(id);
    if (idx <= 0) return;
    state.selectedIds.splice(idx, 1);
    state.selectedIds.unshift(id);
    state.refMode = 'first';
    syncControlTabs();
    renderAll();
  }

  function resetHint() {
    el.limitHint.style.color = '';
    el.limitHint.textContent =
      'Кликни по любому чипсу выше или строке графика, чтобы сделать эту карту №1 (базой 100%)';
  }

  function syncControlTabs() {
    el.modeGroup.querySelectorAll('.pill-tab').forEach((b) => {
      b.classList.toggle('active', b.dataset.mode === state.mode);
    });
    el.refModeGroup.querySelectorAll('.pill-tab').forEach((b) => {
      b.classList.toggle('active', b.dataset.ref === state.refMode);
    });
  }

  // ==================== КЛИКАБЕЛЬНЫЙ КАТАЛОГ ВСЕХ ВИДЕОКАРТ ====================
  function renderCatalog() {
    const q = state.searchQuery.trim().toLowerCase();
    const tokens = q.split(/\s+/).filter(Boolean);
    const isFull = state.selectedIds.length >= MAX_COMPARE;

    const filtered = state.allGpus.filter((g) => {
      if (state.formFilter !== 'ALL' && g.form_factor !== state.formFilter) return false;
      if (state.vendorFilter !== 'ALL' && g.vendor !== state.vendorFilter) return false;
      if (tokens.length === 0) return true;
      const hay = `${g.name} ${g.series} ${g.arch} ${g.year} ${g.form_factor === 'laptop' ? 'ноутбук ноут laptop mobile' : 'пк desktop'}`.toLowerCase();
      return tokens.every((t) => hay.includes(t));
    });

    if (filtered.length === 0) {
      el.catalogGrid.innerHTML = `<div style="grid-column: 1 / -1; padding:18px; text-align:center; color:var(--text-sec)">По запросу «${esc(state.searchQuery)}» ничего не найдено</div>`;
      return;
    }

    el.catalogGrid.innerHTML = filtered
      .map((g) => {
        const selIdx = state.selectedIds.indexOf(g.id);
        const picked = selIdx !== -1;
        const disabled = !picked && isFull;
        const isLap = g.form_factor === 'laptop';

        return `
          <button
            type="button"
            class="gpu-tile ${picked ? 'is-picked' : ''}"
            data-toggle="${g.id}"
            ${disabled ? 'disabled' : ''}
          >
            <div class="tile-top">
              <div class="tile-name-wrap">
                <span class="vendor-dot v-${g.vendor}"></span>
                <span class="tile-name" title="${esc(g.name)}">${esc(shortName(g.name))}</span>
              </div>
              ${
                picked
                  ? `<span class="tile-check">#${selIdx + 1}</span>`
                  : `<span class="form-tag ${isLap ? 'is-lap' : ''}">${isLap ? 'Ноут' : 'ПК'}</span>`
              }
            </div>
            <div class="tile-bottom">
              <span>${g.vram_gb} ГБ • ${g.year} г.</span>
              <span class="mono">${isLap ? 'ноут ' : ''}${fmtRub(g.pricing.price)}</span>
            </div>
          </button>
        `;
      })
      .join('');
  }

  // ==================== ЧИПСЫ ВЫБРАННЫХ КАРТ ====================
  function renderChips(gpus) {
    el.slotCounterTop.textContent = `${gpus.length} / ${MAX_COMPARE}`;
    el.clearAllBtn.disabled = gpus.length === 0;
    el.selectedStrip.hidden = gpus.length === 0;

    if (gpus.length === 0) {
      el.chipsRow.innerHTML = '';
      return;
    }

    el.chipsRow.innerHTML = gpus
      .map((g, idx) => {
        const isBase = idx === 0 && state.refMode === 'first';
        const isLap = g.form_factor === 'laptop';
        return `
          <div class="gpu-chip ${isBase ? 'is-base' : ''}">
            <button class="chip-select" type="button" data-setbase="${g.id}" title="Сделать картой #1 (базой 100%)">
              <span class="vendor-dot v-${g.vendor}"></span>
              <span class="chip-num">${idx === 0 ? '★ #1' : `#${idx + 1}`}</span>
              <span>${esc(shortName(g.name))}</span>
              <span class="form-tag ${isLap ? 'is-lap' : ''}">${isLap ? 'Ноут' : 'ПК'}</span>
            </button>
            <button class="chip-remove" type="button" data-remove="${g.id}" title="Убрать">×</button>
          </div>
        `;
      })
      .join('');
  }

  // ==================== ГЛАВНЫЙ БЛОК: ПРОЦЕНТЫ ====================
  function renderHeroPercent(gpus) {
    if (gpus.length === 1) {
      el.verdictHeadline.innerHTML =
        `Выбрана <span class="pct-pill">${esc(shortName(gpus[0].name))}</span>` +
        `<span class="verdict-mult">— нажми ещё на 1–9 видеокарт выше для расчёта разницы в %</span>`;
    } else {
      const first = gpus[0];
      const second = gpus[1];
      const s1 = first.perf[state.mode];
      const s2 = second.perf[state.mode];

      if (state.refMode === 'weakest') {
        const sorted = [...gpus].sort((a, b) => b.perf[state.mode] - a.perf[state.mode]);
        const top = sorted[0];
        const low = sorted[sorted.length - 1];
        const gain = ((top.perf[state.mode] - low.perf[state.mode]) / low.perf[state.mode]) * 100;
        const mult = top.perf[state.mode] / low.perf[state.mode];
        el.verdictHeadline.innerHTML =
          `${esc(shortName(top.name))} мощнее ${esc(shortName(low.name))} на ` +
          `<span class="pct-pill">+${fmtNum(gain, 1)}%</span>` +
          `<span class="verdict-mult">в ${fmtNum(mult, 2)}× раза</span>`;
      } else if (s1 >= s2) {
        const gain = ((s1 - s2) / s2) * 100;
        const mult = s1 / s2;
        el.verdictHeadline.innerHTML =
          `${esc(shortName(first.name))} мощнее ${esc(shortName(second.name))} на ` +
          `<span class="pct-pill">+${fmtNum(gain, 1)}%</span>` +
          `<span class="verdict-mult">в ${fmtNum(mult, 2)}× раза</span>`;
      } else {
        const gain = ((s2 - s1) / s1) * 100;
        const behind = ((s1 - s2) / s2) * 100;
        el.verdictHeadline.innerHTML =
          `${esc(shortName(second.name))} мощнее ${esc(shortName(first.name))} на ` +
          `<span class="pct-pill">+${fmtNum(gain, 1)}%</span>` +
          `<span class="verdict-mult">#1 слабее на ${fmtNum(behind, 1)}%</span>`;
      }
    }

    let baseGpu = gpus[0];
    if (state.refMode === 'weakest') {
      baseGpu = gpus.reduce((m, c) => (c.perf[state.mode] < m.perf[state.mode] ? c : m), gpus[0]);
    }

    const baseScore = baseGpu.perf[state.mode];
    const maxScore = Math.max(...gpus.map((g) => g.perf[state.mode]), baseScore);
    const fpsKey = state.mode === '1080p' || state.mode === '4k' ? state.mode : '1440p';

    el.barsList.innerHTML = gpus
      .map((g) => {
        const score = g.perf[state.mode];
        const isBase = g.id === baseGpu.id;
        const relPct = ((score - baseScore) / baseScore) * 100;
        const widthPct = Math.max(4, (score / maxScore) * 100);

        let cls = 'base';
        let pctText = 'База 100%';
        if (!isBase) {
          if (relPct >= 0) {
            cls = 'pos';
            pctText = `+${fmtNum(relPct, 1)}%`;
          } else {
            cls = 'neg';
            pctText = `${fmtNum(relPct, 1)}%`;
          }
        }

        const isLap = g.form_factor === 'laptop';
        const pricePrefix = isLap ? 'ноут от ' : '';
        const fpsInfo =
          state.mode === 'rt' ? `RT индекс ${score}` : `~${g.fps[fpsKey]} FPS (${fpsKey})`;

        return `
          <div class="bar-row ${isBase ? 'is-base-row' : ''}" data-rowbase="${g.id}" title="Нажми, чтобы сделать эталоном (100%)">
            <div class="bar-title-wrap">
              <div class="bar-name-line">
                <span class="vendor-dot v-${g.vendor}"></span>
                <span class="bar-name">${esc(shortName(g.name))}</span>
                <span class="form-tag ${isLap ? 'is-lap' : ''}">${isLap ? 'Ноутбук' : 'ПК'}</span>
              </div>
              <div class="bar-sub">${g.vram_gb} ГБ ${g.vram_type} • ${g.tdp_w} Вт • ${pricePrefix}${fmtRub(g.pricing.price)}</div>
            </div>

            <div class="bar-track">
              <div class="bar-fill ${cls}" style="width:${widthPct.toFixed(1)}%"></div>
            </div>

            <div class="bar-right">
              <div class="bar-pct ${cls}">${pctText}</div>
              <div class="bar-fps mono">${fpsInfo}</div>
            </div>
          </div>
        `;
      })
      .join('');
  }

  // ==================== ЦЕНЫ В РОССИИ ====================
  function renderPrices(gpus) {
    const fpsKey = state.mode === '1080p' || state.mode === '4k' ? state.mode : '1440p';

    const deskCards = gpus.filter((g) => g.form_factor === 'desktop');
    let bestDeskId = null;
    if (deskCards.length > 1) {
      const best = deskCards.reduce((b, c) =>
        c.pricing.price / c.perf[state.mode] < b.pricing.price / b.perf[state.mode] ? c : b
      , deskCards[0]);
      bestDeskId = best.id;
      const rpf = best.pricing.price / Math.max(1, best.fps[fpsKey]);
      el.bestValueSummary.textContent = `Лучшая цена/FPS (ПК): ${shortName(best.name)} — ${fmtRub(rpf)} за 1 FPS`;
    } else {
      el.bestValueSummary.textContent = '';
    }

    el.pricesGrid.innerHTML = gpus
      .map((g) => {
        const p = g.pricing;
        const isLap = g.form_factor === 'laptop';
        const isBest = g.id === bestDeskId;
        const rubPerFps = Math.round(p.price / Math.max(1, g.fps[fpsKey]));

        const offersHtml =
          p.live && p.offers && p.offers.length > 0
            ? `<div class="pc-offers">
                ${p.offers
                  .slice(0, 2)
                  .map(
                    (o) => `
                  <a class="offer-row" href="${esc(o.url)}" target="_blank" rel="noopener noreferrer" title="${esc(o.title)}">
                    <span class="offer-name">${esc(o.title)}</span>
                    <span class="offer-rub">${fmtRub(o.price)} ↗</span>
                  </a>`
                  )
                  .join('')}
              </div>`
            : '';

        return `
          <div class="price-card ${isBest ? 'best-val' : ''}">
            <div class="pc-top">
              <div>
                <div class="pc-name">${esc(shortName(g.name))}</div>
                <div class="pc-source">${esc(p.source)}${p.live ? ` • ${p.offers_count} в наличии` : ''}</div>
              </div>
              <span class="form-tag ${isLap ? 'is-lap' : ''}">${isLap ? 'Ноутбук' : 'Карта ПК'}</span>
            </div>

            <div>
              <div class="pc-price">${p.live ? 'от ' : '~ '}${fmtRub(p.price)}</div>
              <div class="pc-meta mono">
                ${
                  isLap
                    ? `Цена ноутбука в РФ • ~${g.fps[fpsKey]} FPS (${fpsKey})`
                    : `${fmtRub(rubPerFps)} за 1 FPS (${fpsKey})${isBest ? ' • ★ Выгодно' : ''}`
                }
              </div>
            </div>

            ${offersHtml}

            <div class="pc-links">
              <a class="pc-link" href="${esc(p.avito_search)}" target="_blank" rel="noopener noreferrer">Авито ↗</a>
              <a class="pc-link" href="${esc(p.dns_search)}" target="_blank" rel="noopener noreferrer">Поиск в РФ ↗</a>
            </div>
          </div>
        `;
      })
      .join('');
  }

  // ==================== ТАБЛИЦА ХАРАКТЕРИСТИК ====================
  function renderSpecs(gpus) {
    const baseScore = gpus[0].perf[state.mode];

    const rows = [
      {
        label: `Разница в % (${state.mode.toUpperCase()})`,
        val: (g) => ((g.perf[state.mode] - baseScore) / baseScore) * 100,
        fmt: (v, _, i) => (i === 0 ? '100% (База)' : `${v >= 0 ? '+' : ''}${fmtNum(v, 1)}%`),
        best: 'max',
      },
      {
        label: 'Форм-фактор',
        val: (g) => g.form_factor,
        fmt: (v) => (v === 'laptop' ? 'Ноутбук (Mobile)' : 'Десктоп (ПК)'),
      },
      {
        label: 'FPS • 1080p / 1440p / 4K',
        val: (g) => g.fps['1440p'],
        fmt: (_, g) => `${g.fps['1080p']} / ${g.fps['1440p']} / ${g.fps['4k']} FPS`,
        best: 'max',
      },
      {
        label: 'Цена в РФ',
        val: (g) => g.pricing.price,
        fmt: (v, g) => `${g.form_factor === 'laptop' ? 'ноут ' : ''}${fmtRub(v)}`,
      },
      {
        label: 'Видеопамять',
        val: (g) => g.vram_gb,
        fmt: (v, g) => `${v} ГБ ${g.vram_type}`,
        best: 'max',
      },
      {
        label: 'Шина и ПСП памяти',
        val: (g) => g.bandwidth_gbs,
        fmt: (v, g) => `${g.bus_bit} бит • ${fmtNum(v)} ГБ/с`,
        best: 'max',
      },
      {
        label: 'Архитектура и техпроцесс',
        val: (g) => g.process_nm,
        fmt: (v, g) => `${g.arch} (${v} нм)`,
        best: 'min',
      },
      {
        label: 'Год выхода',
        val: (g) => g.year,
        fmt: (v) => `${v} г.`,
        best: 'max',
      },
      {
        label: 'Шейдерные ядра',
        val: (g) => g.cores,
        fmt: (v) => fmtNum(v),
        best: 'max',
      },
      {
        label: 'Частота Boost / FP32',
        val: (g) => g.tflops_fp32,
        fmt: (v, g) => `${g.boost_mhz} МГц • ${fmtNum(v, 1)} TFLOPS`,
        best: 'max',
      },
      {
        label: 'Апскейлер',
        val: (g) => g.upscaler,
        fmt: (v) => v,
      },
      {
        label: 'Потребление (TDP / TGP)',
        val: (g) => g.tdp_w,
        fmt: (v) => `${v} Вт`,
        best: 'min',
      },
      {
        label: 'Интерфейс',
        val: (g) => g.pcie,
        fmt: (v) => v,
      },
    ];

    const thead = `
      <thead>
        <tr>
          <th>Параметр</th>
          ${gpus
            .map(
              (g, i) => `
            <th>
              <div style="display:flex; align-items:center; gap:6px">
                <span class="vendor-dot v-${g.vendor}"></span>
                <span>#${i + 1} ${esc(shortName(g.name))}</span>
              </div>
            </th>`
            )
            .join('')}
        </tr>
      </thead>
    `;

    const bodyRows = [];
    for (const r of rows) {
      const vals = gpus.map((g) => r.val(g));
      const same = vals.every((v) => v === vals[0]);
      if (state.onlyDiff && same && gpus.length > 1) continue;

      let bestVal = null;
      if (r.best && gpus.length > 1 && !same) {
        const nums = vals.filter((x) => typeof x === 'number');
        if (nums.length) bestVal = r.best === 'max' ? Math.max(...nums) : Math.min(...nums);
      }

      const tds = gpus
        .map((g, i) => {
          const v = vals[i];
          const win = bestVal !== null && v === bestVal;
          return `<td class="mono ${win ? 'cell-best' : ''}">${esc(r.fmt(v, g, i))}</td>`;
        })
        .join('');

      bodyRows.push(`<tr><td>${esc(r.label)}</td>${tds}</tr>`);
    }

    el.specTable.innerHTML = thead + `<tbody>${bodyRows.join('')}</tbody>`;
  }

  function renderAll() {
    syncUrlState();
    const gpus = getSelected();
    renderCatalog();
    renderChips(gpus);

    if (gpus.length === 0) {
      el.emptyState.hidden = false;
      el.resultsWrap.hidden = true;
      return;
    }

    el.emptyState.hidden = true;
    el.resultsWrap.hidden = false;
    renderHeroPercent(gpus);
    renderPrices(gpus);
    renderSpecs(gpus);
  }

  function bindEvents() {
    el.catalogGrid.addEventListener('click', (e) => {
      const tile = e.target.closest('[data-toggle]');
      if (!tile || tile.disabled) return;
      toggleGpu(tile.dataset.toggle);
    });

    el.chipsRow.addEventListener('click', (e) => {
      const setBtn = e.target.closest('[data-setbase]');
      if (setBtn) {
        setBaseline(setBtn.dataset.setbase);
        return;
      }
      const remBtn = e.target.closest('[data-remove]');
      if (remBtn) {
        toggleGpu(remBtn.dataset.remove);
      }
    });

    el.barsList.addEventListener('click', (e) => {
      const row = e.target.closest('[data-rowbase]');
      if (row) setBaseline(row.dataset.rowbase);
    });

    el.gpuSearchInput.addEventListener('input', (e) => {
      state.searchQuery = e.target.value;
      el.clearSearchBtn.hidden = !state.searchQuery;
      renderCatalog();
    });

    el.clearSearchBtn.addEventListener('click', () => {
      state.searchQuery = '';
      el.gpuSearchInput.value = '';
      el.clearSearchBtn.hidden = true;
      el.gpuSearchInput.focus();
      renderCatalog();
    });

    el.clearAllBtn.addEventListener('click', () => {
      state.selectedIds = [];
      resetHint();
      renderAll();
    });

    el.toggleCatalogSizeBtn.addEventListener('click', () => {
      state.catalogExpanded = !state.catalogExpanded;
      el.catalogGrid.classList.toggle('expanded', state.catalogExpanded);
      el.toggleCatalogSizeBtn.textContent = state.catalogExpanded
        ? 'Свернуть список ↑'
        : 'Развернуть список ↓';
    });

    el.formFilters.addEventListener('click', (e) => {
      const b = e.target.closest('.pill-tab');
      if (!b) return;
      state.formFilter = b.dataset.form;
      el.formFilters.querySelectorAll('.pill-tab').forEach((x) => x.classList.toggle('active', x === b));
      renderCatalog();
    });

    el.vendorFilters.addEventListener('click', (e) => {
      const b = e.target.closest('.pill-tab');
      if (!b) return;
      state.vendorFilter = b.dataset.vendor;
      el.vendorFilters.querySelectorAll('.pill-tab').forEach((x) => x.classList.toggle('active', x === b));
      renderCatalog();
    });

    el.modeGroup.addEventListener('click', (e) => {
      const b = e.target.closest('.pill-tab');
      if (!b) return;
      state.mode = b.dataset.mode;
      syncControlTabs();
      renderAll();
    });

    el.refModeGroup.addEventListener('click', (e) => {
      const b = e.target.closest('.pill-tab');
      if (!b) return;
      state.refMode = b.dataset.ref;
      syncControlTabs();
      renderAll();
    });

    el.refreshPricesBtn.addEventListener('click', () => loadGpus(true));

    el.copyLinkBtn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(window.location.href);
        el.copyLinkBtn.textContent = 'Скопировано';
        setTimeout(() => (el.copyLinkBtn.textContent = 'Ссылка'), 1400);
      } catch (_) {}
    });

    el.themeToggleBtn.addEventListener('click', () => {
      document.documentElement.classList.toggle('light');
    });

    el.onlyDiffToggle.addEventListener('change', (e) => {
      state.onlyDiff = e.target.checked;
      const gpus = getSelected();
      if (gpus.length > 0) renderSpecs(gpus);
    });
  }

  readUrlState();
  syncControlTabs();
  bindEvents();
  loadGpus(false);
})();
