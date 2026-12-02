/* ==========================================================================
   КРЕМНИЙ // СТЕНД СРАВНЕНИЯ ВИДЕОКАРТ (ДО 10 ШТ.)
   Клиентская логика: расчёт % мощности, живые цены РФ и матрица ТТХ
   ========================================================================== */

(() => {
  const MAX_COMPARE = 10;

  const PRESETS = {
    narod: ['rtx-5060-ti-16', 'rx-9060-xt-16', 'rtx-5060', 'rx-9060-xt-8', 'rtx-4060', 'arc-b580'],
    mid2k: ['rtx-5070-ti', 'rx-9070-xt', 'rx-9070', 'rtx-5070', 'rtx-4070-super'],
    upgrade: ['rtx-5060-ti-16', 'rtx-4060', 'rtx-3060-12', 'rtx-2060-super', 'gtx-1660-super', 'gtx-1060-6'],
    max10: [
      'rtx-5090',
      'rtx-5080',
      'rtx-5070-ti',
      'rx-9070-xt',
      'rtx-5070',
      'rx-9070-gre',
      'rtx-5060-ti-16',
      'rx-9060-xt-16',
      'rtx-4060',
      'rtx-3060-12',
    ],
  };

  const MODE_LABELS = {
    '1080p': '1080p Full HD (чистый растр)',
    '1440p': '1440p QHD (чистый растр)',
    '4k': '4K Ultra HD (чистый растр)',
    rt: 'Ray Tracing (трассировка лучей)',
    work: 'Рабочие задачи / Рендер / ИИ',
  };

  const state = {
    allGpus: [],
    gpuMap: new Map(),
    selectedIds: ['rtx-5070-ti', 'rx-9070-xt', 'rtx-5070', 'rtx-4060'],
    mode: '1440p',
    refMode: 'first', // 'first' | 'weakest'
    vendorFilter: 'ALL',
    searchQuery: '',
    highlightBest: true,
    onlyDiff: false,
    cbr: { usd: 83.04, cny: 12.43, date: '' },
    catalogOffers: 0,
    liveMatched: 0,
    fetchedAt: 0,
  };

  // DOM-элементы
  const el = {
    liveStatusText: document.getElementById('liveStatusText'),
    cbrPill: document.getElementById('cbrPill'),
    refreshPricesBtn: document.getElementById('refreshPricesBtn'),
    copyLinkBtn: document.getElementById('copyLinkBtn'),
    themeToggleBtn: document.getElementById('themeToggleBtn'),
    slotCounterTop: document.getElementById('slotCounterTop'),
    limitHint: document.getElementById('limitHint'),
    verdictKicker: document.getElementById('verdictKicker'),
    verdictHeadline: document.getElementById('verdictHeadline'),
    verdictPills: document.getElementById('verdictPills'),
    modeGroup: document.getElementById('modeGroup'),
    refModeGroup: document.getElementById('refModeGroup'),
    barsList: document.getElementById('barsList'),
    searchWrap: document.getElementById('searchWrap'),
    gpuSearchInput: document.getElementById('gpuSearchInput'),
    vendorFilters: document.getElementById('vendorFilters'),
    gpuDropdown: document.getElementById('gpuDropdown'),
    slotsGrid: document.getElementById('slotsGrid'),
    clearAllBtn: document.getElementById('clearAllBtn'),
    bestValueSummary: document.getElementById('bestValueSummary'),
    pricesGrid: document.getElementById('pricesGrid'),
    specTable: document.getElementById('specTable'),
    highlightBestToggle: document.getElementById('highlightBestToggle'),
    onlyDiffToggle: document.getElementById('onlyDiffToggle'),
  };

  const fmtRub = (n) =>
    new Intl.NumberFormat('ru-RU').format(Math.round(n)) + ' ₽';

  const fmtNum = (n, digits = 0) =>
    new Intl.NumberFormat('ru-RU', {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }).format(n);

  const escapeHtml = (str) =>
    String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  function readUrlState() {
    const params = new URLSearchParams(window.location.search);
    const rawGpus = params.get('gpus');
    if (rawGpus) {
      const ids = rawGpus
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, MAX_COMPARE);
      if (ids.length > 0) {
        state.selectedIds = ids;
      }
    }
    const mode = params.get('mode');
    if (mode && MODE_LABELS[mode]) {
      state.mode = mode;
    }
  }

  function syncUrlState() {
    const params = new URLSearchParams();
    params.set('gpus', state.selectedIds.join(','));
    params.set('mode', state.mode);
    const newUrl = `${window.location.pathname}?${params.toString()}`;
    window.history.replaceState({}, '', newUrl);
  }

  async function fetchStaticWithLiveCbr(forceRefresh) {
    const bust = forceRefresh ? `?t=${Date.now()}` : '';
    const resp = await fetch(`./gpus-live.json${bust}`, {
      cache: forceRefresh ? 'no-store' : 'default',
    });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const data = await resp.json();

    // Прямой запрос живого курса ЦБ РФ из браузера (поддерживает CORS *)
    try {
      const cbrResp = await fetch('https://www.cbr-xml-daily.ru/daily_json.js', {
        cache: 'no-store',
      });
      if (cbrResp.ok) {
        const cbrJson = await cbrResp.json();
        const usd = Number(cbrJson?.Valute?.USD?.Value);
        const cny = Number(cbrJson?.Valute?.CNY?.Value);
        if (usd > 0) {
          data.cbr = {
            usd: Math.round(usd * 100) / 100,
            cny: cny > 0 ? Math.round(cny * 100) / 100 : data.cbr?.cny || 12.4,
            date: String(cbrJson?.Date || '').slice(0, 10),
          };
          for (const g of data.gpus || []) {
            if (g.pricing && g.msrp_usd) {
              const msrpRub = Math.round(g.msrp_usd * usd);
              g.pricing.msrp_rub = msrpRub;
              g.pricing.markup_pct = msrpRub
                ? Math.round(((g.pricing.price - msrpRub) / msrpRub) * 1000) / 10
                : 0;
            }
          }
        }
      }
    } catch (_) {
      // Если ЦБ недоступен из сети пользователя — используем сохранённый курс из снимка
    }
    return data;
  }

  async function loadGpus(forceRefresh = false) {
    if (forceRefresh) {
      el.refreshPricesBtn.disabled = true;
      el.refreshPricesBtn.textContent = '⟳ Обновляем цены РФ...';
    }
    try {
      let data = null;
      const isLocal =
        window.location.hostname === '127.0.0.1' ||
        window.location.hostname === 'localhost';

      if (isLocal) {
        try {
          const resp = await fetch(`./api/gpus${forceRefresh ? '?refresh=1' : ''}`);
          if (resp.ok) {
            data = await resp.json();
          }
        } catch (_) {}
      }

      if (!data) {
        data = await fetchStaticWithLiveCbr(forceRefresh);
      }

      if (!data || !data.ok) throw new Error(data?.error || 'Ошибка данных');

      state.allGpus = data.gpus;
      state.gpuMap.clear();
      for (const g of data.gpus) {
        state.gpuMap.set(g.id, g);
      }

      // Оставляем только валидные ID (не более 10 без дублей)
      const uniqueValid = [];
      for (const id of state.selectedIds) {
        if (state.gpuMap.has(id) && !uniqueValid.includes(id) && uniqueValid.length < MAX_COMPARE) {
          uniqueValid.push(id);
        }
      }
      if (uniqueValid.length === 0) {
        uniqueValid.push('rtx-5070-ti', 'rx-9070-xt', 'rtx-5070', 'rtx-4060');
      }
      state.selectedIds = uniqueValid;

      state.cbr = data.cbr || state.cbr;
      state.catalogOffers = data.catalog_total_offers || 0;
      state.liveMatched = data.live_matched_models || 0;
      state.fetchedAt = data.fetched_at || 0;

      renderTelemetryHeader();
      renderAll();
    } catch (err) {
      el.liveStatusText.textContent = 'Ошибка загрузки данных: ' + err.message;
    } finally {
      el.refreshPricesBtn.disabled = false;
      el.refreshPricesBtn.textContent = '↻ Обновить цены РФ';
    }
  }

  function renderTelemetryHeader() {
    const timeStr = state.fetchedAt
      ? new Date(state.fetchedAt * 1000).toLocaleTimeString('ru-RU', {
          hour: '2-digit',
          minute: '2-digit',
        })
      : '';
    if (state.catalogOffers > 0) {
      el.liveStatusText.textContent = `Онлайн РФ: ${state.catalogOffers} предл. в наличии (${timeStr})`;
    } else {
      el.liveStatusText.textContent = 'Режим ориентиров рынка РФ';
    }
    el.cbrPill.textContent = `ЦБ РФ: ${fmtNum(state.cbr.usd, 2)} ₽/$ • ${fmtNum(state.cbr.cny, 2)} ₽/¥`;
  }

  function getSelectedGpus() {
    return state.selectedIds.map((id) => state.gpuMap.get(id)).filter(Boolean);
  }

  function setBaselineCard(id) {
    const idx = state.selectedIds.indexOf(id);
    if (idx <= 0) return;
    state.selectedIds.splice(idx, 1);
    state.selectedIds.unshift(id);
    state.refMode = 'first';
    updateSegmentedControls();
    renderAll();
  }

  function addGpu(id) {
    if (state.selectedIds.includes(id)) return;
    if (state.selectedIds.length >= MAX_COMPARE) {
      el.limitHint.style.color = 'var(--flame)';
      el.limitHint.textContent = `Лимит 10/10 видеокарт! Удалите любую карту ниже, чтобы добавить новую.`;
      return;
    }
    state.selectedIds.push(id);
    el.limitHint.style.color = 'var(--text-dim)';
    el.limitHint.textContent = 'Нажмите на «Сделать №1», чтобы сменить эталон';
    renderAll();
    renderDropdown();
  }

  function removeGpu(id) {
    if (state.selectedIds.length <= 1) return;
    state.selectedIds = state.selectedIds.filter((x) => x !== id);
    el.limitHint.style.color = 'var(--text-dim)';
    el.limitHint.textContent = 'Нажмите на «Сделать №1», чтобы сменить эталон';
    renderAll();
    renderDropdown();
  }

  function moveGpu(id, dir) {
    const idx = state.selectedIds.indexOf(id);
    const next = idx + dir;
    if (idx < 0 || next < 0 || next >= state.selectedIds.length) return;
    const copy = [...state.selectedIds];
    [copy[idx], copy[next]] = [copy[next], copy[idx]];
    state.selectedIds = copy;
    renderAll();
  }

  function updateSegmentedControls() {
    el.modeGroup.querySelectorAll('.seg-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.mode === state.mode);
    });
    el.refModeGroup.querySelectorAll('.seg-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.ref === state.refMode);
    });
  }

  // ==================== РЕНДЕР БЛОКА №1: ПРОЦЕНТЫ МОЩНОСТИ ====================
  function renderPercentBlock(gpus) {
    el.slotCounterTop.textContent = `Выбрано: ${gpus.length} / ${MAX_COMPARE}`;
    el.verdictKicker.textContent = `РЕЖИМ: ${MODE_LABELS[state.mode].toUpperCase()} • ПЕРВЫМ ДЕЛОМ СЧИТАЕМ % МОЩНОСТИ`;

    if (gpus.length === 0) return;

    if (gpus.length === 1) {
      const only = gpus[0];
      el.verdictHeadline.innerHTML = `Выбрана <span class="pct-highlight">${escapeHtml(only.name)}</span> — добавьте ещё до 9 видеокарт для расчёта % преимущества`;
      el.verdictPills.innerHTML = '';
    } else {
      const first = gpus[0];
      const second = gpus[1];
      const s1 = first.perf[state.mode];
      const s2 = second.perf[state.mode];

      // Главный заголовок: всегда пишет чётко НАСКОЛЬКО МОЩНЕЕ В ПРОЦЕНТАХ
      if (state.refMode === 'weakest') {
        const sorted = [...gpus].sort((a, b) => b.perf[state.mode] - a.perf[state.mode]);
        const strongest = sorted[0];
        const weakest = sorted[sorted.length - 1];
        const gain = ((strongest.perf[state.mode] - weakest.perf[state.mode]) / weakest.perf[state.mode]) * 100;
        const mult = strongest.perf[state.mode] / weakest.perf[state.mode];
        el.verdictHeadline.innerHTML =
          `${escapeHtml(strongest.name)} мощнее ${escapeHtml(weakest.name)} на ` +
          `<span class="pct-highlight">+${fmtNum(gain, 1)}%</span> ` +
          `<span style="font-size:0.62em; color:var(--text-dim); font-family:var(--font-mono); white-space:nowrap">(в ${fmtNum(mult, 2)}× раза быстрее)</span>`;
      } else {
        if (s1 >= s2) {
          const gain = ((s1 - s2) / s2) * 100;
          const mult = s1 / s2;
          el.verdictHeadline.innerHTML =
            `${escapeHtml(first.name)} мощнее ${escapeHtml(second.name)} на ` +
            `<span class="pct-highlight">+${fmtNum(gain, 1)}%</span> ` +
            `<span style="font-size:0.62em; color:var(--text-dim); font-family:var(--font-mono); white-space:nowrap">(в ${fmtNum(mult, 2)}× раза)</span>`;
        } else {
          const secondOverFirst = ((s2 - s1) / s1) * 100;
          const firstBehind = ((s1 - s2) / s2) * 100;
          el.verdictHeadline.innerHTML =
            `${escapeHtml(second.name)} мощнее ${escapeHtml(first.name)} на ` +
            `<span class="pct-highlight">+${fmtNum(secondOverFirst, 1)}%</span> ` +
            `<span style="font-size:0.6em; color:var(--text-dim); font-family:var(--font-mono)">(${escapeHtml(first.name)} слабее на ${fmtNum(firstBehind, 1)}%)</span>`;
        }
      }

      // Плашки попарного сравнения Карты №1 со всеми остальными (2..10)
      const pillsHtml = gpus.slice(1).map((g, i) => {
        const sc = g.perf[state.mode];
        if (s1 >= sc) {
          const p = ((s1 - sc) / sc) * 100;
          return `<div class="pair-pill">
            <span>№1 vs #${i + 2} ${escapeHtml(g.name)}:</span>
            <span class="pair-delta-pos">№1 мощнее на +${fmtNum(p, 1)}%</span>
          </div>`;
        } else {
          const p = ((sc - s1) / s1) * 100;
          return `<div class="pair-pill">
            <span>#${i + 2} ${escapeHtml(g.name)} vs №1:</span>
            <span class="pair-delta-neg">мощнее №1 на +${fmtNum(p, 1)}%</span>
          </div>`;
        }
      });
      el.verdictPills.innerHTML = pillsHtml.join('');
    }

    // Определяем базовую карту для шкал (Карта №1 или самая слабая)
    let baseGpu = gpus[0];
    if (state.refMode === 'weakest') {
      baseGpu = gpus.reduce((minG, cur) =>
        cur.perf[state.mode] < minG.perf[state.mode] ? cur : minG
      , gpus[0]);
    }
    const baseScore = baseGpu.perf[state.mode];
    const maxScore = Math.max(...gpus.map((g) => g.perf[state.mode]), baseScore);
    const baseMarkerLeftPct = Math.min(100, (baseScore / maxScore) * 100);

    const fpsKey = state.mode === '1080p' || state.mode === '4k' ? state.mode : '1440p';

    el.barsList.innerHTML = gpus
      .map((g, idx) => {
        const score = g.perf[state.mode];
        const isBase = g.id === baseGpu.id;
        const relPct = ((score - baseScore) / baseScore) * 100;
        const widthPct = Math.max(4, (score / maxScore) * 100);

        let cls = 'base';
        let pctLabel = 'БАЗА 100%';
        let subLabel = idx === 0 ? 'Эталон сравнения (№1)' : 'Точка отсчёта (мин.)';

        if (!isBase) {
          if (relPct >= 0) {
            cls = 'pos';
            pctLabel = `+${fmtNum(relPct, 1)}%`;
            subLabel = `мощнее ${baseGpu.name.replace(/^GeForce |^Radeon |^Intel /, '')}`;
          } else {
            cls = 'neg';
            const baseStrongerBy = ((baseScore - score) / score) * 100;
            pctLabel = `${fmtNum(relPct, 1)}%`;
            subLabel = `база мощнее на +${fmtNum(baseStrongerBy, 1)}%`;
          }
        }

        const approxFps = g.fps[fpsKey];
        const fpsNote =
          state.mode === 'rt'
            ? `RT индекс: ${score}`
            : state.mode === 'work'
            ? `Compute индекс: ${score}`
            : `~${approxFps} FPS (${fpsKey})`;

        return `
          <div class="bar-row ${isBase ? 'is-base-row' : ''}">
            <div class="bar-gpu-info">
              <button
                class="rank-tag"
                type="button"
                data-setbase="${g.id}"
                title="Нажмите, чтобы сделать эту карту №1 (Эталоном 100%)"
              >
                #${idx + 1}${idx === 0 ? ' ★' : ''}
              </button>
              <span class="vendor-bar v-${g.vendor}"></span>
              <div style="min-width:0">
                <div class="bar-gpu-title">${escapeHtml(g.name)}</div>
                <div class="bar-gpu-meta">${g.vram_gb} ГБ ${g.vram_type} • ${fmtRub(g.pricing.price)}</div>
              </div>
            </div>

            <div class="bar-track-wrap">
              <div class="bar-fill ${cls}" style="width:${widthPct.toFixed(2)}%"></div>
              <div class="base-marker" style="left:${baseMarkerLeftPct.toFixed(2)}%" title="Уровень 100% (${escapeHtml(baseGpu.name)})"></div>
              <span class="bar-fps-overlay">${fpsNote}</span>
            </div>

            <div class="bar-pct-box">
              <div class="bar-pct-big ${cls}">${pctLabel}</div>
              <div class="bar-pct-sub">${escapeHtml(subLabel)}</div>
            </div>
          </div>
        `;
      })
      .join('');

    el.barsList.querySelectorAll('[data-setbase]').forEach((btn) => {
      btn.addEventListener('click', () => setBaselineCard(btn.dataset.setbase));
    });
  }

  // ==================== РЕНДЕР СЛОТОВ (1..10) ====================
  function renderSlots(gpus) {
    el.slotsGrid.innerHTML = gpus
      .map((g, idx) => {
        const isFirst = idx === 0;
        return `
          <div class="slot-card ${isFirst ? 'is-baseline' : ''}">
            <div class="slot-top">
              <span
                class="slot-num"
                data-makefirst="${g.id}"
                title="Сделать Картой №1 (базой сравнения)"
              >
                ${isFirst ? '№1 • ЭТАЛОН (100%)' : `СЛОТ #${idx + 1} [Сделать №1]`}
              </span>
              <div class="slot-actions">
                <button class="icon-btn" data-moveleft="${g.id}" ${idx === 0 ? 'disabled' : ''} title="Левее">←</button>
                <button class="icon-btn" data-moveright="${g.id}" ${idx === gpus.length - 1 ? 'disabled' : ''} title="Правее">→</button>
                <button class="icon-btn" data-remove="${g.id}" ${gpus.length <= 1 ? 'disabled' : ''} title="Удалить из сравнения">✕</button>
              </div>
            </div>
            <div class="slot-name">
              <span class="vendor-bar v-${g.vendor}"></span>
              <span>${escapeHtml(g.name)}</span>
            </div>
            <div class="slot-sub">
              <span>${g.arch.split(' ')[0]} • ${g.tdp_w} Вт</span>
              <span>${fmtRub(g.pricing.price)}</span>
            </div>
          </div>
        `;
      })
      .join('');

    el.slotsGrid.querySelectorAll('[data-makefirst]').forEach((n) => {
      n.addEventListener('click', () => setBaselineCard(n.dataset.makefirst));
    });
    el.slotsGrid.querySelectorAll('[data-remove]').forEach((b) => {
      b.addEventListener('click', () => removeGpu(b.dataset.remove));
    });
    el.slotsGrid.querySelectorAll('[data-moveleft]').forEach((b) => {
      b.addEventListener('click', () => moveGpu(b.dataset.moveleft, -1));
    });
    el.slotsGrid.querySelectorAll('[data-moveright]').forEach((b) => {
      b.addEventListener('click', () => moveGpu(b.dataset.moveright, 1));
    });
  }

  // ==================== ВЫПАДАЮЩИЙ ПОИСК КАРТ ====================
  function renderDropdown() {
    const q = state.searchQuery.trim().toLowerCase();
    const filtered = state.allGpus.filter((g) => {
      if (state.vendorFilter !== 'ALL' && g.vendor !== state.vendorFilter) return false;
      if (!q) return true;
      return (
        g.name.toLowerCase().includes(q) ||
        g.series.toLowerCase().includes(q) ||
        g.arch.toLowerCase().includes(q)
      );
    });

    if (filtered.length === 0) {
      el.gpuDropdown.innerHTML = `<div style="padding:12px; font-family:var(--font-mono); font-size:12px; color:var(--text-dim)">Ничего не найдено по запросу «${escapeHtml(state.searchQuery)}»</div>`;
      return;
    }

    el.gpuDropdown.innerHTML = filtered
      .map((g) => {
        const already = state.selectedIds.includes(g.id);
        const full = state.selectedIds.length >= MAX_COMPARE && !already;
        const badge = g.pricing.live ? 'Розница РФ' : 'Авито/РФ';
        return `
          <button
            type="button"
            class="dd-item"
            data-addid="${g.id}"
            ${already || full ? 'disabled' : ''}
          >
            <div class="dd-left">
              <span class="vendor-bar v-${g.vendor}"></span>
              <div>
                <div style="font-weight:600; font-size:13px">${escapeHtml(g.name)}</div>
                <div style="font-size:12px; color:var(--text-muted)">${escapeHtml(g.series)} • ${g.vram_gb} ГБ ${g.vram_type} • ${g.tdp_w} Вт</div>
              </div>
            </div>
            <div class="dd-meta">
              <span>${badge}: <b>${fmtRub(g.pricing.price)}</b></span>
              <span>${already ? '[ДОБАВЛЕНА]' : full ? '[ЛИМИТ 10]' : '[+ ДОБАВИТЬ]'}</span>
            </div>
          </button>
        `;
      })
      .join('');

    el.gpuDropdown.querySelectorAll('[data-addid]').forEach((btn) => {
      btn.addEventListener('click', () => {
        addGpu(btn.dataset.addid);
      });
    });
  }

  // ==================== РЕНДЕР БЛОКА №2: ЦЕНЫ РФ ====================
  function renderPricesBlock(gpus) {
    const fpsKey = state.mode === '1080p' || state.mode === '4k' ? state.mode : '1440p';

    // Считаем цену за 1 единицу производительности (и ₽ за 1 FPS)
    const metrics = gpus.map((g) => {
      const rubPerFps = g.pricing.price / Math.max(1, g.fps[fpsKey]);
      const rubPerPerf = g.pricing.price / Math.max(1, g.perf[state.mode]);
      return { gpu: g, rubPerFps, rubPerPerf };
    });

    const bestVal = metrics.reduce((best, cur) =>
      cur.rubPerPerf < best.rubPerPerf ? cur : best
    , metrics[0]);

    if (bestVal) {
      el.bestValueSummary.textContent = `Лучшая отдача на рубль сейчас: ${bestVal.gpu.name} (${fmtRub(bestVal.rubPerFps)} за 1 FPS в ${fpsKey})`;
    }

    el.pricesGrid.innerHTML = metrics
      .map(({ gpu: g, rubPerFps }) => {
        const p = g.pricing;
        const isBest = bestVal && bestVal.gpu.id === g.id && gpus.length > 1;
        const markupSign = p.markup_pct > 0 ? '+' : '';

        const offersBlock =
          p.live && p.offers.length > 0
            ? `<div class="pc-offers">
                <div class="mono" style="font-size:12px; color:var(--text-muted)">Реальные лоты в наличии (${p.offers_count} шт.):</div>
                ${p.offers
                  .slice(0, 3)
                  .map(
                    (o) => `
                  <a class="offer-link" href="${escapeHtml(o.url)}" target="_blank" rel="noopener noreferrer" title="${escapeHtml(o.title)}">
                    <span class="offer-title">${escapeHtml(o.title)}</span>
                    <span class="offer-price">${fmtRub(o.price)} ↗</span>
                  </a>`
                  )
                  .join('')}
              </div>`
            : `<div class="pc-offers">
                <div style="font-size:12px; color:var(--text-dim)">
                  Новых партий в онлайн-каталоге нет (снята с производства / раскуплена). Указан актуальный ориентир рынка РФ.
                </div>
              </div>`;

        return `
          <article class="price-card ${isBest ? 'best-value' : ''}">
            <div class="pc-head">
              <div>
                <div style="display:flex; align-items:center; gap:7px; font-weight:700; font-size:14px">
                  <span class="vendor-bar v-${g.vendor}"></span>
                  <span>${escapeHtml(g.name)}</span>
                </div>
                <div class="mono" style="font-size:12px; color:var(--text-muted); margin-top:2px">
                  ${escapeHtml(p.source)}
                </div>
              </div>
              <span class="${p.live ? 'live-badge' : 'used-badge'}">
                ${p.live ? '● LIVE РОЗНИЦА' : '◐ РЫНОК / АВИТО'}
              </span>
            </div>

            <div>
              <div class="rub-big">${p.live ? 'от ' : '~ '}${fmtRub(p.price)}</div>
              ${
                p.live && p.offers_count > 1
                  ? `<div class="mono" style="font-size:12px; color:var(--text-dim)">медиана: ${fmtRub(p.median_price)} • до ${fmtRub(p.max_price)}</div>`
                  : `<div class="mono" style="font-size:12px; color:var(--text-dim)">${isBest ? '★ Лидер выгодности ₽/мощность в выборке' : 'Ориентир цены в РФ'}</div>`
              }
            </div>

            <div class="pc-stats">
              <div>
                <div class="pc-stat-k">Цена 1 FPS (${fpsKey})</div>
                <div style="font-weight:700; color:${isBest ? 'var(--good)' : 'var(--text)'}">${fmtRub(rubPerFps)}</div>
              </div>
              <div>
                <div class="pc-stat-k">MSRP × ЦБ (${g.msrp_usd}$)</div>
                <div>${fmtRub(p.msrp_rub)} (${markupSign}${fmtNum(p.markup_pct, 0)}%)</div>
              </div>
            </div>

            ${offersBlock}

            <div class="market-links">
              <a class="ext-link" href="${escapeHtml(p.avito_search)}" target="_blank" rel="noopener noreferrer">Авито РФ ↗</a>
              <a class="ext-link" href="${escapeHtml(p.dns_search)}" target="_blank" rel="noopener noreferrer">Поиск цен РФ ↗</a>
            </div>
          </article>
        `;
      })
      .join('');
  }

  // ==================== РЕНДЕР БЛОКА №3: СВОДНАЯ МАТРИЦА ТТХ ====================
  function renderSpecsMatrix(gpus) {
    if (gpus.length === 0) return;

    const baseScore = gpus[0].perf[state.mode];

    const sections = [
      {
        group: 'Производительность и % разницы',
        rows: [
          {
            label: `% к Карте №1 (${MODE_LABELS[state.mode].split(' ')[0]})`,
            val: (g) => ((g.perf[state.mode] - baseScore) / baseScore) * 100,
            fmt: (v, g, idx) =>
              idx === 0
                ? '100% (БАЗА №1)'
                : `${v >= 0 ? '+' : ''}${fmtNum(v, 1)}%`,
            best: 'max',
          },
          {
            label: 'Средний FPS • 1080p Ultra',
            val: (g) => g.fps['1080p'],
            fmt: (v) => `~${v} FPS`,
            best: 'max',
          },
          {
            label: 'Средний FPS • 1440p Ultra',
            val: (g) => g.fps['1440p'],
            fmt: (v) => `~${v} FPS`,
            best: 'max',
          },
          {
            label: 'Средний FPS • 4K Ultra',
            val: (g) => g.fps['4k'],
            fmt: (v) => `~${v} FPS`,
            best: 'max',
          },
          {
            label: 'Индекс Ray Tracing (Лучи)',
            val: (g) => g.perf.rt,
            fmt: (v) => `${v} ед.`,
            best: 'max',
          },
        ],
      },
      {
        group: 'Российский рынок и экономика',
        rows: [
          {
            label: 'Актуальная цена в РФ',
            val: (g) => g.pricing.price,
            fmt: (v, g) => `${g.pricing.live ? 'от ' : '~ '}${fmtRub(v)}`,
            best: 'min',
          },
          {
            label: 'Рублей за 1 FPS (1440p)',
            val: (g) => Math.round(g.pricing.price / Math.max(1, g.fps['1440p'])),
            fmt: (v) => `${fmtRub(v)} / FPS`,
            best: 'min',
          },
          {
            label: 'Рекомендованная MSRP ($)',
            val: (g) => g.msrp_usd,
            fmt: (v) => `$${v}`,
            best: 'min',
          },
        ],
      },
      {
        group: 'Видеопамять (VRAM)',
        rows: [
          {
            label: 'Объём видеопамяти',
            val: (g) => g.vram_gb,
            fmt: (v) => `${v} ГБ`,
            best: 'max',
          },
          {
            label: 'Тип памяти',
            val: (g) => g.vram_type,
            fmt: (v) => v,
            best: null,
          },
          {
            label: 'Разрядность шины',
            val: (g) => g.bus_bit,
            fmt: (v) => `${v} бит`,
            best: 'max',
          },
          {
            label: 'Пропускная способность',
            val: (g) => g.bandwidth_gbs,
            fmt: (v) => `${fmtNum(v)} ГБ/с`,
            best: 'max',
          },
        ],
      },
      {
        group: 'Графический чип и технологии',
        rows: [
          {
            label: 'Архитектура и чип',
            val: (g) => g.arch,
            fmt: (v) => v,
            best: null,
          },
          {
            label: 'Техпроцесс / Год выхода',
            val: (g) => g.process_nm,
            fmt: (v, g) => `${v} нм (${g.year} г.)`,
            best: 'min',
          },
          {
            label: 'Шейдерные ядра (ALU)',
            val: (g) => g.cores,
            fmt: (v) => fmtNum(v),
            best: 'max',
          },
          {
            label: 'Частота Boost',
            val: (g) => g.boost_mhz,
            fmt: (v) => `${fmtNum(v)} МГц`,
            best: 'max',
          },
          {
            label: 'Выч. мощность FP32',
            val: (g) => g.tflops_fp32,
            fmt: (v) => `${fmtNum(v, 1)} TFLOPS`,
            best: 'max',
          },
          {
            label: 'Апскейлинг и генерация кадров',
            val: (g) => g.upscaler,
            fmt: (v) => v,
            best: null,
          },
        ],
      },
      {
        group: 'Энергопотребление и подключение',
        rows: [
          {
            label: 'Энергопотребление (TDP)',
            val: (g) => g.tdp_w,
            fmt: (v) => `${v} Вт`,
            best: 'min',
          },
          {
            label: 'Рекомендуемый блок питания',
            val: (g) => g.psu_w,
            fmt: (v) => `от ${v} Вт`,
            best: 'min',
          },
          {
            label: 'Разъём доп. питания',
            val: (g) => g.power_conn,
            fmt: (v) => v,
            best: null,
          },
          {
            label: 'Интерфейс PCI-Express',
            val: (g) => g.pcie,
            fmt: (v) => v,
            best: null,
          },
        ],
      },
    ];

    const thead = `
      <thead>
        <tr>
          <th>ПАРАМЕТР (${gpus.length} ИЗ 10)</th>
          ${gpus
            .map(
              (g, idx) => `
            <th>
              <div style="display:flex; align-items:center; gap:6px;">
                <span class="vendor-bar v-${g.vendor}"></span>
                <span class="mono" style="font-size:12px; color:var(--text-dim)">#${idx + 1}</span>
              </div>
              <div style="margin-top:4px; font-size:13px">${escapeHtml(g.name)}</div>
            </th>`
            )
            .join('')}
        </tr>
      </thead>
    `;

    const tbodyParts = [];
    for (const sec of sections) {
      const renderedRows = [];
      for (const row of sec.rows) {
        const rawVals = gpus.map((g) => row.val(g));
        const allSame = rawVals.every((v) => v === rawVals[0]);
        if (state.onlyDiff && allSame && gpus.length > 1) continue;

        let targetBest = null;
        if (state.highlightBest && row.best && gpus.length > 1 && !allSame) {
          const numVals = rawVals.filter((v) => typeof v === 'number');
          if (numVals.length > 0) {
            targetBest =
              row.best === 'max' ? Math.max(...numVals) : Math.min(...numVals);
          }
        }

        const cells = gpus
          .map((g, idx) => {
            const v = rawVals[idx];
            const isBest = targetBest !== null && v === targetBest;
            const text = row.fmt(v, g, idx);
            return `<td class="mono ${isBest ? 'cell-best' : ''}">${escapeHtml(text)}</td>`;
          })
          .join('');

        renderedRows.push(`<tr><td>${escapeHtml(row.label)}</td>${cells}</tr>`);
      }

      if (renderedRows.length > 0) {
        tbodyParts.push(
          `<tr class="spec-group-row"><td colspan="${gpus.length + 1}">${escapeHtml(sec.group)}</td></tr>`
        );
        tbodyParts.push(...renderedRows);
      }
    }

    el.specTable.innerHTML = thead + `<tbody>${tbodyParts.join('')}</tbody>`;
  }

  function renderAll() {
    syncUrlState();
    const gpus = getSelectedGpus();
    renderPercentBlock(gpus);
    renderSlots(gpus);
    renderPricesBlock(gpus);
    renderSpecsMatrix(gpus);
  }

  // ==================== ОБРАБОТЧИКИ СОБЫТИЙ ====================
  function bindEvents() {
    el.modeGroup.addEventListener('click', (e) => {
      const btn = e.target.closest('.seg-btn');
      if (!btn) return;
      state.mode = btn.dataset.mode;
      updateSegmentedControls();
      renderAll();
    });

    el.refModeGroup.addEventListener('click', (e) => {
      const btn = e.target.closest('.seg-btn');
      if (!btn) return;
      state.refMode = btn.dataset.ref;
      updateSegmentedControls();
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

    el.vendorFilters.addEventListener('click', (e) => {
      const btn = e.target.closest('.vf-btn');
      if (!btn) return;
      state.vendorFilter = btn.dataset.vendor;
      el.vendorFilters.querySelectorAll('.vf-btn').forEach((b) => {
        b.classList.toggle('active', b === btn);
      });
      renderDropdown();
      el.gpuDropdown.classList.add('open');
    });

    document.addEventListener('click', (e) => {
      if (!el.searchWrap.contains(e.target)) {
        el.gpuDropdown.classList.remove('open');
      }
    });

    document.querySelectorAll('[data-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const list = PRESETS[btn.dataset.preset];
        if (!list) return;
        state.selectedIds = list.filter((id) => state.gpuMap.has(id)).slice(0, MAX_COMPARE);
        el.limitHint.style.color = 'var(--text-dim)';
        el.limitHint.textContent =
          state.selectedIds.length === MAX_COMPARE
            ? 'Загружен максимум: 10 из 10 видеокарт одновременно'
            : 'Нажмите на «Сделать №1», чтобы сменить эталон';
        renderAll();
      });
    });

    el.clearAllBtn.addEventListener('click', () => {
      state.selectedIds = state.selectedIds.slice(0, 2);
      if (state.selectedIds.length < 2) {
        state.selectedIds = ['rtx-5070-ti', 'rtx-4060'];
      }
      renderAll();
    });

    el.refreshPricesBtn.addEventListener('click', () => {
      loadGpus(true);
    });

    el.copyLinkBtn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(window.location.href);
        const prev = el.copyLinkBtn.textContent;
        el.copyLinkBtn.textContent = '✓ Скопировано';
        setTimeout(() => {
          el.copyLinkBtn.textContent = prev;
        }, 1600);
      } catch (_) {}
    });

    el.themeToggleBtn.addEventListener('click', () => {
      document.documentElement.classList.toggle('light');
    });

    el.highlightBestToggle.addEventListener('change', (e) => {
      state.highlightBest = e.target.checked;
      renderSpecsMatrix(getSelectedGpus());
    });

    el.onlyDiffToggle.addEventListener('change', (e) => {
      state.onlyDiff = e.target.checked;
      renderSpecsMatrix(getSelectedGpus());
    });
  }

  readUrlState();
  updateSegmentedControls();
  bindEvents();
  loadGpus(false);
})();
