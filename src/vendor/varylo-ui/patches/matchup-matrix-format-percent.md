# MatchupMatrix: a percent formatter

- Files: `gaming/MatchupMatrix.tsx`
- Change: `formatPercent` (a function of the win-rate ratio that replaces the
  locale's `Intl` percent in the cells, the chips, the summary, the narrow
  list and the legend).
- Why: Russian typography of the site writes «57,8%»; ru-RU's `Intl` percent
  writes «57,8 %», so `/standard/matchups/` showed both forms on one page.
- Upstream: not submitted; carry it over when the file is re-copied from the registry.
