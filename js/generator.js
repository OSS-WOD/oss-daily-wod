/**
 * OSS Daily At-Home WOD generator.
 *
 * Same date + equipment + session length always yields the same workout.
 * Every round is a fixed 6-minute rotation (work + rest = 6:00), so
 * rounds = session minutes / 6. The difficulty level only changes how the
 * 6 minutes are split between work and rest. It does not change the rounds.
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
export const ROUND_SEC = 360;
export const SESSION_MIN_MINUTES = 30;
export const SESSION_MAX_MINUTES = 180;
export const SESSION_STEP_MINUTES = 6;
export const DEFAULT_SESSION_MINUTES = 60;
export const DEFAULT_DIFFICULTY = 3;

/** Difficulty splits the fixed 6-minute round between work and rest. */
export const DIFFICULTY_LEVELS = [
  { level: 1, name: "Easiest", workSec: 60, restSec: 300 },
  { level: 2, name: "", workSec: 120, restSec: 240 },
  { level: 3, name: "Medium", workSec: 180, restSec: 180 },
  { level: 4, name: "", workSec: 240, restSec: 120 },
  { level: 5, name: "Hardest", workSec: 300, restSec: 60 },
];

export function difficultyLevel(level) {
  const found = DIFFICULTY_LEVELS.find((item) => item.level === Number(level));
  if (!found) throw new Error(`Difficulty must be a whole number from 1 to 5, got ${level}`);
  return found;
}

export function isValidSessionMinutes(minutes) {
  return Number.isInteger(minutes)
    && minutes >= SESSION_MIN_MINUTES
    && minutes <= SESSION_MAX_MINUTES
    && (minutes - SESSION_MIN_MINUTES) % SESSION_STEP_MINUTES === 0;
}

/** Snap any saved session length onto the 30–180 minute, 6-minute-step slider. */
export function snapSessionMinutes(minutes) {
  const value = Number(minutes);
  if (!Number.isFinite(value)) return DEFAULT_SESSION_MINUTES;
  const steps = Math.round((value - SESSION_MIN_MINUTES) / SESSION_STEP_MINUTES);
  const snapped = SESSION_MIN_MINUTES + steps * SESSION_STEP_MINUTES;
  return Math.min(SESSION_MAX_MINUTES, Math.max(SESSION_MIN_MINUTES, snapped));
}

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

export const WEAPONS = ["pistol", "carbine", "both", "none"];
export const DEFAULT_WEAPON = "pistol";
export const WEAPON_LABEL = { pistol: "Pistol", carbine: "Carbine", both: "Both", none: "None" };

export function normalizeWeapon(weapon) {
  if (weapon === undefined || weapon === null || weapon === "") return DEFAULT_WEAPON;
  if (!WEAPONS.includes(weapon)) throw new Error(`Unknown weapon: ${weapon}`);
  return weapon;
}

export function seedKey(date, equipment, sessionMinutes, weapon = DEFAULT_WEAPON, shuffle = "") {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new Error(`Date must be YYYY-MM-DD, got ${date}`);
  }
  const gear = normalizeEquipment(equipment);
  const gearKey = gear.length ? gear.join("+") : "bodyweight";
  const weaponKey = normalizeWeapon(weapon);
  // Pistol is the original default, so its key is unchanged from earlier versions.
  const base = weaponKey === "pistol"
    ? `${date}|${gearKey}|${sessionMinutes}`
    : `${date}|${gearKey}|${sessionMinutes}|${weaponKey}`;
  // A shuffle suffix makes a fresh random WOD with the same date, gear, and weapon.
  return shuffle ? `${base}|shuffle:${shuffle}` : base;
}

export function roundCount(sessionMinutes) {
  if (!isValidSessionMinutes(sessionMinutes)) {
    throw new Error(
      `Session length must be ${SESSION_MIN_MINUTES} to ${SESSION_MAX_MINUTES} minutes in ${SESSION_STEP_MINUTES}-minute steps, got ${sessionMinutes}`,
    );
  }
  return (sessionMinutes * 60) / ROUND_SEC;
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
  difficulty = DEFAULT_DIFFICULTY,
  weapon = DEFAULT_WEAPON,
  carbineDrills = null,
  shuffleSuffix = "",
}) {
  if (!Array.isArray(exercises) || exercises.length === 0) {
    throw new Error("Exercise library is empty");
  }
  if (!Array.isArray(drills) || drills.length === 0) {
    throw new Error("Dry-fire drill list is empty");
  }
  const gear = normalizeEquipment(equipment);
  const weaponKey = normalizeWeapon(weapon);
  const shuffleKey = shuffleSuffix ? String(shuffleSuffix) : "";
  const key = seedKey(date, gear, sessionMinutes, weaponKey, shuffleKey);
  const planned = roundCount(sessionMinutes);
  const level = difficultyLevel(difficulty);
  const workSec = level.workSec;
  const restSec = level.restSec;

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
  // Separate stream so adding carbine drills never reshuffles the pistol workouts.
  const carbineRng = mulberry32(hashSeed(`${key}|carbine-drills`));
  const carbineQueue = shuffle(carbineRng, carbineDrills && carbineDrills.length ? carbineDrills : drills);
  let carbineCursor = 0;
  let drySeen = 0;
  const rounds = [];

  for (let i = 0; i < planned; i += 1) {
    const n = i + 1;
    const group = groupPlan[i];
    const dry = weaponKey !== "none" && dryAt.has(n);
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
      let useCarbine = weaponKey === "carbine";
      if (weaponKey === "both") useCarbine = drySeen % 2 === 1;
      drySeen += 1;
      if (useCarbine) {
        drill = carbineQueue[carbineCursor % carbineQueue.length];
        carbineCursor += 1;
      } else {
        drill = drillQueue[drillCursor % drillQueue.length];
        drillCursor += 1;
      }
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
            weapon: drill.weapon || (drill.id && drill.id.startsWith("carbine-") ? "carbine" : "pistol"),
          }
        : null,
    });
  }

  const visible = rounds;
  const cycle = ROUND_SEC;
  return {
    seedKey: key,
    date,
    equipment: gear,
    sessionMinutes,
    weapon: weaponKey,
    shuffle: shuffleKey,
    difficulty: level.level,
    difficultyName: level.name,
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

const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// "2026-12-08" -> "Tue Dec 8" (the date is read as a local calendar date).
export function formatDayLabel(date) {
  const [y, m, d] = date.split("-").map(Number);
  const dt = new Date(y, m - 1, d, 12);
  return `${DAY_NAMES[dt.getDay()]} ${MONTH_NAMES[m - 1]} ${d}`;
}

// "Tue Dec 8", or "Shuffled WOD · Tue Dec 8" for a shuffled workout.
export function wodLabel(wod) {
  const day = formatDayLabel(wod.date);
  return wod.shuffle ? `Shuffled WOD · ${day}` : day;
}

export function shareText(wod, equipmentLabels) {
  const gear = [...wod.equipment.map((id) => equipmentLabels[id] || id), "Bodyweight"].join(", ");
  const weaponText = wod.weapon === "none" ? "no weapon (no dry fire)" : `weapon: ${WEAPON_LABEL[wod.weapon] || "Pistol"}`;
  const lines = [
    `OSS Daily At-Home WOD — ${wodLabel(wod)}`,
    `${wod.sessionMinutes} min · ${gear} · ${weaponText} · ${clock(wod.workSec)} work / ${clock(wod.restSec)} rest · ${wod.roundCount} rounds`,
    "Hardcore Females use the Casual line. Dry fire only. No live ammunition.",
  ];
  for (const round of wod.rounds) {
    const hc = formatScaleValue(round.scale.hardcore, round.scale.unit);
    const c = formatScaleValue(round.scale.casual, round.scale.unit);
    const fc = formatScaleValue(round.scale.femCasual, round.scale.unit);
    if (round.dry) {
      lines.push(
        `${round.n}. DRY FIRE (${round.drill.weapon === "carbine" ? "carbine" : "pistol"}) — ${round.exercise.name} (Hardcore ${hc} / Casual ${c} / Fem Casual ${fc}), then ${round.drill.name} on ${round.drill.targetName}`,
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
