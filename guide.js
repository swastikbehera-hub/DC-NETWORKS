const example = document.querySelector('#example');
const steps = document.querySelectorAll('button[data-step]');
const captions = example.querySelectorAll('[data-for]');
const compact = matchMedia('(max-width: 900px)');

function positionExample() {
  const selected = document.querySelector('button[aria-pressed="true"]');
  const target = compact.matches ? selected.closest('li') : document.querySelector('.guide');
  if (example.parentElement !== target) target.append(example);
}

function selectStep(step) {
  for (const item of steps) {
    item.setAttribute('aria-pressed', String(item === step));
  }
  example.dataset.step = step.dataset.step;
  for (const caption of captions) {
    caption.hidden = caption.dataset.for !== step.dataset.step;
  }
  positionExample();
  if (compact.matches) {
    step.closest('li').scrollIntoView({ block: 'nearest' });
  }
}

for (const step of steps) {
  step.addEventListener('click', () => selectStep(step));
}
compact.addEventListener('change', positionExample);
positionExample();