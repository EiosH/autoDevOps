function sortByTitleRelevance(results, keyword, normalizeTitle) {
  const query = normalizeTitle(keyword.normalize("NFKC"));
  const tokens = keyword.trim().split(/\s+/u)
    .map(token => normalizeTitle(token.normalize("NFKC")))
    .filter(Boolean);

  function rank(name) {
    if (!query) return [0, 0];
    if (name.trim() === keyword.trim()) return [-1, 0];
    const title = normalizeTitle(name.normalize("NFKC"));
    if (title === query) return [0, 0];
    const position = title.indexOf(query);
    if (position >= 0) return [position === 0 ? 1 : 2, title.length - query.length];
    if (tokens.length > 1 && tokens.every(token => title.includes(token))) {
      return [3, Math.abs(title.length - query.length)];
    }
    return [4, 0];
  }

  return results.map(result => ({ result, score: rank(result.name || "") }))
    .sort((left, right) =>
      left.score[0] - right.score[0] ||
      left.score[1] - right.score[1] ||
      (left.result.name || "").localeCompare(right.result.name || "", "zh-Hans-CN") ||
      (left.result.sourceName || "").localeCompare(right.result.sourceName || "", "zh-Hans-CN"))
    .map(entry => entry.result);
}
