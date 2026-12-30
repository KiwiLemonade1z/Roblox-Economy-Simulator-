import { DEFAULT_LEVERS } from "../analysis/balance.js";
import { DEVELOPER_SHARE, branchGroups } from "../analysis/compare.js";
import { findInsights } from "../analysis/insights.js";
import { STATUS_LABELS, formatDuration, formatMilestone, formatNumber, formatPercent } from "../report/format.js";
import { barList, dumbbellChart, figure, histogram, lineChart, milestoneChart, skillTree, splitBars } from "./charts.js";
import { el, table } from "./dom.js";

export const TABS = [
  { id: "overview", label: "Overview" },
  { id: "progress", label: "Progress" },
  { id: "money", label: "Money" },
  { id: "operations", label: "Operations" },
  { id: "offers", label: "Offers" },
  { id: "balance", label: "Balance" },
  { id: "timeline", label: "Timeline" },
  { id: "export", label: "Export" },
];

const C = { one: "var(--series-1)", two: "var(--series-2)", three: "var(--series-3)", four: "var(--series-4)", quiet: "var(--quiet)" };
const SEVERITY = { high: ["!", "Fix first"], medium: ["!", "Worth a look"], low: ["i", "Note"], good: ["✓", "Good"] };
const ICONS = { "on-target": "✓", fast: "↑", slow: "↓", "not-reached": "✕" };

const badge = (status) => (status ? el("span", { class: `badge ${status}` }, el("span", { "aria-hidden": "true", text: ICONS[status] }), STATUS_LABELS[status]) : document.createTextNode("—"));
const tile = (label, value, detail) => el("div", { class: "tile" }, el("span", { class: "tile-label", text: label }), el("strong", { class: "tile-value", text: value }), detail ? el("span", { class: "tile-detail", text: detail }) : null);
const range = (summary, format) => `${format(summary.p10)} to ${format(summary.p90)}`;
const grid = (...children) => el("div", { class: "results-grid" }, children);
const milestonesOf = (result) => [...result.businesses.slice(1), ...(result.scenario.rebirth.enabled ? [result.firstRebirth] : [])];
const clockName = (result) => (result.targetClock === "playtime" ? "time played" : "elapsed time");

/** Build one results tab. `view` holds the results, saved view choices and actions. */
export function renderTab(tab, view) {
  return { overview, progress, money, operations, offers, balance, timeline, export: exports }[tab](view);
}

function overview({ result }) {
  const items = milestonesOf(result);
  const targets = items.filter((m) => m.status);
  const met = targets.filter((m) => m.status === "on-target").length;
  const insights = findInsights(result);
  const urgent = insights.filter((i) => i.severity === "high").length;
  return grid(
    el(
      "div",
      { class: "tiles" },
      tile("Targets met", targets.length ? `${met} of ${targets.length}` : "None set", targets.length ? `within ${formatPercent(result.scenario.simulation.targetTolerance)}` : "Add target times to businesses"),
      result.scenario.rebirth.enabled ? tile("First rebirth", formatMilestone(result.firstRebirth[result.targetClock].median), result.firstRebirth.reached ? range(result.firstRebirth[result.targetClock], formatMilestone) : null) : tile("Lifetime revenue", formatNumber(result.final.earned.median), range(result.final.earned, formatNumber)),
      tile("Income at the end", `${formatNumber(result.final.netPerSecond.median)}/s`, `${range(result.final.netPerSecond, formatNumber)}`),
      tile("Time played", formatDuration(result.final.playtimeSeconds.median), `over ${formatDuration(result.durationSeconds)}`),
    ),
    el(
      "section",
      { class: "card" },
      el("div", { class: "card-head" }, el("div", {}, el("h3", { text: "What to look at" }), el("p", { class: "note", text: urgent ? `${urgent} ${urgent === 1 ? "problem" : "problems"} to fix first.` : "No urgent problems." }))),
      insights.length
        ? el("ul", { class: "insights" }, insights.map((i) => el("li", { class: i.severity }, el("span", { class: "insight-icon", title: SEVERITY[i.severity][1], "aria-hidden": "true", text: SEVERITY[i.severity][0] }), el("div", {}, el("strong", {}, el("span", { class: "sr-only", text: `${SEVERITY[i.severity][1]}: ` }), i.title), el("p", { text: i.detail }), i.suggestion ? el("p", { class: "suggestion", text: i.suggestion }) : null))))
        : el("p", { class: "empty", text: "Nothing stands out in this run." }),
    ),
    milestoneFigure(result, items),
  );
}

function milestoneFigure(result, items) {
  if (!items.length) return el("section", { class: "card" }, el("p", { class: "empty", text: "Add a second business or turn on rebirths to see milestones." }));
  const clock = result.targetClock;
  return figure({
    title: "When players reach each milestone",
    note: `In ${clockName(result)}, across ${result.trials} simulated players.`,
    legend: [{ label: "Median", color: C.one, shape: "dot" }, { label: "P10 to P90", color: C.one, shape: "band" }, ...(items.some((m) => m.targetHours > 0) ? [{ label: "Target", color: "var(--text-2)", shape: "tick" }] : [])],
    chart: milestoneChart(items.map((m) => ({ name: m.name, ...m[clock], total: result.trials, target: m.targetHours > 0 ? m.targetHours * 3600 : null })), C.one),
    tableView: table(
      ["Milestone", { label: "Median", number: true }, { label: "P10", number: true }, { label: "P90", number: true }, { label: "Reached", number: true }, { label: "Target", number: true }, "Status"],
      items.map((m) => [m.name, formatMilestone(m[clock].median), formatMilestone(m[clock].p10), formatMilestone(m[clock].p90), `${m.reached}/${result.trials}`, m.targetHours > 0 ? formatDuration(m.targetHours * 3600) : "—", badge(m.status)]),
    ),
  });
}

function progress(view) {
  const { result, choices, rerender } = view;
  const items = milestonesOf(result);
  const waiting = [["cash", "Saving cash", C.one], ["rebirths", "Rebirths", C.two], ["skills", "Skills", C.three], ["earnings", "Lifetime earnings", C.four]];
  const later = result.businesses.slice(1);
  const parts = grid();
  parts.append(
    el("section", { class: "card" }, el("h3", { text: "Milestones" }), table(
      ["Milestone", { label: "Median", number: true }, { label: "95% range of the median", number: true }, { label: "Reached", number: true }, { label: "Target", number: true }, "Status"],
      items.map((m) => {
        const s = m[result.targetClock];
        return [m.name, formatMilestone(s.median), s.medianInterval ? range({ p10: s.medianInterval[0], p90: s.medianInterval[1] }, formatMilestone) : "—", `${m.reached}/${result.trials}`, m.targetHours > 0 ? formatDuration(m.targetHours * 3600) : "—", badge(m.status)];
      }),
    )),
  );
  if (later.length) {
    const rows = later.map((b) => ({ name: b.name, parts: waiting.map(([key, label, color]) => ({ label, color, value: b.blockedSeconds[key] })) }));
    const used = waiting.filter(([key]) => later.some((b) => b.blockedSeconds[key] > 0));
    parts.append(figure({
      title: "What players wait for",
      note: "Elapsed time between a business becoming next in line and being bought, averaged over players.",
      legend: used.map(([, label, color]) => ({ label, color, shape: "box" })),
      chart: splitBars(rows),
      tableView: table(["Business", ...waiting.map(([, label]) => ({ label, number: true }))], rows.map((r) => [r.name, ...r.parts.map((p) => formatDuration(p.value))])),
    }));
  }
  if (items.length) {
    const chosen = items.find((m) => m.name === choices.histogram) ?? items[0];
    parts.append(el(
      "section",
      { class: "card" },
      el("div", { class: "card-head" }, el("div", {}, el("h3", { text: "How much players differ" }), el("p", { class: "note", text: `Players grouped by when they reached ${chosen.name}.` })), el("select", { "aria-label": "Milestone", onchange: (event) => { choices.histogram = event.target.value; rerender(); } }, items.map((m) => el("option", { value: m.name, text: m.name, selected: m === chosen })))),
      histogram(chosen.times, C.one, chosen.targetHours > 0 ? chosen.targetHours * 3600 : null),
    ));
  }
  const rebirths = result.rebirthTimes.filter((r) => r.median !== null);
  if (rebirths.length > 1)
    parts.append(figure({
      title: "Time of each rebirth",
      note: "A curve that bends up sharply means rebirths are getting much slower.",
      chart: lineChart({ label: "Time of each rebirth", times: rebirths.map((_, i) => i + 1), xAxis: "count", yAxis: "time", xLabel: (i) => `Rebirth ${i + 1}`, format: formatDuration, series: [{ name: "Median", color: C.one, median: rebirths.map((r) => r.median) }] }),
      tableView: table([{ label: "Rebirth" }, { label: "Median", number: true }, { label: "P10", number: true }, { label: "P90", number: true }], rebirths.map((r, i) => [String(i + 1), formatDuration(r.median), formatDuration(r.p10), formatDuration(r.p90)])),
    }));
  return parts;
}

const seriesTable = (result, keys) => {
  const rows = [];
  for (let i = 0; i <= 160; i += 8) rows.push([formatDuration(result.series.time[i]), ...keys.map(([key]) => formatNumber(result.series[key].median[i]))]);
  return table(["Elapsed time", ...keys.map(([, label]) => ({ label, number: true }))], rows);
};

function money(view) {
  const { result, choices, rerender } = view;
  const { series, ledger } = result;
  const log = choices.log ?? true;
  const toggle = el("label", { class: "switch" }, el("input", { type: "checkbox", checked: log, onchange: (event) => { choices.log = event.target.checked; rerender(); } }), "Log scale");
  const spending = [["Given up in rebirths", ledger.rebirths], ["Upgrades", ledger.upgrades], ["Businesses", ledger.businesses], ["Machines", ledger.machines], ["Hiring", ledger.employees], ["Wages", ledger.wages], ["Overhead and upkeep", ledger.upkeep], ["Tax", ledger.tax], ["Cash skills", ledger.skills]].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  const band = [{ label: "Median", color: C.one }, { label: "P10 to P90", color: C.one, shape: "band" }];
  return grid(
    figure({ title: "Cash held", note: "Drops are purchases and rebirths.", legend: band, controls: toggle, chart: lineChart({ label: "Cash held over time", times: series.time, log, series: [{ name: "Cash", color: C.one, ...series.cash }] }), tableView: seriesTable(result, [["cash", "Median cash"]]) }),
    figure({
      title: "Income and running costs per second",
      note: "Median player, while playing. Running costs are wages, upkeep, overhead and tax.",
      legend: [{ label: "Revenue", color: C.one }, { label: "Running costs", color: C.two }],
      chart: lineChart({ label: "Revenue and running costs", times: series.time, log, series: [{ name: "Revenue", color: C.one, median: series.revenue.median }, { name: "Running costs", color: C.two, median: series.expenses.median }] }),
      tableView: seriesTable(result, [["revenue", "Revenue per second"], ["expenses", "Running costs per second"], ["net", "Net per second"]]),
    }),
    figure({
      title: "Where the money went",
      note: `Average per player, out of ${formatNumber(ledger.revenue)} revenue.${ledger.unpaid > 0 ? ` ${formatNumber(ledger.unpaid)} of bills went unpaid.` : ""}`,
      chart: spending.length ? barList(spending.map(([name, value]) => ({ name, value, detail: ledger.revenue > 0 ? `${formatPercent(value / ledger.revenue, 1)} of revenue` : "" })), { color: C.one }) : el("p", { class: "empty", text: "Nothing was bought." }),
      tableView: table(["Item", { label: "Average", number: true }, { label: "Share of revenue", number: true }], spending.map(([name, value]) => [name, formatNumber(value), ledger.revenue > 0 ? formatPercent(value / ledger.revenue, 1) : "—"])),
    }),
  );
}

function operations({ result }) {
  const { scenario, owned } = result;
  const limits = [["machines", "Machine output", C.one], ["labour", "Not enough staff", C.two], ["demand", "Customer demand", C.three]];
  const producing = result.businesses.filter((b) => Object.values(b.limitedSeconds).some((v) => v > 0));
  const parts = grid(
    figure({
      title: "Revenue by business",
      note: "Average per player over the whole run.",
      chart: barList(result.businesses.map((b) => ({ name: b.name, value: b.averageRevenue, detail: result.ledger.revenue > 0 ? `${formatPercent(b.averageRevenue / result.ledger.revenue, 1)} of revenue` : "" })), { color: C.one }),
      tableView: table(["Business", { label: "Average revenue", number: true }], result.businesses.map((b) => [b.name, formatNumber(b.averageRevenue)])),
    }),
  );
  if (producing.length) {
    const rows = producing.map((b) => ({ name: b.name, parts: limits.map(([key, label, color]) => ({ label, color, value: b.limitedSeconds[key] })) }));
    parts.append(figure({ title: "What limits production", note: "Play time spent with each limit. Customer demand means extra machines were wasted.", legend: limits.map(([, label, color]) => ({ label, color, shape: "box" })), chart: splitBars(rows), tableView: table(["Business", ...limits.map(([, label]) => ({ label, number: true }))], rows.map((r) => [r.name, ...r.parts.map((p) => formatDuration(p.value))])) }));
  }
  const bought = [["Upgrades", owned.upgrades], ["Staff", owned.employees], ["Machines", owned.equipment]].filter(([, list]) => list.length);
  if (bought.length)
    parts.append(el("section", { class: "card" }, el("h3", { text: "What players own at the end" }), el("p", { class: "note", text: "Average per player, against the most they can own." }), bought.map(([title, list]) => el("div", {}, el("h4", { text: title }), barList(list.map((item) => ({ name: item.name, value: item.max ? item.average / item.max : 0, detail: `${formatNumber(item.average)} of ${item.max}` })), { color: C.one, max: 1, format: (v) => formatPercent(v) })))));
  if (owned.skills.length)
    parts.append(el("section", { class: "card" }, el("h3", { text: "Skills players chose" }), el("p", { class: "note", text: "Share of players who own each skill at the end." }), skillTree(scenario.skills, new Map(owned.skills.map((s) => [s.id, s.share]))), el("details", { class: "table-view" }, el("summary", { text: "Show as table" }), table(["Skill", { label: "Players", number: true }], owned.skills.map((s) => [s.name, formatPercent(s.share)])))));
  return parts;
}

/** A button that runs a worker task, and its progress while it runs. */
function runButton(view, task, label, options) {
  const busy = view.tasks[task]?.progress !== undefined;
  return el("div", { class: "run-row" }, el("button", { type: "button", class: "primary", disabled: busy, text: busy ? "Working…" : label, onclick: () => view.runTask(task, options?.()) }), busy ? el("progress", { max: 1, value: view.tasks[task].progress, "aria-label": "Progress" }) : null, busy ? el("button", { type: "button", class: "ghost", text: "Stop", onclick: () => view.stopTask(task) }) : null);
}
const staleNote = (view, task) => (view.tasks[task]?.stale ? el("p", { class: "note stale", text: "The scenario has changed since this ran. Run it again to update." }) : null);
const taskError = (view, task) => (view.tasks[task]?.error ? el("p", { class: "error", role: "alert", text: view.tasks[task].error }) : null);

function comparison(data, { withPrice }) {
  const names = withPrice ? ["Without", "With"] : ["Player's own choice", "This branch"];
  const rows = data.variants.filter((v) => v.headline).map((v) => ({ name: v.name, milestone: v.headline.name, before: v.headline.before, after: v.headline.after }));
  return [
    rows.length ? figure({ title: `Time to ${new Set(rows.map((r) => r.milestone)).size === 1 ? rows[0].milestone : "the last shared milestone"}`, note: `In ${clockName(data.baseline)}. The same simulated players are used each time.`, legend: [{ label: names[0], color: C.quiet, shape: "dot" }, { label: names[1], color: C.one, shape: "dot" }], chart: dumbbellChart(rows, { baseColor: C.quiet, color: C.one, names }) }) : null,
    el("section", { class: "card" }, el("h3", { text: "Details" }), table(
      ["Option", ...(withPrice ? [{ label: "Robux", number: true }, { label: "You receive", number: true }] : []), { label: "Speed", number: true }, { label: "Lifetime revenue", number: true }, { label: "Extra rebirths", number: true }, ...(withPrice ? [{ label: "Hours saved per 100 Robux", number: true }] : [])],
      data.variants.map((v) => [v.alreadyOwned ? `${v.name} (already owned)` : v.name, ...(withPrice ? [String(v.priceRobux), String(Math.floor(v.developerRobux))] : []), v.speedup === null ? "—" : `${v.speedup.toFixed(2)}×`, v.earnedRatio === null ? "—" : `${v.earnedRatio.toFixed(2)}×`, formatNumber(v.rebirthsGained), ...(withPrice ? [v.hoursSavedPer100Robux === null ? "—" : formatNumber(v.hoursSavedPer100Robux)] : [])]),
    )),
  ];
}

function offers(view) {
  const { scenario } = view.result;
  const parts = grid();
  parts.append(el("section", { class: "card" }, el("h3", { text: "Gamepasses and boosts" }), el("p", { class: "note", text: scenario.offers.length ? `See how much faster each offer makes players. You receive assumes Roblox keeps ${formatPercent(1 - DEVELOPER_SHARE)}. This does not predict sales.` : "Add an offer in the editor to compare it here." }), scenario.offers.length ? runButton(view, "offers", "Compare offers") : null, staleNote(view, "offers"), taskError(view, "offers")));
  if (view.tasks.offers?.result) parts.append(...comparison(view.tasks.offers.result, { withPrice: true }).filter(Boolean));
  const branches = branchGroups(scenario.skills);
  if (branches.length) {
    parts.append(el("section", { class: "card" }, el("h3", { text: "Skill branches" }), el("p", { class: "note", text: "Make every player take each side of a choice in the skill tree. Close results mean the choice is fair." }), runButton(view, "branches", "Compare branches"), staleNote(view, "branches"), taskError(view, "branches")));
    if (view.tasks.branches?.result) parts.append(...comparison(view.tasks.branches.result, { withPrice: false }).filter(Boolean));
  }
  return parts;
}

const LEVERS = { rebirthRequirement: "Rebirths required", businessCost: "Business prices", businessIncome: "Business income", rebirthCost: "Rebirth price" };

function balance(view) {
  const { choices } = view;
  choices.levers ??= { ...DEFAULT_LEVERS };
  const data = view.tasks.balance?.result;
  const hasTargets = view.scenario.businesses.slice(1).some((b) => b.targetHours > 0) || (view.scenario.rebirth.enabled && view.scenario.rebirth.targetHours > 0);
  const parts = grid(el(
    "section",
    { class: "card" },
    el("h3", { text: "Automatic balancing" }),
    el("p", { class: "note", text: hasTargets ? "Searches for settings that make each target land on time. Nothing changes until you apply the result." : "Set a target time on a business, or on the first rebirth, to use this." }),
    el("div", { class: "chips", role: "group", "aria-label": "Settings it may change" }, el("span", { class: "label", text: "May change" }), Object.entries(LEVERS).map(([key, label]) => el("label", { class: "chip" }, el("input", { type: "checkbox", checked: choices.levers[key], onchange: (event) => { choices.levers[key] = event.target.checked; } }), label))),
    hasTargets ? runButton(view, "balance", "Find a better balance", () => ({ levers: { ...choices.levers } })) : null,
    staleNote(view, "balance"),
    taskError(view, "balance"),
  ));
  if (data) {
    parts.append(el(
      "section",
      { class: "card" },
      el("div", { class: "card-head" }, el("div", {}, el("h3", { text: data.improved ? `${data.met} of ${data.total} targets met` : "No better settings found" }), el("p", { class: "note", text: data.improved ? (data.met < data.total ? "Some targets are still off. Try allowing more changes, or adjust the targets." : "Checked on different players from the ones used to search.") : `${data.met} of ${data.total} targets are met with the current settings.` })), data.improved ? el("button", { type: "button", class: "primary", disabled: Boolean(view.tasks.balance.stale), text: "Apply changes", onclick: () => view.applyScenario(data.scenario, "Applied the balanced settings.") }) : null),
      table(["Target", { label: "Goal", number: true }, { label: "Before", number: true }, { label: "After", number: true }, "Status"], data.goals.map((g) => [g.name, formatDuration(g.targetHours * 3600), formatMilestone(g.before), formatMilestone(g.after), badge(g.afterStatus)])),
      data.changes.length ? el("h4", { text: "Changes" }) : null,
      data.changes.length ? table(["Item", "Setting", { label: "Before", number: true }, { label: "After", number: true }], data.changes.map((c) => [c.name, c.setting, formatNumber(c.before), formatNumber(c.after)])) : null,
    ));
  }
  return parts;
}

const EVENT_LABELS = { business: "Unlock", rebirth: "Rebirth", upgrade: "Upgrade", employee: "Hire", machine: "Machine", skill: "Skill", layoff: "Layoff" };

function timeline(view) {
  const { result, choices, rerender } = view;
  const { events, eventCount } = result.firstPlayer;
  const filter = choices.events ?? "all";
  const shown = events.filter((e) => filter === "all" || e.type === filter);
  const limit = choices.eventLimit ?? 100;
  const kinds = [...new Set(events.map((e) => e.type))];
  return grid(el(
    "section",
    { class: "card" },
    el("div", { class: "card-head" }, el("div", {}, el("h3", { text: "One player, step by step" }), el("p", { class: "note", text: `Everything the first simulated player bought. ${eventCount} events in total${eventCount > events.length ? `, of which the first ${events.length} are kept` : ""}.` })), el("select", { "aria-label": "Show", onchange: (event) => { choices.events = event.target.value; choices.eventLimit = 100; rerender(); } }, el("option", { value: "all", text: "Everything", selected: filter === "all" }), kinds.map((k) => el("option", { value: k, text: EVENT_LABELS[k], selected: k === filter })))),
    shown.length ? table(["Elapsed", { label: "Played", number: true }, "Type", "What", { label: "Cost", number: true }, { label: "Cash after", number: true }], shown.slice(0, limit).map((e) => [formatDuration(e.time), formatDuration(e.playtime), EVENT_LABELS[e.type], e.name, formatNumber(e.cost), formatNumber(e.cashAfter)])) : el("p", { class: "empty", text: "This player never bought anything." }),
    shown.length > limit ? el("button", { type: "button", class: "secondary", text: `Show more (${shown.length - limit} left)`, onclick: () => { choices.eventLimit = limit + 300; rerender(); } }) : null,
  ));
}

function exports(view) {
  const row = (title, note, kind, extra) => el("div", { class: "export-row" }, el("div", {}, el("h4", { text: title }), el("p", { class: "note", text: note })), el("div", { class: "actions" }, extra ?? null, el("button", { type: "button", class: "secondary", "aria-label": `Download ${title}`, text: "Download", onclick: () => view.download(kind) })));
  const copy = (title, kind) => el("button", { type: "button", class: "ghost", "aria-label": `Copy ${title}`, text: "Copy", onclick: () => view.copy(kind) });
  return grid(el(
    "section",
    { class: "card" },
    el("h3", { text: "Take it with you" }),
    row("Scenario (JSON)", "Every setting. Import it again later or share it.", "scenario"),
    row("Report (Markdown)", "Findings, milestones and totals for a design doc or pull request.", "report", copy("Report (Markdown)", "report")),
    row("Roblox module (Luau)", "A ModuleScript with your prices, formulas and items. It has no game logic.", "luau", copy("Roblox module (Luau)", "luau")),
    row("Results (JSON)", "Full numbers behind every chart.", "results"),
    row("Time series (CSV)", "Cash, income, rebirths and businesses over time.", "csv"),
  ));
}
