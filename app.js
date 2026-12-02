/* ==========================================================================
   КРЕМНИЙ — Клиентская логика сравнения до 10 видеокарт (ПК и Ноутбуки)
   ========================================================================== */

(() => {
  const MAX_COMPARE = 10;

  const PRESETS = {
    pc2026: ['rtx-5070-ti', 'rx-9070-xt', 'rtx-5070', 'rx-9060-xt-16', 'rtx-4060'],
    laptops: [
      'rtx-5080-laptop',
      'rtx-5070-laptop',
      'rtx-5060-laptop',
      'rtx-4060-laptop',
      'rtx-4050-laptop',
      'rtx-3050-laptop-6',
    ],
    pc_vs_lap: [
      'rtx-5070',
      'rtx-5070-laptop',
      'rtx-4060',
      'rtx-4060-laptop',
      'rtx-4060-laptop-45w',
    ],
    legends: [
      'rtx-5060-ti-16',
      'rtx-4060',
      'rtx-3060-12',
      'rtx-2060-super',
      'gtx-1660-super',
      'gtx-1080-ti',
      'gtx-1060-6',
      'rx-580-8',
    ],
    max10: [
      'rtx-5090',
      'rtx-5080',
      'rtx-5070-ti',
      'rx-9070-xt',
      'rtx-5070',
      'rtx-4090-laptop',
      'rtx-5060-ti-16',
      'rtx-4060',
      'rtx-4060-laptop',
      'gtx-1060-6',
    ],
  };

  const state = {
    allGpus: [],
    gpuMap: new Map(),
    selectedIds: ['rtx-5070-ti', 'rx-9070-xt', 'rtx-4060', 'rtx-4060-laptop'],
    mode: '1440p',
    refMode: 'first', // 'first' | 'weakest'
    formFilter: 'ALL', // 'ALL' | 'desktop' | 'laptop'
    vendorFilter: 'ALL',
    searchQuery: '',
    onlyDiff: false,
    cbr: { usd: 83.04, cny: 12.43 },
    catalogOffers: 0,
    fetchedAt: 0,
  };

  const el = {
    dbCountSub: document.getElementById('dbCountSub'),
    liveStatusText: document.getElementById('liveStatusText'),
    refreshPricesBtn: document.getElementById('refreshPricesBtn'),
    copyLinkBtn: document.getElementById('copyLinkBtn'),
    themeToggleBtn: document.getElementById('themeToggleBtn'),
    slotCounterTop: document.getElementById('slotCounterTop'),
    limitHint: document.getElementById('limitHint'),
    verdictHeadline: document.getElementById('verdictHeadline'),
    modeGroup: document.getElementById('modeGroup'),
    refModeGroup: document.getElementById('refModeGroup'),
    barsList: document.getElementById('barsList'),
    searchWrap: document.getElementById('searchWrap'),
    gpuSearchInput: document.getElementById('gpuSearchInput'),
    formFilters: document.getElementById('formFilters'),
    vendorFilters: document.getElementById('vendorFilters'),
    gpuDropdown: document.getElementById('gpuDropdown'),
    chipsRow: document.getElementById('chipsRow'),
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
      const ids = raw
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean)
        .slice(0, MAX_COMPARE);
      if (ids.length > 0) state.selectedIds = ids;
    }
    const m = params.get('mode');
    if (m && ['1080p', '1440p', '4k', 'rt'].includes(m)) state.mode = m;
  }

  function syncUrlState() {
    const params = new URLSearchParams();
    params.set('gpus', state.selectedIds.join(','));
    params.set('mode', state.mode);
    window.history.replaceState({}, '', `${window.location.pathname}?${params.toString()}`);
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
      if (valid.length === 0) {
        valid.push('rtx-5070-ti', 'rx-9070-xt', 'rtx-4060', 'rtx-4060-laptop');
      }
      state.selectedIds = valid;
      state.cbr = data.cbr || state.cbr;
      state.catalogOffers = data.catalog_total_offers || 0;
      state.fetchedAt = data.fetched_at || 0;

      updateFilterCounts();
      renderHeader();
      renderAll();
    } catch (err) {
      el.liveStatusText.textContent = 'Ошибка загрузки';
    } finally {
      el.refreshPricesBtn.disabled = false;
      el.refreshPricesBtn.textContent = '↻ Цены РФ';
    }
  }

  function updateFilterCounts() {
    const total = state.allGpus.length;
    const desk = state.allGpus.filter((g) => g.form_factor === 'desktop').length;
    const lap = state.allGpus.filter((g) => g.form_factor === 'laptop').length;
    el.dbCountSub.textContent = `${total} моделей (ПК: ${desk}, Ноутбуки: ${lap}) • до 10 шт.`;

    const btns = el.formFilters.querySelectorAll('[data-form]');
    btns.forEach((b) => {
      if (b.dataset.form === 'ALL') b.textContent = `Все (${total})`;
      if (b.dataset.form === 'desktop') b.textContent = `ПК (${desk})`;
      if (b.dataset.form === 'laptop') b.textContent = `Ноутбуки (${lap})`;
    });
  }

  function renderHeader() {
    const usdStr = state.cbr?.usd ? ` • ${fmtNum(state.cbr.usd, 1)} ₽/$` : '';
    if (state.catalogOffers > 0) {
      el.liveStatusText.textContent = `Онлайн РФ: ${state.catalogOffers} лотов${usdStr}`;
    } else {
      el.liveStatusText.textContent = `Рынок РФ${usdStr}`;
    }
  }

  const getSelected = () => state.selectedIds.map((id) => state.gpuMap.get(id)).filter(Boolean);

  function setBaseline(id) {
    const idx = state.selectedIds.indexOf(id);
    if (idx <= 0) return;
    state.selectedIds.splice(idx, 1);
    state.selectedIds.unshift(id);
    state.refMode = 'first';
    syncControlTabs();
    renderAll();
  }

  function addGpu(id) {
    if (state.selectedIds.includes(id)) return;
    if (state.selectedIds.length >= MAX_COMPARE) {
      el.limitHint.style.color = 'var(--neg)';
      el.limitHint.textContent = 'Максимум 10 видеокарт! Уберите любую карточку крестиком, чтобы добавить новую.';
      return;
    }
    state.selectedIds.push(id);
    resetHint();
    renderAll();
    renderDropdown();
  }

  function removeGpu(id) {
    if (state.selectedIds.length <= 1) return;
    state.selectedIds = state.selectedIds.filter((x) => x !== id);
    resetHint();
    renderAll();
    renderDropdown();
  }

  function resetHint() {
    el.limitHint.style.color = '';
    el.limitHint.textContent =
      'Нажмите на любую выбранную карточку или строку графика, чтобы сделать её эталоном (100%)';
  }

  function syncControlTabs() {
    el.modeGroup.querySelectorAll('.pill-tab').forEach((b) => {
      b.classList.toggle('active', b.dataset.mode === state.mode);
    });
    el.refModeGroup.querySelectorAll('.pill-tab').forEach((b) => {
      b.classList.toggle('active', b.dataset.ref === state.refMode);
    });
  }

  // ==================== ЧИПСЫ ВЫБРАННЫХ КАРТ ====================
  function renderChips(gpus) {
    el.slotCounterTop.textContent = `${gpus.length} / ${MAX_COMPARE}`;
    el.chipsRow.innerHTML = gpus
      .map((g, idx) => {
        const isBase = idx === 0 && state.refMode === 'first';
        const tag = g.form_factor === 'laptop' ? 'Ноут' : 'ПК';
        return `
          <div class="gpu-chip ${isBase ? 'is-base' : ''}">
            <button class="chip-select" type="button" data-setbase="${g.id}" title="Сделать картой #1 (базой 100%)">
              <span class="vendor-dot v-${g.vendor}"></span>
              <span class="chip-num">${idx === 0 ? '★ #1' : `#${idx + 1}`}</span>
              <span>${esc(shortName(g.name))}</span>
              <span class="form-tag ${g.form_factor === 'laptop' ? 'is-lap' : ''}">${tag}</span>
            </button>
            <button class="chip-remove" type="button" data-remove="${g.id}" ${gpus.length <= 1 ? 'disabled' : ''} title="Убрать">×</button>
          </div>
        `;
      })
      .join('');

    el.chipsRow.querySelectorAll('[data-setbase]').forEach((b) => {
      b.addEventListener('click', () => setBaseline(b.dataset.setbase));
    });
    el.chipsRow.querySelectorAll('[data-remove]').forEach((b) => {
      b.addEventListener('click', () => removeGpu(b.dataset.remove));
    });
  }

  // ==================== ГЛАВНЫЙ БЛОК: ПРОЦЕНТЫ ====================
  function renderHeroPercent(gpus) {
    if (gpus.length === 0) return;

    if (gpus.length === 1) {
      el.verdictHeadline.innerHTML = `Выбрана <span class="pct-pill">${esc(shortName(gpus[0].name))}</span> — добавьте ещё карты для сравнения в %`;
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
      .map((g, idx) => {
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
          state.mode === 'rt'
            ? `RT индекс ${score}`
            : `~${g.fps[fpsKey]} FPS (${fpsKey})`;

        return `
          <div class="bar-row ${isBase ? 'is-base-row' : ''}" data-rowbase="${g.id}" title="Нажмите, чтобы сделать эталоном (100%)">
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

    el.barsList.querySelectorAll('[data-rowbase]').forEach((row) => {
      row.addEventListener('click', () => setBaseline(row.dataset.rowbase));
    });
  }

  // ==================== ВЫПАДАЮЩИЙ СПИСОК ПОИСКА ====================
  function renderDropdown() {
    const q = state.searchQuery.trim().toLowerCase();
    const tokens = q.split(/\s+/).filter(Boolean);

    const filtered = state.allGpus.filter((g) => {
      if (state.formFilter !== 'ALL' && g.form_factor !== state.formFilter) return false;
      if (state.vendorFilter !== 'ALL' && g.vendor !== state.vendorFilter) return false;
      if (tokens.length === 0) return true;
      const hay = `${g.name} ${g.series} ${g.arch} ${g.form_factor === 'laptop' ? 'ноутбук laptop mobile' : 'пк desktop'}`.toLowerCase();
      return tokens.every((t) => hay.includes(t));
    });

    if (filtered.length === 0) {
      el.gpuDropdown.innerHTML = `<div style="padding:14px; color:var(--text-sec); font-size:13px">Ничего не найдено по запросу «${esc(state.searchQuery)}»</div>`;
      return;
    }

    el.gpuDropdown.innerHTML = filtered
      .slice(0, 80)
      .map((g) => {
        const added = state.selectedIds.includes(g.id);
        const full = state.selectedIds.length >= MAX_COMPARE && !added;
        const isLap = g.form_factor === 'laptop';
        return `
          <button type="button" class="dd-item" data-add="${g.id}" ${added || full ? 'disabled' : ''}>
            <div class="dd-left">
              <span class="vendor-dot v-${g.vendor}"></span>
              <span class="form-tag ${isLap ? 'is-lap' : ''}">${isLap ? 'Ноутбук' : 'ПК'}</span>
              <div style="min-width:0">
                <div style="font-weight:600; font-size:13px">${esc(g.name)}</div>
                <div style="font-size:12px; color:var(--text-muted)">${g.year} г. • ${g.vram_gb} ГБ ${g.vram_type} • ${g.tdp_w} Вт</div>
              </div>
            </div>
            <div class="mono" style="font-size:12px; color:var(--text-sec); white-space:nowrap">
              ${isLap ? 'ноут ' : ''}${fmtRub(g.pricing.price)} ${added ? '✓' : '+'}
            </div>
          </button>
        `;
      })
      .join('');

    el.gpuDropdown.querySelectorAll('[data-add]').forEach((b) => {
      b.addEventListener('click', () => addGpu(b.dataset.add));
    });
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
    if (gpus.length === 0) return;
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
        best: null,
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
    renderChips(gpus);
    renderHeroPercent(gpus);
    renderPrices(gpus);
    renderSpecs(gpus);
  }

  function bindEvents() {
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

    el.gpuSearchInput.addEventListener('focus', () => {
      renderDropdown();
      el.gpuDropdown.classList.add('open');
    });

    el.gpuSearchInput.addEventListener('input', (e) => {
      state.searchQuery = e.target.value;
      renderDropdown();
      el.gpuDropdown.classList.add('open');
    });

    el.formFilters.addEventListener('click', (e) => {
      const b = e.target.closest('.pill-tab');
      if (!b) return;
      state.formFilter = b.dataset.form;
      el.formFilters.querySelectorAll('.pill-tab').forEach((x) => x.classList.toggle('active', x === b));
      renderDropdown();
      el.gpuDropdown.classList.add('open');
    });

    el.vendorFilters.addEventListener('click', (e) => {
      const b = e.target.closest('.pill-tab');
      if (!b) return;
      state.vendorFilter = b.dataset.vendor;
      el.vendorFilters.querySelectorAll('.pill-tab').forEach((x) => x.classList.toggle('active', x === b));
      renderDropdown();
      el.gpuDropdown.classList.add('open');
    });

    document.addEventListener('click', (e) => {
      if (!el.searchWrap.contains(e.target)) el.gpuDropdown.classList.remove('open');
    });

    document.querySelectorAll('[data-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const list = PRESETS[btn.dataset.preset];
        if (!list) return;
        state.selectedIds = list.filter((id) => state.gpuMap.has(id)).slice(0, MAX_COMPARE);
        resetHint();
        renderAll();
      });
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
      renderSpecs(getSelected());
    });
  }

  readUrlState();
  syncControlTabs();
  bindEvents();
  loadGpus(false);
})();
