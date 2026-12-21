export function downloadFile(filename, content, type) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  function release() {
    clearTimeout(timer);
    window.removeEventListener('pagehide', release);
    URL.revokeObjectURL(url);
  }
  const timer = setTimeout(release, 1000);
  window.addEventListener('pagehide', release);
  link.click();
}
