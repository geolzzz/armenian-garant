export async function register() {
  // Build the search index and the index of article mentions in the background as soon as the
  // server starts, so the first request does not wait. Not awaited: the server is ready without.
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { getSearchEngine } = await import("./lib/search");
    const { getBacklinks } = await import("./lib/xref/backlinks");
    void getSearchEngine()
      .catch((err) => console.error("[search] index build failed", err))
      .then(() => getBacklinks())
      .catch((err) => console.error("[backlinks] build failed", err));
  }
}
