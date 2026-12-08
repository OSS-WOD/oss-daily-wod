import {
  DEFAULT_DIFFICULTY,
  DEFAULT_SESSION_MINUTES,
  clock,
  difficultyLevel,
  formatScaleValue,
  generateWod,
  scaleKeyForDivision,
  scalePhrase,
  shareText,
  formatDayLabel,
  wodLabel,
  snapSessionMinutes,
  DEFAULT_WEAPON,
  WEAPON_LABEL,
  normalizeWeapon,
} from "./generator.js";
import { createAudio } from "./audio.js";

const STORAGE_KEY = "oss-daily-wod-v1";
const PACK_URL = "https://www.operator.fitness/jwics/free-targets";
const GEAR = [
  ["kettlebell", "Kettlebell"],
  ["sandbag", "Sandbag"],
  ["dumbbells", "Dumbbells"],
  ["pullup", "Pull-up bar"],
  ["box", "Box / bench"],
];
const GEAR_LABEL = Object.fromEntries(GEAR);

const audio = createAudio();
const $ = (id) => document.getElementById(id);

const state = {
  exercises: [],
  drills: [],
  packUrl: PACK_URL,
  settings: loadSettings(),
  wod: null,
  cardIndex: 0,
  // Day choice and shuffle are not saved; every open starts on Today, standard WOD.
  dayOffset: 0,
  anchorToday: "",
  shuffleSuffix: "",
  rolloverPending: false,
  updateReloadPending: false,
};

const session = {
  division: "hardcore",
  phases: [],
  index: 0,
  running: false,
  endsAt: 0,
  completed: 0,
  startedAt: 0,
  pausedAt: 0,
  pausedMs: 0,
  timer: 0,
  warned10: false,
  beep3: false,
  beep2: false,
  beep1: false,
  finished: false,
  elapsedMs: 0,
};

let wakeLock = null;

function loadSettings() {
  const defaults = {
    equipment: ["kettlebell", "sandbag"],
    sessionMinutes: DEFAULT_SESSION_MINUTES,
    difficulty: DEFAULT_DIFFICULTY,
    weapon: DEFAULT_WEAPON,
    division: "hardcore",
    muted: false,
  };
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
    if (!saved) return defaults;
    return { ...defaults, ...saved, equipment: saved.equipment || defaults.equipment };
  } catch {
    return defaults;
  }
}

function saveSettings() {
  const { equipment, sessionMinutes, difficulty, weapon, division, muted } = state.settings;
  localStorage.setItem(
    STORAGE_KEY,
    JSON.stringify({ equipment, sessionMinutes, difficulty, weapon, division, muted }),
  );
}

function todayISO() {
  const now = new Date();
  const z = (n) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${z(now.getMonth() + 1)}-${z(now.getDate())}`;
}

function esc(value) {
  return String(value).replace(/[&<>"']/g, (ch) => (
    { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]
  ));
}

function show(name) {
  document.body.dataset.screen = name;
  for (const id of ["today", "safety", "timer", "done", "card"]) {
    $(`screen-${id}`).hidden = id !== name;
  }
  document.querySelector("main").scrollTop = 0;
  if (name === "timer") lockScreen();
  else releaseScreen();
  if (name === "today" && state.updateReloadPending) {
    state.updateReloadPending = false;
    window.location.reload();
    return;
  }
  // Apply a midnight rollover that happened during a workout once the WOD list is back.
  if (name === "today" && state.rolloverPending) {
    state.rolloverPending = false;
    refreshTodayAnchor();
    rebuild();
  }
}

function toast(message) {
  const node = $("toast");
  node.hidden = false;
  node.textContent = message;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => {
    node.hidden = true;
  }, 2200);
}

function shiftISO(iso, days) {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(y, m - 1, d + days, 12);
  const z = (n) => String(n).padStart(2, "0");
  return `${dt.getFullYear()}-${z(dt.getMonth() + 1)}-${z(dt.getDate())}`;
}

function currentDate() {
  if (!state.anchorToday) state.anchorToday = todayISO();
  return shiftISO(state.anchorToday, state.dayOffset);
}

// If the phone's local date changed (for example the app sat open past midnight),
// move the anchor so Today means the new day. Returns true if it changed.
function refreshTodayAnchor() {
  const now = todayISO();
  if (state.anchorToday === now) return false;
  state.anchorToday = now;
  return true;
}

function workoutInProgress() {
  const screen = document.body.dataset.screen;
  return screen === "timer" || screen === "safety";
}

function onRefocus() {
  const changed = refreshTodayAnchor();
  if (changed || state.rolloverPending) {
    if (workoutInProgress()) {
      state.rolloverPending = true;
      return;
    }
    state.rolloverPending = false;
    rebuild();
  }
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.getRegistration().then((reg) => reg && reg.update()).catch(() => {});
  }
}

function newShuffleSuffix() {
  const buf = new Uint32Array(2);
  if (window.crypto && crypto.getRandomValues) crypto.getRandomValues(buf);
  else { buf[0] = Math.floor(Math.random() * 2 ** 32); buf[1] = Date.now() >>> 0; }
  return `${buf[0].toString(36)}${buf[1].toString(36)}`;
}

function rebuild() {
  state.wod = generateWod({
    exercises: state.exercises,
    drills: state.drills,
    date: currentDate(),
    shuffleSuffix: state.shuffleSuffix,
    equipment: state.settings.equipment,
    sessionMinutes: state.settings.sessionMinutes,
    difficulty: state.settings.difficulty,
    weapon: state.settings.weapon,
    carbineDrills: state.carbineDrills,
  });
  paintSetup();
  paintDayBar();
  paintOverview();
}

function wodHeading() {
  if (state.shuffleSuffix) return "Shuffled WOD";
  if (state.dayOffset === -1) return "Yesterday's WOD";
  if (state.dayOffset === 1) return "Tomorrow's WOD";
  return "Today's WOD";
}

function paintDayBar() {
  for (const button of document.querySelectorAll("#day button[data-day]")) {
    const on = !state.shuffleSuffix && Number(button.dataset.day) === state.dayOffset;
    button.setAttribute("aria-pressed", String(on));
  }
  $("shuffle-btn").classList.toggle("is-on", Boolean(state.shuffleSuffix));
}

function paintSetup() {
  const { settings } = state;
  for (const input of document.querySelectorAll("#gear input:not([value='bodyweight'])")) {
    input.checked = settings.equipment.includes(input.value);
    input.closest("label").classList.toggle("is-on", input.checked);
  }
  const level = difficultyLevel(settings.difficulty);
  $("length-slider").value = String(settings.sessionMinutes);
  $("length-readout").textContent = `${settings.sessionMinutes} min`;
  const rounds = settings.sessionMinutes / 6;
  $("length-rounds").textContent = `${rounds} rounds`;
  $("length-slider").setAttribute("aria-valuetext", `${settings.sessionMinutes} minutes, ${rounds} rounds`);
  $("difficulty-slider").value = String(level.level);
  const levelLabel = level.name ? `${level.level} · ${level.name}` : `Level ${level.level}`;
  const split = `${clock(level.workSec)} work / ${clock(level.restSec)} rest`;
  $("difficulty-readout").textContent = levelLabel;
  $("difficulty-split").textContent = split;
  $("difficulty-slider").setAttribute("aria-valuetext", `${levelLabel}, ${split}`);
  for (const button of document.querySelectorAll("#weapon button")) {
    button.setAttribute("aria-pressed", String(button.dataset.weapon === settings.weapon));
  }
  for (const button of document.querySelectorAll("#division button")) {
    button.setAttribute("aria-pressed", String(button.dataset.division === settings.division));
  }
  $("division-hint").textContent = settings.division === "hardcore-female"
    ? "You are on the Hardcore Female line. Use the Casual reps."
    : "Hardcore Females use the Casual line.";
  $("sound-btn").textContent = settings.muted ? "Sound off" : "Sound on";
  $("sound-btn").setAttribute("aria-pressed", String(settings.muted));
  audio.setMuted(settings.muted);
}

function weaponSummary(weapon) {
  if (weapon === "none") return "No weapon (no dry fire)";
  return `Weapon: ${WEAPON_LABEL[weapon]}`;
}

function gearNames() {
  return [...state.settings.equipment.map((id) => GEAR_LABEL[id]), "Bodyweight"].join(", ");
}

function weaponTag(drill) {
  return drill && drill.weapon === "carbine" ? "Carbine" : "Pistol";
}

// Selected line only, same rule as the round card, e.g. "Casual: x6" then "Kettlebell: 35 lb".
// Hardcore Female uses the Casual count and is labeled "Hardcore Female".
function selectedLineBits(round, division) {
  const key = scaleKeyForDivision(division);
  const label = DIVISION_LABEL[division] || "Hardcore";
  const w = round.exercise && round.exercise.weight;
  const weight = w && w[key] ? `<span class="round-weight">${esc(w.implement)}: ${esc(w[key])}</span>` : "";
  return `<em><span class="round-line">${esc(label)}: ${esc(briefScaleValue(round.scale, key))}</span></em>${weight}`;
}

function paintOverview() {
  const wod = state.wod;
  const total = clock(wod.totalSec);
  const planned = `${wod.sessionMinutes}:00`;
  const fit = wod.totalSec === wod.sessionMinutes * 60 ? total : `${total} of ${planned}`;
  $("wod-heading").textContent = wodHeading();
  $("target-setup").hidden = wod.weapon === "none";
  // The heading already says "Shuffled WOD", so the summary keeps just the date.
  $("summary").textContent = `${formatDayLabel(wod.date)} · ${gearNames()} · ${weaponSummary(wod.weapon)} · ${clock(wod.workSec)} work / ${clock(wod.restSec)} rest · ${wod.roundCount} rounds · ${fit}`;
  $("round-list").innerHTML = wod.rounds.map((round, index) => {
    const dry = round.drill
      ? `<span class="round-dry"><b>Dry fire:</b> ${esc(round.drill.position)} · ${esc(round.drill.grip)} · ${esc(round.drill.name)} · ${esc(drillTargetText(round.drill))} · ${esc(weaponTag(round.drill))}</span>`
      : "";
    return `<li><button type="button" class="round" data-round="${index}">
      <span class="round-n">${round.n}</span>
      <span>
        <strong>${esc(round.exercise.name)}</strong>
        ${selectedLineBits(round, state.settings.division)}
        <span class="tag">${esc(round.group)}</span>
        ${dry}
      </span>
    </button></li>`;
  }).join("");
  $("start-btn").disabled = wod.roundCount < 1;
}

function scalesHTML(scale, division) {
  const active = scaleKeyForDivision(division);
  const rows = [
    ["hardcore", "Hardcore"],
    ["casual", "Casual"],
    ["femCasual", "Fem Casual"],
  ].map(([key, label]) => {
    const on = key === active ? " is-you" : "";
    return `<p class="scale${on}"><span>${label}</span><b>${esc(formatScaleValue(scale[key], scale.unit))}</b></p>`;
  }).join("");
  const noteOn = division === "hardcore-female" ? " is-you" : "";
  return `<div class="scales">${rows}<p class="fem-note${noteOn}">Hardcore Females use the Casual line.</p></div>`;
}

function artHTML(exercise) {
  if (exercise.image) {
    return `<div class="art"><img src="${esc(exercise.image)}" alt="${esc(exercise.name)} demonstration."></div>`;
  }
  return `<div class="art"><div class="art-empty"><span>OSS</span><strong>${esc(exercise.group)}</strong></div></div>`;
}

function briefScaleValue(scale, which) {
  const value = scale[which];
  switch (scale.unit) {
    case "reps": return `x${value}`;
    case "ft": return `${value} ft`;
    case "yd": return `${value} yd`;
    case "each-side": return `x${value} per side`;
    case "each-leg": return `x${value} per leg`;
    case "each-direction": return `x${value} each direction`;
    default: return String(value);
  }
}

const DIVISION_LABEL = {
  hardcore: "Hardcore",
  casual: "Casual",
  "fem-casual": "Fem Casual",
  "hardcore-female": "Hardcore Female",
};

// One big line for the athlete's own line only, e.g. "Casual: x6".
// Hardcore Female shows the Casual count and is labeled "Hardcore Female".
function briefScalingHTML(scale, division, exercise) {
  const key = scaleKeyForDivision(division);
  const label = DIVISION_LABEL[division] || "Hardcore";
  const weight = exercise && exercise.weight ? exercise.weight[key] : "";
  const implement = exercise && exercise.weight ? exercise.weight.implement : "";
  const weightLine = weight
    ? `<p class="brief-weight">${esc(implement)}: ${esc(weight)}</p>`
    : "";
  return `<p class="brief-scale"><span class="bs is-you">${esc(label)}: ${esc(briefScaleValue(scale, key))}</span></p>${weightLine}`;
}

function briefArtHTML(exercise) {
  if (exercise.image) {
    return `<div class="brief-art"><img src="${esc(exercise.image)}" alt="${esc(exercise.name)} demonstration."></div>`;
  }
  return "";
}

function drillTargetText(drill) {
  return `${drill.targetName} · ${drill.zone} · ${drill.reps}`;
}

function briefDryHTML(round) {
  if (!round.drill) return "";
  const d = round.drill;
  const img = d.image
    ? `<div class="brief-target"><img src="${esc(d.image)}" alt="${esc(d.targetName)} with the ${esc(d.zone)} marked."></div>`
    : "";
  return `<div class="brief-dry">
      <p class="brief-dry-head">DRY FIRE · ${esc(weaponTag(d))}</p>
      <p class="brief-stance"><span>${esc(d.position)}</span><span class="stance-sep">·</span><span>${esc(d.grip)}</span></p>
      <p class="brief-drill">${esc(d.name)}</p>
      <p class="brief-target-line">${esc(drillTargetText(d))}</p>
      ${img}
    </div>`;
}

// Station-brief cover style: title, big centered clip art, one scaling line, DRY FIRE block with the silhouette at the bottom center.
function cardHTML(round, division, nextName) {
  return `<article class="card brief${round.drill ? "" : " no-drill"}">
    <h3 class="brief-title">${esc(round.exercise.name)}</h3>
    ${briefArtHTML(round.exercise)}
    ${briefScalingHTML(round.scale, division, round.exercise)}
    ${briefDryHTML(round)}
  </article>`;
}

function openCard(index) {
  state.cardIndex = index;
  const round = state.wod.rounds[index];
  const next = state.wod.rounds[index + 1];
  $("card-body").innerHTML = cardHTML(round, state.settings.division, next ? next.exercise.name : "");
  show("card");
}

function paintSafety() {
  const none = state.settings.weapon === "none";
  for (const label of document.querySelectorAll("#safety-form label[data-safety]")) {
    const hide = none && label.dataset.safety === "weapon";
    label.hidden = hide;
    const box = label.querySelector("input");
    box.disabled = hide;
  }
  $("safety-heading").textContent = none ? "Safety check" : "Dry-fire safety check";
  $("safety-lede").textContent = none
    ? "Tick every line. The timer stays locked until you do."
    : "Tick every line. The timer stays locked until you do. This session is dry fire. It is never live fire.";
  for (const box of document.querySelectorAll("#safety-form input")) box.checked = false;
  $("safety-start").disabled = true;
  $("safety-target-setup").hidden = none;
}

function safetyReady() {
  const boxes = [...document.querySelectorAll("#safety-form input")].filter((box) => !box.disabled);
  $("safety-start").disabled = boxes.length === 0 || boxes.some((box) => !box.checked);
}

function buildPhases(wod) {
  const phases = [{ kind: "intro", seconds: 3, round: 0 }];
  wod.rounds.forEach((round, index) => {
    phases.push({ kind: "work", seconds: wod.workSec, round: index });
    phases.push({ kind: "rest", seconds: wod.restSec, round: index });
  });
  return phases;
}

function workLine(round) {
  const phrase = scalePhrase(round.scale, scaleKeyForDivision(session.division));
  if (round.drill) return `Work. ${phrase} ${round.exercise.name}. Then dry fire: ${round.drill.position}, ${round.drill.grip}. ${round.drill.voice}.`;
  return `Work. ${round.exercise.name}. ${phrase}.`;
}

function restLine(next) {
  if (!next) return "Rest. Last round. Recover.";
  if (next.drill) return `Rest. Next up: ${next.exercise.name}, then dry fire.`;
  return `Rest. Next up: ${next.exercise.name}.`;
}

function startSession() {
  audio.unlock();
  audio.say("Ready.");
  session.division = state.settings.division;
  session.phases = buildPhases(state.wod);
  session.index = 0;
  session.running = true;
  session.completed = 0;
  session.startedAt = Date.now();
  session.pausedAt = 0;
  session.pausedMs = 0;
  session.finished = false;
  clearInterval(session.timer);
  show("timer");
  enterPhase(0, false);
  session.timer = setInterval(tick, 100);
  tick();
}

function enterPhase(index, announce) {
  session.index = index;
  const phase = session.phases[index];
  session.endsAt = Date.now() + phase.seconds * 1000;
  session.warned10 = false;
  session.beep3 = false;
  session.beep2 = false;
  session.beep1 = false;
  paintPhase();
  if (announce) announcePhase(phase);
}

function announcePhase(phase) {
  const round = state.wod.rounds[phase.round];
  const next = state.wod.rounds[phase.round + 1];
  if (phase.kind === "work") {
    audio.start();
    audio.say(workLine(round));
  } else if (phase.kind === "rest") {
    audio.end();
    audio.say(restLine(next));
  }
}

function advance(skipped) {
  const phase = session.phases[session.index];
  if (phase.kind === "work" && !skipped) session.completed += 1;
  const next = session.index + 1;
  if (next >= session.phases.length) {
    finishSession();
    return;
  }
  enterPhase(next, true);
}

function tick() {
  if (!session.running) return;
  if (Date.now() >= session.endsAt) {
    advance(false);
    return;
  }
  if (window.speechSynthesis) window.speechSynthesis.resume();
  const left = (session.endsAt - Date.now()) / 1000;
  $("clock").textContent = clock(left);
  const phase = session.phases[session.index];
  const whole = Math.ceil(left);
  if (phase.kind !== "work" && whole <= 3 && whole >= 1) {
    const flag = `beep${whole}`;
    if (!session[flag]) {
      session[flag] = true;
      audio.countdown();
    }
  }
  if ((phase.kind === "work" || phase.kind === "rest") && left <= 10 && !session.warned10) {
    session.warned10 = true;
    audio.say("10 seconds.");
  }
}

function catchUp() {
  if (!session.running) return;
  let hops = 0;
  while (Date.now() >= session.endsAt && hops < 80) {
    hops += 1;
    const phase = session.phases[session.index];
    if (phase.kind === "work") session.completed += 1;
    if (session.index + 1 >= session.phases.length) {
      finishSession();
      return;
    }
    const finishedAt = session.endsAt;
    session.index += 1;
    session.endsAt = finishedAt + session.phases[session.index].seconds * 1000;
  }
  if (!hops) return;
  const left = (session.endsAt - Date.now()) / 1000;
  session.warned10 = left <= 10;
  session.beep3 = left <= 3;
  session.beep2 = left <= 2;
  session.beep1 = left <= 1;
  paintPhase();
  announcePhase(session.phases[session.index]);
}

function paintPhase() {
  const phase = session.phases[session.index];
  const round = state.wod.rounds[phase.round];
  const next = state.wod.rounds[phase.round + 1];
  const label = $("phase-label");
  label.className = `phase ${phase.kind === "intro" ? "ready" : phase.kind}`;
  if (phase.kind === "intro") label.textContent = "Ready";
  else if (phase.kind === "work") label.textContent = "Work";
  else label.textContent = "Rest";
  const total = state.wod.roundCount;
  let display = round;
  let nextName = "";
  if (phase.kind === "rest" && next) {
    display = next;
    $("round-label").textContent = `Rest after round ${round.n} · next is round ${next.n} of ${total}`;
  } else if (phase.kind === "rest") {
    $("round-label").textContent = `Last rest · round ${round.n} of ${total}`;
    nextName = "Session complete after this rest.";
  } else {
    $("round-label").textContent = `Round ${round.n} of ${total}`;
    nextName = next ? next.exercise.name : "";
  }
  $("clock").textContent = clock(Math.max(0, (session.endsAt - Date.now()) / 1000));
  $("timer-body").innerHTML = cardHTML(display, session.division, nextName);
  $("pause-btn").textContent = session.running ? "Pause" : "Resume";
}

function pauseOrResume() {
  audio.unlock();
  if (session.running) {
    session.running = false;
    session.pausedAt = Date.now();
    session.remainingSnapshot = Math.max(0, session.endsAt - Date.now());
    clearInterval(session.timer);
    $("pause-btn").textContent = "Resume";
    $("phase-label").textContent = "Paused";
    return;
  }
  session.pausedMs += Date.now() - session.pausedAt;
  session.endsAt = Date.now() + session.remainingSnapshot;
  session.running = true;
  session.timer = setInterval(tick, 100);
  $("pause-btn").textContent = "Pause";
  const phase = session.phases[session.index];
  const live = state.wod.rounds[phase.round];
  $("phase-label").textContent = phase.kind === "work"
    ? "Work"
    : phase.kind === "rest" ? "Rest" : "Ready";
  tick();
}

function elapsedMs() {
  if (!session.startedAt) return 0;
  if (session.finished) return session.elapsedMs;
  const end = session.running ? Date.now() : (session.pausedAt || Date.now());
  return Math.max(0, end - session.startedAt - session.pausedMs);
}

function finishSession() {
  if (session.finished) return;
  const end = session.running ? Date.now() : (session.pausedAt || Date.now());
  session.elapsedMs = Math.max(0, end - session.startedAt - session.pausedMs);
  session.finished = true;
  session.running = false;
  clearInterval(session.timer);
  audio.finish();
  audio.say("Session complete.");
  releaseScreen();
  paintDone();
  show("done");
}

function paintDone() {
  const wod = state.wod;
  const minutes = Math.round(elapsedMs() / 60000);
  const lines = wod.rounds.slice(0, session.completed).map((round) => {
    const extra = round.drill ? ` + Dry fire: ${esc(round.drill.name)}` : "";
    return `<li>${esc(round.exercise.name)}${extra}</li>`;
  }).join("");
  $("done-body").innerHTML = `
    <p class="stat">${session.completed} / ${wod.roundCount}</p>
    <p>Rounds finished · about ${minutes} min on the clock · ${esc(wodLabel(wod))}</p>
    <p>${esc(gearNames())}. ${esc(clock(wod.workSec))} work / ${esc(clock(wod.restSec))} rest.</p>
    <ul>${lines || "<li>Ended before the first work window finished.</li>"}</ul>
    <p class="hint">Dry fire only. Hardcore Females use the Casual line.</p>
  `;
  $("feedback-btn").href = feedbackUrl(wod);
}

const FEEDBACK_FORM = "https://docs.google.com/forms/d/e/1FAIpQLSe5BjJ8jhIaMZF7bbkA88sbiOvadICrqCh4P3oTbl4Aphgwzg/viewform?usp=pp_url";

// Pre-filled Google Form. Difficulty (entry.654025587) is left for the user to pick.
function feedbackDetails(wod) {
  const seed = wod.shuffle ? `Shuffle ${wod.seedKey}` : `Seed ${wod.seedKey}`;
  const level = wod.difficultyName ? `Difficulty ${wod.difficulty} ${wod.difficultyName}` : `Difficulty ${wod.difficulty}`;
  const names = wod.rounds.map((round) => round.exercise.name).join(", ");
  return [
    `WOD ${wod.date} (${formatDayLabel(wod.date)})`,
    seed,
    `${level} (${clock(wod.workSec)} work / ${clock(wod.restSec)} rest)`,
    `${wod.sessionMinutes} min session`,
    `${wod.roundCount} rounds (${session.completed} finished)`,
    `Exercises: ${names}`,
  ].join(" · ");
}

function feedbackUrl(wod) {
  const line = DIVISION_LABEL[state.settings.division] || "Hardcore";
  const weapon = WEAPON_LABEL[wod.weapon] || "Pistol";
  return `${FEEDBACK_FORM}&entry.1164675520=${encodeURIComponent(line)}&entry.1319876643=${encodeURIComponent(weapon)}&entry.807751020=${encodeURIComponent(feedbackDetails(wod))}`;
}

async function shareCurrent() {
  const text = shareText(state.wod, GEAR_LABEL, state.settings.division);
  try {
    if (navigator.share) {
      await navigator.share({ title: "OSS At Home Dry-Fire WOD", text });
      return;
    }
  } catch (error) {
    if (error && error.name === "AbortError") return;
  }
  try {
    await navigator.clipboard.writeText(text);
    toast("Copied today's WOD");
  } catch {
    toast("Share is not available on this browser");
    console.log(text);
  }
}

async function lockScreen() {
  if (!("wakeLock" in navigator)) return;
  try {
    wakeLock = await navigator.wakeLock.request("screen");
  } catch {
    wakeLock = null;
  }
}

async function releaseScreen() {
  try {
    await wakeLock?.release();
  } catch {
    /* already released */
  }
  wakeLock = null;
}


/* ---------- Add to Home Screen ---------- */
const INSTALL_DISMISS_KEY = "oss-wod-install-dismissed";
let deferredInstallPrompt = null;

function isStandalone() {
  return (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches)
    || window.navigator.standalone === true;
}

function isIOS() {
  const ua = navigator.userAgent || "";
  return /iPad|iPhone|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

function installDismissed() {
  try {
    return localStorage.getItem(INSTALL_DISMISS_KEY) === "1";
  } catch {
    return false;
  }
}

function updateInstallBar() {
  const bar = $("install-bar");
  if (!bar) return;
  if (isStandalone() || installDismissed()) {
    bar.hidden = true;
    return;
  }
  bar.hidden = !(deferredInstallPrompt || isIOS());
}

function bindInstall() {
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferredInstallPrompt = event;
    updateInstallBar();
  });
  window.addEventListener("appinstalled", () => {
    deferredInstallPrompt = null;
    $("install-bar").hidden = true;
  });
  $("install-btn").addEventListener("click", async () => {
    if (deferredInstallPrompt) {
      const promptEvent = deferredInstallPrompt;
      deferredInstallPrompt = null;
      promptEvent.prompt();
      try {
        await promptEvent.userChoice;
      } catch {
        /* ignore */
      }
      updateInstallBar();
      return;
    }
    if (isIOS()) $("ios-sheet").hidden = false;
  });
  $("install-dismiss").addEventListener("click", () => {
    try {
      localStorage.setItem(INSTALL_DISMISS_KEY, "1");
    } catch {
      /* ignore */
    }
    $("install-bar").hidden = true;
  });
  $("ios-sheet-close").addEventListener("click", () => {
    $("ios-sheet").hidden = true;
  });
  $("ios-sheet").addEventListener("click", (event) => {
    if (event.target === $("ios-sheet")) $("ios-sheet").hidden = true;
  });
  updateInstallBar();
}

/* ---------- Share My WOD image (1080x1080) ---------- */
const APP_LINK = "https://oss-wod.github.io/oss-daily-wod/";
const DISPLAY_FONT = '"Arial Narrow", "Liberation Sans Narrow", "Nimbus Sans Narrow", "Roboto Condensed", "Segoe UI", sans-serif';
const SHARE_HASHTAG = "#OperatorSyndicateSeries";

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

function fitText(ctx, text, maxWidth, startPx, weight = "400", family = 'Impact, "Arial Narrow", Haettenschweiler, sans-serif') {
  let size = startPx;
  do {
    ctx.font = `${weight} ${size}px ${family}`;
    if (ctx.measureText(text).width <= maxWidth) break;
    size -= 2;
  } while (size > 18);
  return size;
}

function shareCardText() {
  return `I completed today's OSS At Home Dry-Fire WOD. ${SHARE_HASHTAG} ${APP_LINK}`;
}

async function buildShareCard() {
  const wod = state.wod;
  const size = 1080;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  const dark = "#10120e";
  const raise = "#1b1f14";
  const tan = "#e6d3ae";
  const tanDim = "#b6a88a";
  const olive = "#9aa85a";
  const paper = "#f4f0e6";

  ctx.fillStyle = dark;
  ctx.fillRect(0, 0, size, size);
  // olive frame with a tan inner line, like the badge icons
  ctx.strokeStyle = "#343b1e";
  ctx.lineWidth = 36;
  ctx.strokeRect(18, 18, size - 36, size - 36);
  ctx.strokeStyle = tan;
  ctx.lineWidth = 4;
  ctx.strokeRect(48, 48, size - 96, size - 96);

  // logo
  try {
    const logo = await loadImage("icons/logo-header@3x.png");
    const h = 190;
    const w = (logo.width / logo.height) * h;
    ctx.drawImage(logo, size / 2 - w / 2, 78, w, h);
  } catch {
    /* logo optional */
  }

  ctx.textAlign = "center";
  ctx.fillStyle = olive;
  ctx.font = '600 34px "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
  ctx.fillText("OPERATOR SYNDICATE SERIES", size / 2, 318);

  ctx.fillStyle = paper;
  const titleSize = fitText(ctx, "OSS AT HOME DRY-FIRE WOD", size - 190, 96, "700", DISPLAY_FONT);
  ctx.font = `700 ${titleSize}px ${DISPLAY_FONT}`;
  ctx.fillText("OSS AT HOME DRY-FIRE WOD", size / 2, 404);

  ctx.fillStyle = tan;
  ctx.font = `700 120px ${DISPLAY_FONT}`;
  ctx.fillText("COMPLETED", size / 2, 520);

  const minutes = Math.round(elapsedMs() / 60000);
  const completed = session.completed;
  const levelName = wod.difficultyName ? `${wod.difficulty} · ${wod.difficultyName}` : `Level ${wod.difficulty}`;
  const lineName = DIVISION_LABEL[state.settings.division] || "Hardcore";
  const weaponName = wod.weapon === "none" ? "None" : (WEAPON_LABEL[wod.weapon] || "Pistol");

  ctx.fillStyle = tanDim;
  ctx.font = '600 40px "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
  ctx.fillText(formatDayLabel(wod.date) + (wod.shuffle ? " · Shuffled WOD" : ""), size / 2, 580);

  // stats row
  const stats = [
    ["ROUNDS", `${completed} / ${wod.roundCount}`],
    ["MINUTES", `${minutes}`],
    ["DIFFICULTY", levelName],
  ];
  const colW = (size - 160) / stats.length;
  stats.forEach(([label, value], i) => {
    const x = 80 + colW * i + colW / 2;
    ctx.fillStyle = raise;
    ctx.fillRect(80 + colW * i + 8, 610, colW - 16, 120);
    ctx.fillStyle = olive;
    ctx.font = '700 28px "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
    ctx.fillText(label, x, 652);
    ctx.fillStyle = tan;
    fitText(ctx, value, colW - 40, 52);
    ctx.fillText(value, x, 712);
  });

  ctx.fillStyle = paper;
  ctx.font = '600 36px "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
  ctx.fillText(`Line: ${lineName}   ·   Weapon: ${weaponName}`, size / 2, 780);

  // exercise list
  const rounds = wod.rounds.slice(0, Math.max(completed, 0));
  const maxLines = 5;
  let names = rounds.map((r) => r.exercise.name);
  if (names.length === 0) names = wod.rounds.map((r) => r.exercise.name);
  let shown = names;
  let extra = 0;
  if (names.length > maxLines) {
    shown = names.slice(0, maxLines - 1);
    extra = names.length - shown.length;
  }
  const listText = shown.join("  ·  ") + (extra ? `  ·  +${extra} more` : "");
  ctx.fillStyle = tanDim;
  // wrap into up to 2 lines
  ctx.font = '500 32px "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
  const words = listText.split("  ·  ");
  const lines = [];
  let current = "";
  for (const word of words) {
    const candidate = current ? `${current}  ·  ${word}` : word;
    if (ctx.measureText(candidate).width > size - 200 && current) {
      lines.push(current);
      current = word;
    } else {
      current = candidate;
    }
  }
  if (current) lines.push(current);
  lines.slice(0, 2).forEach((line, i) => ctx.fillText(line, size / 2, 840 + i * 44));

  ctx.fillStyle = olive;
  ctx.font = '700 40px "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
  ctx.fillText("operator.fitness", size / 2, 960);
  ctx.fillStyle = tanDim;
  ctx.font = '500 30px "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
  ctx.fillText("oss-wod.github.io/oss-daily-wod", size / 2, 1004);

  return new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
}

async function shareMyWod() {
  let blob;
  try {
    blob = await buildShareCard();
  } catch {
    toast("Could not build the share image");
    return;
  }
  const file = new File([blob], "oss-wod-completed.png", { type: "image/png" });
  const text = shareCardText();
  if (navigator.canShare && navigator.canShare({ files: [file] }) && navigator.share) {
    try {
      await navigator.share({ files: [file], text, title: "OSS At Home Dry-Fire WOD" });
      return;
    } catch (error) {
      if (error && error.name === "AbortError") return;
    }
  }
  // Fallback: download the image and copy the text.
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "oss-wod-completed.png";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  try {
    await navigator.clipboard.writeText(text);
    toast("Image downloaded and share text copied");
  } catch {
    toast("Image downloaded");
  }
}

function bind() {
  $("day").addEventListener("click", (event) => {
    const button = event.target.closest("button[data-day]");
    if (!button) return;
    refreshTodayAnchor();
    state.dayOffset = Number(button.dataset.day);
    state.shuffleSuffix = "";
    rebuild();
  });
  $("shuffle-btn").addEventListener("click", () => {
    refreshTodayAnchor();
    state.shuffleSuffix = newShuffleSuffix();
    rebuild();
  });
  document.querySelector("#gear .locked").addEventListener("click", (event) => {
    // Bodyweight is always included; tapping it does nothing.
    event.preventDefault();
  });
  $("gear").addEventListener("change", () => {
    state.settings.equipment = [...document.querySelectorAll("#gear input:checked:not([value='bodyweight'])")].map((input) => input.value);
    saveSettings();
    rebuild();
  });
  $("length-slider").addEventListener("input", (event) => {
    state.settings.sessionMinutes = snapSessionMinutes(event.target.value);
    saveSettings();
    rebuild();
  });
  $("difficulty-slider").addEventListener("input", (event) => {
    state.settings.difficulty = difficultyLevel(event.target.value).level;
    saveSettings();
    rebuild();
  });
  $("weapon").addEventListener("click", (event) => {
    const button = event.target.closest("button");
    if (!button) return;
    state.settings.weapon = normalizeWeapon(button.dataset.weapon);
    saveSettings();
    rebuild();
  });
  $("division").addEventListener("click", (event) => {
    const button = event.target.closest("button");
    if (!button) return;
    state.settings.division = button.dataset.division;
    saveSettings();
    paintSetup();
    paintOverview();
  });
  $("round-list").addEventListener("click", (event) => {
    const button = event.target.closest("[data-round]");
    if (!button) return;
    openCard(Number(button.dataset.round));
  });
  $("start-btn").addEventListener("click", () => {
    audio.unlock();
    paintSafety();
    show("safety");
  });
  $("safety-form").addEventListener("change", safetyReady);
  $("safety-back").addEventListener("click", () => show("today"));
  $("safety-start").addEventListener("click", startSession);
  $("pause-btn").addEventListener("click", pauseOrResume);
  $("skip-btn").addEventListener("click", () => {
    audio.unlock();
    if (!session.running) pauseOrResume();
    advance(true);
  });
  $("end-btn").addEventListener("click", () => {
    audio.unlock();
    finishSession();
  });
  $("card-back").addEventListener("click", () => show("today"));
  $("again-btn").addEventListener("click", () => show("today"));
  $("share-today").addEventListener("click", shareCurrent);
  $("share-done").addEventListener("click", shareCurrent);
  $("share-image").addEventListener("click", shareMyWod);
  bindInstall();
  $("sound-btn").addEventListener("click", () => {
    audio.unlock();
    state.settings.muted = !state.settings.muted;
    saveSettings();
    paintSetup();
  });
  document.addEventListener("pointerdown", () => audio.unlock(), { once: true });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      if (document.body.dataset.screen === "timer") {
        lockScreen();
        catchUp();
      }
      onRefocus();
    }
  });
  window.addEventListener("focus", onRefocus);
  window.addEventListener("pageshow", onRefocus);
}

async function boot() {
  const [library, drillDoc] = await Promise.all([
    fetch("./data/exercises.json").then((response) => response.json()),
    fetch("./data/drills.json").then((response) => response.json()),
  ]);
  state.exercises = library.exercises;
  state.drills = drillDoc.drills;
  state.carbineDrills = drillDoc.carbineDrills || [];
  const allowed = new Set(GEAR.map(([id]) => id));
  state.settings.equipment = state.settings.equipment.filter((id) => allowed.has(id));
  // Older saves used 30/45/60/90/120 buttons and separate work/rest seconds.
  // Snap the length onto the 6-minute slider and drop the old work/rest keys.
  state.settings.sessionMinutes = snapSessionMinutes(state.settings.sessionMinutes);
  try {
    state.settings.difficulty = difficultyLevel(state.settings.difficulty).level;
  } catch {
    state.settings.difficulty = DEFAULT_DIFFICULTY;
  }
  try {
    state.settings.weapon = normalizeWeapon(state.settings.weapon);
  } catch {
    state.settings.weapon = DEFAULT_WEAPON;
  }
  delete state.settings.workSec;
  delete state.settings.restSec;
  saveSettings();
  state.packUrl = drillDoc.packUrl || PACK_URL;
  state.anchorToday = todayISO();
  state.dayOffset = 0;
  state.shuffleSuffix = "";
  if (window.top !== window.self) {
    $("iframe-note").hidden = false;
    $("open-app").href = window.location.href;
  }
  bind();
  rebuild();
  show("today");
  if ("serviceWorker" in navigator) {
    // Always revalidate sw.js itself so a new service worker is noticed right away.
    const hadController = Boolean(navigator.serviceWorker.controller);
    let reloading = false;
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      // A newer service worker took over. Reload once so the new files run.
      // Skip the very first install, when there was no controller before.
      if (!hadController || reloading) return;
      reloading = true;
      if (workoutInProgress()) {
        // Do not interrupt a running workout; reload when the WOD list comes back.
        state.updateReloadPending = true;
        return;
      }
      window.location.reload();
    });
    navigator.serviceWorker.register("./sw.js", { updateViaCache: "none" }).catch(() => {});
  }
}

boot().catch((error) => {
  const node = $("boot-error");
  node.hidden = false;
  node.textContent = `The WOD library did not load. ${error.message}`;
});
