import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import test from "node:test";

const read = (name) => fs.readFileSync(new URL("../" + name, import.meta.url), "utf8");
const data = JSON.parse(read("workouts.json"));
const youtube = (id, variant) => "https://i.ytimg.com/vi/" + id + "/" + variant + ".jpg";

async function load({ overrides = {}, now = "2027-01-01T01:00:00Z", fail = false, workouts } = {}) {
  class FixedDate extends Date {
    constructor(...args) {
      if (args.length) super(...args);
      else super(now);
    }
  }
  const element = () => ({
    style: {},
    textContent: "",
    hidden: false,
    children: [],
    listeners: {},
    attributes: {},
    setAttribute(name, value) { this.attributes[name] = value; },
    removeAttribute(name) {
      delete this.attributes[name];
      if (name === "src") {
        this.sources = this.sources || [];
        this._src = undefined;
      }
    },
    addEventListener(name, fn) { this.listeners[name] = fn; },
    append(...items) { this.children.push(...items); },
    replaceChildren(...items) { this.children = items; },
    remove() {},
  });
  const image = element();
  image.sources = [];
  Object.defineProperty(image, "src", {
    get() { return this._src; },
    set(value) { this._src = value; this.sources.push(value); },
  });

  const elements = {
    player: element(),
    play: element(),
    "day-label": element(),
    moves: element(),
    shield: element(),
  };
  elements.play.querySelector = (selector) => selector === "img" ? image : null;
  elements.player.querySelector = () => null;

  const fixture = structuredClone(workouts || data.workouts);
  if (!workouts) fixture[0] = { ...fixture[0], ...overrides };

  const context = {
    Intl, Date: FixedDate, Number, String, encodeURIComponent,
    document: {
      getElementById: (id) => elements[id],
      createElement: () => element(),
    },
    fetch: async () => {
      if (fail) throw new Error("offline");
      return { ok: true, json: async () => ({ ...data, workouts: fixture }) };
    },
  };
  context.window = context;
  vm.createContext(context);
  vm.runInContext(read("schedule.js"), context);
  vm.runInContext(read("app.js"), context);
  await new Promise((resolve) => setImmediate(resolve));
  return { image, elements };
}

test("the initial page has no river image or river preload and no YouTube iframe", () => {
  const html = read("index.html");
  const img = html.match(/<img\b[^>]*>/)[0];
  assert.doesNotMatch(img, /\ssrc=/);
  assert.doesNotMatch(html, /<link[^>]+rel="preload"[^>]+poster\.jpg/);
  assert.doesNotMatch(html, /<iframe\b/);
  assert.match(html, /rel="manifest"/);
  assert.match(read("styles.css"), /\.stage img\s*\{[^}]*object-fit:\s*cover;[^}]*object-position:\s*center;/);
});

test("Day 1 shows its own YouTube thumbnail and loads the player only after a tap", async () => {
  const { image, elements } = await load();
  assert.deepEqual(image.sources, [youtube("6uFq2qo3J3g", "maxresdefault")]);
  assert.equal(image.style.visibility, "hidden");
  image.naturalWidth = 1280;
  image.onload();
  assert.equal(image.style.visibility, "");
  assert.equal(elements.player.children.length, 0);

  elements.play.listeners.click();
  assert.equal(elements.player.children.length, 1);
  assert.match(elements.player.children[0].src, /^https:\/\/www\.youtube-nocookie\.com\/embed\/6uFq2qo3J3g\?/);
});

test("each released day shows its own thumbnail, including ids starting with a hyphen", async () => {
  for (const workout of data.workouts) {
    const { image } = await load({ now: workout.date + "T02:00:00Z" });
    assert.equal(image.src, youtube(workout.youtube_id, "maxresdefault"));
  }
});

test("poster_url takes priority over the YouTube thumbnail", async () => {
  const { image } = await load({ overrides: { poster_url: "videos/custom.jpg" } });
  assert.deepEqual(image.sources, ["videos/custom.jpg"]);
  image.naturalWidth = 720;
  image.onload();
  assert.equal(image.style.visibility, "");
});

test("missing or TBD video ids use poster.jpg unless poster_url is set", async () => {
  for (const id of ["TBD", "", undefined]) {
    const workout = { ...data.workouts[0], youtube_id: id };
    let result = await load({ workouts: [workout] });
    assert.equal(result.image.src, "poster.jpg");

    result = await load({ workouts: [{ ...workout, poster_url: "videos/custom.jpg" }] });
    assert.equal(result.image.src, "videos/custom.jpg");
  }
});

test("load errors fall back to hqdefault and then poster.jpg", async () => {
  const { image } = await load();
  image.onerror();
  assert.equal(image.src, youtube("6uFq2qo3J3g", "hqdefault"));
  assert.equal(image.style.visibility, "hidden");
  image.onerror();
  assert.equal(image.src, "poster.jpg");
  image.naturalWidth = 720;
  image.onload();
  assert.equal(image.style.visibility, "");

  image.onerror();
  assert.equal(image.src, undefined);
  assert.deepEqual(image.sources, [
    youtube("6uFq2qo3J3g", "maxresdefault"),
    youtube("6uFq2qo3J3g", "hqdefault"),
    "poster.jpg",
  ]);
});

test("a 120px YouTube placeholder is skipped even when the image loads", async () => {
  const { image } = await load();
  image.naturalWidth = 120;
  image.onload();
  assert.equal(image.src, youtube("6uFq2qo3J3g", "hqdefault"));
  assert.equal(image.style.visibility, "hidden");
  image.naturalWidth = 480;
  image.onload();
  assert.equal(image.style.visibility, "");

  image.naturalWidth = 120;
  image.onload();
  assert.equal(image.src, "poster.jpg");
});

test("a failed custom poster falls back to the YouTube thumbnail", async () => {
  const { image } = await load({ overrides: { poster_url: "videos/missing.jpg" } });
  image.onerror();
  assert.equal(image.src, youtube("6uFq2qo3J3g", "maxresdefault"));
});

test("if the workout data cannot load, the final fallback image is used", async () => {
  const { image } = await load({ fail: true });
  assert.deepEqual(image.sources, ["poster.jpg"]);
});

test("the play control is a single bottom pill inside the full-tile button", () => {
  const html = read("index.html");
  assert.match(html, /<button class="stage" id="play" type="button" aria-label="Press play to start today's workout">/);
  assert.match(html, /<span class="play-ui">\s*<span class="play-text"><span class="play-icon" aria-hidden="true">▶<\/span>Press play<\/span>\s*<\/span>\s*<\/button>/);
  assert.equal((html.match(/class="play-icon"/g) || []).length, 1);
  assert.match(read("styles.css"), /\.play-ui\s*\{[^}]*bottom:\s*5%;/);
});
