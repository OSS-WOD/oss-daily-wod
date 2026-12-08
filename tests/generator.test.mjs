import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  DRY_EXERTIONS,
  eligibleExercises,
  equipmentFits,
  DIFFICULTY_LEVELS,
  generateWod,
  roundCount,
  seedKey,
  snapSessionMinutes,
  WEAPONS,
  shareText,
  formatDayLabel,
  wodLabel,
} from "../js/generator.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const library = JSON.parse(fs.readFileSync(path.join(root, "data/exercises.json"), "utf8"));
const drillDoc = JSON.parse(fs.readFileSync(path.join(root, "data/drills.json"), "utf8"));
const exercises = library.exercises;
const drills = drillDoc.drills;
const carbineDrills = drillDoc.carbineDrills;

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
  const dryRounds = wod.rounds.filter((round) => round.dry);
  const dryNs = dryRounds.map((round) => round.n);
  if (wod.weapon === "none") {
    assert.equal(dryRounds.length, 0, `weapon none must have no dry-fire rounds: ${wod.seedKey}`);
  }
  for (let i = 0; i < dryRounds.length; i += 1) {
    const w = dryRounds[i].drill.weapon;
    if (wod.weapon === "pistol") assert.equal(w, "pistol", wod.seedKey);
    if (wod.weapon === "carbine") assert.equal(w, "carbine", wod.seedKey);
    if (wod.weapon === "both") assert.equal(w, i % 2 === 0 ? "pistol" : "carbine", `both should alternate: ${wod.seedKey}`);
  }
  if (wod.weapon !== "none" && wod.roundCount >= 4) assert.ok(dryNs.length >= 1, `expected a dry-fire round in ${wod.seedKey}`);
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

assert.equal(roundCount(30), 5);
assert.equal(roundCount(60), 10);
assert.equal(roundCount(120), 20);
assert.equal(roundCount(180), 30);
assert.throws(() => roundCount(45));
assert.throws(() => roundCount(90 + 3));
assert.throws(() => roundCount(186));
assert.equal(snapSessionMinutes(45), 48);
assert.equal(snapSessionMinutes(90), 90);
assert.equal(snapSessionMinutes(120), 120);
assert.equal(snapSessionMinutes(10), 30);
assert.equal(snapSessionMinutes(500), 180);
assert.deepEqual(
  DIFFICULTY_LEVELS.map((level) => [level.level, level.workSec, level.restSec]),
  [[1, 60, 300], [2, 120, 240], [3, 180, 180], [4, 240, 120], [5, 300, 60]],
);
for (const level of DIFFICULTY_LEVELS) assert.equal(level.workSec + level.restSec, 360);
assert.equal(seedKey("2026-12-08", ["sandbag", "kettlebell"], 60), "2026-12-08|kettlebell+sandbag|60");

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
const lengths = [];
for (let minutes = 30; minutes <= 180; minutes += 6) lengths.push(minutes);
const difficulties = [1, 2, 3, 4, 5];
const weapons = ["pistol", "carbine", "both", "none"];
assert.deepEqual(WEAPONS, weapons);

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
      const reference = new Map();
      for (const difficulty of difficulties) {
       for (const weapon of weapons) {
        const wod = generateWod({ exercises, drills, carbineDrills, date, equipment, sessionMinutes, difficulty, weapon });
        assertWod(wod, equipment);
        assert.equal(wod.roundCount, sessionMinutes / 6);
        assert.equal(wod.totalSec, sessionMinutes * 60);
        assert.equal(wod.difficulty, difficulty);
        const level = DIFFICULTY_LEVELS[difficulty - 1];
        assert.equal(wod.workSec, level.workSec);
        assert.equal(wod.restSec, level.restSec);
        if (reference.has(weapon)) {
          // Difficulty only changes the split, never the rounds (for the same weapon).
          assert.deepEqual(wod.rounds, reference.get(weapon));
        } else {
          reference.set(weapon, wod.rounds);
        }
        generated += 1;
       }
      }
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
const easy = generateWod({ ...base, difficulty: 1 });
const hard = generateWod({ ...base, difficulty: 5 });
assert.equal(easy.roundCount, 10);
assert.equal(hard.roundCount, 10);
assert.deepEqual(easy.rounds, hard.rounds);
assert.equal(easy.workSec, 60);
assert.equal(hard.workSec, 300);

const defaultDay = generateWod({ ...base });
assert.equal(defaultDay.difficulty, 3);
assert.equal(defaultDay.workSec, 180);
assert.equal(defaultDay.restSec, 180);
assert.equal(defaultDay.roundCount, 10);
assertWod(defaultDay, ["kettlebell", "sandbag"]);

// Carbine drills: same targets as pistol drills, carbine wording, no pistol-only terms.
assert.equal(carbineDrills.length, drills.length);
const pistolTargets = new Set(drills.map((d) => d.targetName));
for (const d of carbineDrills) {
  assert.equal(d.weapon, "carbine");
  assert.ok(pistolTargets.has(d.targetName), d.id);
  assert.match(d.cue, /carbine/i, d.id);
  assert.match(d.cue, /dry-press/i, d.id);
  assert.match(d.cue, /That is 1 pass/);
  assert.equal(/\breload\b|holster/i.test(d.cue), false, `carbine cue uses pistol wording: ${d.id}`);
}
assert.ok(carbineDrills.some((d) => /mag change/i.test(d.cue)));
assert.ok(carbineDrills.some((d) => /low ready/i.test(d.cue)));
assert.ok(carbineDrills.some((d) => /transition/i.test(d.cue)));

const pistolDay = generateWod({ ...base, weapon: "pistol", carbineDrills });
const noneDay = generateWod({ ...base, weapon: "none", carbineDrills });
assert.equal(pistolDay.rounds.filter((r) => r.dry).length > 0, true);
assert.equal(noneDay.rounds.some((r) => r.dry), false);
assert.equal(noneDay.roundCount, pistolDay.roundCount);


// Day label and shuffle.
assert.equal(formatDayLabel("2026-12-08"), "Tue Dec 8");
assert.equal(formatDayLabel("2026-12-07"), "Mon Dec 7");
assert.equal(formatDayLabel("2026-12-09"), "Wed Dec 9");
assert.equal(formatDayLabel("2027-01-01"), "Fri Jan 1");
const standard = generateWod({ ...base, carbineDrills });
const shuffledA = generateWod({ ...base, carbineDrills, shuffleSuffix: "abc123" });
const shuffledA2 = generateWod({ ...base, carbineDrills, shuffleSuffix: "abc123" });
const shuffledB = generateWod({ ...base, carbineDrills, shuffleSuffix: "zzz999" });
assert.equal(standard.seedKey, "2026-12-08|kettlebell+sandbag|60");
assert.equal(shuffledA.seedKey, "2026-12-08|kettlebell+sandbag|60|shuffle:abc123");
assert.notDeepEqual(shuffledA.rounds, standard.rounds);
assert.notDeepEqual(shuffledA.rounds, shuffledB.rounds);
assert.deepEqual(shuffledA.rounds, shuffledA2.rounds);
assert.equal(shuffledA.roundCount, standard.roundCount);
assert.equal(shuffledA.date, standard.date);
assertWod(shuffledA, ["kettlebell", "sandbag"]);
assert.equal(wodLabel(standard), "Tue Dec 8");
assert.equal(wodLabel(shuffledA), "Shuffled WOD · Tue Dec 8");
const labels = { kettlebell: "Kettlebell", sandbag: "Sandbag" };
const shareStd = shareText(standard, labels).split("\n");
const shareShuf = shareText(shuffledA, labels).split("\n");
assert.equal(shareStd[0], "OSS Daily At-Home WOD — Tue Dec 8");
assert.equal(shareShuf[0], "OSS Daily At-Home WOD — Shuffled WOD · Tue Dec 8");
assert.equal(shareStd[1], "60 min · Kettlebell, Sandbag, Bodyweight · weapon: Pistol · 3:00 work / 3:00 rest · 10 rounds");
assert.equal(shareStd.length, shareShuf.length);

console.log(`library ${exercises.length} exercises, ${exercises.filter((e) => e.image).length} with clip art`);
console.log(`checked ${generated} workouts`);
console.log(`sample ${defaultDay.date} ${defaultDay.seedKey}`);
for (const round of defaultDay.rounds) {
  const tag = round.dry ? `DRY ${round.drill.targetName}` : round.group;
  console.log(`  ${round.n}. ${round.exercise.name} [${tag}]`);
}
