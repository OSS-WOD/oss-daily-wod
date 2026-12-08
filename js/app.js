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

function scaleBits(scale) {
  return `Hardcore ${formatScaleValue(scale.hardcore, scale.unit)} / Casual ${formatScaleValue(scale.casual, scale.unit)} / Fem Casual ${formatScaleValue(scale.femCasual, scale.unit)}`;
}

function paintOverview() {
  const wod = state.wod;
  const total = clock(wod.totalSec);
  const planned = `${wod.sessionMinutes}:00`;
  const fit = wod.totalSec === wod.sessionMinutes * 60 ? total : `${total} of ${planned}`;
  $("wod-heading").textContent = wodHeading();
  // The heading already says "Shuffled WOD", so the summary keeps just the date.
  $("summary").textContent = `${formatDayLabel(wod.date)} · ${gearNames()} · ${weaponSummary(wod.weapon)} · ${clock(wod.workSec)} work / ${clock(wod.restSec)} rest · ${wod.roundCount} rounds · ${fit}`;
  $("round-list").innerHTML = wod.rounds.map((round, index) => {
    const dry = round.dry
      ? `<span class="tag">Dry fire · ${esc(weaponTag(round.drill))} · ${esc(round.drill.targetName)}</span>`
      : `<span class="tag">${esc(round.group)}</span>`;
    return `<li><button type="button" class="round" data-round="${index}">
      <span class="round-n">${round.n}</span>
      <span>
        <strong>${esc(round.exercise.name)}</strong>
        <em>${esc(scaleBits(round.scale))}</em>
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

function cardHTML(round, division, nextName) {
  const dry = round.dry ? `<div class="dry">
      <h4>Then dry fire · ${esc(weaponTag(round.drill))}</h4>
      <p>${esc(round.drill.cue)}</p>
      <p><strong>Target:</strong> ${esc(round.drill.targetName)}</p>
      <p>Dry press only. Dummy rounds or empty magazines. No live ammunition.</p>
    </div>` : "";
  const note = round.exercise.note ? `<p class="note">${esc(round.exercise.note)}</p>` : "";
  const next = nextName ? `<p class="next-up">Next up: ${esc(nextName)}</p>` : "";
  const pass = round.dry
    ? "Do the reps, then the dry-fire pass. Repeat until the work window ends."
    : "AMRAP. Repeat that pass for the whole work window.";
  return `<article class="card">
    ${artHTML(round.exercise)}
    <div class="card-body">
      <p class="eyebrow">${round.dry ? "Dry-fire round" : esc(round.group)}</p>
      <h3>${esc(round.exercise.name)}</h3>
      ${scalesHTML(round.scale, division)}
      <p class="hint">${pass}</p>
      <p class="standard">${esc(round.exercise.standard)}</p>
      ${note}
      ${dry}
      <div class="links">
        <a href="${esc(round.exercise.url)}" target="_blank" rel="noopener">Standard on operator.fitness</a>
        ${round.dry ? `<a href="${esc(state.packUrl)}" target="_blank" rel="noopener">Print free targets</a>` : ""}
      </div>
      ${next}
    </div>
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
  if (round.dry) return `Work. ${phrase} ${round.exercise.name}. Then ${round.drill.voice}.`;
  return `Work. ${round.exercise.name}. ${phrase}.`;
}

function restLine(next) {
  if (!next) return "Rest. Last round. Recover.";
  if (next.dry) return `Rest. Next up: dry fire. ${next.exercise.name}.`;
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
  else if (phase.kind === "work") label.textContent = round.dry ? "Work · dry fire" : "Work";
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
    ? (live.dry ? "Work · dry fire" : "Work")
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
    const extra = round.dry ? ` · dry fire on ${esc(round.drill.targetName)}` : "";
    return `<li>${esc(round.exercise.name)}${extra}</li>`;
  }).join("");
  $("done-body").innerHTML = `
    <p class="stat">${session.completed} / ${wod.roundCount}</p>
    <p>Rounds finished · about ${minutes} min on the clock · ${esc(wodLabel(wod))}</p>
    <p>${esc(gearNames())}. ${esc(clock(wod.workSec))} work / ${esc(clock(wod.restSec))} rest.</p>
    <ul>${lines || "<li>Ended before the first work window finished.</li>"}</ul>
    <p class="hint">Dry fire only. Hardcore Females use the Casual line.</p>
  `;
}

async function shareCurrent() {
  const text = shareText(state.wod, GEAR_LABEL);
  try {
    if (navigator.share) {
      await navigator.share({ title: "OSS Daily At-Home WOD", text });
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
