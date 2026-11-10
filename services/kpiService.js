const prisma = require("../config/prisma");
const notificationService = require("./notificationService");
const { effectiveKpiWeight, computeAchievementRatio } = require("../utils/kpiScoring");

const WEIGHT_TOLERANCE = 0.001; // float rounding slack when checking "sums to <= 100"

// §2.2 "immediate escalation" — always reaches leadership, regardless of
// the reporting chain, on top of the employee's direct supervisor.
const ESCALATION_ROLE_NAMES = ["HR", "CEO", "DEPUTY_CEO", "SUPER_ADMIN"];

// ============================================================
// KRA (Key Result Area) management — Performance Management Framework:
// Role -> KRA -> KPI -> Task. Scoped per employee (see KRA model comment
// in schema.prisma for why). A given employee's KRA weights must never
// add up to more than 100%.
// ============================================================

async function assertKraWeightBudget({ employeeId, weight, excludeKraId }) {
  const existing = await prisma.kRA.findMany({
    where: { employeeId: Number(employeeId), id: excludeKraId ? { not: Number(excludeKraId) } : undefined },
    select: { weight: true },
  });
  const total = existing.reduce((sum, k) => sum + k.weight, 0) + Number(weight);
  if (total > 100 + WEIGHT_TOLERANCE) {
    const already = existing.reduce((sum, k) => sum + k.weight, 0);
    throw new Error(
      `This KRA's weight would push this employee's KRAs to ${total}% — ` +
        `${already}% is already allocated, so this one can be at most ${Math.max(0, 100 - already)}%.`
    );
  }
}

async function createKRA({ employeeId, name, description, weight }) {
  if (weight === undefined || weight === null || Number.isNaN(Number(weight))) {
    throw new Error("Enter this KRA's weight (% of the employee's overall role)");
  }
  const employee = await prisma.employee.findUnique({ where: { id: Number(employeeId) } });
  if (!employee) throw new Error("Employee not found");

  await assertKraWeightBudget({ employeeId, weight: Number(weight) });

  return prisma.kRA.create({
    data: {
      employeeId: Number(employeeId),
      name,
      description: description || undefined,
      weight: Number(weight),
    },
  });
}

async function updateKRA({ kraId, name, description, weight }) {
  const kra = await prisma.kRA.findUnique({ where: { id: Number(kraId) } });
  if (!kra) throw new Error("KRA not found");

  if (weight !== undefined && weight !== null) {
    await assertKraWeightBudget({ employeeId: kra.employeeId, weight: Number(weight), excludeKraId: kra.id });
  }

  return prisma.kRA.update({
    where: { id: kra.id },
    data: {
      name: name !== undefined ? name : undefined,
      description: description !== undefined ? description : undefined,
      weight: weight !== undefined && weight !== null ? Number(weight) : undefined,
    },
  });
}

async function deleteKRA(kraId) {
  const kra = await prisma.kRA.findUnique({ where: { id: Number(kraId) }, include: { kpis: true } });
  if (!kra) throw new Error("KRA not found");
  if (kra.kpis.length > 0) {
    throw new Error("This KRA still has KPIs under it — move or delete those first");
  }
  return prisma.kRA.delete({ where: { id: kra.id } });
}

async function getKRAsForEmployee(employeeId) {
  return prisma.kRA.findMany({
    where: { employeeId: Number(employeeId) },
    include: { kpis: { include: { targets: { where: { employeeId: Number(employeeId) } } } } },
    orderBy: { id: "asc" },
  });
}

// ============================================================
// KPI definitions + Targets (existing behaviour, now KRA/gating/roll-up
// aware — see schema.prisma's KPI model comments for what each field
// means).
// ============================================================

async function assertKpiWeightInKraBudget({ kraId, weightInKra, excludeKpiId }) {
  const existing = await prisma.kPI.findMany({
    where: {
      kraId: Number(kraId),
      includeInWeightedPool: true, // a "pure gate" KPI (§2.2) doesn't consume any of the KRA's 100% pool
      id: excludeKpiId ? { not: Number(excludeKpiId) } : undefined,
    },
    select: { weightInKra: true },
  });
  const already = existing.reduce((sum, k) => sum + (k.weightInKra || 0), 0);
  const total = already + Number(weightInKra);
  if (total > 100 + WEIGHT_TOLERANCE) {
    throw new Error(
      `This KPI's weight-in-KRA would push the KRA to ${total}% — ` +
        `${already}% is already allocated to its other KPIs, so this one can be at most ${Math.max(0, 100 - already)}%.`
    );
  }
}

async function validateKraLink({ kraId, weightInKra, includeInWeightedPool, excludeKpiId }) {
  if (!kraId) return;
  const kra = await prisma.kRA.findUnique({ where: { id: Number(kraId) } });
  if (!kra) throw new Error("KRA not found");

  if (includeInWeightedPool === false) return; // pure gate — no weight to validate

  if (weightInKra === undefined || weightInKra === null || Number.isNaN(Number(weightInKra))) {
    throw new Error("Enter this KPI's weight within its KRA");
  }
  await assertKpiWeightInKraBudget({ kraId, weightInKra: Number(weightInKra), excludeKpiId });
  return kra;
}

function validateGating({ isGating, gateType, gateCapPercent }) {
  if (!isGating) return;
  if (!gateType || !["CAP", "ESCALATE"].includes(gateType)) {
    throw new Error("Choose a gate type — cap or escalate — for a gating KPI");
  }
  if (gateType === "CAP") {
    if (gateCapPercent === undefined || gateCapPercent === null || Number.isNaN(Number(gateCapPercent))) {
      throw new Error("Enter the score cap % for this gating KPI");
    }
    if (Number(gateCapPercent) < 0 || Number(gateCapPercent) > 100) {
      throw new Error("The score cap must be between 0 and 100");
    }
  }
}

async function createKPI({
  name,
  description,
  weight,
  kraId,
  weightInKra,
  direction,
  rollupMethod,
  taskType,
  isGating,
  gateType,
  gateCapPercent,
  includeInWeightedPool,
}) {
  await validateKraLink({ kraId, weightInKra, includeInWeightedPool });
  validateGating({ isGating, gateType, gateCapPercent });

  return prisma.kPI.create({
    data: {
      name,
      description,
      weight: weight !== undefined ? Number(weight) : undefined,
      kraId: kraId ? Number(kraId) : undefined,
      weightInKra: kraId && includeInWeightedPool !== false ? Number(weightInKra) : undefined,
      direction: direction || undefined,
      rollupMethod: rollupMethod || undefined,
      taskType: taskType || undefined,
      isGating: isGating || undefined,
      gateType: isGating ? gateType : undefined,
      gateCapPercent: isGating && gateType === "CAP" ? Number(gateCapPercent) : undefined,
      includeInWeightedPool: includeInWeightedPool !== undefined ? includeInWeightedPool : undefined,
    },
  });
}

async function updateKPI({
  kpiId,
  name,
  description,
  weight,
  kraId,
  weightInKra,
  direction,
  rollupMethod,
  taskType,
  isGating,
  gateType,
  gateCapPercent,
  includeInWeightedPool,
}) {
  const kpi = await prisma.kPI.findUnique({ where: { id: Number(kpiId) } });
  if (!kpi) throw new Error("KPI not found");

  // Anything not explicitly passed keeps its current value — re-validate
  // against the resulting combination, not just the fields that changed.
  const nextKraId = kraId !== undefined ? kraId : kpi.kraId;
  const nextWeightInKra = weightInKra !== undefined ? weightInKra : kpi.weightInKra;
  const nextIncludeInPool = includeInWeightedPool !== undefined ? includeInWeightedPool : kpi.includeInWeightedPool;
  const nextIsGating = isGating !== undefined ? isGating : kpi.isGating;
  const nextGateType = gateType !== undefined ? gateType : kpi.gateType;
  const nextGateCap = gateCapPercent !== undefined ? gateCapPercent : kpi.gateCapPercent;

  if (nextKraId) {
    await validateKraLink({
      kraId: nextKraId,
      weightInKra: nextWeightInKra,
      includeInWeightedPool: nextIncludeInPool,
      excludeKpiId: kpi.id,
    });
  }
  validateGating({ isGating: nextIsGating, gateType: nextGateType, gateCapPercent: nextGateCap });

  return prisma.kPI.update({
    where: { id: kpi.id },
    data: {
      name: name !== undefined ? name : undefined,
      description: description !== undefined ? description : undefined,
      weight: weight !== undefined ? Number(weight) : undefined,
      kraId: kraId !== undefined ? (kraId ? Number(kraId) : null) : undefined,
      weightInKra:
        nextKraId && nextIncludeInPool !== false
          ? Number(nextWeightInKra)
          : kraId === null || includeInWeightedPool === false
            ? null
            : undefined,
      direction: direction || undefined,
      rollupMethod: rollupMethod || undefined,
      taskType: taskType || undefined,
      isGating: isGating !== undefined ? isGating : undefined,
      gateType: nextIsGating ? nextGateType : isGating === false ? null : undefined,
      gateCapPercent: nextIsGating && nextGateType === "CAP" ? Number(nextGateCap) : isGating === false ? null : undefined,
      includeInWeightedPool: includeInWeightedPool !== undefined ? includeInWeightedPool : undefined,
    },
  });
}

async function listKPIs() {
  return prisma.kPI.findMany({ include: { kra: true }, orderBy: { name: "asc" } });
}

async function deleteKPI(kpiId) {
  const kpi = await prisma.kPI.findUnique({ where: { id: Number(kpiId) }, include: { targets: true } });
  if (!kpi) throw new Error("KPI not found");
  if (kpi.targets.length > 0) {
    throw new Error(
      `This KPI has ${kpi.targets.length} target${kpi.targets.length === 1 ? "" : "s"} set against it — delete ${kpi.targets.length === 1 ? "it" : "those"} first`
    );
  }
  return prisma.kPI.delete({ where: { id: kpi.id } });
}

// Blocked (rather than cascaded) when tasks are still linked to it — same
// "handle the children first" pattern as deleteKRA/deleteKPI above, so a
// task's kpiTargetContributionApplied history is never silently lost.
async function deleteTarget(targetId) {
  const target = await prisma.target.findUnique({ where: { id: Number(targetId) }, include: { tasks: true } });
  if (!target) throw new Error("Target not found");
  if (target.tasks.length > 0) {
    throw new Error(
      `${target.tasks.length} task${target.tasks.length === 1 ? " is" : "s are"} linked to this target — unlink or delete ${target.tasks.length === 1 ? "it" : "them"} first`
    );
  }
  return prisma.target.delete({ where: { id: target.id } });
}

async function setTarget({ employeeId, kpiId, period, targetValue }) {
  const kpi = await prisma.kPI.findUnique({ where: { id: Number(kpiId) }, include: { kra: true } });
  if (!kpi) throw new Error("KPI not found");
  if (kpi.kra && kpi.kra.employeeId !== Number(employeeId)) {
    throw new Error("This KPI belongs to another employee's KRA and can't be targeted for this employee");
  }

  return prisma.target.upsert({
    where: {
      employeeId_kpiId_period: {
        employeeId: Number(employeeId),
        kpiId: Number(kpiId),
        period,
      },
    },
    update: { targetValue: Number(targetValue) },
    create: {
      employeeId: Number(employeeId),
      kpiId: Number(kpiId),
      period,
      targetValue: Number(targetValue),
    },
  });
}

// Notifies the employee's supervisor + CEO/HR/Super Admin (§2.2 "immediate
// escalation" — always reaches leadership, not just whoever they report
// to). Called once, only on the transition into a breach, by both this
// file's recordActual() and taskService.js's applyKpiTargetContribution()
// — so a supervisor typing in an actual directly and a pile of completed
// tasks accumulating into one both escalate the same way.
async function escalateGateBreach({ target, kpi }) {
  const employee = await prisma.employee.findUnique({
    where: { id: target.employeeId },
    select: { id: true, firstName: true, lastName: true, supervisorId: true },
  });
  if (!employee) return;

  const recipients = await prisma.employee.findMany({
    where: {
      active: true,
      id: { not: employee.id },
      OR: [{ id: employee.supervisorId || undefined }, { role: { name: { in: ESCALATION_ROLE_NAMES } } }],
    },
    select: { id: true },
  });

  const title = "Gating KPI breached";
  const message = `${employee.firstName} ${employee.lastName} did not meet "${kpi.name}" for ${target.period} — this is a gating KPI, flagged for immediate escalation.`;

  await Promise.all(recipients.map((r) => notificationService.notify(r.id, title, message)));
}

async function recordActual({ targetId, actualValue }) {
  const target = await prisma.target.findUnique({
    where: { id: Number(targetId) },
    include: { kpi: { include: { kra: true } } },
  });
  if (!target) throw new Error("Target not found");

  const actual = Number(actualValue);
  const ratio = computeAchievementRatio(target.kpi, actual, target.targetValue);
  const score = ratio * effectiveKpiWeight(target.kpi);
  const breached = target.kpi.isGating && ratio < 1;
  const wasBreached = target.gateBreached;

  const updated = await prisma.target.update({
    where: { id: target.id },
    data: {
      actualValue: actual,
      score,
      gateBreached: breached,
      gateBreachedAt: breached ? new Date() : target.gateBreachedAt,
    },
  });

  if (target.kpi.isGating && target.kpi.gateType === "ESCALATE" && breached && !wasBreached) {
    await escalateGateBreach({ target, kpi: target.kpi });
  }

  return updated;
}

async function getTargetsForEmployee(employeeId, { period } = {}) {
  return prisma.target.findMany({
    where: {
      employeeId: Number(employeeId),
      period: period || undefined,
    },
    include: { kpi: { include: { kra: true } } },
    orderBy: { period: "desc" },
  });
}

// Overall KPI score for an employee in a given period — sum of weighted
// scores divided by sum of possible weights, expressed as a 0-1 ratio,
// then clamped down to the tightest active CAP gate (§2.2) if any of the
// period's targets breached one.
async function getEmployeeScoreSummary(employeeId, period) {
  const targets = await prisma.target.findMany({
    where: { employeeId: Number(employeeId), period },
    include: { kpi: { include: { kra: true } } },
  });

  const totalWeight = targets.reduce((sum, t) => sum + effectiveKpiWeight(t.kpi), 0);
  const totalScore = targets.reduce((sum, t) => sum + (t.score || 0), 0);
  let overallRatio = totalWeight > 0 ? totalScore / totalWeight : null;

  const activeCaps = targets
    .filter((t) => t.gateBreached && t.kpi.isGating && t.kpi.gateType === "CAP" && t.kpi.gateCapPercent != null)
    .map((t) => t.kpi.gateCapPercent / 100);
  const cappedAt = activeCaps.length > 0 ? Math.min(...activeCaps) : null;
  if (cappedAt !== null && (overallRatio === null || overallRatio > cappedAt)) {
    overallRatio = cappedAt;
  }

  return {
    period,
    targetCount: targets.length,
    totalWeight,
    totalScore,
    overallRatio,
    cappedAt, // null unless a gating KPI's CAP forced the score down — surfaced so the UI can explain why
  };
}

module.exports = {
  createKRA,
  updateKRA,
  deleteKRA,
  getKRAsForEmployee,
  createKPI,
  updateKPI,
  deleteKPI,
  listKPIs,
  setTarget,
  deleteTarget,
  recordActual,
  getTargetsForEmployee,
  getEmployeeScoreSummary,
  escalateGateBreach,
};
