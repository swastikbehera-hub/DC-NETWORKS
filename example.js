// Recorded runs of the original C solver for the diagram on this page.
// The first resistor is the controlling branch for the CCCS and CCVS.
const runs = {
  3: { voltage: '9.60 V', current: '12.00 A', resistance: '0.80 Ω' },
  7: { voltage: '4.36 V', current: '12.00 A', resistance: '0.36 Ω' },
  8: { voltage: '3.00 V', current: '3.00 A', resistance: '1.00 Ω' }
};

const load = document.querySelector('#load');
const diagram = document.querySelector('#schematic');
const zoom = document.querySelector('#zoom');

function centerLoad() {
  const part = diagram.querySelector('.selected') || document.querySelector('#part-7');
  const { x, width } = part.getBoundingClientRect();
  diagram.scrollLeft += x + width / 2 - diagram.getBoundingClientRect().x - diagram.clientWidth / 2;
}
zoom.onclick = () => {
  const enlarged = diagram.classList.toggle('enlarged');
  zoom.setAttribute('aria-expanded', String(enlarged));
  zoom.textContent = enlarged ? 'Fit circuit to screen' : 'Enlarge circuit';
  if (enlarged) centerLoad();
};

function showExample() {
  const method = document.querySelector('[name=method]:checked').value;
  const bySource = method === 'superposition';
  const result = runs[load.value];
  document.querySelector('#load-settings').hidden = bySource;
  document.querySelectorAll('.selected').forEach(el => el.classList.remove('selected'));
  if (!bySource) {
    document.querySelector('#part-' + load.value).classList.add('selected');
    document.querySelector('[data-index="' + load.value + '"]').classList.add('selected');
  }
  if (diagram.classList.contains('enlarged')) centerLoad();

  const readings = {
    thevenin: ['Open-circuit voltage', result.voltage, 'Equivalent resistance', result.resistance,
      'With the load removed, the two terminals act like a voltage source in series with a resistor.'],
    norton: ['Short-circuit current', result.current, 'Equivalent resistance', result.resistance,
      'With the load removed, the two terminals act like a current source in parallel with a resistor.'],
    superposition: ['Voltage across Rʟ', '4.00 V', 'Current through Rʟ', '1.00 A',
      'The 12 V supply is the only independent source. Its contribution gives the full response of the 4 Ω load at B. All four dependent sources remain active.']
  };
  ['quantity','primary','secondary-label','secondary','explanation'].forEach((id, i) => {
    document.getElementById(id).textContent = readings[method][i];
  });
}
document.querySelector('.controls').addEventListener('change', showExample);
window.addEventListener('pageshow', showExample);
showExample();
