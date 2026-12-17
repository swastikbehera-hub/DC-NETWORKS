// Orthogonal schematic derived from the circuit's numbered connections.
const schematicView = (() => {
  const page = document.querySelector("#schematic");
  const viewport = document.querySelector("#diagram-window");
  const svg = document.querySelector("#network");
  const title = document.querySelector("#meter-title");
  const detail = document.querySelector("#meter-detail");
  let width, height, scale, pinned, active;

  function draw(parent, tag, attrs, text) {
    const element = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [key, value] of Object.entries(attrs)) element.setAttribute(key, value);
    if (text !== undefined) element.textContent = text;
    parent.append(element);
    return element;
  }
  function path(parent, d, cls = "") {
    return draw(parent, "path", { d, class: cls });
  }

  // Follow connected nodes from a supply first. Only the layout changes;
  // the original input order determines component IDs and reference polarity.
  function layout(nodes, parts) {
    const groups = Array.from({length: nodes}, (_, id) => ({
      id, neighbors: new Set(), legs: [], lanes: 0
    }));
    parts.forEach(({node1:a, node2:b}, i) => {
      if (!a || !b) groups[a || b].legs.push(i);
      else {
        groups[a].neighbors.add(b);
        groups[b].neighbors.add(a);
      }
    });
    const order = [];
    const supply = parts.find(p => p.type === 1 && (!p.node1 || !p.node2));
    const stack = groups.slice(1).reverse();
    if (supply) stack.push(groups[supply.node1 || supply.node2]);
    while (stack.length) {
      const g = stack.pop();
      if (g.index !== undefined) continue;
      g.index = order.length;
      order.push(g);
      for (const id of [...g.neighbors].reverse()) {
        if (groups[id].index === undefined) stack.push(groups[id]);
      }
    }
    let cursor = 72;
    for (const g of order) {
      g.left = cursor;
      g.right = cursor + Math.max(0, g.legs.length - 1) * 168;
      g.x = (g.left + g.right) / 2;
      cursor = g.right + 208;
    }
    const links = [];
    const lanes = [];
    parts.forEach(({node1:a, node2:b}, i) => {
      if (!a || !b) return;
      const [l,r] = groups[a].index < groups[b].index ? [groups[a],groups[b]] : [groups[b],groups[a]];
      let level = 0;
      if (r.index === l.index + 1 && !l.direct) l.direct = true;
      else {
        // A lane can be reused for disjoint spans.
        let k = lanes.findIndex(end => end < l.index);
        if (k < 0) k = lanes.length;
        lanes[k] = r.index;
        level = k + 1;
        l.lanes = Math.max(l.lanes, level);
        r.lanes = Math.max(r.lanes, level);
      }
      links.push({ i, l, r, level });
    });
    return { order, links, top: 104 + lanes.length * 126 };
  }

  function highlight(item) {
    if (active === item) return;
    active?.classList.remove("live");
    active = item;
    svg.querySelector(".reading")?.remove();
    if (!item) return;
    item.classList.add("live");
    const dot = item.querySelector(".node-dot");
    const label = draw(svg, "g", {class:"reading"});
    const text = draw(label, "text", {y:6, "text-anchor":"middle"}, item.dataset.reading);
    const half = text.getComputedTextLength()/2 + 9;
    let x, y;
    if (dot) {
      const cx = dot.cx.baseVal.value;
      x = cx + dot.r.baseVal.value + 12 + half;
      if (x + half > width) x = cx - dot.r.baseVal.value - 12 - half;
      y = dot.cy.baseVal.value - 21;
    } else {
      const pos = item.transform.baseVal.getItem(0).matrix;
      const vertical = item.dataset.vertical === "true";
      x = pos.e - (vertical ? 47 : 0);
      y = pos.f + (vertical ? -42 : 38);
      label.dataset.sign = item.dataset.sign;
    }
    x = Math.max(half+3, Math.min(width-half-3, x));
    label.setAttribute("transform", "translate("+x+" "+y+")");
    label.prepend(draw(label,"rect",{x:-half,y:-15,width:half*2,height:30,rx:8}));
    title.textContent = item.dataset.title;
    detail.textContent = item.dataset.detail;
  }

  function target(parent, cls, heading, message, existing) {
    const g = existing || draw(parent,"g",{class:cls});
    g.setAttribute("class", cls);
    g.setAttribute("tabindex","0");
    g.setAttribute("role","button");
    g.setAttribute("aria-label",heading + ". " + message);
    g.setAttribute("aria-pressed","false");
    g.removeAttribute("aria-disabled");
    g.dataset.title = heading;
    g.dataset.detail = message;
    if (cls === "node") g.dataset.reading = message.replace(" relative to ground","");
    g.onpointerenter = e => { if (e.pointerType !== "touch") highlight(g); };
    g.onpointerleave = () => highlight(pinned);
    g.onblur = () => { if (active === g) highlight(pinned); };
    g.onfocus = () => highlight(g);
    g.onclick = () => {
      const next = pinned === g ? null : g;
      pinned?.setAttribute("aria-pressed", "false");
      pinned = next;
      pinned?.setAttribute("aria-pressed", "true");
      highlight(pinned);
    };
    g.onkeydown = e => {
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); g.onclick(); }
    };
    return g;
  }

  function wire(group, d) {
    path(group, d, "wire-hit");
    return path(group, d, "wire");
  }
  function junction(g,x,y) {
    draw(g,"circle",{cx:x,cy:y,r:4.5,class:"junction"});
  }
  function badge(g,id,x,y) {
    const radius = id > 999 ? 26 : 19;
    draw(g,"circle",{cx:x,cy:y,r:radius+7,class:"halo"});
    draw(g,"circle",{cx:x,cy:y,r:radius,class:"node-dot"});
    draw(g,"text",{x,y:y+6,"text-anchor":"middle",class:"node-index"},id);
  }

  const codes = ["", "V", "R", "I", "CDCS", "CDVS", "VDVS", "VDCS"];
  const units = ["", "V", "Ω", "A", "A/A", "Ω", "V/V", "S"];
  function component(layer, p, i, x, y, vertical, start, drop, current, decimal, inactive, existing) {
    const t = p.type;
    const forward = p.node1 === start;
    const number = t >= 4 ? p.gain : p.value;
    const label = inactive ? (t === 1 ? "Short circuit" : "Open circuit") : number + " " + units[t];
    const control = t < 4 ? "" : t < 6 ? " · Control branch #" + p.controlBranch :
      " · Control nodes " + p.controlNode1 + " (+), " + p.controlNode2 + " (−)";
    const heading = "Component " + (i+1) + " · " + types[t-1].name;
    const magnitude = Math.abs(current);
    const zero = current === 0;
    const arrow = current < 0 ? p.node2 + " → " + p.node1 : p.node1 + " → " + p.node2;
    const amps = magnitude > 0 && magnitude < .005 ? current.toExponential(2) : decimal(current);
    const message = amps + " A" + (zero ? "" : "  (" + arrow + ")") +
      "  ·  Drop " + decimal(drop) + " V (" + p.node1 + " → " + p.node2 + ")  ·  " + label + control;
    const g = target(layer, "part", heading, message, existing);
    g.dataset.part = i+1;
    g.setAttribute("transform", "translate("+x+" "+y+")");
    const angle = (vertical ? 90 : 0) + (forward ? 0 : 180);
    const changed = existing && g.hasAttribute("data-inactive") !== Boolean(inactive);
    g.toggleAttribute("data-inactive",Boolean(inactive));
    if (!existing || changed) {
    g.querySelector(".symbol")?.remove();
    const symbol = draw(g,"g",{transform:"rotate("+angle+")",class:"symbol"});
    draw(symbol,"circle",{r:40,class:"halo"});
    if (inactive && t === 1) path(symbol,"M-36 0H36");
    else if (inactive) {
      path(symbol,"M-36 0H-17M36 0H17");
      for (const cx of [-13,13]) draw(symbol,"circle",{cx,r:4});
    }
    else if (t === 2) path(symbol,"M-36 0h4l5-11 11 22 11-22 10 22 11-22 11 22 5-11h4");
    else {
      if (t < 4) {
        path(symbol,"M-36 0h10M26 0h10");
        draw(symbol,"circle",{r:26});
      } else path(symbol,"M-36 0h3L0-25 33 0 0 25-33 0M33 0h3");
      if ([1,5,6].includes(t)) path(symbol,"M-16 0h11m-5.5-5.5v11M5 0h11");
      else path(symbol,"M-13 0h26m-8-7 8 7-8 7");
    }
    if (changed) {
      g.prepend(symbol);
      if (!motion.matches && symbol.animate) {
        for (const stroke of symbol.querySelectorAll(":not(.halo)")) {
          const length = Math.ceil(stroke.getTotalLength()) + 4;
          drawing.push(stroke.animate({
            strokeDasharray:[length + "px",length + "px"],
            strokeDashoffset:[length + "px","0px"]
          },{duration:950,easing:"ease-in-out"}));
        }
      }
    }
    }
    g.querySelector(".flow")?.remove();
    g.dataset.vertical = vertical;
    g.dataset.sign = current > 0 ? "positive" : current < 0 ? "negative" : "zero";
    g.dataset.reading = (current > 0 ? "+" : "") + amps + " A";
    const flow = draw(g,"g",{class:"flow",transform:
      (vertical ? "translate(-47 0) rotate(90)" : "translate(0 65)") + (forward ? "" : " rotate(180)")});
    path(flow,"M-21 0h42m-9-7 9 7-9 7");
    const short = String(number).length > 8 ? number.toExponential(1) : String(number);
    const caption = inactive ? label : short+" "+units[t];
    if (existing) {
      if (changed) g.querySelector(".part-value").textContent = caption;
      return g;
    }
    const attrs = {x: vertical ? 44 : 0, "text-anchor":vertical ? "start":"middle"};
    draw(g,"text",{...attrs,y:vertical ? -5 : -59,class:"part-label"},"#"+(i+1)+" · "+codes[t]);
    draw(g,"text",{...attrs,y:vertical ? 18 : -39,class:"part-value"},caption);
    draw(g,"rect",vertical ? {x:-39,y:-43,width:155,height:86,class:"part-hit"} :
      {x:-64,y:-76,width:128,height:108,class:"part-hit"});
    return g;
  }

  // The horizontal sweep is time-based so a larger circuit doesn't take longer.
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  const buildTime = 4500;
  let drawing = [];
  function finishDrawing() {
    for (const animation of drawing) animation.cancel();
    drawing = [];
  }
  svg.addEventListener("pointerdown", finishDrawing);
  svg.addEventListener("focusin", finishDrawing);
  motion.addEventListener("change", finishDrawing);

  function drawCircuit(first, last, top, base) {
    if (motion.matches || !svg.animate) return;
    const sweep = x => (x - first) / Math.max(1, last - first);
    const jobs = [];
    function animate(element, frames, start, duration, easing = "ease-out") {
      jobs.push([element, frames, {delay:start, duration, easing, fill:"backwards"}]);
    }
    function trace(element, start, duration, reverse = false) {
      const length = Math.ceil(element.getTotalLength());
      if (!length) return;
      const dash = length + "px " + (length+10) + "px";
      const offset = (reverse ? -1 : 1) * (length+5) + "px";
      animate(element, [
        {strokeDasharray:dash, strokeDashoffset:offset},
        {strokeDasharray:dash, strokeDashoffset:"0px"}
      ], start, duration, "cubic-bezier(.32,0,.55,1)");
    }
    function reveal(element, start, duration) {
      animate(element, {clipPath:["inset(0 100% 0 0) fill-box","inset(0 0% 0 0) fill-box"]}, start, duration);
    }
    function grow(element, start, duration) {
      animate(element, {transform:["scale(0)","scale(1)"]}, start, duration);
    }

    // Trace the supply rail and branches, then join the ground connections.
    for (const wire of svg.querySelectorAll(".wire")) {
      const box = wire.getBBox();
      const x = sweep(box.x);
      if (wire.classList.contains("earth")) trace(wire, 4030, buildTime-4030);
      else if (wire.classList.contains("return-rail")) trace(wire, 3150, 900);
      else if (box.y > top) trace(wire, 1880 + x*1160, 450, true);
      else if (box.height && !box.width) {
        if (box.y < top) trace(wire, 160 + x*1600, 580);
        else trace(wire, 560 + x*1160, 540);
      } else {
        const above = box.y < top;
        trace(wire, x*1770 + (above ? 650 : 0), 300 + sweep(first+box.width)*1400);
      }
    }
    for (const dot of svg.querySelectorAll(".junction")) {
      const x = sweep(dot.cx.baseVal.value);
      const y = dot.cy.baseVal.value;
      grow(dot, y === base ? 2330 + x*1160 : x*1770 + (y < top ? 640 : 80), 200);
    }
    for (const node of svg.querySelectorAll(".node")) {
      const dot = node.querySelector(".node-dot");
      const time = node.dataset.node === "0" ? 3880 : 90 + sweep(dot.cx.baseVal.value)*1770;
      grow(dot, time, 315);
      grow(node.querySelector(".node-index"), time+85, 230);
      grow(node.querySelector(".halo"), time+105, 330);
    }
    for (const part of svg.querySelectorAll(".part")) {
      const pos = part.transform.baseVal.getItem(0).matrix;
      const x = sweep(pos.e);
      const time = pos.f > top ? 1060 + x*1160 : 190 + x*1770 + (pos.f < top ? 650 : 0);
      const strokes = part.querySelectorAll(".symbol > :not(.halo)");
      strokes.forEach((stroke,i) => {
        const mark = i > 0 && i === strokes.length-1;
        trace(stroke, time + (mark ? 410 : i*45), mark ? 260 : 590);
      });
      reveal(part.querySelector(".part-label"), time+390, 350);
      reveal(part.querySelector(".part-value"), time+555, 360);
      grow(part.querySelector(".halo"), time+640, 330);
      const arrow = part.querySelector(".flow path");
      if (arrow) trace(arrow, time+635, 320);
      animate(part.querySelector(".part-hit"), {pointerEvents:["none","none"]}, 0, time+550);
    }
    // Read geometry before starting any animations, then use a single document timeline.
    drawing = jobs.map(([element, frames, options]) => element.animate(frames, options));
    const batch = drawing;
    const finalStroke = drawing.find(a => a.effect.target.classList.contains("earth"));
    finalStroke.onfinish = () => { if (drawing === batch) drawing = []; };
  }

  function resize(factor) {
    const fit = Math.min(1.36, viewport.clientWidth/width, innerHeight*.56/height);
    scale = factor === "initial" ? Math.max(.9,fit) :
      factor === "fit" ? fit : Math.max(Math.min(fit,.4),Math.min(3,scale*factor));
    svg.style.width = width * scale + "px";
    svg.style.height = height * scale + "px";
    document.querySelector("#zoom-in").disabled = scale >= 3;
    document.querySelector("#zoom-out").disabled = scale <= Math.min(fit,.4);
  }
  document.querySelector("#zoom-fit").onclick = () => resize("fit");
  document.querySelector("#zoom-in").onclick = () => resize(1.25);
  document.querySelector("#zoom-out").onclick = () => resize(.8);
  window.addEventListener("resize", () => { if (!page.hidden) resize("initial"); });

  const placements = [];
  function updateSources(solution, decimal, source) {
    if (page.hidden || !placements.length) return open(solution, decimal, source);
    finishDrawing();
    highlight(null);
    pinned = active = null;
    const {n, values} = solution;
    const offset = n*(n+2);
    const drops = offset + counts.nodes;
    for (const node of svg.querySelectorAll(".node")) {
      target(null,"node",node.dataset.title,
        decimal(values[offset+Number(node.dataset.node)])+" V relative to ground",node);
    }
    placements.forEach(({g,x,y,vertical,start},i) => {
      const inactive = source && source !== i+1 && [1,3].includes(parts[i].type);
      component(null,parts[i],i,x,y,vertical,start,values[drops+i],
        values[drops+parts.length+i],decimal,inactive,g);
    });
  }

  function open(solution, decimal, source) {
    placements.length = 0;
    document.querySelector("#solutions").hidden = true;
    document.querySelector("#results").hidden = true;
    page.hidden = false;
    document.title = "Interactive Circuit · Network Theorem";
    page.querySelector("h1").focus({preventScroll:true});
    finishDrawing();
    svg.replaceChildren();
    active = pinned = null;
    const { order, links, top } = layout(counts.nodes, parts);
    const base = top + 244;
    const first = order[0].left;
    const last = order[order.length-1].right;
    width = last + 180;
    height = base + 84;
    svg.setAttribute("viewBox","0 0 "+width+" "+height);
    const {n,values} = solution;
    const offset = n*(n+2);
    const drops = offset + counts.nodes;
    const wires = draw(svg,"g",{});
    const layer = draw(svg,"g",{});
    const nodes = Array.from({length:counts.nodes},(_,id) => {
      const node = target(wires,"node","Node "+id+(id===0 ? " · Ground" : ""),
        decimal(values[offset+id])+" V relative to ground");
      node.dataset.node = id;
      return node;
    });
    function place(i,x,y,vertical,start) {
      const g = component(layer,parts[i],i,x,y,vertical,start,values[drops+i],
        values[drops+parts.length+i],decimal,source && i+1 !== source && [1,3].includes(parts[i].type));
      placements[i] = {g,x,y,vertical,start};
    }
    const groundXs = [];
    for (const g of order) {
      const group = nodes[g.id];
      if (g.right > g.left) wire(group,"M"+g.left+" "+top+"H"+g.right);
      if (g.lanes) wire(group,"M"+g.x+" "+top+"V"+(top-126*g.lanes));
      g.legs.forEach((i,j) => {
        const x = g.left + j * 168;
        const y = (top+base)/2;
        wire(group,"M"+x+" "+top+"V"+(y-36));
        wire(nodes[0],"M"+x+" "+base+"V"+(y+36));
        junction(group,x,top);
        groundXs.push(x);
        place(i,x,y,true,g.id);
      });
    }
    for (const {i,l,r,level} of links) {
      const y = top - level*126;
      const x = (l.right + order[l.index+1].left)/2;
      wire(nodes[l.id],"M"+(level ? l.x : l.right)+" "+y+"H"+(x-36));
      let d = "M"+(x+36)+" "+y;
      // Jump over unrelated wires. Only filled dots represent junctions.
      for (let j=l.index+1;j<r.index;j++) {
        const mid = order[j];
        if (mid.lanes >= level) d += "H"+(mid.x-8)+"q8 -16 16 0";
      }
      wire(nodes[r.id],d+"H"+(level ? r.x : r.left));
      if (level && level < l.lanes) junction(nodes[l.id],l.x,y);
      if (level && level < r.lanes) junction(nodes[r.id],r.x,y);
      place(i,x,y,false,l.id);
    }
    for (const g of order) badge(nodes[g.id],g.id,g.x,top);
    const left = groundXs[0] ?? first;
    const right = groundXs[groundXs.length-1] ?? last;
    const center = (left+right)/2;
    wire(nodes[0],"M"+left+" "+base+"H"+right).classList.add("return-rail");
    wire(nodes[0],"M"+center+" "+base+"v46m-19 0h38m-32 8h26m-19 8h12").classList.add("earth");
    for (const x of groundXs) junction(nodes[0],x,base);
    badge(nodes[0],0,center,base);
    resize("initial");
    viewport.scrollTo(0,0);
    window.scrollTo(0,0);
    title.textContent = detail.textContent = "";
    drawCircuit(first, last, top, base);
  }
  return {open, updateSources};
})();
