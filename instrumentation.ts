export async function register() {
  // Build the search index in the background as soon as the server starts, so the first
  // search does not wait for it. Not awaited: the server is ready without it.
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { getSearchEngine } = await import("./lib/search");
    void getSearchEngine().catch((err) =>
      console.error("[search] index build failed", err),
    );
  }
}
