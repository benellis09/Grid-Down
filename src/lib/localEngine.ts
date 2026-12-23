// Offline story engine. This is a TypeScript copy of item_rules.py, story.py and the
// run logic in routes.py, with runs kept in localStorage. Keep it in sync with the
// Python files when the story rules change.
import rawStory from "../../story_data.json";
import type { Choice, Effects, NewRunPayload, Run, RunBundle, SavePoint, Scene } from "@/types";

const STARTING_MILES = 190;
const STARTING_INVENTORY = ["a canvas bag", "a dead phone", "half a granola bar"];
const STORE_KEY = "grid-down:local:v1";

interface RawChoice {
  label?: string;
  detail?: string;
  motor_vehicle?: boolean;
  requires?: unknown[];
  effects?: Record<string, unknown>;
  add_items?: unknown[];
  remove_items?: unknown[];
  flags?: unknown[];
  next?: string;
}

interface RawScene {
  title?: string;
  narrative?: string;
  choices?: RawChoice[];
}

interface RawStory {
  start: string;
  endings: Record<string, string>;
  scenes: Record<string, RawScene>;
}

const story = rawStory as unknown as RawStory;

// ---- item rules (item_rules.py) ----

const USEFUL_ITEMS: Record<string, { milesBonus?: number; consumed: boolean }> = {
  bicycle: { milesBonus: 8, consumed: false },
  "gas can": { milesBonus: 15, consumed: true },
  "brass key": { consumed: true },
  crowbar: { consumed: false },
};

function cleanName(raw: unknown): string {
  return String(raw)
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^(a|an|the|one|some)\s+/, "");
}

function canonicalItem(raw: unknown): string | null {
  const name = cleanName(raw);
  if (/\b(bicycle|bike)\b/.test(name)) return "bicycle";
  if (/\b(gas can|can of gas|gasoline|petrol|fuel can|jerry ?can)\b/.test(name)) return "gas can";
  if (/\b(crowbar|pry ?bar)\b/.test(name)) return "crowbar";
  if (/\bkey\b/.test(name)) return "brass key";
  return null;
}

function ownedUseful(inventory: string[] | undefined | null): string[] {
  const owned: string[] = [];
  for (const raw of inventory ?? []) {
    const name = canonicalItem(raw);
    if (name && !owned.includes(name)) owned.push(name);
  }
  return owned;
}

function travelBonus(inventory: string[] | undefined | null, motorVehicle: boolean) {
  const owned = ownedUseful(inventory);
  if (motorVehicle) {
    const leftBehind = owned.includes("bicycle") ? ["bicycle"] : [];
    if (owned.includes("gas can")) {
      return { bonus: USEFUL_ITEMS["gas can"].milesBonus ?? 0, spent: ["gas can"], leftBehind };
    }
    return { bonus: 0, spent: [] as string[], leftBehind };
  }
  if (owned.includes("bicycle")) {
    return { bonus: USEFUL_ITEMS.bicycle.milesBonus ?? 0, spent: [] as string[], leftBehind: [] as string[] };
  }
  return { bonus: 0, spent: [] as string[], leftBehind: [] as string[] };
}

export function missingRequirements(inventory: string[] | undefined | null, requires: string[] | undefined | null): string[] {
  const owned = new Set(ownedUseful(inventory));
  const missing: string[] = [];
  for (const raw of requires ?? []) {
    const name = canonicalItem(raw);
    if (name && !owned.has(name) && !missing.includes(name)) missing.push(name);
  }
  return missing;
}

function addToInventory(inventory: string[], raw: unknown): void {
  const useful = canonicalItem(raw);
  if (useful) {
    if (inventory.some((entry) => canonicalItem(entry) === useful)) return;
    inventory.push(useful);
    return;
  }
  const name = String(raw).replace(/\s+/g, " ").trim().slice(0, 60);
  if (name && !inventory.includes(name)) inventory.push(name);
}

function removeFromInventory(inventory: string[], raw: unknown): string[] {
  const useful = canonicalItem(raw);
  if (useful) return inventory.filter((entry) => canonicalItem(entry) !== useful);
  const name = String(raw).replace(/\s+/g, " ").trim();
  return inventory.filter((entry) => entry !== name);
}

// ---- story engine (story.py) ----

function render(text: string, run: Pick<Run, "player_name" | "home_town" | "waiting_for">): string {
  const values: Record<string, string> = {
    player: String(run.player_name || "you"),
    home: String(run.home_town || "home"),
    waiting: String(run.waiting_for || "your family"),
  };
  let out = text;
  for (const [key, value] of Object.entries(values)) out = out.replaceAll(`{${key}}`, value);
  return out;
}

function normalizeScene(raw: RawScene, inventory: string[] | undefined): { title: string; narrative: string; choices: Choice[] } {
  const rawChoices = Array.isArray(raw.choices) ? raw.choices : [];
  const choices: Choice[] = rawChoices.slice(0, 3).map((c) => {
    const rawEffects = c.effects && typeof c.effects === "object" ? c.effects : {};
    const effects: Effects = {};
    for (const key of ["health", "energy", "supplies", "morale", "miles", "hours"] as const) {
      const value = Number(rawEffects[key] ?? 0);
      effects[key] = Number.isFinite(value) ? Math.trunc(value) : 0;
    }
    const requires: string[] = [];
    for (const item of (Array.isArray(c.requires) ? c.requires : []).slice(0, 3)) {
      const name = canonicalItem(item);
      if (name && !requires.includes(name)) requires.push(name);
    }
    return {
      label: String(c.label ?? "Keep moving").slice(0, 90),
      detail: String(c.detail ?? "").slice(0, 200),
      motor_vehicle: Boolean(c.motor_vehicle),
      requires: requires.slice(0, 2),
      effects,
      add_items: (c.add_items ?? []).map((i) => String(i).slice(0, 60)).slice(0, 3),
      remove_items: (c.remove_items ?? []).map((i) => String(i).slice(0, 60)).slice(0, 3),
      flags: (c.flags ?? []).map((f) => String(f).slice(0, 80)).slice(0, 3),
      next: String(c.next ?? ""),
    };
  });

  // Travel items add extra miles to a choice that moves toward home. Only one
  // travel item applies. A gas can works only on a motor-vehicle choice. On a
  // motor-vehicle choice, the bicycle is left behind.
  for (const choice of choices) {
    if ((choice.effects.miles ?? 0) > 0 && choice.next) {
      const { bonus, spent, leftBehind } = travelBonus(inventory, Boolean(choice.motor_vehicle));
      choice.effects.miles = (choice.effects.miles ?? 0) + bonus;
      for (const name of [...spent, ...leftBehind]) {
        if (!choice.remove_items.includes(name)) choice.remove_items.push(name);
      }
    }
  }

  return {
    title: String(raw.title ?? "The Road").slice(0, 80),
    narrative: String(raw.narrative ?? "").trim(),
    choices,
  };
}

function sceneFor(sceneId: string, run: Run): { title: string; narrative: string; choices: Choice[] } {
  const scene = normalizeScene(story.scenes[sceneId], run.inventory);
  scene.title = render(scene.title, run);
  scene.narrative = render(scene.narrative, run);
  return scene;
}

// Older story data ended at one scene called "last_mile". Saved choices may still name it.
const LEGACY_NEXT: Record<string, string> = { last_mile: "county_line" };

export function openingScene(run: Run) {
  return sceneFor(story.start, run);
}

export function nextScene(run: Run, chosen: Choice) {
  const target = LEGACY_NEXT[chosen.next ?? ""] ?? chosen.next ?? "";
  if (!story.scenes[target]) return fallbackScene(run);
  return sceneFor(target, run);
}

export function endingScene(run: Run, outcome: string) {
  const scene = sceneFor(story.endings[outcome] ?? story.endings.giveup, run);
  scene.choices = [];
  return scene;
}

function fallbackScene(run: Run) {
  const scene = normalizeScene(
    {
      title: "The Shoulder of the Road",
      narrative:
        "The traffic has stopped moving entirely. You stand on the shoulder with a bag over one shoulder and a long way still to go.\n\n" +
        "There is nothing to do but walk.",
      choices: [
        {
          label: "Keep walking through the night",
          detail: "Distance now, at the cost of your legs.",
          motor_vehicle: false,
          effects: { energy: -14, health: -3, miles: 12, hours: 5 },
          next: "county_line",
        },
      ],
    },
    run.inventory
  );
  scene.narrative = render(scene.narrative, run);
  return scene;
}

// ---- run rules (routes.py) ----

function clamp(value: number, low = 0, high = 100): number {
  return Math.max(low, Math.min(high, value));
}

function applyEffects(run: Run, choice: Choice): Partial<Run> {
  const effects = choice.effects ?? {};
  let inventory = [...(run.inventory ?? [])];
  for (const item of choice.remove_items ?? []) inventory = removeFromInventory(inventory, item);
  for (const item of choice.add_items ?? []) addToInventory(inventory, item);
  // Keys, tools and fuel that make a choice possible are spent when the choice is taken.
  for (const name of choice.requires ?? []) {
    const useful = canonicalItem(name);
    if (useful && USEFUL_ITEMS[useful]?.consumed) inventory = removeFromInventory(inventory, useful);
  }

  const flags = [...(run.flags ?? [])];
  for (const flag of choice.flags ?? []) if (!flags.includes(flag)) flags.push(flag);

  let hour = run.hour + Math.trunc(effects.hours ?? 0);
  let day = run.day;
  while (hour >= 24) {
    hour -= 24;
    day += 1;
  }

  const hours = Math.trunc(effects.hours ?? 0);
  let energy = clamp(run.energy + Math.trunc(effects.energy ?? 0));
  let health = clamp(run.health + Math.trunc(effects.health ?? 0));
  let morale = clamp(run.morale + Math.trunc(effects.morale ?? 0));
  // Time on the road burns food and water.
  let supplies = clamp(run.supplies + Math.trunc(effects.supplies ?? 0) - hours);
  // Running on empty grinds you down.
  if (energy === 0) {
    health = clamp(health - 8);
    morale = clamp(morale - 5);
  }
  // So does going without food and water.
  if (supplies === 0) {
    health = clamp(health -6);
    morale = clamp(morale - 4);
  }

  return {
    health,
    energy,
    supplies,
    morale,
    distance_miles: Math.max(0, run.distance_miles - Math.trunc(effects.miles ?? 0)),
    day,
    hour,
    inventory: inventory.slice(0, 12),
    flags: flags.slice(-24),
  };
}

function isFrontStep(scene: { title: string }): boolean {
  return scene.title === (story.scenes.porch?.title ?? "The Front Step");
}

function outcome(run: Pick<Run, "distance_miles" | "health" | "morale">, atFrontStep = false): string | null {
  if (run.distance_miles <= 0) {
    // The road home ends only at the front step. Keep one mile in hand
    // so that fast routes still play the last scenes before the door.
    if (atFrontStep) return "home";
    run.distance_miles = 1;
  }
  if (run.health <= 0) return "dead";
  if (run.morale <= 0) return "giveup";
  return null;
}

// ---- local store (db.py) ----

interface SnapshotScene {
  seq: number;
  title: string;
  narrative: string;
  choices: Choice[];
  chosen_index: number | null;
  chosen_text: string | null;
}

interface StoredSave {
  id: number;
  run_id: string;
  name: string;
  created_at: string;
  snapshot: { run: Partial<Run>; scenes: SnapshotScene[] };
}

interface StoredRun {
  run: Run;
  scenes: Scene[];
}

interface Store {
  runs: StoredRun[];
  saves: StoredSave[];
  nextSaveId: number;
  nextSceneId: number;
}

const SNAPSHOT_RUN_FIELDS = [
  "player_name",
  "home_town",
  "waiting_for",
  "health",
  "energy",
  "supplies",
  "morale",
  "distance_miles",
  "day",
  "hour",
  "inventory",
  "flags",
] as const;

function emptyStore(): Store {
  return { runs: [], saves: [], nextSaveId: 1, nextSceneId: 1 };
}

function loadStore(): Store {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) return emptyStore();
    const parsed = JSON.parse(raw) as Partial<Store>;
    return {
      runs: Array.isArray(parsed.runs) ? parsed.runs : [],
      saves: Array.isArray(parsed.saves) ? parsed.saves : [],
      nextSaveId: Number(parsed.nextSaveId) || 1,
      nextSceneId: Number(parsed.nextSceneId) || 1,
    };
  } catch {
    return emptyStore();
  }
}

function saveStore(store: Store): void {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(store));
  } catch {
    throw new Error("Could not save to this device.");
  }
}

function nowIso(): string {
  return new Date().toISOString();
}

function newRunId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function makeScene(store: Store, runId: string, seq: number, scene: { title: string; narrative: string; choices: Choice[] }): Scene {
  return {
    id: store.nextSceneId++,
    run_id: runId,
    seq,
    title: scene.title,
    narrative: scene.narrative,
    choices: scene.choices,
    chosen_index: null,
    chosen_text: null,
    created_at: nowIso(),
  };
}

function findRun(store: Store, runId: string): StoredRun {
  const found = store.runs.find((entry) => entry.run.id === runId);
  if (!found) throw new Error("Run not found");
  return found;
}

function makeBundle(entry: StoredRun): RunBundle {
  return JSON.parse(JSON.stringify({ run: entry.run, scenes: entry.scenes })) as RunBundle;
}

export async function localListRuns(): Promise<Run[]> {
  const store = loadStore();
  return [...store.runs]
    .sort((a, b) => b.run.updated_at.localeCompare(a.run.updated_at))
    .slice(0, 30)
    .map((entry) => JSON.parse(JSON.stringify(entry.run)) as Run);
}

export async function localCreateRun(payload: NewRunPayload): Promise<RunBundle> {
  const store = loadStore();
  const userId = newRunId();
  const timestamp = nowIso();
  const run: Run = {
    id: userId,
    created_at: timestamp,
    updated_at: timestamp,
    player_name: payload.player_name.trim() || "Alex",
    home_town: payload.home_town.trim() || "Marlowe, Ohio",
    waiting_for: payload.waiting_for.trim() || "your family",
    status: "active",
    health: 100,
    energy: 100,
    supplies: 100,
    morale: 100,
    distance_miles: STARTING_MILES,
    day: 1,
    hour: 18,
    inventory: [...STARTING_INVENTORY],
    flags: [],
    ending_title: null,
    ending_text: null,
  };
  const scene = makeScene(store, run.id, 1, openingScene(run));
  const entry: StoredRun = { run, scenes: [scene] };
  store.runs.push(entry);
  saveStore(store);
  return makeBundle(entry);
}

export async function localGetRun(runId: string): Promise<RunBundle> {
  return makeBundle(findRun(loadStore(), runId));
}

export async function localDeleteRun(runId: string): Promise<void> {
  const store = loadStore();
  store.runs = store.runs.filter((entry) => entry.run.id !== runId);
  store.saves = store.saves.filter((entry) => entry.run_id !== runId);
  saveStore(store);
}

export async function localChoose(runId: string, index: number): Promise<RunBundle> {
  const store = loadStore();
  const entry = findRun(store, runId);
  if (entry.run.status !== "active") throw new Error("This run has already ended");
  const current = entry.scenes[entry.scenes.length - 1];
  if (!current) throw new Error("Run has no scenes");
  const choices = current.choices ?? [];
  if (!Number.isInteger(index) || index < 0 || index >= choices.length) throw new Error("Invalid choice");
  const choice = choices[index];
  const missing = missingRequirements(entry.run.inventory, choice.requires ?? []);
  if (missing.length > 0) throw new Error(`You need: ${missing.join(", ")}`);

  current.chosen_index = index;
  current.chosen_text = choice.label;

  const updated: Run = { ...entry.run, ...applyEffects(entry.run, choice), updated_at: nowIso() };
  const result = outcome(updated, isFrontStep(current));
  const seq = current.seq + 1;

  if (result) {
    const final = endingScene(updated, result);
    entry.scenes.push(makeScene(store, runId, seq, final));
    updated.status = "ended";
    updated.ending_title = final.title;
    updated.ending_text = final.narrative;
    updated.updated_at = nowIso();
  } else {
    entry.scenes.push(makeScene(store, runId, seq, nextScene(updated, choice)));
  }
  entry.run = updated;
  saveStore(store);
  return makeBundle(entry);
}

function toSavePoint(save: StoredSave, withPlayer: boolean): SavePoint {
  const snapshotRun = save.snapshot?.run ?? {};
  const point: SavePoint = {
    id: save.id,
    run_id: save.run_id,
    name: save.name,
    created_at: save.created_at,
    distance_miles: Number(snapshotRun.distance_miles) || 0,
    day: Number(snapshotRun.day) || 1,
  };
  if (withPlayer) point.player_name = String(snapshotRun.player_name ?? "");
  return point;
}

export async function localListAllSaves(): Promise<SavePoint[]> {
  const store = loadStore();
  return [...store.saves]
    .sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id - b.id)
    .slice(0, 200)
    .map((save) => toSavePoint(save, true));
}

export async function localListRunSaves(runId: string): Promise<SavePoint[]> {
  const store = loadStore();
  findRun(store, runId);
  return store.saves
    .filter((save) => save.run_id === runId)
    .sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id - a.id)
    .map((save) => toSavePoint(save, false));
}

export async function localCreateRunSave(runId: string, name: string): Promise<SavePoint> {
  const store = loadStore();
  const entry = findRun(store, runId);
  const snapshotRun: Partial<Run> = {};
  for (const key of SNAPSHOT_RUN_FIELDS) {
    // Copy each value so later changes to the run cannot touch the snapshot.
    (snapshotRun as Record<string, unknown>)[key] = JSON.parse(JSON.stringify(entry.run[key]));
  }
  const save: StoredSave = {
    id: store.nextSaveId++,
    run_id: runId,
    name: name.trim().slice(0, 60) || "Save point",
    created_at: nowIso(),
    snapshot: {
      run: snapshotRun,
      scenes: entry.scenes.map((scene) => ({
        seq: scene.seq,
        title: scene.title,
        narrative: scene.narrative,
        choices: JSON.parse(JSON.stringify(scene.choices)) as Choice[],
        chosen_index: scene.chosen_index,
        chosen_text: scene.chosen_text,
      })),
    },
  };
  store.saves.push(save);
  saveStore(store);
  return toSavePoint(save, false);
}

export async function localDeleteSave(saveId: number): Promise<void> {
  const store = loadStore();
  store.saves = store.saves.filter((save) => save.id !== saveId);
  saveStore(store);
}

export async function localResumeSave(saveId: number): Promise<RunBundle> {
  const store = loadStore();
  const save = store.saves.find((entry) => entry.id === saveId);
  if (!save) throw new Error("Save point not found");
  const snapshotRun = save.snapshot.run;
  const timestamp = nowIso();
  const run: Run = {
    id: newRunId(),
    created_at: timestamp,
    updated_at: timestamp,
    player_name: String(snapshotRun.player_name ?? "Alex"),
    home_town: String(snapshotRun.home_town ?? "Marlowe, Ohio"),
    waiting_for: String(snapshotRun.waiting_for ?? "your family"),
    status: "active",
    health: Number(snapshotRun.health ?? 100),
    energy: Number(snapshotRun.energy ?? 100),
    supplies: Number(snapshotRun.supplies ?? 100),
    morale: Number(snapshotRun.morale ?? 100),
    distance_miles: Number(snapshotRun.distance_miles ?? STARTING_MILES),
    day: Number(snapshotRun.day ?? 1),
    hour: Number(snapshotRun.hour ?? 18),
    inventory: (snapshotRun.inventory ?? []).map(String),
    flags: (snapshotRun.flags ?? []).map(String),
    ending_title: null,
    ending_text: null,
  };
  const scenes: Scene[] = save.snapshot.scenes.map((scene) => ({
    id: store.nextSceneId++,
    run_id: run.id,
    seq: scene.seq,
    title: scene.title,
    narrative: scene.narrative,
    choices: JSON.parse(JSON.stringify(scene.choices)) as Choice[],
    chosen_index: scene.chosen_index,
    chosen_text: scene.chosen_text,
    created_at: nowIso(),
  }));
  const entry: StoredRun = { run, scenes };
  store.runs.push(entry);
  saveStore(store);
  return makeBundle(entry);
}
