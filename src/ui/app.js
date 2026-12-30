import { ScenarioError, loadScenario, normaliseScenario, validateScenario } from "../model/schema.js";
import { luauModule } from "../report/luau.js";
import { markdownReport, resultJson, seriesCsv } from "../report/markdown.js";
import { el } from "./dom.js";
import { SECTIONS, renderSection } from "./editor.js";
import { TABS, renderTab } from "./results.js";

const EXAMPLES = [
  ["restaurant-empire", "Restaurant empire"],
  ["rebirth-simulator", "Rebirth simulator"],
  ["idle-factory", "Idle factory"],
  ["cash-crunch", "Cash crunch"],
  ["tycoon", "Simple tycoon (v1)"],
];
const STORAGE_KEY = "roblox-economy-simulator";
const AUTO_RUN_DELAY = 450;
const $ = (id) => document.getElementById(id);

const app = {
  scenario: null,
  result: null,
  section: "setup",
  tab: "overview",
  issues: [],
  openItems: new Set(),
  openAdvanced: new Set(),
  choices: {},
  tasks: {},
  autoRun: true,
};

// ---- Saving. Storage can be blocked, so failures are ignored. ----
const store = {
  read() {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEY));
    } catch {
      return null;
    }
  },
  write(value) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
    } catch {
      // Private browsing or a full disk. The page still works.
    }
  },
};
let saveTimer;
const save = () => {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => store.write({ scenario: app.scenario, autoRun: app.autoRun }), 300);
};

// ---- Messages ----
let toastTimer;
function toast(message, undo = null) {
  const box = $("toast");
  const close = () => { box.hidden = true; };
  const button = (text, onclick, props = {}) => el("button", { type: "button", class: "ghost small", text, onclick, ...props });
  const actions = [button("✕", close, { "aria-label": "Dismiss" })];
  if (undo) actions.unshift(button("Undo", () => { close(); undo(); }));
  box.replaceChildren(el("span", { text: message }), ...actions);
  box.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(close, undo ? 10000 : 5000);
}
function status(text, kind = "") {
  $("status").textContent = text;
  $("status").className = `status ${kind}`;
}

// ---- Background work ----
const workers = {};
function startWorker(kind, message, { onProgress, onDone }) {
  workers[kind]?.terminate();
  const worker = new Worker(new URL("../worker.js", import.meta.url), { type: "module" });
  workers[kind] = worker;
  const finish = (data) => {
    if (workers[kind] !== worker) return;
    worker.terminate();
    delete workers[kind];
    onDone(data);
  };
  worker.onmessage = ({ data }) => ("progress" in data ? onProgress?.(data.progress) : finish(data));
  worker.onerror = () => finish({ error: "The simulation could not start. Reload the page and try again." });
  worker.postMessage(message);
}

let runTimer;
function scheduleRun() {
  clearTimeout(runTimer);
  if (app.issues.length) {
    // A run already under way used the older, valid settings. Its result would be out of date.
    workers.simulate?.terminate();
    delete workers.simulate;
    $("results").classList.add("outdated");
    $("run").disabled = false;
    return;
  }
  $("results").classList.add("outdated");
  if (app.autoRun) runTimer = setTimeout(run, AUTO_RUN_DELAY);
  else status("Settings changed. Run to update the results.");
}

function run() {
  clearTimeout(runTimer);
  check();
  if (app.issues.length) {
    showFirstIssue();
    return;
  }
  const started = performance.now();
  status("Running…", "busy");
  $("results").classList.add("outdated");
  startWorker("simulate", { task: "simulate", scenario: app.scenario }, {
    onProgress: (p) => status(`Running… ${Math.round(p * 100)}%`, "busy"),
    onDone: ({ result, error }) => {
      if (error) {
        status(error, "bad");
        return;
      }
      app.result = result;
      $("results").classList.remove("outdated");
      const seconds = (performance.now() - started) / 1000;
      status(`${result.trials} players simulated in ${seconds < 0.1 ? "under 0.1" : seconds.toFixed(1)} s.${result.warnings.length ? ` ${result.warnings.length} ${result.warnings.length === 1 ? "warning" : "warnings"}: ${result.warnings[0].message}` : ""}`, result.warnings.length ? "warn" : "");
      renderResults();
    },
  });
}

function runTask(task, options = {}) {
  if (app.issues.length) return showFirstIssue();
  app.tasks[task] = { ...app.tasks[task], progress: 0, error: null };
  renderResults();
  startWorker(task, { task, scenario: app.scenario, options }, {
    onProgress: (progress) => {
      if (app.tasks[task]) app.tasks[task].progress = progress;
      const bar = document.querySelector(`[data-tab-body] progress`);
      if (bar) bar.value = progress;
    },
    onDone: ({ result, error }) => {
      app.tasks[task] = error ? { error } : { result, stale: app.tasks[task]?.changed };
      renderResults();
    },
  });
}
function stopTask(task) {
  workers[task]?.terminate();
  delete workers[task];
  app.tasks[task] = app.tasks[task]?.result ? { result: app.tasks[task].result, stale: app.tasks[task].stale } : undefined;
  renderResults();
}

// ---- Editing ----
function check() {
  app.issues = validateScenario(app.scenario).errors;
  showIssues();
}

function sectionOf(path) {
  const top = path.split(".")[0];
  return SECTIONS.find((s) => s.list === top || s.paths?.includes(top)) ?? SECTIONS[0];
}

function showIssues() {
  for (const button of $("sections").children) {
    const count = app.issues.filter((issue) => sectionOf(issue.path).id === button.dataset.section).length;
    button.classList.toggle("has-issue", count > 0);
    button.querySelector(".issue-count").textContent = count ? `${count} to fix` : "";
  }
  for (const node of $("editor").querySelectorAll(".field-error")) node.remove();
  for (const node of $("editor").querySelectorAll("[aria-invalid]")) node.removeAttribute("aria-invalid");
  for (const issue of app.issues) {
    // Effects report problems on one part of a row, so fall back to the row itself.
    const field = $("editor").querySelector(`[data-path="${CSS.escape(issue.path)}"]`) ?? $("editor").querySelector(`[data-path="${CSS.escape(issue.path.replace(/\.[a-z]+$/i, ""))}"]`);
    if (!field) continue;
    field.querySelector("input, select, textarea")?.setAttribute("aria-invalid", "true");
    field.append(el("p", { class: "field-error error", text: issue.message }));
  }
  $("scenario-name").toggleAttribute("aria-invalid", app.issues.some((i) => i.path === "name"));
  if (app.issues.length) status(`${app.issues.length === 1 ? "1 setting needs" : `${app.issues.length} settings need`} fixing: ${app.issues[0].message}`, "bad");
}

function showFirstIssue() {
  const [issue] = app.issues;
  if (issue.path === "name") return $("scenario-name").focus();
  const parts = issue.path.split(".");
  const item = app.scenario[parts[0]]?.[Number(parts[1])];
  if (item?.id) {
    app.openItems.add(`${parts[0]}:${item.id}`);
    app.openAdvanced.add(`${parts[0]}.${parts[1]}`);
  }
  showView("edit");
  selectSection(sectionOf(issue.path).id);
  $("editor").querySelector("[aria-invalid]")?.focus();
}

function changed() {
  for (const [name, task] of Object.entries(app.tasks)) {
    if (!task) continue;
    if (task.result) task.stale = true;
    if (workers[name]) task.changed = true;
  }
  check();
  if (!app.issues.length && $("status").classList.contains("bad")) status("");
  save();
  updateCounts();
  scheduleRun();
}

const editorContext = {
  get scenario() { return app.scenario; },
  openItems: app.openItems,
  openAdvanced: app.openAdvanced,
  changed,
  structure: ({ focus } = {}) => {
    // Rebuilding removes the control being used, so put focus back where it was.
    const active = document.activeElement?.closest("[data-path]")?.dataset.path;
    renderEditor();
    if (focus) $("editor").querySelector(`[data-item="${focus}"] input[type=text]`)?.focus();
    else if (active) $("editor").querySelector(`[data-path="${CSS.escape(active)}"] :is(input, select, textarea)`)?.focus();
  },
  replace: (edit, message) => {
    const next = structuredClone(app.scenario);
    edit(next);
    setScenario(next, message);
  },
};

/** Swap in a different scenario, with a way back. */
function setScenario(next, message = null, { fresh = false } = {}) {
  const previous = app.scenario;
  app.scenario = next;
  if (fresh) {
    app.openItems.clear();
    for (const task of Object.keys(app.tasks)) {
      workers[task]?.terminate();
      delete workers[task];
      delete app.tasks[task];
    }
  }
  $("scenario-name").value = next.name;
  renderEditor();
  changed();
  if (message) toast(message, previous ? () => setScenario(previous, null, { fresh }) : null);
  if (app.result) renderResults();
}

function renderEditor() {
  const body = $("editor");
  const { scrollTop } = body;
  body.replaceChildren(renderSection(app.section, editorContext));
  body.scrollTop = scrollTop;
  showIssues();
}

function selectSection(id) {
  app.section = id;
  for (const button of $("sections").children) button.setAttribute("aria-current", button.dataset.section === id ? "true" : "false");
  $("editor").scrollTop = 0;
  renderEditor();
}
function updateCounts() {
  for (const button of $("sections").children) {
    const { list } = SECTIONS.find((s) => s.id === button.dataset.section);
    button.querySelector(".count").textContent = list ? app.scenario[list].length : "";
  }
}

// ---- Results ----
function renderResults() {
  if (!app.result) return;
  const view = {
    result: app.result,
    scenario: app.scenario,
    choices: app.choices,
    tasks: app.tasks,
    rerender: renderResults,
    runTask,
    stopTask,
    applyScenario: (scenario, message) => setScenario(structuredClone(scenario), message),
    download,
    copy,
  };
  const body = $("tab-body");
  // Keep the page still while charts are replaced.
  body.style.minHeight = `${body.offsetHeight}px`;
  body.replaceChildren(renderTab(app.tab, view));
  requestAnimationFrame(() => { body.style.minHeight = ""; });
}

function selectTab(id, focus = false) {
  app.tab = id;
  for (const button of $("tabs").children) {
    const selected = button.dataset.tab === id;
    button.setAttribute("aria-selected", String(selected));
    button.tabIndex = selected ? 0 : -1;
    if (selected) {
      $("tab-body").setAttribute("aria-labelledby", button.id);
      button.scrollIntoView({ block: "nearest", inline: "nearest" });
      if (focus) button.focus();
    }
  }
  renderResults();
}

function showView(name) {
  document.body.dataset.view = name;
  for (const button of $("view-switch").children) button.setAttribute("aria-pressed", String(button.dataset.view === name));
}

// ---- Files ----
const fileName = (suffix) => `${app.scenario.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "scenario"}${suffix}`;
function fileFor(kind) {
  const { result } = app;
  switch (kind) {
    case "scenario": return [fileName(".json"), "application/json", `${JSON.stringify(app.scenario, null, 2)}\n`];
    case "results": return [fileName("-results.json"), "application/json", resultJson(result)];
    case "report": return [fileName("-report.md"), "text/markdown", markdownReport(result, { offers: app.tasks.offers?.stale ? null : app.tasks.offers?.result ?? null })];
    case "csv": return [fileName("-series.csv"), "text/csv", seriesCsv(result)];
    case "luau": return [fileName(".luau"), "text/plain", luauModule(app.scenario)];
    default: throw new Error(`Unknown file ${kind}`);
  }
}
/** Exports must match what is on screen, so refuse while settings are broken or results are old. */
function exportable(kind) {
  if (app.issues.length) {
    showFirstIssue();
    return false;
  }
  if (["results", "report", "csv"].includes(kind) && $("results").classList.contains("outdated")) {
    toast("The results are out of date. Run the simulation first.");
    return false;
  }
  return true;
}
function download(kind) {
  if (!exportable(kind)) return;
  const [name, type, text] = fileFor(kind);
  const url = URL.createObjectURL(new Blob([text], { type }));
  el("a", { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast(`Saved ${name}.`);
}
async function copy(kind) {
  if (!exportable(kind)) return;
  try {
    await navigator.clipboard.writeText(fileFor(kind)[2]);
    toast("Copied.");
  } catch {
    toast("The browser blocked copying. Use Download instead.");
  }
}
async function importFile(file) {
  try {
    if (file.size > 2_000_000) throw new Error("That file is larger than 2 MB.");
    let data;
    try {
      data = JSON.parse(await file.text());
    } catch {
      throw new Error("That file is not valid JSON.");
    }
    // Results files contain their scenario, so they can be imported too.
    if (data?.generator === "roblox-economy-simulator") data = data.scenario;
    const { scenario, migrated, warnings } = loadScenario(data);
    setScenario(scenario, `Imported ${scenario.name}.${migrated ? " It was upgraded from version 1." : ""}${warnings.length ? ` ${warnings.length} ${warnings.length === 1 ? "warning" : "warnings"}: ${warnings[0].message}` : ""}`, { fresh: true });
  } catch (error) {
    toast(error instanceof ScenarioError ? `Could not import. ${error.issues[0].path ? `${error.issues[0].path}: ` : ""}${error.issues[0].message}` : `Could not import. ${error.message}`);
  }
}
async function loadExample(name) {
  const response = await fetch(new URL(`../../examples/${name}.json`, import.meta.url));
  if (!response.ok) throw new Error("That example could not be loaded.");
  return loadScenario(await response.json()).scenario;
}

// ---- Theme ----
function setTheme(theme) {
  document.documentElement.dataset.theme = theme;
  $("theme").textContent = theme === "dark" ? "Light mode" : "Dark mode";
}

// ---- Start ----
async function start() {
  $("sections").append(...SECTIONS.map((s) => el("button", { type: "button", "data-section": s.id, onclick: () => selectSection(s.id) }, el("span", { text: s.label }), el("span", { class: "issue-count error" }), el("span", { class: "count" }))));
  $("tabs").append(...TABS.map((t) => el("button", { type: "button", role: "tab", id: `tab-${t.id}`, "data-tab": t.id, "aria-controls": "tab-body", text: t.label, onclick: () => selectTab(t.id) })));
  $("tabs").addEventListener("keydown", (event) => {
    const at = TABS.findIndex((t) => t.id === app.tab);
    const next = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: TABS.length - 1 }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    selectTab(TABS[(next + TABS.length) % TABS.length].id, true);
  });
  $("example").append(...EXAMPLES.map(([id, name]) => el("option", { value: id, text: name })));
  $("example").addEventListener("change", async (event) => {
    const { value } = event.target;
    event.target.value = "";
    try {
      const scenario = await loadExample(value);
      setScenario(scenario, `Opened ${scenario.name}.`, { fresh: true });
    } catch (error) {
      toast(error.message);
    }
  });
  $("run").addEventListener("click", run);
  $("auto-run").addEventListener("change", (event) => {
    app.autoRun = event.target.checked;
    save();
    if (app.autoRun && $("results").classList.contains("outdated")) scheduleRun();
  });
  $("scenario-name").addEventListener("input", (event) => { app.scenario.name = event.target.value; changed(); });
  $("export").addEventListener("click", () => download("scenario"));
  $("import").addEventListener("change", (event) => {
    if (event.target.files[0]) importFile(event.target.files[0]);
    event.target.value = "";
  });
  addEventListener("dragover", (event) => event.preventDefault());
  addEventListener("drop", (event) => {
    event.preventDefault();
    if (event.dataTransfer.files[0]) importFile(event.dataTransfer.files[0]);
  });
  $("theme").addEventListener("click", () => {
    const theme = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    setTheme(theme);
    try { localStorage.setItem(`${STORAGE_KEY}:theme`, theme); } catch { /* Not saved. */ }
  });
  for (const button of $("view-switch").children) button.addEventListener("click", () => showView(button.dataset.view));

  let theme = null;
  try { theme = localStorage.getItem(`${STORAGE_KEY}:theme`); } catch { /* Use the system setting. */ }
  setTheme(theme === "dark" || theme === "light" ? theme : matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");

  const saved = store.read();
  app.autoRun = saved?.autoRun ?? true;
  $("auto-run").checked = app.autoRun;
  const wanted = new URLSearchParams(location.search).get("example");
  let scenario;
  if (wanted && EXAMPLES.some(([id]) => id === wanted)) scenario = await loadExample(wanted);
  else if (saved?.scenario) {
    // Saved work may have unfinished edits. Keep it, and show what needs fixing.
    scenario = normaliseScenario(saved.scenario);
    if (!Array.isArray(scenario.businesses) || !scenario.businesses.length) scenario = null;
  }
  app.scenario = scenario ?? (await loadExample(EXAMPLES[0][0]));
  $("scenario-name").value = app.scenario.name;
  $("loading").remove();
  $("app").hidden = false;
  showView("results");
  updateCounts();
  selectSection("businesses");
  selectTab("overview");
  check();
  if (app.issues.length) {
    // Show something useful behind the errors.
    app.result = null;
  } else run();
}

start().catch((error) => {
  $("loading")?.replaceChildren(el("p", { class: "error", text: `The dashboard could not start: ${error.message}` }));
});
