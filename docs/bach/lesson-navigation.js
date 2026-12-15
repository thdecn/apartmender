const lessonNav = document.querySelector('.lesson-tabs');

function navigateLesson(direction) {
  const link = lessonNav.querySelector('a[rel="' + direction + '"]');
  if (link) link.click();
}

document.addEventListener('keydown', event => {
  if (event.defaultPrevented || event.repeat || event.altKey || event.ctrlKey ||
      event.metaKey || event.shiftKey) return;
  if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
  event.preventDefault();
  navigateLesson(event.key === 'ArrowRight' ? 'next' : 'prev');
});

let horizontalStart;
document.addEventListener('touchstart', event => {
  horizontalStart = null;
  if (event.touches.length !== 1 || window.visualViewport?.scale > 1) return;
  const touch = event.touches[0];
  horizontalStart = { x: touch.clientX, y: touch.clientY };
}, { passive: true });

document.addEventListener('touchcancel', () => { horizontalStart = null; });
document.addEventListener('touchend', event => {
  const start = horizontalStart;
  horizontalStart = null;
  if (!start || event.touches.length || window.visualViewport?.scale > 1) return;
  const touch = event.changedTouches[0];
  const dx = touch.clientX - start.x;
  const dy = touch.clientY - start.y;
  if (Math.abs(dx) < 55 || Math.abs(dx) < 1.5 * Math.abs(dy)) return;
  navigateLesson(dx > 0 ? 'next' : 'prev');
}, { passive: true });
