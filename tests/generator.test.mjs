import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  DRY_EXERTIONS,
  eligibleExercises,
  equipmentFits,
  generateWod,
  maxRounds,
  roundCount,
  seedKey,
} from "../js/generator.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const library = JSON.parse(fs.readFileSync(path.join(root, "data/exercises.json"), "utf8"));
const drillDoc = JSON.parse(fs.readFileSync(path.join(root, "data/drills.json"), "utf8"));
const exercises = library.exercises;
const drills = drillDoc.drills;

const BANNED_IDS = new Set([
  "plank",
  "side-plank",
  "dead-hang",
  "rack-hold",
  "squat-90-degree-hold",
  "pull-up-90-degree-hold",
  "russian-twist",
  "seated-rope-pull",
  "standing-rope-sled-pull",
  "ammo-can-shuttle",
  "tire-flip",
  "tire-slams",
  "battle-rope-double-arm-slams",
  "dummy-drag",
  "jump-rope",
  "jump-rope-single-leg",
  "beer-cooler-carry",
  "wrists-roller",
  "squat-clubbell-flag",
  "ball-slams",
  "bicycle-crunches",
  "wall-sit",
  "drive-the-bus",
  "dips",
]);

const BANNED_TEXT = /\bhold\b|\bsled\b|bicycle|wall sit|ammo can shuttle|battle rope|dummy drag|jump rope/i;
const GROUPS = new Set(["upper", "lower", "core", "conditioning"]);
const GEAR = new Set(["bodyweight", "kettlebell", "sandbag", "dumbbells", "pullup", "box"]);

function assertWod(wod, equipment) {
  assert.equal(wod.rounds.length, wod.roundCount);
  assert.equal(wod.totalSec, wod.roundCount * (wod.workSec + wod.restSec));
  assert.ok(wod.roundCount >= 1);
  const owned = new Set(["bodyweight", ...equipment]);
  const byId = new Map(exercises.map((exercise) => [exercise.id, exercise]));
  for (let i = 0; i < wod.rounds.length; i += 1) {
    const round = wod.rounds[i];
    assert.equal(round.n, i + 1);
    assert.ok(GROUPS.has(round.group), round.group);
    if (i > 0) {
      assert.notEqual(round.group, wod.rounds[i - 1].group, `${wod.seedKey} round ${round.n}`);
    }
    const source = byId.get(round.exercise.id);
    assert.ok(source, round.exercise.id);
    assert.equal(source.group, round.group);
    assert.equal(equipmentFits(source, owned), true, `${round.exercise.id} vs ${equipment.join("+") || "bodyweight"}`);
    assert.equal(BANNED_IDS.has(round.exercise.id), false);
    assert.equal(BANNED_TEXT.test(round.exercise.name), false, round.exercise.name);
    assert.ok(round.scale.hardcore >= round.scale.casual);
    assert.ok(round.scale.casual >= round.scale.femCasual);
    assert.ok(round.scale.femCasual >= 1);
    if (round.dry) {
      assert.ok(DRY_EXERTIONS[round.exercise.id], round.exercise.id);
      assert.ok(round.drill);
      assert.equal(round.scale.hardcore, DRY_EXERTIONS[round.exercise.id].hardcore);
      assert.match(round.drill.cue, /dry-press/i);
      assert.equal(/live fire|live round/i.test(round.drill.cue), false);
    } else {
      assert.equal(round.drill, null);
    }
  }
  const dryNs = wod.rounds.filter((round) => round.dry).map((round) => round.n);
  if (wod.roundCount >= 4) assert.ok(dryNs.length >= 1, `expected a dry-fire round in ${wod.seedKey}`);
  for (const n of dryNs) assert.ok(n >= 3);
  for (let i = 1; i < dryNs.length; i += 1) {
    const gap = dryNs[i] - dryNs[i - 1];
    assert.ok(gap === 3 || gap === 4, `dry gap ${gap} in ${wod.seedKey}`);
  }
}

const ids = new Set();
for (const exercise of exercises) {
  assert.equal(ids.has(exercise.id), false, exercise.id);
  ids.add(exercise.id);
  assert.equal(BANNED_IDS.has(exercise.id), false, exercise.id);
  assert.equal(BANNED_TEXT.test(exercise.name), false, exercise.name);
  assert.ok(GROUPS.has(exercise.group), exercise.id);
  assert.ok(exercise.standard.length > 20 && exercise.standard.length < 320, exercise.id);
  assert.equal(exercise.standard.includes("\n"), false, exercise.id);
  assert.equal(exercise.url, `https://www.operator.fitness/${exercise.slug}`);
  assert.ok(exercise.requiresAny.length > 0, exercise.id);
  for (const set of exercise.requiresAny) {
    assert.ok(set.length > 0);
    for (const item of set) assert.ok(GEAR.has(item), `${exercise.id} ${item}`);
  }
  assert.ok(exercise.scale.hardcore >= exercise.scale.casual);
  assert.ok(exercise.scale.casual >= exercise.scale.femCasual);
  if (exercise.image) {
    assert.equal(fs.existsSync(path.join(root, exercise.image)), true, exercise.image);
  }
  if (exercise.overhead) {
    assert.match(exercise.note, /ammo can/i, exercise.id);
    for (const set of exercise.requiresAny) {
      assert.equal(set.includes("box"), false, exercise.id);
      assert.equal(set.includes("ammo-can"), false, exercise.id);
    }
  }
}

for (const id of Object.keys(DRY_EXERTIONS)) {
  const exercise = exercises.find((item) => item.id === id);
  assert.ok(exercise, id);
  assert.deepEqual(exercise.requiresAny, [["bodyweight"]]);
}

const targetIds = new Set(drillDoc.targets.map((target) => target.id));
const usedTargets = new Set();
assert.equal(drillDoc.packUrl, "https://www.operator.fitness/jwics/free-targets");
for (const drill of drills) {
  assert.ok(targetIds.has(drill.targetId), drill.id);
  assert.equal(drill.targetName.length > 0, true);
  usedTargets.add(drill.targetId);
  assert.match(drill.cue, /That is 1 pass/);
}
for (const target of drillDoc.targets) {
  assert.ok(usedTargets.has(target.id), `target never used: ${target.name}`);
}

assert.equal(roundCount(120, 160, 140), 24);
assert.equal(roundCount(90, 160, 140), 18);
assert.equal(roundCount(60, 160, 140), 12);
assert.equal(roundCount(45, 160, 140), 9);
assert.equal(roundCount(30, 160, 140), 6);
assert.equal(roundCount(30, 120, 120), 7);
assert.equal(roundCount(60, 180, 180), 10);
assert.equal(maxRounds(120), 30);
assert.equal(seedKey("2026-12-08", ["sandbag", "kettlebell"], 45), "2026-12-08|kettlebell+sandbag|45");

const combos = [
  [],
  ["kettlebell"],
  ["sandbag"],
  ["dumbbells"],
  ["pullup"],
  ["box"],
  ["kettlebell", "sandbag"],
  ["pullup", "box"],
  ["dumbbells", "pullup"],
  ["sandbag", "box"],
  ["kettlebell", "sandbag", "dumbbells", "pullup", "box"],
];
const lengths = [30, 45, 60, 90, 120];

for (const equipment of combos) {
  const pool = eligibleExercises(exercises, equipment);
  for (const group of ["upper", "lower", "core", "conditioning"]) {
    assert.ok(pool.some((exercise) => exercise.group === group), `${equipment.join("+") || "bodyweight"} missing ${group}`);
  }
}

let generated = 0;
for (let day = 0; day < 365; day += 1) {
  const date = new Date(Date.UTC(2026, 0, 1 + day)).toISOString().slice(0, 10);
  for (const equipment of combos) {
    for (const sessionMinutes of lengths) {
      const wod = generateWod({
        exercises,
        drills,
        date,
        equipment,
        sessionMinutes,
        workSec: 160,
        restSec: 140,
      });
      assertWod(wod, equipment);
      const again = generateWod({
        exercises,
        drills,
        date,
        equipment,
        sessionMinutes,
        workSec: 160,
        restSec: 140,
      });
      assert.deepEqual(again, wod);
      generated += 1;
    }
  }
}

const base = {
  exercises,
  drills,
  date: "2026-12-08",
  equipment: ["kettlebell", "sandbag"],
  sessionMinutes: 60,
};
const longer = generateWod({ ...base, workSec: 120, restSec: 120 });
const shorter = generateWod({ ...base, workSec: 180, restSec: 180 });
assert.equal(longer.roundCount, 15);
assert.equal(shorter.roundCount, 10);
assert.deepEqual(longer.rounds.slice(0, 10), shorter.rounds);

const defaultDay = generateWod({
  exercises,
  drills,
  date: "2026-12-08",
  equipment: ["kettlebell", "sandbag"],
  sessionMinutes: 45,
  workSec: 160,
  restSec: 140,
});
assert.equal(defaultDay.roundCount, 9);
assertWod(defaultDay, ["kettlebell", "sandbag"]);

console.log(`library ${exercises.length} exercises, ${exercises.filter((e) => e.image).length} with clip art`);
console.log(`checked ${generated} workouts`);
console.log(`sample ${defaultDay.date} ${defaultDay.seedKey}`);
for (const round of defaultDay.rounds) {
  const tag = round.dry ? `DRY ${round.drill.targetName}` : round.group;
  console.log(`  ${round.n}. ${round.exercise.name} [${tag}]`);
}
