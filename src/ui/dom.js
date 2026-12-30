/** Create an element. Text always goes through textContent, so names are never read as HTML. */
export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === null || value === undefined || value === false) continue;
    if (key === "class") node.className = value;
    else if (key === "text") node.textContent = value;
    else if (key === "value") node.value = value;
    else if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
    else if (key in node && typeof value !== "string") node[key] = value;
    else node.setAttribute(key, value === true ? "" : value);
  }
  node.append(...children.flat().filter((child) => child !== null && child !== undefined && child !== false));
  return node;
}

export function svg(tag, attributes = {}, ...children) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  node.append(...children);
  return node;
}

let tooltip;
/** Show rows of { value, label, color } next to a point on screen. */
export function showTooltip(x, y, title, rows) {
  tooltip ??= document.body.appendChild(el("div", { class: "tooltip", role: "presentation" }));
  tooltip.replaceChildren(
    el("div", { class: "tooltip-title", text: title }),
    ...rows.map((row) => el("div", { class: "tooltip-row" }, row.color ? el("span", { class: "line-key", style: `background:${row.color}` }) : null, el("strong", { text: row.value }), el("span", { text: row.label }))),
  );
  tooltip.hidden = false;
  const { width, height } = tooltip.getBoundingClientRect();
  const left = x + 16 + width > innerWidth - 8 ? x - width - 16 : x + 16;
  tooltip.style.left = `${Math.max(8, left)}px`;
  tooltip.style.top = `${Math.min(Math.max(8, y - height / 2), innerHeight - height - 8)}px`;
}
export const hideTooltip = () => {
  if (tooltip) tooltip.hidden = true;
};

/** Show a tooltip on hover and on keyboard focus. */
export function withTooltip(node, title, rows) {
  node.addEventListener("pointermove", (event) => showTooltip(event.clientX, event.clientY, title, rows));
  node.addEventListener("pointerleave", hideTooltip);
  node.addEventListener("focus", () => {
    const box = node.getBoundingClientRect();
    showTooltip(box.left + Math.min(box.width, 200), box.top + box.height / 2, title, rows);
  });
  node.addEventListener("blur", hideTooltip);
  return node;
}

export function table(headers, rows, { caption } = {}) {
  return el(
    "div",
    { class: "table-wrap", tabindex: "0", role: "region", "aria-label": caption ?? "Table" },
    el(
      "table",
      {},
      el("thead", {}, el("tr", {}, headers.map((h) => el("th", { scope: "col", class: h.number ? "number" : null, text: h.label ?? h })))),
      el("tbody", {}, rows.map((row) => el("tr", {}, row.map((cell, i) => el(i ? "td" : "th", { class: headers[i].number ? "number" : null, scope: i ? null : "row" }, cell instanceof Node ? cell : document.createTextNode(cell)))))),
    ),
  );
}
