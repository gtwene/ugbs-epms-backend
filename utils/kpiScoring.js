// Shared helper for KPI weight/scoring logic — used by both kpiService.js
// (setting/recording targets directly) and taskService.js (a completed
// task's contribution rolling up into its linked Target). Kept in one
// place so the KRA framework's formulas only live in one spot.

// A KPI's effective weight in scoring is:
//   - 0                                  — when includeInWeightedPool is
//     false: a "pure gate" (§2.2) that sits outside the 100% pool
//     entirely, however it's otherwise configured
//   - kra.weight * weightInKra / 100     — when linked to a KRA
//     (Performance Management Framework: Role -> KRA -> KPI -> Task)
//   - kpi.weight                         — the legacy flat weight, for
//     any KPI not linked to a KRA (kraId null)
//
// Callers must include `kra: true` on the kpi relation they pass in
// whenever kraId may be set, otherwise this silently falls back to the
// flat weight.
function effectiveKpiWeight(kpi) {
  if (kpi.includeInWeightedPool === false) return 0;
  if (kpi.kraId && kpi.kra) {
    return (kpi.kra.weight * kpi.weightInKra) / 100;
  }
  return kpi.weight;
}

// §2.1's "KPI achievement % = Actual ÷ Target" is the common case
// (HIGHER_IS_BETTER — "at least X"), but a handful of KPIs in the
// framework are the opposite: a ceiling that's best kept as low as
// possible, and often a literal zero (stock-outs, food-poisoning
// incidents, pilferage). For those (LOWER_IS_BETTER):
//   - target <= 0 ("zero tolerance"): achievement is 1 if actual is also
//     <= 0, otherwise an immediate 0 — there's no partial credit for
//     "only one incident" against a zero-incidents expectation.
//   - target > 0 (e.g. "wastage <= 2%"): achievement = target / actual,
//     capped at 1 — meeting or beating the ceiling is full marks,
//     exceeding it degrades proportionally.
// Returns a ratio already capped to [0, 1].
function computeAchievementRatio(kpi, actual, target) {
  const a = Number(actual) || 0;
  const t = Number(target) || 0;

  if (kpi.direction === "LOWER_IS_BETTER") {
    if (t <= 0) return a <= 0 ? 1 : 0;
    return Math.max(0, Math.min(t / a, 1));
  }

  return t > 0 ? Math.max(0, Math.min(a / t, 1)) : 0;
}

module.exports = { effectiveKpiWeight, computeAchievementRatio };
