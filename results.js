// Each calculation gets a fresh WebAssembly instance of the original C functions.
function createEngine(module) {
  let output = "";
  const decoder = new TextDecoder();
  // Only stdout/stderr are needed. No filesystem or terminal input is exposed.
  const wasi = {
    fd_close: () => 0, fd_read: () => 8, fd_seek: () => 70, fd_fdstat_get: () => 8,
    fd_write(fd, vectors, count, written) {
      const data = new DataView(api.memory.buffer);
      let size = 0;
      for (let i = 0; i < count; i++) {
        const start = data.getUint32(vectors + i * 8, true);
        const length = data.getUint32(vectors + i * 8 + 4, true);
        output += decoder.decode(new Uint8Array(data.buffer, start, length));
        size += length;
      }
      data.setUint32(written, size, true);
      return 0;
    },
    proc_exit() { throw new Error(output.trim() || "The C algorithm stopped before returning a solution."); }
  };
  const api = new WebAssembly.Instance(module, { wasi_snapshot_preview1: wasi }).exports;
  api._initialize();
  return api;
}

function calculate(module, nodes, components) {
  const api = createEngine(module);
  if (!api.prepare(components.length)) throw new Error("Insufficient memory for this circuit.");
  components.forEach((p, index) => {
    api.set_part(index + 1, p.type, p.node1, p.node2, p.value ?? 0,
      p.controlNode1 ?? -1, p.controlNode2 ?? -1, p.controlBranch ?? -1, p.gain ?? -1);
  });
  const n = api.dimension(nodes);
  if (!n) throw new Error("Check your node numbers and component connections.");
  if (n > 2048) throw new Error("This circuit exceeds the browser build’s limit of 2,048 matrix rows.");
  const address = api.solve(nodes);
  if (!address) throw new Error("Insufficient memory for this matrix.");
  const values = new Float64Array(api.memory.buffer, address, n * (n + 2) + nodes + 2 * components.length).slice();
  if (!values.every(Number.isFinite)) throw new Error("The result is outside the numeric range. Check the component values.");
  return { n, values };
}

// Load the embedded module offline. A Blob worker works even when opened from disk.
// Mirror disconnectedLOAD and insertTESTsource without renumbering control branches.
function equivalent(module, nodes, components, load, theorem) {
  const part = components[load - 1];
  if (part?.type !== 2 || components.some(p => p.controlBranch === load))
    throw new Error("Select an eligible resistor as the load.");
  const {node1, node2} = part;
  function voltage(network) {
    const {n, values} = calculate(module, nodes, network);
    const start = n * (n + 2);
    return values[start + node1] - values[start + node2];
  }
  const open = components.slice();
  open[load - 1] = {type:3, node1, node2, value:0};
  const v = voltage(open);
  const test = open.map(p => [1,3].includes(p.type) ? {...p, value:0} : p);
  test.push({type:3, node1:node2, node2:node1, value:1});
  const resistance = voltage(test);
  if (theorem === 2 && resistance === 0)
    throw new Error("Norton Equivalent cannot be represented with a finite current source because Rth is zero!");
  const source = theorem === 2 ? v / resistance : v;
  if (![source,resistance].every(Number.isFinite)) throw new Error("The equivalent is outside the numeric range.");
  // Use the unrounded open-circuit voltage for both equivalent forms.
  const current = v / (resistance + part.value);
  return {source, resistance, current, voltage:current * part.value};
}

function solveInWorker({ data }) {
  try {
    if (data.theorem) {
      self.postMessage(equivalent(data.module, data.nodes, data.components, data.load, data.theorem));
      return;
    }
    const result = calculate(data.module, data.nodes, data.components);
    self.postMessage(result, [result.values.buffer]);
  } catch (error) {
    self.postMessage({ error: error.message });
  }
}

(() => {
  const entryPage = document.querySelector("#circuit-page");
  const results = document.querySelector("#results");
  const proceed = document.querySelector("#proceed");
  const edit = document.querySelector("#edit-circuit");
  const status = document.querySelector("#solve-status");
  const equation = document.querySelector("#equation");
  const pages = document.querySelector("#matrix-pages");
  const next = document.querySelector("#next-page");
  const previous = document.querySelector("#prev-page");
  const initialTitle = document.title;
  const decoder = new TextDecoder();
  const pageSize = 48;
  let module, formatter, worker, solution, pageStart;

  function decimal(value) {
    const address = formatter.decimal(value);
    const bytes = new Uint8Array(formatter.memory.buffer, address, 328);
    return decoder.decode(bytes.subarray(0, bytes.indexOf(0)));
  }

  function cell(row, text, scope, muted = false) {
    const item = document.createElement(scope ? "th" : "td");
    if (scope) item.scope = scope;
    if (muted) item.className = "muted";
    item.textContent = text;
    row.append(item);
    return item;
  }

  function renderCircuit() {
    document.querySelector("#result-nodes").textContent = counts.nodes;
    document.querySelector("#result-count").textContent = parts.length;
    const body = document.querySelector("#circuit-data tbody");
    body.replaceChildren();
    parts.forEach((part, i) => {
      const row = body.insertRow();
      cell(row, i + 1, "row");
      cell(row, part.type).title = types[part.type - 1].name;
      cell(row, part.node1);
      cell(row, part.node2);
      cell(row, decimal(part.value ?? 0), null, part.value === undefined);
      for (const key of ["controlNode1", "controlNode2", "controlBranch"]) {
        cell(row, part[key] ?? -1, null, part[key] === undefined);
      }
      cell(row, decimal(part.gain ?? -1), null, part.gain === undefined);
    });
  }

  function renderMatrices() {
    const { n, values } = solution;
    const end = Math.min(n, pageStart + pageSize);
    const zero = decimal(0);
    for (const [name, columns, start] of [["a", n, 0], ["x", 1, n*n], ["b", 1, n*n + n]]) {
      const box = document.querySelector("#matrix-" + name + " .table-window");
      const table = document.createElement("table");
      table.setAttribute("aria-label", "Matrix " + name.toUpperCase());
      const head = table.createTHead().insertRow();
      cell(head, "", "col");
      for (let j = 1; j <= columns; j++) cell(head, "[" + j + "]", "col");
      const body = table.createTBody();
      for (let i = pageStart; i < end; i++) {
        const row = body.insertRow();
        row.dataset.index = i;
        cell(row, "[" + (i + 1) + "]", "row");
        for (let j = 0; j < columns; j++) {
          const value = values[start + i * columns + j];
          cell(row, Object.is(value, 0) ? zero : decimal(value), null, value === 0);
        }
      }
      box.replaceChildren(table);
    }
    pages.hidden = n <= pageSize;
    pages.querySelector("span").textContent = "Rows " + (pageStart + 1) + "–" + end + " of " + n;
    previous.disabled = pageStart === 0;
    next.disabled = end === n;
    equation.hidden = false;
  }

  for (const event of ["pointerover", "pointerout"]) {
    equation.addEventListener(event, e => {
      const row = e.target.closest("tr[data-index]");
      if (!row || row.contains(e.relatedTarget)) return;
      equation.querySelectorAll('tr[data-index="' + row.dataset.index + '"]').forEach(r => {
        r.classList.toggle("related", event === "pointerover");
      });
    });
  }
  previous.addEventListener("click", () => { pageStart -= pageSize; renderMatrices(); });
  next.addEventListener("click", () => { pageStart += pageSize; renderMatrices(); });

  const solutions = document.querySelector("#solutions");
  const toSolutions = document.querySelector("#to-solutions");

  function showSolutions() {
    const { n, values } = solution;
    let offset = n * (n + 2);
    for (const key of ["potentials", "drops", "currents"]) {
      const body = document.getElementById(key);
      const nodes = key === "potentials";
      const unit = key === "currents" ? " A" : " V";
      const length = nodes ? counts.nodes : parts.length;
      body.replaceChildren();
      for (let i = 0; i < length; i++) {
        const row = body.insertRow();
        cell(row, nodes ? "Node " + i : "Component " + (i + 1), "row");
        cell(row, decimal(values[offset++]) + unit);
        if (!nodes) row.dataset.component = i;
      }
    }
    results.hidden = true;
    solutions.hidden = false;
    document.title = "Circuit Solutions · Network Theorem";
    solutions.querySelector("h1").focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }

  for (const event of ["pointerover", "pointerout"]) {
    solutions.addEventListener(event, e => {
      const row = e.target.closest("tr[data-component]");
      if (!row || row.contains(e.relatedTarget)) return;
      for (const id of ["drops", "currents"]) {
        document.getElementById(id).rows[row.dataset.component].classList.toggle("related", event === "pointerover");
      }
    });
  }
  toSolutions.addEventListener("click", () => {
    if (!solution) return;
    history.pushState(history.state, "", "#solutions");
    showSolutions();
  });
  document.querySelector("#to-matrices").addEventListener("click", () => history.back());

  const diagramPage = document.querySelector("#schematic");
  document.querySelector("#open-schematic").addEventListener("click", () => {
    if (!solution) return;
    history.pushState(history.state, "", "#interactive");
    schematicView.open(solution, decimal);
  });
  document.querySelector("#back-solutions").addEventListener("click", () => history.back());

  document.querySelector("#explore-theorems").onclick = () => {
    if (!solution) return;
    history.pushState({networkCircuit:history.state.networkCircuit}, "", "#theorems");
    theoremView.showMenu();
  };
  document.querySelector("#back-interactive").onclick = () => history.back();
  for (const card of document.querySelectorAll("[data-choice]")) {
    card.onclick = () => {
      if (!solution) return;
      const theorem = Number(card.dataset.choice);
      history.pushState({networkCircuit:history.state.networkCircuit, theorem}, "", theorem === 3 ? "#sources" : "#load");
      theoremView.showChoice(solution, decimal, selectSource);
    };
  }
  document.querySelector("#view-equivalent").onclick = () => {
    if (!history.state.load) return;
    history.pushState(history.state, "", "#equivalent");
    openResults();
  };
  function selectSource(source) {
    history.pushState({...history.state, source}, "", "#contribution");
    openResults();
  }
  function stop() {
    if (worker) worker.terminate();
    worker = null;
    solution = null;
    toSolutions.hidden = pages.hidden = equation.hidden = true;
  }

  function display(result) {
    stop();
    if (location.hash === "#equivalent") {
      results.hidden = true;
      theoremView.showEquivalent(result, decimal);
      return;
    }
    if (location.hash === "#contribution" && !result.error) {
      results.hidden = true;
      theoremView.contribution(result, decimal, history.state.source);
      return;
    }
    if (result.error) {
      diagramPage.hidden = true;
      results.hidden = false;
    }
    status.textContent = result.error || "";
    if (!result.error) {
      solution = result;
      pageStart = 0;
      renderMatrices();
      toSolutions.hidden = false;
      if (location.hash === "#solutions") showSolutions();
      if (location.hash === "#interactive") schematicView.open(solution, decimal);
      if (location.hash === "#theorems") theoremView.showMenu();
      if (["#load", "#sources"].includes(location.hash)) theoremView.showChoice(solution, decimal, selectSource);
    }
  }

  function openResults() {
    stop();
    entryPage.hidden = true;
    const analysis = location.hash === "#equivalent" ? history.state : {};
    if (analysis.theorem) {
      diagramPage.hidden = true;
      theoremView.showEquivalent(null, decimal);
    }
    const keepDiagram = !diagramPage.hidden && ["#sources","#contribution"].includes(location.hash);
    results.hidden = keepDiagram || Boolean(analysis.theorem);
    if (!keepDiagram) {
    document.title = "Circuit Information · Network Theorem";
    results.querySelector("h1").focus({ preventScroll: true });
    window.scrollTo(0, 0);
    }
    status.textContent = "Calculating matrices…";
    try {
      if (!module) {
        module = new WebAssembly.Module(Uint8Array.from(atob(circuitWasm), ch => ch.charCodeAt(0)));
        formatter = createEngine(module);
      }
      if (!keepDiagram) renderCircuit();
      const source = [createEngine, calculate, equivalent, "self.onmessage = " + solveInWorker + ";"].join("\n");
      const url = URL.createObjectURL(new Blob([source], { type: "text/javascript" }));
      try {
        worker = new Worker(url);
        worker.onmessage = event => display(event.data);
        worker.onerror = () => display({ error: "Unable to run the local C algorithm. Reopen the complete UI folder in a modern browser." });
        // Keep the branch indices intact, as in SuperPositionAnalysis.
        const components = location.hash === "#contribution"
          ? parts.map((p,i) => [1,3].includes(p.type) && i+1 !== history.state.source
            ? {...p, value:0} : p)
          : parts;
        worker.postMessage({ module, nodes: counts.nodes, components, theorem:analysis.theorem, load:analysis.load });
      } finally {
        URL.revokeObjectURL(url);
      }
    } catch (error) {
      display({ error: "Could not load the local C module. Keep engine.js and the UI files together. " + error.message });
    }
  }

  // Keep each tab's inputs in its history entry, including after a refresh.
  // No network, localStorage or circuit data in the URL is needed.
  function restore(state) {
    if (!state?.networkCircuit) return;
    const saved = state.networkCircuit;
    Object.assign(counts, saved.counts);
    parts.length = 0;
    for (const component of saved.parts) parts.push(component);
    solutions.hidden = true;
    if (!diagramPage.hasAttribute("data-superposition") || !["#sources","#contribution"].includes(location.hash))
      diagramPage.hidden = true;
    theoremView.reset();
    if (["#results", "#solutions", "#interactive", "#theorems", "#load", "#sources", "#contribution", "#equivalent"].includes(location.hash)) {
      openResults();
    } else {
      stop();
      document.title = initialTitle;
      results.hidden = true;
      entryPage.hidden = false;
      show("menu");
      proceed.focus();
    }
  }

  proceed.addEventListener("click", () => {
    if (parts.length !== counts.components || !reviewing) return;
    const state = { networkCircuit: { counts, parts } };
    history.replaceState(state, "", "#review");
    history.pushState(state, "", "#results");
    openResults();
  });
  edit.addEventListener("click", () => history.back());
  window.addEventListener("popstate", event => restore(event.state));
  restore(history.state);
})();
