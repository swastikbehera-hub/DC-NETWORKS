const form = document.querySelector(".entry form");
const input = document.querySelector("#count");
const error = document.querySelector("#error");
const less = document.querySelector("#less");
const more = document.querySelector("#more");
const entry = document.querySelector(".entry");
const library = document.querySelector(".library");
const totals = document.querySelector(".totals");
const counts = { nodes: null, components: null };
let step = "nodes";

// Both counts are signed integers in main.c. validation.c requires at least two.
const minimum = 2;
const maximum = 2147483647;

function readCount() {
  const value = input.value.trim();
  return /^\d+$/.test(value) ? Number(value) : NaN;
}

function updateInput() {
  const value = readCount();
  less.disabled = !(value > minimum);
  more.disabled = value >= maximum;
  input.classList.toggle("long", input.value.length > 5);
  input.removeAttribute("aria-invalid");
  error.textContent = "";
}

function adjust(delta) {
  const value = readCount();
  const next = Number.isFinite(value) ? value + delta : minimum;
  input.value = String(Math.max(minimum, Math.min(maximum, next)));
  updateInput();
}

function show(next) {
  step = next;
  const complete = step === "menu";
  entry.hidden = complete;
  library.hidden = !complete;
  totals.hidden = step === "nodes";
  for (const button of totals.querySelectorAll("button")) {
    const key = button.dataset.edit;
    button.hidden = key === step;
    button.querySelector("span").textContent = counts[key];
    button.setAttribute("aria-label", "Edit " + key + ", currently " + counts[key]);
  }

  window.scrollTo(0, 0);
  if (complete) {
    renderMenu(parts.length === counts.components);
  } else {
    const nodes = step === "nodes";
    document.querySelector("#example").dataset.step = nodes ? "nodes" : "parts";
    document.querySelector("#caption").textContent = nodes ? "3 nodes" : "5 components";
    form.querySelector("label").textContent = "Enter number of " + step + " in your circuit";
    document.querySelector("#hint").textContent = nodes
      ? "Include node 0 (ground) in the total."
      : "Count each resistor and each source once.";
    form.querySelector(".proceed span").textContent = nodes ? "Continue" : "Show components";
    input.value = counts[step] ?? "";
    updateInput();
    input.focus();
    input.select();
  }
}

input.addEventListener("input", updateInput);
less.addEventListener("click", () => adjust(-1));
more.addEventListener("click", () => adjust(1));
input.addEventListener("keydown", event => {
  if (event.key === "ArrowUp" || event.key === "ArrowDown") {
    event.preventDefault();
    adjust(event.key === "ArrowUp" ? 1 : -1);
  }
});

form.addEventListener("submit", event => {
  event.preventDefault();
  const count = readCount();
  if (!Number.isInteger(count) || count < minimum || count > maximum) {
    input.setAttribute("aria-invalid", "true");
    error.textContent = count > maximum
      ? "Enter a whole number no greater than 2,147,483,647."
      : step === "nodes"
        ? "there must be atleast 2 NODES in the CIRCUIT!"
        : "there must be atleast 2 COMPONENTS in the circuit";
    input.focus();
    input.select();
    return;
  }
  const conflict = parts.findIndex((part, index) => step === "nodes"
    ? [part.node1, part.node2, part.controlNode1, part.controlNode2].some(node => node >= count)
    : index >= count || part.controlBranch > count);
  if (conflict !== -1) {
    input.setAttribute("aria-invalid", "true");
    error.textContent = "This count would exclude component " + (conflict + 1) + " or one of its connections.";
    input.focus();
    return;
  }
  counts[step] = count;
  show(step === "nodes" ? "components" : "menu");
});

for (const button of totals.querySelectorAll("button")) {
  button.addEventListener("click", () => show(button.dataset.edit));
}

updateInput();
if (window.matchMedia("(pointer: fine)").matches) input.focus({ preventScroll: true });

// The terminal numbers component types from 1 to 7 in the order shown here.
const rows = [...library.querySelectorAll("li")];
const types = rows.map(row => ({
  name: row.querySelector("span:not(.number)").textContent,
  symbol: row.querySelector(".symbols")
}));
const parts = [];
const menuTitle = document.querySelector("#menu-title");
const menu = library.querySelector("ol");
const progress = document.querySelector("#progress");
const review = document.querySelector("#review");
const entries = document.querySelector("#entries");
const editor = document.querySelector("#editor");
const partForm = document.querySelector("#part-form");
const fields = document.querySelector("#fields");
const partError = document.querySelector("#part-error");
let activeIndex = 0;
let activeType;
let reviewing = false;

function renderMenu(showEntries, index = parts.length) {
  activeIndex = index;
  reviewing = showEntries;
  menu.hidden = reviewing;
  entries.hidden = !reviewing;
  const complete = parts.length === counts.components;
  const changing = activeIndex < parts.length;
  document.querySelector("#proceed").hidden = !(reviewing && complete);
  menuTitle.textContent = reviewing ? "Circuit Components" : "Available Components";
  progress.textContent = reviewing
    ? parts.length + " of " + counts.components + " components entered"
    : (changing ? "Replace component " : "Select component ") + (index + 1) + " of " + counts.components;
  review.hidden = !parts.length || (reviewing && complete);
  review.textContent = reviewing ? "Continue entry" : changing ? "Cancel change" : "Review entries";
  if (reviewing) renderEntries();
  menuTitle.focus({ preventScroll: true });
}

rows.forEach((row, index) => {
  const pick = row.querySelector(".pick");
  pick.setAttribute("aria-label", "Select " + types[index].name);
  pick.addEventListener("click", () => openEditor(index + 1, activeIndex));
});
review.addEventListener("click", () => renderMenu(!reviewing));

function quantity(type) {
  return ["", "Voltage (V)", "Resistance (Ω)", "Current (A)", "Gain (A/A)",
    "Gain (Ω)", "Gain (V/V)", "Gain (S)"][type];
}

function addField(key, title, detail, placeholder, record) {
  const label = document.createElement("label");
  label.textContent = title;
  if (detail) {
    const note = document.createElement("small");
    note.textContent = detail;
    label.append(note);
  }
  const field = document.createElement("input");
  field.name = key;
  field.inputMode = key === "value" || key === "gain" ? "decimal" : "numeric";
  field.required = true;
  field.placeholder = placeholder;
  field.value = record?.[key] ?? "";
  field.setAttribute("aria-describedby", "part-error");
  label.append(field);
  fields.append(label);
}

function openEditor(type, index) {
  activeIndex = index;
  activeType = type;
  const previous = parts[index]?.type === type ? parts[index] : null;
  const { name, symbol } = types[type - 1];
  document.querySelector("#part-title").textContent = name;
  document.querySelector("#part-progress").textContent = "Component " + (index + 1) + " of " + counts.components;
  document.querySelector("#part-symbol").replaceChildren(symbol.cloneNode(true));
  partForm.querySelector(".proceed").textContent = parts[index] ? "Save changes" : "Save component";
  fields.replaceChildren();
  partError.textContent = "";
  const range = "0 – " + (counts.nodes - 1);
  const voltage = [1, 5, 6].includes(type);
  addField("node1", "Starting node", voltage ? "+ terminal" : "Current leaving", range, previous);
  addField("node2", "Ending node", voltage ? "− terminal" : "Current entering", range, previous);
  if (type === 4 || type === 5) {
    addField("controlBranch", "Control branch", "Component number", "1 – " + counts.components, previous);
  } else if (type === 6 || type === 7) {
    addField("controlNode1", "Control node 1", "+ terminal", range, previous);
    addField("controlNode2", "Control node 2", "− terminal", range, previous);
  }
  addField(type < 4 ? "value" : "gain", quantity(type), "", "", previous);
  editor.showModal();
  fields.querySelector("input").focus();
}

document.querySelector("#cancel").addEventListener("click", () => editor.close());
document.querySelector("#change-type").addEventListener("click", () => {
  editor.close();
  renderMenu(false, activeIndex);
  menuTitle.scrollIntoView({ block: "nearest" });
});

function fieldProblem(key, raw, part) {
  if (!raw) return "Enter a value for this field.";
  if (key === "value" || key === "gain") {
    if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(raw) || !Number.isFinite(Number(raw))) {
      return "Enter a valid number.";
    }
    if (part.type === 2 && Number(raw) <= 0) return "value of R can not be ZERO!, TRY AGIAN!";
    return "";
  }
  const n = /^\d+$/.test(raw) ? Number(raw) : NaN;
  if (key === "controlBranch") {
    return n >= 1 && n <= counts.components ? "" : "There is no such component available!, TRY AGIAN!";
  }
  if (!Number.isInteger(n) || n >= counts.nodes) {
    const end = key.endsWith("1") ? "starting" : "ending";
    return end + " NODE must be between(0 to " + (counts.nodes - 1) + "), TRY AGIAN!";
  }
  if (key === "node2" && n === part.node1) return "Starting and ending NODE cannot be the same!";
  return "";
}

partForm.addEventListener("input", () => {
  partError.textContent = "";
  fields.querySelector("[aria-invalid]")?.removeAttribute("aria-invalid");
});

partForm.addEventListener("submit", event => {
  event.preventDefault();
  const part = { type: activeType };
  fields.querySelector("[aria-invalid]")?.removeAttribute("aria-invalid");
  for (const field of fields.querySelectorAll("input")) {
    const raw = field.value.trim();
    const problem = fieldProblem(field.name, raw, part);
    if (problem) {
      partError.textContent = problem;
      field.setAttribute("aria-invalid", "true");
      field.focus();
      field.select();
      return;
    }
    part[field.name] = Number(raw);
  }
  const editing = activeIndex < parts.length;
  parts[activeIndex] = part;
  editor.close();
  renderMenu(editing || parts.length === counts.components);
  menuTitle.scrollIntoView({ block: "nearest" });
});

function renderEntries() {
  entries.replaceChildren();
  parts.forEach((part, index) => {
    const row = document.createElement("div");
    row.className = "saved-part";
    const number = document.createElement("span");
    number.className = "number";
    number.textContent = index + 1;
    const description = document.createElement("div");
    description.textContent = types[part.type - 1].name;
    const detail = document.createElement("small");
    const info = ["Nodes " + part.node1 + " → " + part.node2];
    if (part.controlBranch !== undefined) info.push("Control branch " + part.controlBranch);
    if (part.controlNode1 !== undefined) info.push("Control nodes " + part.controlNode1 + " → " + part.controlNode2);
    const units = ["", "V", "Ω", "A", "A/A", "Ω", "V/V", "S"];
    info.push((part.type >= 4 ? "Gain " : "") + (part.value ?? part.gain) + " " + units[part.type]);
    detail.textContent = info.join("   ·   ");
    description.append(detail);
    const edit = document.createElement("button");
    edit.type = "button";
    edit.className = "edit-part";
    edit.textContent = "Edit";
    edit.setAttribute("aria-label", "Edit component " + (index + 1));
    edit.addEventListener("click", () => openEditor(part.type, index));
    row.append(number, description, edit);
    entries.append(row);
  });
}
