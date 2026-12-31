import {trial, ratings} from './recall-schedule.js';

export function recallView(root, rate, dismiss) {
  const dialog = document.createElement('dialog');
  dialog.className = 'green-recall';
  dialog.oncancel = event => event.preventDefault();
  const cue = document.createElement('h2');
  const controls = document.createElement('div');
  const warning = document.createElement('p');
  warning.setAttribute('role','status');
  const label = document.createElement('label');
  const toggle = document.createElement('input');
  toggle.type = 'checkbox';
  label.append(toggle, ' Interleave green practice');
  const guidance = document.createElement('p');
  guidance.textContent = 'Play once from memory, in rhythm, at a tempo you choose.';
  root.append(label, guidance, warning);
  const alert = document.createElement('p');
  alert.setAttribute('role','alert');
  const retry = document.createElement('button');
  retry.textContent = 'Retry save';
  retry.className = 'text-btn';
  const pause = document.createElement('button');
  pause.className = 'text-btn';
  pause.textContent = 'Pause recall for this tab';
  dialog.append(cue, controls, alert, retry, pause);
  document.body.append(dialog);

  function render(state) {
    toggle.checked = state.enabled;
    toggle.disabled = false;
    warning.textContent = alert.textContent = '';
    pause.hidden = retry.hidden = true;
    retry.onclick = null;
    controls.hidden = false;
    if (!state.enabled || !state.pending) return dismiss();
    const {id,token} = state.pending;
    cue.textContent = 'Play ' + trial.find(item => item.id === id).cue + ' from memory.';
    controls.replaceChildren(...ratings.map(rating => {
      const button = document.createElement('button');
      button.textContent = rating;
      button.type = 'button';
      button.className = 'text-btn';
      button.onclick = () => rate({rating,token});
      return button;
    }));
    if (!dialog.open) dialog.showModal();
  }
  return {
    render, toggle, pause,
    checking() {
      cue.textContent = 'Checking login…';
      alert.textContent = '';
      controls.hidden = retry.hidden = true;
      pause.hidden = false;
      if (!dialog.open) dialog.showModal();
    },
    active: () => dialog.open,
    hide() {
      dialog.close();
      retry.onclick = null;
      cue.textContent = alert.textContent = '';
      controls.replaceChildren();
    },
    preferenceRetry(previous) {
      toggle.checked = previous;
      warning.textContent = 'Could not verify this login. Try changing the switch again.';
    },
    suspend(message, enabled = false) {
      toggle.checked = enabled;
      warning.textContent = message;
    },
    unavailable() {
      toggle.disabled = true;
      warning.textContent = 'Recall progress unavailable. Check browser storage and reload to retry.';
    },
    failure(message, onRetry) {
      if (!dialog.open) dialog.showModal();
      cue.textContent = '';
      alert.textContent = message;
      controls.hidden = true;
      pause.hidden = retry.hidden = false;
      retry.onclick = onRetry;
    },
  };
}
