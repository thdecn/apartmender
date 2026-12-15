const lessonNav = document.querySelector('.lesson-tabs');

const currentTab = lessonNav.querySelector('[aria-current="page"]');
lessonNav.scrollLeft = currentTab.offsetLeft - (lessonNav.clientWidth - currentTab.offsetWidth) / 2;

function navigateLesson(direction) {
  const link = lessonNav.querySelector('a[rel="' + direction + '"]');
  if (link) link.click();
}

document.addEventListener('keydown', event => {
  if (event.defaultPrevented || event.repeat || event.altKey || event.ctrlKey ||
      event.metaKey || event.shiftKey) return;
  if (event.target.closest?.('input, select, textarea, [contenteditable=true]')) return;
  const step = document.querySelector('.slide-step[data-key="' +
    (event.key === 'ArrowDown' ? 'ArrowDown' : event.key === 'ArrowUp' ? 'ArrowUp' : '') + '"]');
  if (step) {
    event.preventDefault();
    step.click();
    return;
  }
  if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
  event.preventDefault();
  navigateLesson(event.key === 'ArrowRight' ? 'next' : 'prev');
});

let swipeStart;
document.addEventListener('touchstart', event => {
  swipeStart = null;
  if (event.touches.length !== 1 || window.visualViewport?.scale > 1) return;
  if (lessonNav.contains(event.target) || event.target.closest?.('input, select, textarea')) return;
  const touch = event.touches[0];
  const page = document.scrollingElement;
  swipeStart = { x: touch.clientX, y: touch.clientY, atTop: page.scrollTop <= 2,
    atBottom: page.scrollHeight - page.clientHeight - page.scrollTop <= 2 };
}, { passive: true });

document.addEventListener('touchcancel', () => { swipeStart = null; });
document.addEventListener('touchend', event => {
  const start = swipeStart;
  swipeStart = null;
  if (!start || event.touches.length || window.visualViewport?.scale > 1) return;
  const touch = event.changedTouches[0];
  const dx = touch.clientX - start.x;
  const dy = touch.clientY - start.y;
  if (Math.abs(dx) >= 55 && Math.abs(dx) >= 1.5 * Math.abs(dy)) {
    navigateLesson(dx > 0 ? 'next' : 'prev');
    return;
  }
  if (!document.body.hasAttribute('data-step-swipe') || Math.abs(dy) < 55 ||
      Math.abs(dy) < 1.5 * Math.abs(dx)) return;
  if (dy < 0 && start.atBottom || dy > 0 && start.atTop) {
    document.dispatchEvent(new KeyboardEvent('keydown', {
      key: dy < 0 ? 'ArrowDown' : 'ArrowUp', bubbles: true, cancelable: true
    }));
  }
}, { passive: true });
