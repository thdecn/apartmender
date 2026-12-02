// Real browser storage contents, using only local synthetic test contexts.
export async function warmUpStorage(page) {
  return page.evaluate(() => {
    const entries = storage => Object.entries(storage).sort(([a], [b]) => a.localeCompare(b));
    return { local: entries(localStorage), session: entries(sessionStorage) };
  });
}
