/**
 * OSS Daily At-Home WOD generator.
 *
 * Same date + equipment + session length always yields the same workout.
 * Work/rest only changes how many of those rounds fit. It does not reshuffle
 * the rounds that already fit.
 *
 * Rules encoded here:
 * - Rotate upper, lower, core, and conditioning so the same group is never
 *   back to back, and every group appears before a group repeats.
 * - No timed holds, sleds, or easy-to-cheat rotations are in the library.
 * - Overhead work never requires an ammo can or a handle-less box.
 * - About every 3rd or 4th round is dry-fire plus a short exertion.
 * - Hardcore Females use the Casual rep line. That is a display rule, not a
 *   fourth programmed count.
 */

const GROUPS = ["upper", "lower", "core", "conditioning"];
const MIN_PHASE_SEC = 120;
const MAX_PHASE_SEC = 180;

/** Short dry-fire exertions. Counts are one pass, then the drill, then repeat. */
export const DRY_EXERTIONS = {
  burpees: { hardcore: 5, casual: 4, femCasual: 3, unit: "reps" },
  sprawls: { hardcore: 5, casual: 4, femCasual: 3, unit: "reps" },
  "jumping-jacks": { hardcore: 10, casual: 8, femCasual: 6, unit: "reps" },
  "tuck-jumps": { hardcore: 5, casual: 4, femCasual: 3, unit: "reps" },
  "broad-jumps": { hardcore: 4, casual: 3, femCasual: 2, unit: "reps" },
  "jump-squats": { hardcore: 6, casual: 5, femCasual: 4, unit: "reps" },
  "skater-hops": { hardcore: 6, casual: 5, femCasual: 4, unit: "reps" },
  "push-ups-hand-release": { hardcore: 5, casual: 4, femCasual: 3, unit: "reps" },
  "pushups-pike": { hardcore: 5, casual: 4, femCasual: 3, unit: "reps" },
  "sit-ups": { hardcore: 8, casual: 6, femCasual: 4, unit: "reps" },
  "v-ups": { hardcore: 6, casual: 5, femCasual: 4, unit: "reps" },
  "mountain-climbers": { hardcore: 10, casual: 8, femCasual: 6, unit: "reps" },
};

export function hashSeed(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function rng() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function normalizeEquipment(equipment) {
  const allowed = new Set(["kettlebell", "sandbag", "dumbbells", "pullup", "box"]);
  const unique = [];
  for (const item of equipment || []) {
    if (!allowed.has(item)) {
      throw new Error(`Unknown equipment: ${item}`);
    }
    if (!unique.includes(item)) unique.push(item);
  }
  unique.sort();
  return unique;
}

export function seedKey(date, equipment, sessionMinutes) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new Error(`Date must be YYYY-MM-DD, got ${date}`);
  }
  const gear = normalizeEquipment(equipment);
  const gearKey = gear.length ? gear.join("+") : "bodyweight";
  return `${date}|${gearKey}|${sessionMinutes}`;
}

export function roundCount(sessionMinutes, workSec, restSec) {
  assertPhase("work", workSec);
  assertPhase("rest", restSec);
  if (!Number.isInteger(sessionMinutes) || sessionMinutes <= 0) {
    throw new Error("Session length must be a positive whole number of minutes");
  }
  return Math.floor((sessionMinutes * 60) / (workSec + restSec));
}

function assertPhase(label, sec) {
  if (!Number.isInteger(sec) || sec < MIN_PHASE_SEC || sec > MAX_PHASE_SEC) {
    throw new Error(`${label} must be an integer from ${MIN_PHASE_SEC} to ${MAX_PHASE_SEC} seconds`);
  }
}

export function maxRounds(sessionMinutes) {
  return Math.floor((sessionMinutes * 60) / (MIN_PHASE_SEC + MIN_PHASE_SEC));
}

function shuffle(rng, list) {
  const copy = list.slice();
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function equipmentFits(exercise, owned) {
  return exercise.requiresAny.some((need) => need.every((item) => owned.has(item)));
}

export function eligibleExercises(exercises, equipment) {
  const owned = new Set(["bodyweight", ...normalizeEquipment(equipment)]);
  return exercises.filter((exercise) => equipmentFits(exercise, owned));
}

function groupsWithMoves(pool) {
  return GROUPS.filter((group) => pool.some((exercise) => exercise.group === group));
}

/**
 * Each cycle is a shuffle of every available group.
 * The cycle is rotated so it never starts on the group that just finished.
 */
export function planGroups(rng, groups, count) {
  if (groups.length < 2) {
    throw new Error("Need at least two muscle groups to avoid back-to-back work");
  }
  const plan = [];
  let last = null;
  while (plan.length < count) {
    let cycle = shuffle(rng, groups);
    if (last !== null && cycle[0] === last) {
      const pivot = cycle.findIndex((group) => group !== last);
      cycle = cycle.slice(pivot).concat(cycle.slice(0, pivot));
    }
    for (const group of cycle) {
      if (plan.length && group === plan[plan.length - 1]) continue;
      plan.push(group);
      if (plan.length >= count) break;
    }
    last = plan[plan.length - 1];
  }
  return plan;
}

/** Dry-fire rounds land on round 3 or 4, then every 3 or 4 rounds after that. */
export function planDryRounds(rng, count) {
  const marks = [];
  if (count < 3) return marks;
  let next = 3 + Math.floor(rng() * 2);
  while (next <= count) {
    marks.push(next);
    next += 3 + Math.floor(rng() * 2);
  }
  return marks;
}

function leastUsed(rng, list, counts) {
  let best = Infinity;
  const bag = [];
  for (const item of list) {
    const used = counts.get(item.id) || 0;
    if (used < best) {
      best = used;
      bag.length = 0;
      bag.push(item);
    } else if (used === best) {
      bag.push(item);
    }
  }
  return bag[Math.floor(rng() * bag.length)];
}

function publicExercise(exercise) {
  return {
    id: exercise.id,
    name: exercise.name,
    slug: exercise.slug,
    url: exercise.url,
    image: exercise.image,
    group: exercise.group,
    movement: exercise.movement,
    standard: exercise.standard,
    note: exercise.note || "",
    overhead: Boolean(exercise.overhead),
  };
}

export function formatScaleValue(value, unit) {
  switch (unit) {
    case "reps":
      return `x${value}`;
    case "ft":
      return `${value} ft`;
    case "yd":
      return `${value} yd`;
    case "each-side":
      return `x${value} each side`;
    case "each-leg":
      return `x${value} each leg`;
    case "each-direction":
      return `x${value} each direction`;
    default:
      return String(value);
  }
}

export function formatScaleLine(label, scale, which) {
  return `${label}: ${formatScaleValue(scale[which], scale.unit)}`;
}

export function scalePhrase(scale, which) {
  const value = scale[which];
  switch (scale.unit) {
    case "reps":
      return `${value} ${value === 1 ? "rep" : "reps"}`;
    case "ft":
      return `${value} feet`;
    case "yd":
      return `${value} ${value === 1 ? "yard" : "yards"}`;
    case "each-side":
      return `${value} each side`;
    case "each-leg":
      return `${value} each leg`;
    case "each-direction":
      return `${value} each direction`;
    default:
      return String(value);
  }
}

const DIVISION_SCALE = {
  hardcore: "hardcore",
  casual: "casual",
  "fem-casual": "femCasual",
  "hardcore-female": "casual",
};

export function scaleKeyForDivision(division) {
  const key = DIVISION_SCALE[division];
  if (!key) throw new Error(`Unknown division: ${division}`);
  return key;
}

function cloneScale(scale) {
  return {
    hardcore: scale.hardcore,
    casual: scale.casual,
    femCasual: scale.femCasual,
    unit: scale.unit,
  };
}

export function generateWod({
  exercises,
  drills,
  date,
  equipment,
  sessionMinutes,
  workSec,
  restSec,
}) {
  if (!Array.isArray(exercises) || exercises.length === 0) {
    throw new Error("Exercise library is empty");
  }
  if (!Array.isArray(drills) || drills.length === 0) {
    throw new Error("Dry-fire drill list is empty");
  }
  const gear = normalizeEquipment(equipment);
  const key = seedKey(date, gear, sessionMinutes);
  const shown = roundCount(sessionMinutes, workSec, restSec);
  const planned = maxRounds(sessionMinutes);
  if (shown < 1) {
    throw new Error("That work/rest split does not fit one full round");
  }
  if (shown > planned) {
    throw new Error("Round count exceeds the session");
  }

  const rng = mulberry32(hashSeed(key));
  const dryAt = new Set(planDryRounds(rng, planned));
  const pool = eligibleExercises(exercises, gear);
  const groups = groupsWithMoves(pool);
  const groupPlan = planGroups(rng, groups, planned);
  const byId = new Map(pool.map((exercise) => [exercise.id, exercise]));

  const exertionByGroup = new Map();
  for (const id of Object.keys(DRY_EXERTIONS)) {
    const exercise = byId.get(id);
    if (!exercise) {
      throw new Error(`Dry-fire exertion missing from the eligible pool: ${id}`);
    }
    if (!exertionByGroup.has(exercise.group)) exertionByGroup.set(exercise.group, []);
    exertionByGroup.get(exercise.group).push(exercise);
  }

  const useCounts = new Map();
  const drillQueue = shuffle(rng, drills);
  let drillCursor = 0;
  const rounds = [];

  for (let i = 0; i < planned; i += 1) {
    const n = i + 1;
    const group = groupPlan[i];
    const dry = dryAt.has(n);
    let exercise;
    let scale;
    let drill = null;
    if (dry) {
      const options = exertionByGroup.get(group);
      if (!options || options.length === 0) {
        throw new Error(`No dry-fire exertion for group ${group}`);
      }
      exercise = leastUsed(rng, options, useCounts);
      scale = cloneScale(DRY_EXERTIONS[exercise.id]);
      drill = drillQueue[drillCursor % drillQueue.length];
      drillCursor += 1;
    } else {
      const options = pool.filter((item) => item.group === group);
      if (options.length === 0) {
        throw new Error(`No exercise for group ${group}`);
      }
      exercise = leastUsed(rng, options, useCounts);
      scale = cloneScale(exercise.scale);
    }
    useCounts.set(exercise.id, (useCounts.get(exercise.id) || 0) + 1);
    rounds.push({
      n,
      group,
      dry,
      exercise: publicExercise(exercise),
      scale,
      drill: drill
        ? {
            id: drill.id,
            name: drill.name,
            cue: drill.cue,
            voice: drill.voice,
            targetId: drill.targetId,
            targetName: drill.targetName,
          }
        : null,
    });
  }

  const visible = rounds.slice(0, shown);
  const cycle = workSec + restSec;
  return {
    seedKey: key,
    date,
    equipment: gear,
    sessionMinutes,
    workSec,
    restSec,
    roundCount: visible.length,
    totalSec: visible.length * cycle,
    rounds: visible,
  };
}

export function clock(totalSeconds) {
  const sec = Math.max(0, Math.ceil(totalSeconds));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function shareText(wod, equipmentLabels) {
  const gear = wod.equipment.length
    ? wod.equipment.map((id) => equipmentLabels[id] || id).join(", ")
    : "bodyweight";
  const lines = [
    `OSS Daily At-Home WOD — ${wod.date}`,
    `${wod.sessionMinutes} min · ${gear} · ${clock(wod.workSec)} work / ${clock(wod.restSec)} rest · ${wod.roundCount} rounds`,
    "Hardcore Females use the Casual line. Dry fire only. No live ammunition.",
  ];
  for (const round of wod.rounds) {
    const hc = formatScaleValue(round.scale.hardcore, round.scale.unit);
    const c = formatScaleValue(round.scale.casual, round.scale.unit);
    const fc = formatScaleValue(round.scale.femCasual, round.scale.unit);
    if (round.dry) {
      lines.push(
        `${round.n}. DRY FIRE — ${round.exercise.name} (Hardcore ${hc} / Casual ${c} / Fem Casual ${fc}), then ${round.drill.name} on ${round.drill.targetName}`,
      );
    } else {
      lines.push(
        `${round.n}. ${round.exercise.name} — Hardcore ${hc} / Casual ${c} / Fem Casual ${fc}`,
      );
    }
  }
  lines.push("Targets: https://www.operator.fitness/jwics/free-targets");
  lines.push("https://www.operator.fitness");
  return lines.join("\n");
}
