export default async function install(app) {
  const mount = app.getMount("climate-dashboard-panel");
  const layer = app.layers[app.config.layerId];
  app.assert(layer, "No se encontró la capa Clima por parroquia.");
  await layer.load();

  const style = document.createElement("style");
  style.textContent = `
    #app-mount-climate-dashboard-panel .climate-stack { display:grid; gap:12px; color:var(--app-text); }
    #app-mount-climate-dashboard-panel .filter-grid { display:grid; grid-template-columns:1fr; gap:10px; }
    #app-mount-climate-dashboard-panel .filter-label { color:var(--app-text-muted); font-size:12px; font-weight:600; }
    #app-mount-climate-dashboard-panel .metrics { display:grid; grid-template-columns:repeat(2, minmax(0, 1fr)); gap:8px; }
    #app-mount-climate-dashboard-panel .metric { background:var(--app-surface-raised); border:1px solid var(--app-border-subtle); border-radius:var(--app-radius); padding:9px; min-width:0; border-left:5px solid var(--app-border); }
    #app-mount-climate-dashboard-panel .metric.status-green { border-left-color:#22c55e; background:color-mix(in srgb, #22c55e 14%, var(--app-surface-raised)); }
    #app-mount-climate-dashboard-panel .metric.status-yellow { border-left-color:#facc15; background:color-mix(in srgb, #facc15 16%, var(--app-surface-raised)); }
    #app-mount-climate-dashboard-panel .metric.status-red { border-left-color:#ef4444; background:color-mix(in srgb, #ef4444 16%, var(--app-surface-raised)); }
    #app-mount-climate-dashboard-panel .rain-priority { border-left:5px solid #ef4444; }
    #app-mount-climate-dashboard-panel .metric-head { display:flex; align-items:center; gap:6px; color:var(--app-text-muted); font-size:11px; line-height:1.25; white-space:normal; }
    #app-mount-climate-dashboard-panel .metric-value { color:var(--app-text); font-size:17px; font-weight:650; margin-top:4px; white-space:nowrap; }
    #app-mount-climate-dashboard-panel .section-title { font-size:13px; font-weight:650; color:var(--app-text); margin:2px 0 0; }
    #app-mount-climate-dashboard-panel .bars { display:grid; gap:8px; }
    #app-mount-climate-dashboard-panel .bar-row { display:grid; grid-template-columns:116px 1fr 54px; gap:7px; align-items:center; font-size:11px; }
    #app-mount-climate-dashboard-panel .bar-label { color:var(--app-text-muted); white-space:normal; }
    #app-mount-climate-dashboard-panel .bar-track { height:7px; background:var(--app-border-subtle); border-radius:999px; overflow:hidden; }
    #app-mount-climate-dashboard-panel .bar-fill { height:100%; background:var(--app-series-1); border-radius:999px; }
    #app-mount-climate-dashboard-panel .bar-value { text-align:right; color:var(--app-text); }
    #app-mount-climate-dashboard-panel .reading-list { display:grid; gap:6px; max-height:230px; overflow:auto; padding-right:2px; }
    #app-mount-climate-dashboard-panel .reading { background:var(--app-surface-raised); border:1px solid var(--app-border-subtle); border-radius:var(--app-radius); padding:8px; }
    #app-mount-climate-dashboard-panel .reading-name { font-size:12px; font-weight:650; color:var(--app-text); }
    #app-mount-climate-dashboard-panel .reading-sub { font-size:11px; color:var(--app-text-muted); margin-top:2px; }
    #app-mount-climate-dashboard-panel .reading-values { font-size:11px; color:var(--app-text-muted); margin-top:5px; line-height:1.45; }
  `;
  const content = document.createElement("div");
  content.className = "climate-stack";
  mount.replaceChildren(style, content);

  const safeWhere = (canton, parroquia) => {
    const esc = (value) => String(value).replace(/'/g, "''");
    const clauses = [];
    if (canton) clauses.push(`canton = '${esc(canton)}'`);
    if (parroquia) clauses.push(`parroquia = '${esc(parroquia)}'`);
    return clauses.length ? clauses.join(" AND ") : "1=1";
  };
  const format = (value, digits, unit) => Number.isFinite(Number(value)) ? `${Number(value).toFixed(digits)} ${unit}` : "Sin dato";
  const average = (rows, field) => {
    const values = rows.map((row) => Number(row.attributes[field])).filter(Number.isFinite);
    return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
  };
  const signal = (key, value) => {
    const v = Number(value);
    if (!Number.isFinite(v)) return "yellow";
    const thresholds = {
      temperatura: [24, 29], humedad: [60, 80], precipitacion: [1, 10], prob_precip: [30, 60], viento: [20, 40]
    };
    const [low, high] = thresholds[key];
    return v < low ? "green" : v < high ? "yellow" : "red";
  }; 
  const createOption = (value, label) => {
    const option = document.createElement("calcite-option");
    option.value = value;
    option.textContent = label;
    return option;
  };
  let cantonSelect;
  let parroquiaSelect;
  let activeCanton = "";
  let activeParroquia = "";
  let revision = 0;

  async function queryRows(where, geometry) {
    const query = layer.createQuery();
    query.where = where;
    query.outFields = ["canton", "parroquia", "temperatura", "humedad", "precipitacion", "prob_precip", "viento", "fecha_lectura"];
    query.returnGeometry = Boolean(geometry);
    const response = await layer.queryFeatures(query);
    return response.features;
  }
  async function refreshParroquias() {
    const rows = await queryRows(safeWhere(activeCanton, ""), false);
    const parroquias = [...new Set(rows.map((row) => row.attributes.parroquia).filter(Boolean))].sort((a,b) => String(a).localeCompare(String(b), "es"));
    const previous = activeParroquia;
    parroquiaSelect.replaceChildren(createOption("", "Todas las parroquias"), ...parroquias.map((value) => createOption(value, value)));
    if (previous && parroquias.includes(previous)) parroquiaSelect.value = previous;
    else { activeParroquia = ""; parroquiaSelect.value = ""; }
    parroquiaSelect.disabled = parroquias.length === 0;
  }
  function render(rows) {
    const metrics = [
      ["gauge", "Temperatura promedio", average(rows, "temperatura"), "°C", "temperatura"],
      ["percent", "Humedad promedio", average(rows, "humedad"), "%", "humedad"],
      ["water-drop", "Precipitación promedio", average(rows, "precipitacion"), "mm", "precipitacion"],
      ["percent", "Probabilidad de lluvia", average(rows, "prob_precip"), "%", "prob_precip"],
      ["compass", "Viento promedio", average(rows, "viento"), "km/h", "viento"]
    ];
    const section = (text) => { const node = document.createElement("div"); node.className = "section-title"; node.textContent = text; return node; };
    const filterGrid = document.createElement("div"); filterGrid.className = "filter-grid";
    const cantonLabel = document.createElement("div"); cantonLabel.className = "filter-label"; cantonLabel.textContent = "Cantón";
    const parroquiaLabel = document.createElement("div"); parroquiaLabel.className = "filter-label"; parroquiaLabel.textContent = "Parroquia";
    filterGrid.append(cantonLabel, cantonSelect, parroquiaLabel, parroquiaSelect);
    const metricsNode = document.createElement("div"); metricsNode.className = "metrics";
    for (const [icon, label, value, unit, key] of metrics) {
      const card = document.createElement("div"); card.className = `metric status-${signal(key, value)}`;
      const head = document.createElement("div"); head.className = "metric-head";
      const iconNode = document.createElement("calcite-icon"); iconNode.icon = icon; iconNode.scale = "s";
      const text = document.createElement("span"); text.textContent = label;
      head.append(iconNode, text);
      const figure = document.createElement("div"); figure.className = "metric-value"; figure.textContent = format(value, 1, unit);
      card.append(head, figure); metricsNode.append(card);
    }
    const bars = document.createElement("div"); bars.className = "bars";
    const max = Math.max(...metrics.map((metric) => Number(metric[2]) || 0), 1);
    for (const [, label, value, unit] of metrics) {
      const row = document.createElement("div"); row.className = "bar-row";
      const name = document.createElement("div"); name.className = "bar-label"; name.textContent = label;
      const track = document.createElement("div"); track.className = "bar-track";
      const fill = document.createElement("div"); fill.className = "bar-fill"; fill.style.width = `${Math.max(0, Math.min(100, ((Number(value) || 0) / max) * 100))}%`;
      track.append(fill);
      const val = document.createElement("div"); val.className = "bar-value"; val.textContent = format(value, 1, unit);
      row.append(name, track, val); bars.append(row);
    }
    const list = document.createElement("div"); list.className = "reading-list";
    const sortRows = [...rows].sort((a,b) => Number(b.attributes.precipitacion || 0) - Number(a.attributes.precipitacion || 0)).slice(0, 8);
    for (const row of sortRows) {
      const a = row.attributes; const item = document.createElement("div"); item.className = `reading rain-priority status-${signal("precipitacion", a.precipitacion)}`;
      const name = document.createElement("div"); name.className = "reading-name"; name.textContent = a.parroquia || "Parroquia sin nombre";
      const sub = document.createElement("div"); sub.className = "reading-sub"; sub.textContent = a.canton || "Cantón sin nombre";
      const values = document.createElement("div"); values.className = "reading-values";
      values.textContent = `Temperatura: ${format(a.temperatura, 1, "°C")} · Humedad: ${format(a.humedad, 1, "%")} · Precipitación: ${format(a.precipitacion, 1, "mm")} · Probabilidad de lluvia: ${format(a.prob_precip, 1, "%")} · Viento: ${format(a.viento, 1, "km/h")}`;
      item.append(name, sub, values); list.append(item);
    }
    if (!sortRows.length) { const empty = document.createElement("calcite-notice"); empty.open = true; empty.kind = "warning"; empty.textContent = "No hay lecturas climáticas para la selección actual."; list.append(empty); }
    content.replaceChildren(filterGrid, section(`Indicadores promedio · ${rows.length} lectura(s)`), metricsNode, section("Promedios de variables"), bars, section("Lecturas climáticas"), list);
  }
  async function applyFilter({ zoom }) {
    const current = ++revision;
    const where = safeWhere(activeCanton, activeParroquia);
    const layerView = await app.view.whenLayerView(layer);
    layerView.filter = where === "1=1" ? null : { where };
    const rows = await queryRows(where, false);
    if (current !== revision) return;
    render(rows);

  }

  const initial = await queryRows("1=1", false);
  const cantones = [...new Set(initial.map((row) => row.attributes.canton).filter(Boolean))].sort((a,b) => String(a).localeCompare(String(b), "es"));
  cantonSelect = document.createElement("calcite-select"); cantonSelect.setAttribute("label", "Filtrar por cantón"); cantonSelect.setAttribute("scale", "s");
  cantonSelect.append(createOption("", "Todos los cantones"), ...cantones.map((value) => createOption(value, value)));
  parroquiaSelect = document.createElement("calcite-select"); parroquiaSelect.setAttribute("label", "Filtrar por parroquia"); parroquiaSelect.setAttribute("scale", "s");
  await refreshParroquias();
  cantonSelect.addEventListener("calciteSelectChange", async (event) => { activeCanton = event.target.value || ""; activeParroquia = ""; await refreshParroquias(); await applyFilter({ zoom: false }); });
  parroquiaSelect.addEventListener("calciteSelectChange", async (event) => { activeParroquia = event.target.value || ""; await applyFilter({ zoom: false }); });
  app.onCleanup(() => { cantonSelect?.replaceWith(); parroquiaSelect?.replaceWith(); style.remove(); });
  render(initial);
}