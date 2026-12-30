import { formatDuration, formatMilestone, formatNumber } from "../report/format.js";
import { el, hideTooltip, showTooltip, svg, table, withTooltip } from "./dom.js";

/** Redraw a chart whenever its container changes width. */
function responsive(height, draw) {
  const container = el("div", { class: "chart", style: `height:${height}px` });
  let width = 0;
  new ResizeObserver(([entry]) => {
    const next = Math.floor(entry.contentRect.width);
    if (next < 40 || next === width) return;
    width = next;
    container.replaceChildren(draw(width, height));
  }).observe(container);
  return container;
}

/** A chart with its title, optional legend and a table holding the same numbers. */
export function figure({ title, note, legend = [], chart, tableView, controls = null }) {
  return el(
    "section",
    { class: "card" },
    el("div", { class: "card-head" }, el("div", {}, el("h3", { text: title }), note ? el("p", { class: "note", text: note }) : null), controls),
    legend.length ? el("ul", { class: "legend" }, legend.map((item) => el("li", {}, el("span", { class: `key ${item.shape ?? "line"}`, style: `--key:${item.color}` }), item.label))) : null,
    chart,
    tableView ? el("details", { class: "table-view" }, el("summary", { text: "Show as table" }), tableView) : null,
  );
}

function niceTicks(min, max, count) {
  const span = max - min || Math.abs(max) || 1;
  const rough = span / count;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * power).find((s) => s >= rough);
  const ticks = [];
  for (let i = Math.floor(min / step); i * step < max + step * 0.999; i++) ticks.push(i * step);
  return ticks;
}

function timeTicks(max, count) {
  const steps = [60, 300, 600, 900, 1800, 3600, 7200, 10800, 14400, 21600, 43200, 86400, 172800, 259200, 432000, 604800, 1209600, 2592000, 7776000, 15552000];
  const step = steps.find((s) => max / s <= count) ?? steps.at(-1);
  const ticks = [];
  for (let t = 0; t <= max * 1.0001; t += step) ticks.push(t);
  return ticks;
}

const timeAxisLabel = (seconds, max) => {
  if (seconds === 0) return "0";
  if (max >= 4 * 86400) return `${+(seconds / 86400).toFixed(1)}d`;
  if (max >= 2 * 3600) return `${+(seconds / 3600).toFixed(1)}h`;
  return `${+(seconds / 60).toFixed(1)}m`;
};

/**
 * Lines over time, with an optional P10 to P90 band each.
 * series: [{ name, color, median, p10?, p90? }]
 */
export function lineChart({ label, times, series, log = false, height = 260, format = formatNumber, xLabel = (i) => formatDuration(times[i]), xAxis = "time", yAxis = "number" }) {
  const lowest = Math.min(...series.flatMap((s) => [...(s.p10 ?? []), ...s.median]));
  const highest = Math.max(...series.flatMap((s) => [...(s.p90 ?? []), ...s.median]));
  const useLog = log && lowest >= 0 && highest > 10;
  return responsive(height, (width) => {
    const margin = { top: 10, right: 14, bottom: 26, left: 58 };
    const plot = { width: width - margin.left - margin.right, height: height - margin.top - margin.bottom };
    let ticks;
    let scale;
    if (useLog) {
      const top = Math.max(1, Math.ceil(Math.log10(highest)));
      const step = Math.max(1, Math.ceil(top / 6));
      ticks = [];
      for (let p = 0; p <= top; p += step) ticks.push(10 ** p);
      const end = Math.max(top, Math.log10(ticks.at(-1)));
      scale = (v) => plot.height * (1 - Math.log10(Math.max(1, v)) / end);
    } else if (yAxis === "time") {
      ticks = timeTicks(highest, 5);
      if (ticks.at(-1) < highest) ticks.push(ticks.length > 1 ? ticks.at(-1) + ticks[1] : highest);
      scale = (v) => plot.height * (1 - v / ticks.at(-1));
    } else {
      ticks = niceTicks(Math.min(0, lowest), Math.max(highest, lowest < 0 ? 0 : 1e-9), 5);
      const [low, high] = [ticks[0], ticks.at(-1)];
      scale = (v) => plot.height * (1 - (v - low) / (high - low));
    }
    const lastTime = times.at(-1) || 1;
    const firstTime = times[0];
    const x = (t) => ((t - firstTime) / (lastTime - firstTime || 1)) * plot.width;
    const root = svg("svg", { width, height, role: "img", tabindex: "0", "aria-label": `${label}. Use the left and right arrow keys to read values.` });
    const g = svg("g", { transform: `translate(${margin.left} ${margin.top})` });
    root.append(g);
    for (const tick of ticks) {
      g.append(svg("line", { class: tick === 0 ? "axis" : "grid", x1: 0, x2: plot.width, y1: scale(tick), y2: scale(tick) }));
      const text = svg("text", { class: "tick", x: -8, y: scale(tick) + 4, "text-anchor": "end" });
      text.textContent = yAxis === "time" ? timeAxisLabel(tick, ticks.at(-1)) : format(tick);
      g.append(text);
    }
    const xTicks = xAxis === "time" ? timeTicks(lastTime, Math.max(3, plot.width / 75)) : niceTicks(firstTime, lastTime, Math.max(2, plot.width / 90)).filter((t) => t >= firstTime && t <= lastTime && Number.isInteger(t));
    for (const tick of xTicks) {
      const text = svg("text", { class: "tick", x: x(tick), y: plot.height + 19, "text-anchor": x(tick) > plot.width - 12 ? "end" : "middle" });
      text.textContent = xAxis === "time" ? timeAxisLabel(tick, lastTime) : tick;
      g.append(text);
    }
    const path = (values) => values.map((v, i) => (v === null ? "" : `${i && values[i - 1] !== null ? "L" : "M"}${x(times[i]).toFixed(1)} ${scale(v).toFixed(1)}`)).join("");
    for (const s of series) {
      if (s.p10 && s.p90) {
        const upper = s.p90.map((v, i) => `${x(times[i]).toFixed(1)} ${scale(v).toFixed(1)}`);
        const lower = s.p10.map((v, i) => `${x(times[i]).toFixed(1)} ${scale(v).toFixed(1)}`).reverse();
        g.append(svg("path", { d: `M${upper.join("L")}L${lower.join("L")}Z`, fill: s.color, opacity: 0.14 }));
      }
    }
    for (const s of series) g.append(svg("path", { d: path(s.median), fill: "none", stroke: s.color, "stroke-width": 2, "stroke-linejoin": "round", "stroke-linecap": "round" }));

    const cursor = svg("g", { visibility: "hidden" });
    const hairline = svg("line", { class: "crosshair", y1: 0, y2: plot.height });
    const dots = series.map((s) => svg("circle", { class: "dot", r: 4, fill: s.color }));
    cursor.append(hairline, ...dots);
    g.append(cursor);
    let index = 0;
    const show = (i, pageX, pageY) => {
      index = i;
      cursor.setAttribute("visibility", "visible");
      hairline.setAttribute("x1", x(times[i]));
      hairline.setAttribute("x2", x(times[i]));
      const rows = series.flatMap((s, k) => {
        const value = s.median[i];
        dots[k].setAttribute("visibility", value === null ? "hidden" : "inherit");
        if (value !== null) {
          dots[k].setAttribute("cx", x(times[i]));
          dots[k].setAttribute("cy", scale(value));
        }
        const range = s.p10 && s.p90 ? ` (${format(s.p10[i])} to ${format(s.p90[i])})` : "";
        return [{ color: s.color, value: format(value), label: `${s.name}${range}` }];
      });
      const box = root.getBoundingClientRect();
      showTooltip(pageX ?? box.left + margin.left + x(times[i]), pageY ?? box.top + box.height / 2, xLabel(i), rows);
    };
    const hide = () => {
      cursor.setAttribute("visibility", "hidden");
      hideTooltip();
    };
    root.addEventListener("pointermove", (event) => {
      const at = event.clientX - root.getBoundingClientRect().left - margin.left;
      let best = 0;
      for (let i = 1; i < times.length; i++) if (Math.abs(x(times[i]) - at) < Math.abs(x(times[best]) - at)) best = i;
      show(best, event.clientX, event.clientY);
    });
    root.addEventListener("pointerleave", hide);
    root.addEventListener("focus", () => root.matches(":focus-visible") && show(index));
    root.addEventListener("blur", hide);
    root.addEventListener("keydown", (event) => {
      const move = { ArrowLeft: -1, ArrowRight: 1, PageUp: -10, PageDown: 10 }[event.key];
      if (!move) return;
      event.preventDefault();
      show(Math.min(times.length - 1, Math.max(0, index + move)));
    });
    return root;
  });
}

/** One row per milestone: a line from P10 to P90, a dot at the median and a tick at the target. */
export function milestoneChart(rows, color) {
  const rowHeight = 46;
  const height = rows.length * rowHeight + 28;
  const values = rows.flatMap((r) => [r.p90, r.median, r.p10, r.target]).filter((v) => v !== null);
  const max = Math.max(60, ...values) * 1.04;
  return responsive(height, (width) => {
    const plotWidth = width - 20;
    const x = (v) => 6 + (v / max) * plotWidth;
    const root = svg("svg", { width, height, role: "group", "aria-label": "Milestone times" });
    for (const tick of timeTicks(max, Math.max(3, plotWidth / 80))) {
      root.append(svg("line", { class: tick ? "grid" : "axis", x1: x(tick), x2: x(tick), y1: 4, y2: height - 24 }));
      const text = svg("text", { class: "tick", x: x(tick), y: height - 7, "text-anchor": tick ? (x(tick) > width - 16 ? "end" : "middle") : "start" });
      text.textContent = timeAxisLabel(tick, max);
      root.append(text);
    }
    rows.forEach((row, i) => {
      const top = i * rowHeight + 4;
      const y = top + 30;
      const g = svg("g", { class: "row", tabindex: "0", role: "img", "aria-label": `${row.name}: median ${formatMilestone(row.median)}${row.target ? `, target ${formatDuration(row.target)}` : ""}` });
      const name = svg("text", { class: "row-name", x: 6, y: top + 15 });
      name.textContent = row.name;
      const value = svg("tspan", { class: "row-value", dx: 8 });
      value.textContent = row.median === null ? (row.reached ? `reached by ${row.reached} of ${row.total}` : "not reached") : formatMilestone(row.median);
      name.append(value);
      g.append(svg("rect", { class: "row-hit", x: 0, y: top, width, height: rowHeight, rx: 6 }), name);
      const last = row.p90 ?? (row.p10 === null ? null : max / 1.04);
      if (row.p10 !== null && last !== null) g.append(svg("line", { x1: x(row.p10), x2: x(last), y1: y, y2: y, stroke: color, "stroke-width": 6, "stroke-linecap": "round", opacity: 0.32 }));
      if (row.target) g.append(svg("line", { class: "target", x1: x(row.target), x2: x(row.target), y1: y - 8, y2: y + 8 }));
      if (row.median !== null) g.append(svg("circle", { class: "dot", cx: x(row.median), cy: y, r: 5, fill: color }));
      withTooltip(g, row.name, [
        { value: formatMilestone(row.median), label: "median" },
        { value: row.p10 === null ? "Not reached" : `${formatMilestone(row.p10)} to ${formatMilestone(row.p90)}`, label: "P10 to P90" },
        { value: `${row.reached} of ${row.total}`, label: "players got there" },
        ...(row.target ? [{ value: formatDuration(row.target), label: "target" }] : []),
      ]);
      root.append(g);
    });
    return root;
  });
}

/** Ranked horizontal bars in one colour. */
export function barList(rows, { color, format = formatNumber, max = Math.max(...rows.map((r) => r.value), 1e-9) } = {}) {
  return el("div", { class: "bars" }, rows.map((row) =>
    withTooltip(
      el(
        "div",
        { class: "bar-row", tabindex: "0", role: "img", "aria-label": `${row.name}: ${format(row.value)}` },
        el("span", { class: "bar-name", text: row.name }),
        el("span", { class: "bar-track" }, el("span", { class: "bar", style: `width:${Math.max(0, (row.value / max) * 100)}%;background:${color}` })),
        el("span", { class: "bar-value", text: format(row.value) }),
      ),
      row.name,
      [{ value: format(row.value), label: row.detail ?? "" }],
    ),
  ));
}

/** One bar per row, split into named parts that share a legend. parts: [{ label, color, value }] */
export function splitBars(rows, { format = formatDuration } = {}) {
  return el("div", { class: "bars" }, rows.map((row) => {
    const total = row.parts.reduce((sum, part) => sum + part.value, 0);
    const shown = row.parts.filter((part) => part.value > 0);
    return withTooltip(
      el(
        "div",
        { class: "bar-row", tabindex: "0", role: "img", "aria-label": `${row.name}: ${shown.map((p) => `${p.label} ${format(p.value)}`).join(", ") || "none"}` },
        el("span", { class: "bar-name", text: row.name }),
        el("span", { class: "bar-track split" }, shown.map((part) => el("span", { class: "segment", style: `flex:${part.value / total} 0 0;background:${part.color}` }))),
        el("span", { class: "bar-value", text: total ? format(total) : "—" }),
      ),
      row.name,
      shown.length ? shown.map((part) => ({ value: format(part.value), label: `${part.label}, ${Math.round((part.value / total) * 100)}%`, color: part.color })) : [{ value: "None", label: "" }],
    );
  }));
}

/** Columns counting how many players fall in each time range. */
export function histogram(times, color, target) {
  const reached = times.filter((t) => t !== null);
  if (!reached.length) return el("p", { class: "empty", text: "No simulated player reached this." });
  let low = Math.min(...reached);
  let high = Math.max(...reached);
  if (high - low < 1) {
    low = Math.max(0, low - 30);
    high += 30;
  }
  const count = Math.min(24, Math.max(6, Math.ceil(Math.sqrt(reached.length) * 1.6)));
  const size = (high - low) / count;
  const bins = Array.from({ length: count }, (_, i) => ({ from: low + i * size, to: low + (i + 1) * size, players: 0 }));
  for (const t of reached) bins[Math.min(count - 1, Math.floor((t - low) / size))].players++;
  const most = Math.max(...bins.map((b) => b.players));
  const chart = responsive(204, (width, height) => {
    const margin = { top: 20, right: 8, bottom: 26, left: 34 };
    const plot = { width: width - margin.left - margin.right, height: height - margin.top - margin.bottom };
    const root = svg("svg", { width, height, role: "group", "aria-label": "Spread of unlock times" });
    const g = svg("g", { transform: `translate(${margin.left} ${margin.top})` });
    root.append(g);
    const ticks = niceTicks(0, most, 3).filter(Number.isInteger);
    const y = (v) => plot.height * (1 - v / Math.max(most, ticks.at(-1)));
    for (const tick of ticks) {
      const text = svg("text", { class: "tick", x: -8, y: y(tick) + 4, "text-anchor": "end" });
      text.textContent = tick;
      g.append(svg("line", { class: tick ? "grid" : "axis", x1: 0, x2: plot.width, y1: y(tick), y2: y(tick) }), text);
    }
    const slot = plot.width / count;
    const barWidth = Math.min(24, slot - 2);
    bins.forEach((bin, i) => {
      const left = i * slot + (slot - barWidth) / 2;
      const top = y(bin.players);
      const r = Math.min(4, barWidth / 2, plot.height - top);
      const column = svg("g", { class: "row", tabindex: "0", role: "img", "aria-label": `${formatDuration(bin.from)} to ${formatDuration(bin.to)}: ${bin.players} players` });
      column.append(svg("rect", { x: i * slot, y: 0, width: slot, height: plot.height, fill: "transparent" }));
      if (bin.players) column.append(svg("path", { d: `M${left} ${plot.height}V${top + r}q0 ${-r} ${r} ${-r}h${barWidth - 2 * r}q${r} 0 ${r} ${r}V${plot.height}Z`, fill: color }));
      g.append(withTooltip(column, `${formatDuration(bin.from)} to ${formatDuration(bin.to)}`, [{ value: String(bin.players), label: bin.players === 1 ? "player" : "players" }]));
    });
    if (target && target >= low && target <= high) {
      const at = ((target - low) / (high - low)) * plot.width;
      const right = at > plot.width - 90;
      const text = svg("text", { class: "tick", x: at + (right ? -6 : 6), y: 4, "text-anchor": right ? "end" : "start" });
      text.textContent = `Target ${formatDuration(target)}`;
      g.append(svg("line", { class: "target", x1: at, x2: at, y1: -6, y2: plot.height }), text);
    }
    for (const [value, at, anchor] of [[low, 0, "start"], [(low + high) / 2, plot.width / 2, "middle"], [high, plot.width, "end"]]) {
      const text = svg("text", { class: "tick", x: at, y: plot.height + 19, "text-anchor": anchor });
      text.textContent = formatDuration(value);
      g.append(text);
    }
    return root;
  });
  return el("div", {}, chart, el("details", { class: "table-view" }, el("summary", { text: "Show as table" }), table(["From", "To", { label: "Players", number: true }], bins.map((b) => [formatDuration(b.from), formatDuration(b.to), String(b.players)]))));
}

/** Two dots per row joined by a line, such as without and with an offer. */
export function dumbbellChart(rows, { baseColor, color, names: [first, second] }) {
  const rowHeight = 46;
  const height = rows.length * rowHeight + 28;
  const max = Math.max(60, ...rows.flatMap((r) => [r.before ?? 0, r.after ?? 0])) * 1.04;
  return responsive(height, (width) => {
    const x = (v) => 8 + (v / max) * (width - 24);
    const root = svg("svg", { width, height, role: "group", "aria-label": `Time to milestone: ${first} and ${second}` });
    for (const tick of timeTicks(max, Math.max(3, width / 80))) {
      const text = svg("text", { class: "tick", x: x(tick), y: height - 7, "text-anchor": tick ? (x(tick) > width - 16 ? "end" : "middle") : "start" });
      text.textContent = timeAxisLabel(tick, max);
      root.append(svg("line", { class: tick ? "grid" : "axis", x1: x(tick), x2: x(tick), y1: 4, y2: height - 24 }), text);
    }
    rows.forEach((row, i) => {
      const top = i * rowHeight + 4;
      const y = top + 30;
      const g = svg("g", { class: "row", tabindex: "0", role: "img", "aria-label": `${row.name}: ${first} ${formatMilestone(row.before)}, ${second} ${formatMilestone(row.after)}` });
      const name = svg("text", { class: "row-name", x: 8, y: top + 15 });
      name.textContent = row.name;
      const value = svg("tspan", { class: "row-value", dx: 8 });
      value.textContent = row.after === null ? "not reached" : formatMilestone(row.after);
      name.append(value);
      g.append(svg("rect", { class: "row-hit", x: 0, y: top, width, height: rowHeight, rx: 6 }), name);
      if (row.before !== null && row.after !== null) g.append(svg("line", { x1: x(row.before), x2: x(row.after), y1: y, y2: y, stroke: color, "stroke-width": 2 }));
      if (row.before !== null) g.append(svg("circle", { class: "dot", cx: x(row.before), cy: y, r: 5, fill: baseColor }));
      if (row.after !== null) g.append(svg("circle", { class: "dot", cx: x(row.after), cy: y, r: 5, fill: color }));
      root.append(withTooltip(g, `${row.name}: ${row.milestone}`, [{ value: formatMilestone(row.before), label: first, color: baseColor }, { value: formatMilestone(row.after), label: second, color }]));
    });
    return root;
  });
}

/** The skill tree in columns, from first skills to last. `share` adds how many players took each. */
export function skillTree(skills, share = null) {
  const byId = new Map(skills.map((s) => [s.id, s]));
  const depth = new Map();
  const depthOf = (id, trail = new Set()) => {
    if (depth.has(id)) return depth.get(id);
    if (trail.has(id) || !byId.has(id)) return 0;
    const parents = byId.get(id).requires;
    const value = parents.length ? 1 + Math.max(...parents.map((p) => depthOf(p, new Set([...trail, id])))) : 0;
    depth.set(id, value);
    return value;
  };
  const columns = [];
  for (const skill of skills) (columns[depthOf(skill.id)] ??= []).push(skill);
  const box = { width: 132, height: 48, gapX: 34, gapY: 14 };
  const rows = Math.max(...columns.map((c) => c?.length ?? 0));
  const width = columns.length * (box.width + box.gapX) - box.gapX + 4;
  const height = rows * (box.height + box.gapY) - box.gapY + 4;
  const place = new Map();
  columns.forEach((column, c) => {
    const offset = ((rows - column.length) * (box.height + box.gapY)) / 2;
    column.forEach((skill, r) => place.set(skill.id, { x: 2 + c * (box.width + box.gapX), y: 2 + offset + r * (box.height + box.gapY) }));
  });
  const root = svg("svg", { width, height, role: "img", "aria-label": `Skill tree with ${skills.length} skills` });
  for (const skill of skills) {
    const to = place.get(skill.id);
    for (const parent of skill.requires) {
      const from = place.get(parent);
      if (!from) continue;
      const [x1, y1, x2, y2] = [from.x + box.width, from.y + box.height / 2, to.x, to.y + box.height / 2];
      root.append(svg("path", { class: skill.requiresMode === "any" ? "link any" : "link", d: `M${x1} ${y1}C${x1 + 18} ${y1} ${x2 - 18} ${y2} ${x2} ${y2}` }));
    }
  }
  for (const skill of skills) {
    const { x, y } = place.get(skill.id);
    const locked = skills.some((o) => o.excludes.includes(skill.id)) || skill.excludes.length > 0;
    const g = svg("g", { class: `skill${locked ? " exclusive" : ""}` });
    const label = (text, dy, cls) => {
      const node = svg("text", { x: x + 10, y: y + dy, class: cls });
      node.textContent = text.length > 18 ? `${text.slice(0, 17)}…` : text;
      return node;
    };
    const taken = share?.get(skill.id);
    g.append(svg("rect", { x, y, width: box.width, height: box.height, rx: 8 }), label(skill.name, 20, "skill-name"), label(taken === undefined ? `${formatNumber(skill.cost)} ${skill.currency === "cash" ? "cash" : skill.cost === 1 ? "point" : "points"}${locked ? " · choice" : ""}` : `${Math.round(taken * 100)}% of players`, 37, "skill-cost"));
    if (taken !== undefined) g.append(svg("rect", { x: x + 1, y: y + box.height - 4, width: Math.max(0, (box.width - 2) * taken), height: 3, rx: 1.5, class: "skill-share" }));
    root.append(g);
  }
  return el("div", { class: "tree", tabindex: "0", role: "region", "aria-label": "Skill tree" }, root);
}
