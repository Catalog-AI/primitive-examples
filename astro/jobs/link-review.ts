// Input consists of positions and topic numbers. No text, URLs or credentials.
type Page = { topics: number[]; links: number[] };

export default {
  name: "link-review",
  timeoutSeconds: 120,
  maxAttempts: 2,
  input: {
    parse(input: unknown) {
      if (!input || typeof input !== "object" || Object.keys(input).length !== 1 ||
          !("pages" in input) || !Array.isArray(input.pages) ||
          input.pages.length < 2 || input.pages.length > 1000) {
        throw new Error("Expected 2 to 1000 pages");
      }
      const pages = input.pages;
      function valid(ids: unknown, max: number) {
        return Array.isArray(ids) && ids.length <= 12 && new Set(ids).size === ids.length &&
          ids.every(id => Number.isInteger(id) && id >= 0 && id < max);
      }
      for (const page of pages) {
        if (!page || Object.keys(page).length !== 2 || !valid(page.topics, 10000) ||
            !valid(page.links, pages.length)) throw new Error("Invalid page");
      }
      return { pages: pages as Page[] };
    },
  },
  async run({ pages }: { pages: Page[] }, ctx: { signal: AbortSignal }) {
    let best = null;
    for (const [a, left] of pages.entries()) {
      ctx.signal.throwIfAborted();
      for (let b = a + 1; b < pages.length; b++) {
        const right = pages[b];
        if (left.links.includes(b) || right.links.includes(a)) continue;
        const shared = left.topics.filter(id => right.topics.includes(id)).length;
        if (shared >= 2 && (!best || shared > best.shared)) best = { a, b, shared };
      }
    }
    return { count: pages.length, best };
  },
};
