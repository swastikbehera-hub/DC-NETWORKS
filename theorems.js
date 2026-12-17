// The three choices use the same numbering as selectTheorem in circuit.c.
const theoremView = (() => {
  const menu = document.querySelector("#theorems");
  const diagram = document.querySelector("#schematic");
  const explore = document.querySelector("#explore-theorems");
  const back = document.querySelector("#back-solutions");
  const heading = diagram.querySelector("h1");
  const hint = diagram.querySelector("header p");
  const title = document.querySelector("#meter-title");
  const detail = document.querySelector("#meter-detail");
  const initial = [heading.textContent, hint.textContent, back.lastChild.textContent];

  const view = document.querySelector("#view-equivalent");
  const page = document.querySelector("#equivalent");
  const figure = page.querySelector("figure");
  page.querySelector(".back").onclick = () => history.back();
  const confirmSource = document.querySelector("#select-source");
  const panel = document.querySelector("#contribution");
  panel.querySelector("button").onclick = () => history.back();
  function reset() {
    confirmSource.hidden = panel.hidden = true;
    delete diagram.dataset.superposition;
    panel.querySelector("details").open = false;
    page.hidden = view.hidden = true;
    figure.replaceChildren();
    finishOptions();
    menu.hidden = true;
    explore.hidden = false;
    diagram.classList.remove("picking");
    [heading.textContent, hint.textContent, back.lastChild.textContent] = initial;
  }

  const options = menu.querySelector(".theorem-options");
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  function finishOptions() {
    for (const element of document.querySelectorAll("[data-draw]")) {
      for (const animation of element.getAnimations()) animation.cancel();
    }
  }
  options.addEventListener("pointerdown", finishOptions);
  options.addEventListener("focusin", finishOptions);
  motion.addEventListener("change", finishOptions);

  // Each symbol carries its start time and duration in milliseconds.
  function drawOptions(root = options) {
    if (motion.matches || !options.animate) return;
    for (const element of root.querySelectorAll("[data-draw]")) {
      const [delay, duration] = element.dataset.draw.split(" ").map(Number);
      let frames;
      if (element.matches("text")) {
        frames = {clipPath: ["inset(0 100% 0 0) fill-box", "inset(0 0% 0 0) fill-box"]};
      } else if (element.hasAttribute("fill")) {
        frames = {transform: ["scale(0)", "scale(1)"]};
      } else {
        const length = Math.ceil(element.getTotalLength());
        const dash = length + "px " + (length + 10) + "px";
        frames = [
          {strokeDasharray: dash, strokeDashoffset: (length + 5) + "px"},
          {strokeDasharray: dash, strokeDashoffset: "0px"}
        ];
      }
      element.animate(frames, {delay, duration, fill: "backwards", easing: "ease-in-out"});
    }
  }

  function showMenu() {
    finishOptions();
    diagram.hidden = document.querySelector("#results").hidden = true;
    menu.hidden = false;
    drawOptions();
    document.title = "Network Theorems · Network Theorem";
    menu.querySelector("h1").focus({ preventScroll:true });
    window.scrollTo(0,0);
  }

  function showChoice(solution, decimal, selectSource) {
    finishOptions();
    const choice = history.state.theorem;
    view.hidden = true;
    const sources = choice === 3;
    menu.hidden = true;
    if (sources) {
      diagram.dataset.superposition = "";
      schematicView.updateSources(solution, decimal);
    } else schematicView.open(solution, decimal);
    diagram.classList.add("picking");
    explore.hidden = true;
    back.lastChild.textContent = "Theorems";
    heading.textContent = ["", "Thevenin’s Theorem", "Norton’s Theorem", "Superposition"][choice];
    document.title = heading.textContent + " · Network Theorem";
    hint.textContent = sources ? "Click an independent source, then press Select." :
      "Select a highlighted resistor as the load.";
    const network = document.querySelector("#network");
    const controls = new Map();
    parts.forEach((part, i) => {
      if (part.controlBranch && !controls.has(part.controlBranch)) controls.set(part.controlBranch, i + 1);
    });
    const candidates = [];
    let selected;
    function inspect(g) {
      network.querySelector(".live")?.classList.remove("live");
      if (g) g.classList.add("live");
      const id = Number(g?.dataset.part);
      const part = parts[id-1];
      if (!part) {
        title.textContent = sources ? candidates.length + (candidates.length === 1 ? " independent source" : " independent sources") :
          candidates.length ? "Choose a load" : "No eligible load";
        detail.textContent = sources ? (candidates.length ? "Dependent sources remain active for each contribution." : "No independent sources found in the circuit!") :
          candidates.length ? "Click or tap a resistor to select it." : "The load must be a resistor whose current does not control another source.";
        return;
      }
      const prefix = g === selected ? (sources ? "Source" : "Selected load") : "Component";
      title.textContent = prefix + " #" + id + " · " + types[part.type-1].name;
      if (g.classList.contains("unavailable")) {
        detail.textContent = sources ? "Only independent voltage and current sources contribute separately." :
          part.type !== 2 ? "Only a resistor can be selected as the load." :
          "Component " + controls.get(id) + " depends on this resistor’s current.";
      } else {
        const unit = [""," V"," Ω"," A"][part.type];
        detail.textContent = part.value + unit + " · Nodes " + part.node1 + " and " + part.node2;
      }
    }
    for (const g of network.querySelectorAll(".node")) {
      g.removeAttribute("tabindex");
      g.removeAttribute("role");
      g.removeAttribute("aria-pressed");
    }
    for (const g of network.querySelectorAll(".part")) {
      const id = Number(g.dataset.part);
      const part = parts[id-1];
      const eligible = sources ? [1,3].includes(part.type) : part.type === 2 && !controls.has(id);
      g.classList.add(eligible ? "candidate" : "unavailable");
      g.setAttribute("aria-disabled",String(!eligible));
      if (eligible) candidates.push(g);
      g.onpointerenter = e => { if (e.pointerType !== "touch") inspect(g); };
      g.onpointerleave = () => inspect(selected);
      g.onfocus = () => inspect(g);
      g.onclick = () => {
        if (sources) {
          selected?.setAttribute("aria-pressed","false");
          selected = eligible ? g : null;
          selected?.setAttribute("aria-pressed","true");
          confirmSource.hidden = !eligible;
          hint.textContent = eligible ? "Source #" + id + " · Press Select to see its contribution." :
            "Click an independent source, then press Select.";
          confirmSource.onclick = eligible ? () => {
            confirmSource.hidden = true;
            selectSource(id);
          } : null;
          inspect(g);
          return;
        }
        if (eligible) {
          selected?.setAttribute("aria-pressed","false");
          selected = g;
          view.hidden = sources;
          selected.setAttribute("aria-pressed","true");
          history.replaceState({...history.state, [sources ? "source" : "load"]: id}, "");
        }
        inspect(g);
      };
    }
    if (!candidates.length) hint.textContent = sources ? "Superposition requires an independent source." : "Inspect a component to see why it cannot be used.";
    const saved = history.state[sources ? "source" : "load"];
    const match = candidates.find(g => Number(g.dataset.part) === saved);
    if (match && !sources) match.onclick();
    else inspect(null);
  }
  figure.addEventListener("pointerdown", finishOptions);
  figure.addEventListener("focusin", finishOptions);
  const controlsPanel = page.querySelector("#load-controls");
  const toggle = controlsPanel.querySelector("button");
  const reading = controlsPanel.querySelector("p");

  function setupLoad(svg, labels, result, part, number) {
    const {current, voltage} = result;
    const valid = Number.isFinite(current) && Number.isFinite(voltage);
    const [from, to] = current < 0 ? [part.node2, part.node1] : [part.node1, part.node2];
    const branch = document.createElementNS(svg.namespaceURI, "g");
    branch.innerHTML = `
      <path data-draw="0 450" d="M221 38H309V56"/>
      <path data-draw="0 450" d="M221 138H309V120"/>
      <path data-draw="430 690" d="M309 56l-10 6 20 10-20 10 20 12-20 10 20 10-10 6"/>
      <text data-draw="850 380" x="359" y="93"></text>`;
    const loadLabel = branch.querySelector("text");
    loadLabel.textContent = number(part.value) + " Ω";
    if (valid && current !== 0) {
      const arrow = document.createElementNS(svg.namespaceURI, "path");
      arrow.setAttribute("d","M267 67v42m-6-8 6 8 6-8");
      if (current < 0) arrow.setAttribute("transform","rotate(180 267 88)");
      arrow.setAttribute("data-draw","1100 450");
      branch.append(arrow);
    }
    function connect(on) {
      finishOptions();
      toggle.textContent = on ? "Disconnect Load" : "Connect Load";
      figure.classList.toggle("connected", on);
      svg.setAttribute("viewBox", on ? "0 -8 410 174" : "0 -8 306 174");
      labels[2].setAttribute("y", on ? 27 : 44);
      labels[3].setAttribute("y", on ? 157 : 144);
      if (!on) {
        branch.remove();
        reading.textContent = "";
        return;
      }
      svg.append(branch);
      if (loadLabel.getComputedTextLength() > 72) {
        loadLabel.setAttribute("textLength",72);
        loadLabel.setAttribute("lengthAdjust","spacingAndGlyphs");
      }
      drawOptions(branch);
      const direction = current === 0 ? "" : " (Node " + from + " → Node " + to + ")";
      reading.textContent = valid
        ? "Load current " + number(Math.abs(current)) + " A" + direction +
          "  ·  Load voltage " + number(Math.abs(voltage)) + " V"
        : "No finite load current can be calculated.";
    }
    connect(false);
    toggle.onclick = () => connect(!branch.isConnected);
  }

  function showEquivalent(result, decimal) {
    const {theorem, load} = history.state;
    const part = parts[load - 1];
    const norton = theorem === 2;
    const name = norton ? "Norton" : "Thevenin";
    const message = page.querySelector("[role=status]");
    const heading = page.querySelector("h1");
    if (page.hidden) {
      page.hidden = false;
      document.title = heading.textContent = name + " Equivalent Circuit";
      page.querySelector("header p").textContent = "Load #" + load + "  ·  " + part.value + " Ω  ·  Nodes " + part.node1 + " and " + part.node2;
      heading.focus({preventScroll:true});
      window.scrollTo(0,0);
    }
    message.textContent = result ? result.error || "" : "Calculating equivalent…";
    message.hidden = !message.textContent;
    page.querySelector("dl").hidden = figure.hidden = controlsPanel.hidden = !message.hidden;
    if (!message.hidden) return;

    const unit = norton ? " A" : " V";
    page.querySelector("dt").textContent = norton ? "Short-circuit current" : "Open-circuit voltage";
    const [source, resistance] = page.querySelectorAll("dd");
    source.textContent = decimal(result.source) + unit;
    resistance.textContent = decimal(result.resistance) + " Ω";

    // Reuse the menu geometry and timing, with room for the real terminal labels.
    const svg = options.querySelector('[data-choice="' + theorem + '"] svg').cloneNode(true);
    svg.setAttribute("viewBox","0 -8 306 174");
    const labels = svg.querySelectorAll("text");
    function number(value) {
      const text = decimal(value);
      return text.length > 7 || (value && Number(text) === 0) ? value.toExponential(2) : text;
    }
    const v = labels[norton ? 0 : 1], r = labels[norton ? 1 : 0];
    v.textContent = number(result.source) + unit;
    r.textContent = number(result.resistance) + " Ω";
    v.setAttribute("x",norton ? 101 : 111);
    if (norton) r.setAttribute("x",195);
    labels[2].textContent = "Node " + part.node1;
    labels[3].textContent = "Node " + part.node2;
    figure.replaceChildren(svg);
    for (const label of labels) {
      const limit = label === v && norton ? 55 : 78;
      if (label.getComputedTextLength() > limit) {
        label.setAttribute("textLength",limit);
        label.setAttribute("lengthAdjust","spacingAndGlyphs");
      }
    }
    labels[2].classList.add("terminal");
    labels[3].classList.add("terminal");
    setupLoad(svg, labels, result, part, number);
    drawOptions(figure);
  }
  function contribution(solution, decimal, source) {
    const active = parts[source-1];
    panel.hidden = false;
    explore.hidden = true;
    diagram.dataset.superposition = "";
    diagram.classList.remove("picking");
    schematicView.updateSources(solution, decimal, source);
    back.lastChild.textContent = "Sources";
    heading.textContent = "Superposition";
    document.title = "Source #" + source + " · Superposition";
    const multiple = parts.some((p,i) => i+1 !== source && [1,3].includes(p.type));
    panel.querySelector("button").hidden = !multiple;
    hint.textContent = "Source #" + source + " · " + active.value + (active.type === 1 ? " V" : " A") +
      (multiple ? " active. Hover or tap to inspect its contribution." : " is the only independent source. Its contribution equals the total.");
    const selected = diagram.querySelector('[data-part="' + source + '"]');
    selected.classList.add("active-source");
    selected.onfocus();

    const [nodes, branches] = panel.querySelectorAll("tbody");
    nodes.replaceChildren();
    branches.replaceChildren();
    const {n,values} = solution;
    const offset = n*(n+2);
    function row(body, ...fields) {
      const tr = body.insertRow();
      for (const value of fields) tr.insertCell().textContent = value;
    }
    for (let i=0; i<counts.nodes; i++)
      row(nodes, i, decimal(values[offset+i]) + " V");
    const drops = offset + counts.nodes;
    parts.forEach((p,i) => row(branches, "#" + (i+1),
      decimal(values[drops+i]) + " V", decimal(values[drops+parts.length+i]) + " A"));
  }
  return {reset, showMenu, showChoice, showEquivalent, contribution};
})();
