import { generate, reviewCases } from './generate.mjs';
export function prepareReview() {
  const cases = reviewCases(), select = document.createElement('select'), group = document.createElement('section');
  select.id = 'review-sample'; select.setAttribute('aria-label', 'Review sample');
  select.style.width = '100%'; select.style.minWidth = '0';
  for (const c of cases) select.add(new Option(`${c.id} · ${c.keyId} · ${c.clef} · ${c.kind} · ${c.minorForm ?? 'major'}`, c.id));
  const description = document.createElement('p'); description.id = 'review-context'; description.setAttribute('aria-live', 'polite');
  const next = document.createElement('button'); next.textContent = 'Next review sample';
  const link = document.createElement('a'); link.href = '../melody/README.md'; link.textContent = 'Musical review instructions and corpus';
  group.append(select, description, next, document.createTextNode(' '), link);
  document.querySelector('h1').after(group); document.querySelector('h1').textContent = 'Generated melody review prototype';
  document.querySelector('main > p').textContent = 'Generated single-measure review sample. Select a note and edit silently; only Check plays your answer. No attempts are saved.';
  const instructions = document.querySelector('a[href="./README.md"]'); instructions.href = '../melody/README.md'; instructions.textContent = 'Musical review scope and instructions';
  document.getElementById('kind').disabled = true; document.getElementById('new').textContent = 'Reset selected sample';
  const current = () => cases[select.selectedIndex];
  select.onchange = () => document.getElementById('new').click();
  next.onclick = () => { select.selectedIndex = (select.selectedIndex + 1) % cases.length; select.onchange(); };
  return { create() {
    const c = current(), x = generate(c.seed, c); document.getElementById('kind').value = c.kind;
    description.textContent = `${c.id} · seed${c.seed} · ${x.keyLabel} · ${x.clef} · ${x.minorForm ?? 'major context'}. Current baseline provisionally accepted; listening is optional.`;
    return x;
  }, report: () => ({ ...current(), musicalQuality: 'Not separately assessed; owner waived the listening gate on 5 December 2026' }) };
}
