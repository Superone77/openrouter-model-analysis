const DATA_URL = "./data/openrouter_models_derived.json";

const dom = {
  search: document.querySelector("[data-role='search']"),
  datasetTime: document.querySelector("[data-role='dataset-time']"),
  resetFilters: document.querySelector("[data-role='reset-filters']"),
  overview: document.querySelector("[data-role='overview']"),
  filterSummary: document.querySelector("[data-role='filter-summary']"),
  inputModalities: document.querySelector("[data-role='input-modalities']"),
  outputModalities: document.querySelector("[data-role='output-modalities']"),
  authors: document.querySelector("[data-role='authors']"),
  modelTable: document.querySelector("[data-role='model-table']"),
  tableStats: document.querySelector("[data-role='table-stats']"),
  compareTray: document.querySelector("[data-role='compare-tray']"),
  detailDrawer: document.querySelector("[data-role='detail-drawer']"),
  filtersToggle: document.querySelector("[data-role='filters-toggle']"),
};

const charts = {};
const colorMap = new Map();
const state = {
  payload: null,
  filteredModels: [],
  filteredProviders: [],
  filters: createDefaultFilters(),
  sort: { key: "prompt_price_per_million", direction: "asc" },
  selectedIds: new Set(),
  activeModelId: null,
};

const AUTHOR_COLORS = [
  "#2563eb",
  "#0f9d67",
  "#8b5cf6",
  "#f97316",
  "#d946ef",
  "#14b8a6",
  "#ef4444",
  "#64748b",
  "#ca8a04",
  "#0ea5e9",
];

async function loadData() {
  const response = await fetch(DATA_URL);
  if (!response.ok) {
    throw new Error(`Failed to load ${DATA_URL}: ${response.status}`);
  }
  return response.json();
}

function createDefaultFilters() {
  return {
    query: "",
    authors: new Set(),
    inputModalities: new Set(),
    outputModalities: new Set(),
    freeOnly: false,
    toolsOnly: false,
    reasoningOnly: false,
    structuredOnly: false,
    cacheOnly: false,
    promptMin: "",
    promptMax: "",
    completionMin: "",
    completionMax: "",
    contextMin: "",
    contextMax: "",
    providerMin: "",
    providerMax: "",
  };
}

function formatNumber(value, digits = 0) {
  if (value === null || value === undefined || Number.isNaN(value)) return "N/A";
  return new Intl.NumberFormat("en-US", {
    maximumFractionDigits: digits,
  }).format(value);
}

function formatCurrency(value) {
  if (value === null || value === undefined || Number.isNaN(value)) return "N/A";
  if (value === 0) return "$0";
  if (value < 0.01) return `$${value.toFixed(4)}`;
  if (value < 1) return `$${value.toFixed(2)}`;
  return `$${value.toFixed(2)}`;
}

function formatPercent(value) {
  if (value === null || value === undefined || Number.isNaN(value)) return "N/A";
  return `${(value * 100).toFixed(1)}%`;
}

function formatCompact(value) {
  if (value === null || value === undefined || Number.isNaN(value)) return "N/A";
  return new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(
    value,
  );
}

function formatDate(value) {
  if (!value) return "Unknown";
  const date = new Date(value * 1000);
  if (Number.isNaN(date.getTime())) return "Unknown";
  return new Intl.DateTimeFormat("en", { dateStyle: "medium" }).format(date);
}

function authorColor(author, map) {
  if (!map.has(author)) {
    map.set(author, AUTHOR_COLORS[map.size % AUTHOR_COLORS.length]);
  }
  return map.get(author);
}

function valueInRange(value, min, max) {
  if (value === null || value === undefined) return false;
  if (min !== "" && value < Number(min)) return false;
  if (max !== "" && value > Number(max)) return false;
  return true;
}

function matchesSetFilter(values, selected) {
  if (selected.size === 0) return true;
  return [...selected].every((value) => values.includes(value));
}

function matchesQuery(model, query) {
  if (!query) return true;
  const haystack = [
    model.name,
    model.author,
    model.series,
    model.description,
    model.id,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  return haystack.includes(query.toLowerCase());
}

function applyFilters(models) {
  const filters = state.filters;
  return models.filter((model) => {
    if (!matchesQuery(model, filters.query)) return false;
    if (filters.authors.size > 0 && !filters.authors.has(model.author)) return false;
    if (!matchesSetFilter(model.input_modalities, filters.inputModalities)) return false;
    if (!matchesSetFilter(model.output_modalities, filters.outputModalities)) return false;
    if (filters.freeOnly && !model.is_free) return false;
    if (filters.toolsOnly && !model.supports_tools) return false;
    if (filters.reasoningOnly && !model.supports_reasoning) return false;
    if (filters.structuredOnly && !model.supports_structured_outputs) return false;
    if (filters.cacheOnly && !model.supports_prompt_cache) return false;

    const promptValue = model.prompt_price_per_million;
    if ((filters.promptMin !== "" || filters.promptMax !== "") && !valueInRange(promptValue, filters.promptMin, filters.promptMax)) {
      return false;
    }

    const completionValue = model.completion_price_per_million;
    if (
      (filters.completionMin !== "" || filters.completionMax !== "") &&
      !valueInRange(completionValue, filters.completionMin, filters.completionMax)
    ) {
      return false;
    }

    if (
      (filters.contextMin !== "" || filters.contextMax !== "") &&
      !valueInRange(model.context_length, filters.contextMin, filters.contextMax)
    ) {
      return false;
    }

    if (
      (filters.providerMin !== "" || filters.providerMax !== "") &&
      !valueInRange(model.provider_count, filters.providerMin, filters.providerMax)
    ) {
      return false;
    }

    return true;
  });
}

function sortModels(models) {
  const { key, direction } = state.sort;
  const sorted = [...models];
  sorted.sort((left, right) => {
    const a = left[key];
    const b = right[key];
    if (a === null || a === undefined) return 1;
    if (b === null || b === undefined) return -1;
    if (typeof a === "string" && typeof b === "string") {
      return direction === "asc" ? a.localeCompare(b) : b.localeCompare(a);
    }
    return direction === "asc" ? a - b : b - a;
  });
  return sorted;
}

function getFilteredProviders() {
  const selectedIds = new Set(state.filteredModels.map((model) => model.id));
  return state.payload.providers.filter((provider) => selectedIds.has(provider.model_id));
}

function getModelById(modelId) {
  return state.payload.models.find((model) => model.id === modelId) ?? null;
}

function getProvidersForModel(modelId) {
  return state.payload.providers.filter((provider) => provider.model_id === modelId);
}

function computeOverview(models, providers) {
  const promptValues = models.map((model) => model.prompt_price_per_million).filter((value) => value !== null);
  const completionValues = models
    .map((model) => model.completion_price_per_million)
    .filter((value) => value !== null);

  return [
    {
      label: "Visible models",
      value: formatNumber(models.length),
      hint: "Models matching the current filter state.",
    },
    {
      label: "Free models",
      value: formatNumber(models.filter((model) => model.is_free).length),
      hint: "Routes with both input and output token pricing at zero.",
    },
    {
      label: "Median input $/M",
      value: formatCurrency(medianOrNull(promptValues)),
      hint: "Middle input price for the visible model set.",
    },
    {
      label: "Median output $/M",
      value: formatCurrency(medianOrNull(completionValues)),
      hint: "Middle output price for the visible model set.",
    },
    {
      label: "Max context",
      value: formatCompact(Math.max(...models.map((model) => model.context_length || 0))),
      hint: "Longest visible context window.",
    },
    {
      label: "Provider endpoints",
      value: formatNumber(providers.length),
      hint: "Provider rows available across the filtered models.",
    },
  ];
}

function medianOrNull(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 0) {
    return (sorted[middle - 1] + sorted[middle]) / 2;
  }
  return sorted[middle];
}

function renderOverview(models, providers) {
  const cards = computeOverview(models, providers)
    .map(
      (item) => `
        <article class="overview-card">
          <div class="overview-card__label">${item.label}</div>
          <div class="overview-card__value">${item.value}</div>
          <div class="overview-card__hint">${item.hint}</div>
        </article>
      `,
    )
    .join("");
  dom.overview.innerHTML = cards;
}

function renderFilterSummary(models) {
  const activeBits = [];
  if (state.filters.query) activeBits.push(`query "${state.filters.query}"`);
  if (state.filters.authors.size > 0) activeBits.push(`${state.filters.authors.size} author filters`);
  if (state.filters.inputModalities.size > 0)
    activeBits.push(`${state.filters.inputModalities.size} input modality filters`);
  if (state.filters.outputModalities.size > 0)
    activeBits.push(`${state.filters.outputModalities.size} output modality filters`);
  if (state.filters.freeOnly) activeBits.push("free models only");
  if (state.filters.toolsOnly) activeBits.push("tool-capable only");
  if (state.filters.reasoningOnly) activeBits.push("reasoning-capable only");
  if (state.filters.structuredOnly) activeBits.push("structured output only");
  if (state.filters.cacheOnly) activeBits.push("prompt cache only");

  const basis = activeBits.length ? activeBits.join(", ") : "no active filters beyond the default catalog";
  dom.filterSummary.innerHTML = `
    <strong>${formatNumber(models.length)}</strong> models remain visible with ${basis}. This view is optimized for
    selection decisions first, then provider inspection.
  `;
}

function renderFacetButtons() {
  const { facets } = state.payload;

  dom.inputModalities.innerHTML = facets.input_modalities
    .map(
      (modality) => `
        <button class="chip-toggle ${state.filters.inputModalities.has(modality) ? "is-active" : ""}" data-facet-type="input" data-value="${modality}" type="button">
          ${modality}
        </button>
      `,
    )
    .join("");

  dom.outputModalities.innerHTML = facets.output_modalities
    .map(
      (modality) => `
        <button class="chip-toggle ${state.filters.outputModalities.has(modality) ? "is-active" : ""}" data-facet-type="output" data-value="${modality}" type="button">
          ${modality}
        </button>
      `,
    )
    .join("");

  const authorCounts = state.payload.facets.counts.authors;
  dom.authors.innerHTML = facets.authors
    .map(
      (author) => `
        <label class="checkbox-pill">
          <input data-facet-type="author" data-value="${escapeAttribute(author)}" type="checkbox" ${state.filters.authors.has(author) ? "checked" : ""} />
          <span>${author} <span class="metric-subtle">(${authorCounts[author] ?? 0})</span></span>
        </label>
      `,
    )
    .join("");
}

function escapeAttribute(value) {
  return String(value).replace(/"/g, "&quot;");
}

function renderTable(models) {
  const rows = sortModels(models);
  dom.tableStats.textContent = `${rows.length} visible rows`;
  dom.modelTable.innerHTML = `
    <table>
      <thead>
        <tr>
          <th></th>
          ${renderHeader("name", "Model")}
          ${renderHeader("author", "Author")}
          ${renderHeader("prompt_price_per_million", "Input $/M")}
          ${renderHeader("completion_price_per_million", "Output $/M")}
          ${renderHeader("context_length", "Context")}
          ${renderHeader("provider_count", "Providers")}
          ${renderHeader("representative_throughput", "Throughput")}
          ${renderHeader("representative_latency_ms", "Latency ms")}
          ${renderHeader("representative_success_rate", "Success")}
          <th>Capabilities</th>
        </tr>
      </thead>
      <tbody>
        ${rows
          .map(
            (model) => `
            <tr data-model-row="${model.id}">
              <td>
                <input data-role="compare-checkbox" data-model-id="${model.id}" type="checkbox" ${state.selectedIds.has(model.id) ? "checked" : ""} />
              </td>
              <td>
                <div class="model-cell">
                  <strong>${model.name}</strong>
                  <span>${model.series}</span>
                  <span>${truncate(model.description, 140)}</span>
                </div>
              </td>
              <td>${model.author}</td>
              <td>${formatCurrency(model.prompt_price_per_million)}</td>
              <td>${formatCurrency(model.completion_price_per_million)}</td>
              <td>${formatCompact(model.context_length)}</td>
              <td>${formatNumber(model.provider_count)}</td>
              <td>${formatNumber(model.representative_throughput, 1)}</td>
              <td>${formatNumber(model.representative_latency_ms, 0)}</td>
              <td>${formatPercent(model.representative_success_rate)}</td>
              <td>
                <div class="pill-list">
                  ${renderCapabilities(model)}
                </div>
              </td>
            </tr>
          `,
          )
          .join("")}
      </tbody>
    </table>
  `;
}

function renderHeader(key, label) {
  const isActive = state.sort.key === key;
  const arrow = isActive ? (state.sort.direction === "asc" ? "↑" : "↓") : "";
  return `<th><button class="table-button" data-sort-key="${key}" type="button">${label} ${arrow}</button></th>`;
}

function renderCapabilities(model) {
  const pills = [];
  pills.push(`<span class="pill">${model.input_modalities.join(" + ")}</span>`);
  if (model.supports_tools) pills.push(`<span class="pill">Tools</span>`);
  if (model.supports_reasoning) pills.push(`<span class="pill">Reasoning</span>`);
  if (model.supports_structured_outputs) pills.push(`<span class="pill">Structured</span>`);
  if (model.supports_prompt_cache) pills.push(`<span class="pill">Cache</span>`);
  return pills.join("");
}

function truncate(value, max) {
  if (!value) return "";
  if (value.length <= max) return value;
  return `${value.slice(0, max - 1)}…`;
}

function createChart(chartKey, config) {
  const canvas = document.querySelector(`[data-chart='${chartKey}']`);
  if (!canvas) return;
  if (charts[chartKey]) {
    charts[chartKey].data = config.data;
    charts[chartKey].options = config.options;
    charts[chartKey].update();
    return;
  }
  charts[chartKey] = new Chart(canvas, config);
}

function buildScatterDatasets(models, valueX, valueY) {
  const colorMap = new Map();
  const grouped = new Map();
  for (const model of models) {
    const x = model[valueX];
    const y = model[valueY];
    if (x === null || y === null || x === undefined || y === undefined) continue;
    const dataset = grouped.get(model.author) ?? [];
    dataset.push({
      x,
      y,
      modelId: model.id,
      modelName: model.name,
      providerCount: model.provider_count,
    });
    grouped.set(model.author, dataset);
  }

  return [...grouped.entries()].map(([author, data]) => ({
    label: author,
    data,
    backgroundColor: authorColor(author, colorMap),
    pointRadius: (context) => {
      const point = context.raw;
      return Math.max(4, Math.min(14, (point.providerCount || 1) * 1.7));
    },
  }));
}

function renderCharts(models, providers) {
  createChart("priceScatter", {
    type: "scatter",
    data: { datasets: buildScatterDatasets(models, "prompt_price_per_million", "completion_price_per_million") },
    options: scatterOptions("Input $/M", "Output $/M"),
  });

  createChart("contextScatter", {
    type: "scatter",
    data: { datasets: buildScatterDatasets(models, "context_length", "base_cost_index") },
    options: scatterOptions("Context length", "Base cost index"),
  });

  createChart("coverageReliability", {
    type: "scatter",
    data: {
      datasets: [
        {
          label: "Model coverage",
          data: models
            .filter(
              (model) =>
                model.provider_count !== null &&
                model.representative_success_rate !== null &&
                model.representative_latency_ms !== null,
            )
            .map((model) => ({
              x: model.provider_count,
              y: model.representative_success_rate * 100,
              r: Math.max(5, Math.min(15, (model.representative_latency_ms || 0) / 600)),
              modelId: model.id,
            })),
          backgroundColor: "rgba(47, 111, 237, 0.5)",
          borderColor: "#2f6fed",
        },
      ],
    },
    options: bubbleOptions("Provider count", "Success rate %"),
  });

  createChart("capabilityCoverage", {
    type: "bar",
    data: {
      labels: ["Tools", "Reasoning", "Structured", "Prompt cache"],
      datasets: [
        {
          label: "Models",
          data: [
            models.filter((model) => model.supports_tools).length,
            models.filter((model) => model.supports_reasoning).length,
            models.filter((model) => model.supports_structured_outputs).length,
            models.filter((model) => model.supports_prompt_cache).length,
          ],
          backgroundColor: ["#2f6fed", "#0f9d67", "#8b5cf6", "#f97316"],
          borderRadius: 8,
        },
      ],
    },
    options: barOptions(),
  });

  const authorCounts = countBy(models, "author")
    .sort((a, b) => b.count - a.count)
    .slice(0, 10);
  createChart("authorDistribution", {
    type: "bar",
    data: {
      labels: authorCounts.map((item) => item.label),
      datasets: [
        {
          label: "Models",
          data: authorCounts.map((item) => item.count),
          backgroundColor: authorCounts.map((item) => authorColor(item.label, colorMap)),
          borderRadius: 8,
        },
      ],
    },
    options: barOptions(true),
  });

  const priceBands = [
    { label: "$0", test: (model) => model.prompt_price_per_million === 0 },
    { label: "$0-1", test: (model) => model.prompt_price_per_million > 0 && model.prompt_price_per_million < 1 },
    { label: "$1-5", test: (model) => model.prompt_price_per_million >= 1 && model.prompt_price_per_million < 5 },
    { label: "$5-20", test: (model) => model.prompt_price_per_million >= 5 && model.prompt_price_per_million < 20 },
    { label: "$20+", test: (model) => model.prompt_price_per_million >= 20 },
  ];
  createChart("priceBandDistribution", {
    type: "bar",
    data: {
      labels: priceBands.map((band) => band.label),
      datasets: [
        {
          label: "Models",
          data: priceBands.map((band) => models.filter(band.test).length),
          backgroundColor: "#2f6fed",
          borderRadius: 8,
        },
      ],
    },
    options: barOptions(),
  });

  const modalityCounts = countModalities(models);
  createChart("modalityDistribution", {
    type: "bar",
    data: {
      labels: modalityCounts.map((item) => item.label),
      datasets: [
        {
          label: "Models",
          data: modalityCounts.map((item) => item.count),
          backgroundColor: "#0f9d67",
          borderRadius: 8,
        },
      ],
    },
    options: barOptions(),
  });
}

function scatterOptions(xLabel, yLabel) {
  return {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: { position: "bottom" },
      tooltip: {
        callbacks: {
          label(context) {
            const point = context.raw;
            return `${context.dataset.label}: ${formatNumber(point.x, 2)} / ${formatNumber(point.y, 2)}`;
          },
        },
      },
    },
    scales: {
      x: { title: { display: true, text: xLabel } },
      y: { title: { display: true, text: yLabel } },
    },
    onClick(_event, elements, chart) {
      const point = elements[0];
      if (!point) return;
      const raw = chart.data.datasets[point.datasetIndex].data[point.index];
      openDetail(raw.modelId);
    },
  };
}

function bubbleOptions(xLabel, yLabel) {
  return {
    responsive: true,
    maintainAspectRatio: false,
    plugins: { legend: { display: false } },
    scales: {
      x: { title: { display: true, text: xLabel } },
      y: { title: { display: true, text: yLabel } },
    },
    onClick(_event, elements, chart) {
      const point = elements[0];
      if (!point) return;
      const raw = chart.data.datasets[point.datasetIndex].data[point.index];
      openDetail(raw.modelId);
    },
  };
}

function barOptions(horizontal = false) {
  return {
    responsive: true,
    maintainAspectRatio: false,
    indexAxis: horizontal ? "y" : "x",
    plugins: { legend: { display: false } },
    scales: {
      x: { beginAtZero: true },
      y: { beginAtZero: true },
    },
  };
}

function countBy(items, key) {
  const counter = new Map();
  for (const item of items) {
    const label = item[key];
    if (!label) continue;
    counter.set(label, (counter.get(label) ?? 0) + 1);
  }
  return [...counter.entries()].map(([label, count]) => ({ label, count }));
}

function countModalities(models) {
  const counter = new Map();
  for (const model of models) {
    for (const modality of model.input_modalities) {
      counter.set(modality, (counter.get(modality) ?? 0) + 1);
    }
  }
  return [...counter.entries()].map(([label, count]) => ({ label, count }));
}

function openDetail(modelId) {
  state.activeModelId = modelId;
  renderDetailDrawer();
}

function toggleCompare(modelId) {
  if (state.selectedIds.has(modelId)) {
    state.selectedIds.delete(modelId);
  } else if (state.selectedIds.size < 5) {
    state.selectedIds.add(modelId);
  }
  renderCompareTray();
  syncCompareCheckboxes();
}

function syncCompareCheckboxes() {
  document.querySelectorAll("[data-role='compare-checkbox']").forEach((element) => {
    element.checked = state.selectedIds.has(element.dataset.modelId);
  });
}

function renderCompareTray() {
  const selected = [...state.selectedIds].map(getModelById).filter(Boolean);
  if (selected.length < 2) {
    dom.compareTray.classList.remove("is-visible");
    dom.compareTray.innerHTML = "";
    return;
  }

  dom.compareTray.classList.add("is-visible");
  dom.compareTray.innerHTML = `
    <div>
      <p class="section-kicker">Compare</p>
      <h2>Selected models</h2>
    </div>
    <div class="compare-tray__grid">
      ${selected
        .map(
          (model) => `
          <article class="compare-card">
            <div class="section-heading">
              <h3>${model.name}</h3>
              <button class="compare-card__remove" data-role="compare-remove" data-model-id="${model.id}" type="button">Remove</button>
            </div>
            <dl>
              <dt>Author</dt><dd>${model.author}</dd>
              <dt>Input</dt><dd>${formatCurrency(model.prompt_price_per_million)}</dd>
              <dt>Output</dt><dd>${formatCurrency(model.completion_price_per_million)}</dd>
              <dt>Context</dt><dd>${formatCompact(model.context_length)}</dd>
              <dt>Providers</dt><dd>${formatNumber(model.provider_count)}</dd>
              <dt>Latency</dt><dd>${formatNumber(model.representative_latency_ms, 0)} ms</dd>
              <dt>Success</dt><dd>${formatPercent(model.representative_success_rate)}</dd>
            </dl>
          </article>
        `,
        )
        .join("")}
    </div>
  `;
}

function renderDetailDrawer() {
  const model = getModelById(state.activeModelId);
  if (!model) {
    dom.detailDrawer.classList.add("is-hidden");
    if (charts.providerComparison) {
      charts.providerComparison.destroy();
      charts.providerComparison = null;
    }
    dom.detailDrawer.innerHTML = `
      <div class="detail-drawer__empty">
        <h2>Model detail</h2>
        <p>Select a row or chart point to inspect provider-level details.</p>
      </div>
    `;
    return;
  }

  const providers = getProvidersForModel(model.id).sort(
    (left, right) => (right.throughput_p50 || 0) - (left.throughput_p50 || 0),
  );

  dom.detailDrawer.classList.remove("is-hidden");
  dom.detailDrawer.innerHTML = `
    <div class="drawer-header">
      <div>
        <p class="section-kicker">Model detail</p>
        <h2>${model.name}</h2>
        <p class="provider-note">${model.author} · ${formatDate(model.created)}</p>
      </div>
      <button class="drawer-close" data-role="drawer-close" type="button">Close</button>
    </div>

    <section class="drawer-section">
      <p>${model.description || "No description available."}</p>
      <div class="drawer-summary">
        <article><strong>${formatCurrency(model.prompt_price_per_million)}</strong><div class="provider-note">Input $/M</div></article>
        <article><strong>${formatCurrency(model.completion_price_per_million)}</strong><div class="provider-note">Output $/M</div></article>
        <article><strong>${formatCompact(model.context_length)}</strong><div class="provider-note">Context length</div></article>
        <article><strong>${formatNumber(model.provider_count)}</strong><div class="provider-note">Provider endpoints</div></article>
      </div>
      <div class="pill-list">${renderCapabilities(model)}</div>
    </section>

    <section class="drawer-section">
      <h3>Provider comparison</h3>
      <div class="provider-chart-shell">
        <canvas data-chart="providerComparison"></canvas>
      </div>
    </section>

    <section class="drawer-section">
      <h3>Provider rows</h3>
      <div class="provider-table">
        ${providers
          .map(
            (provider) => `
            <article class="provider-row">
              <header>
                <div>
                  <strong>${provider.provider_name}</strong>
                  <div class="provider-note">${provider.provider_slug || "unknown provider"} ${provider.provider_headquarters ? `· ${provider.provider_headquarters}` : ""}</div>
                </div>
                <span class="pill">${provider.variant || "standard"}</span>
              </header>
              <dl>
                <dt>Input</dt><dd>${formatCurrency(provider.prompt_price_per_million)}</dd>
                <dt>Output</dt><dd>${formatCurrency(provider.completion_price_per_million)}</dd>
                <dt>Throughput</dt><dd>${formatNumber(provider.throughput_p50, 1)}</dd>
                <dt>Latency</dt><dd>${formatNumber(provider.latency_p50_ms, 0)} ms</dd>
                <dt>Success</dt><dd>${formatPercent(provider.tool_success_rate)}</dd>
                <dt>Prompt retention</dt><dd>${provider.retains_prompts === null || provider.retains_prompts === undefined ? "N/A" : provider.retains_prompts ? "Yes" : "No"}</dd>
                <dt>Retention days</dt><dd>${provider.retention_days ?? "N/A"}</dd>
                <dt>Training</dt><dd>${provider.training === null || provider.training === undefined ? "N/A" : provider.training ? "Yes" : "No"}</dd>
              </dl>
            </article>
          `,
          )
          .join("")}
      </div>
    </section>
  `;

  renderProviderComparisonChart(providers);
}

function renderProviderComparisonChart(providers) {
  const canvas = dom.detailDrawer.querySelector("[data-chart='providerComparison']");
  if (!canvas) return;
  if (charts.providerComparison) {
    charts.providerComparison.destroy();
  }
  charts.providerComparison = new Chart(canvas, {
    type: "bar",
    data: {
      labels: providers.map((provider) => provider.provider_name),
      datasets: [
        {
          label: "Latency ms",
          data: providers.map((provider) => provider.latency_p50_ms ?? 0),
          backgroundColor: "#2f6fed",
          borderRadius: 8,
        },
        {
          label: "Throughput",
          data: providers.map((provider) => provider.throughput_p50 ?? 0),
          backgroundColor: "#0f9d67",
          borderRadius: 8,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      scales: { y: { beginAtZero: true } },
    },
  });
}

function bindStaticEvents() {
  dom.search.addEventListener("input", (event) => {
    state.filters.query = event.target.value.trim();
    rerender();
  });

  dom.resetFilters.addEventListener("click", () => {
    state.filters = createDefaultFilters();
    state.selectedIds.clear();
    state.activeModelId = null;
    dom.search.value = "";
    syncFilterInputs();
    rerender();
  });

  dom.filtersToggle.addEventListener("click", () => {
    document.querySelector(".filters").classList.toggle("is-collapsed");
  });

  document.querySelectorAll("[data-filter]").forEach((input) => {
    input.addEventListener("change", (event) => {
      const key = event.target.dataset.filter;
      state.filters[key] = event.target.checked;
      rerender();
    });
  });

  document.querySelectorAll("[data-range]").forEach((input) => {
    input.addEventListener("input", (event) => {
      const key = event.target.dataset.range;
      state.filters[key] = event.target.value.trim();
      rerender();
    });
  });

  document.body.addEventListener("click", (event) => {
    const button = event.target.closest("[data-facet-type]");
    if (button && button.tagName === "BUTTON") {
      const value = button.dataset.value;
      const group =
        button.dataset.facetType === "input"
          ? state.filters.inputModalities
          : state.filters.outputModalities;
      if (group.has(value)) group.delete(value);
      else group.add(value);
      rerender();
      return;
    }

    const compareRemove = event.target.closest("[data-role='compare-remove']");
    if (compareRemove) {
      state.selectedIds.delete(compareRemove.dataset.modelId);
      renderCompareTray();
      syncCompareCheckboxes();
      return;
    }

    const sortButton = event.target.closest("[data-sort-key]");
    if (sortButton) {
      const key = sortButton.dataset.sortKey;
      if (state.sort.key === key) {
        state.sort.direction = state.sort.direction === "asc" ? "desc" : "asc";
      } else {
        state.sort.key = key;
        state.sort.direction = "asc";
      }
      renderTable(state.filteredModels);
      return;
    }

    const row = event.target.closest("[data-model-row]");
    if (row && !event.target.closest("[data-role='compare-checkbox']")) {
      openDetail(row.dataset.modelRow);
      return;
    }

    const drawerClose = event.target.closest("[data-role='drawer-close']");
    if (drawerClose) {
      state.activeModelId = null;
      renderDetailDrawer();
    }
  });

  document.body.addEventListener("change", (event) => {
    const authorInput = event.target.closest("[data-facet-type='author']");
    if (authorInput) {
      if (authorInput.checked) state.filters.authors.add(authorInput.dataset.value);
      else state.filters.authors.delete(authorInput.dataset.value);
      rerender();
      return;
    }

    const compareCheckbox = event.target.closest("[data-role='compare-checkbox']");
    if (compareCheckbox) {
      toggleCompare(compareCheckbox.dataset.modelId);
    }
  });
}

function syncFilterInputs() {
  document.querySelectorAll("[data-filter]").forEach((input) => {
    input.checked = Boolean(state.filters[input.dataset.filter]);
  });
  document.querySelectorAll("[data-range]").forEach((input) => {
    input.value = state.filters[input.dataset.range];
  });
}

function rerender() {
  state.filteredModels = applyFilters(state.payload.models);
  state.filteredProviders = getFilteredProviders();
  renderFacetButtons();
  renderOverview(state.filteredModels, state.filteredProviders);
  renderFilterSummary(state.filteredModels);
  renderTable(state.filteredModels);
  renderCharts(state.filteredModels, state.filteredProviders);
  renderCompareTray();
  renderDetailDrawer();
}

function initializeDatasetMeta() {
  dom.datasetTime.textContent = `Dataset generated ${new Date(state.payload.generated_at).toLocaleString()}`;
}

function boot() {
  bindStaticEvents();
  loadData()
    .then((payload) => {
      state.payload = payload;
      initializeDatasetMeta();
      renderFacetButtons();
      syncFilterInputs();
      rerender();
    })
    .catch((error) => {
      console.error(error);
      dom.filterSummary.innerHTML = `<strong>Failed to load dataset.</strong> ${error.message}`;
    });
}

boot();
