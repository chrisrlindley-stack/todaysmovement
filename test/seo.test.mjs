import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import test from "node:test";

const file = (name) => fs.readFileSync(new URL("../" + name, import.meta.url));
const read = (name) => file(name).toString("utf8");
const html = read("index.html");
const data = JSON.parse(read("workouts.json"));
const SITE = "https://todaysmovement.com/";

function attrs(tag) {
  const result = {};
  for (const m of tag.matchAll(/([\w:-]+)(?:\s*=\s*"([^"]*)")?/g)) result[m[1]] = m[2] ?? "";
  return result;
}
function tags(source, name) {
  return [...source.matchAll(new RegExp("<" + name + "\\b[^>]*>", "gi"))].map((m) => attrs(m[0]));
}
function meta(key) {
  const found = tags(html, "meta").filter((m) => m.name === key || m.property === key);
  assert.equal(found.length, 1, "Expected one meta tag for " + key);
  return found[0].content;
}
function parseJsonLd(source) {
  const blocks = [...source.matchAll(/<script\b[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi)];
  assert.ok(blocks.length > 0, "No JSON-LD found");
  return blocks.map((m) => JSON.parse(m[1]));
}
function nodes(value, out = []) {
  if (Array.isArray(value)) value.forEach((v) => nodes(v, out));
  else if (value && typeof value === "object") {
    out.push(value);
    Object.values(value).forEach((v) => nodes(v, out));
  }
  return out;
}
const types = (n) => [].concat(n["@type"] || []);
const ofType = (graph, type) => graph["@graph"].filter((n) => types(n).includes(type));
const staticGraph = () => parseJsonLd(html)[0];

function https(value) {
  assert.equal(typeof value, "string");
  assert.equal(new URL(value).protocol, "https:", value);
}
function validDate(value) {
  assert.match(value, /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2})?(Z|[+-]\d{2}:\d{2}))?$/);
  assert.ok(!Number.isNaN(Date.parse(value)), value);
}
function text(value, label) {
  assert.equal(typeof value, "string", label);
  assert.ok(value.trim().length > 0, label);
}

function validate(graph) {
  assert.equal(graph["@context"], "https://schema.org");
  assert.ok(Array.isArray(graph["@graph"]));
  const ids = graph["@graph"].map((n) => n["@id"]).filter(Boolean);
  assert.equal(new Set(ids).size, ids.length, "Duplicate entity IDs");
  for (const n of nodes(graph)) {
    if (n["@id"] && Object.keys(n).length === 1) {
      assert.ok(ids.includes(n["@id"]), "Unresolved reference " + n["@id"]);
    }
  }
  for (const v of ofType(graph, "VideoObject")) {
    text(v.name, "VideoObject.name");
    validDate(v.uploadDate);
    const thumbs = [].concat(v.thumbnailUrl || []);
    assert.ok(thumbs.length > 0, "VideoObject.thumbnailUrl");
    thumbs.forEach(https);
    text(v.description, "VideoObject.description");
    assert.ok(v.contentUrl || v.embedUrl, "VideoObject needs contentUrl or embedUrl");
    if (v.contentUrl) https(v.contentUrl);
    if (v.embedUrl) https(v.embedUrl);
  }
  for (const f of ofType(graph, "FAQPage")) {
    assert.ok(Array.isArray(f.mainEntity) && f.mainEntity.length > 0);
    for (const q of f.mainEntity) {
      assert.equal(q["@type"], "Question");
      text(q.name, "Question.name");
      assert.equal(q.acceptedAnswer["@type"], "Answer");
      text(q.acceptedAnswer.text, "Answer.text");
    }
  }
  for (const p of ofType(graph, "ExercisePlan")) {
    text(p.name, "ExercisePlan.name");
    assert.ok(Array.isArray(p.step) && p.step.length === 5);
    p.step.forEach((s, i) => {
      assert.equal(s["@type"], "HowToStep");
      assert.equal(s.position, i + 1);
      text(s.name, "HowToStep.name");
      text(s.text, "HowToStep.text");
    });
  }
}

async function render({ now, workouts = data.workouts, fail = false } = {}) {
  const initial = html.match(/<script type="application\/ld\+json" id="daily-schema">([\s\S]*?)<\/script>/)[1];
  class FixedDate extends Date {
    constructor(...args) {
      if (args.length) super(...args);
      else super(now || "2026-12-31T16:00:00Z");
    }
  }
  const element = () => ({
    style: {}, textContent: "", hidden: false, children: [],
    setAttribute() {}, removeAttribute() {}, addEventListener() {},
    append() {}, replaceChildren() {}, remove() {}, querySelector() { return null; },
  });
  const elements = Object.fromEntries(["player", "play", "day-label", "moves", "shield", "daily-schema"].map((id) => [id, element()]));
  elements["daily-schema"].textContent = initial;
  const context = {
    Intl, Date: FixedDate, Number, String, URL, encodeURIComponent, JSON,
    document: { getElementById: (id) => elements[id], createElement: element },
    fetch: async () => {
      if (fail) throw new Error("offline");
      return { ok: true, json: async () => ({ ...data, workouts: structuredClone(workouts) }) };
    },
  };
  context.window = context;
  vm.createContext(context);
  vm.runInContext(read("schedule.js"), context);
  vm.runInContext(read("app.js"), context);
  await new Promise((resolve) => setImmediate(resolve));
  return elements;
}

test("search title, description, canonical and indexing metadata", () => {
  assert.match(html, /<html lang="en">/);
  const titles = [...html.matchAll(/<title>(.*?)<\/title>/gs)];
  assert.equal(titles.length, 1);
  const title = titles[0][1];
  assert.ok(title.length >= 55 && title.length <= 60, "Title length " + title.length);
  const description = meta("description");
  assert.ok(description.length >= 150 && description.length <= 155, "Description length " + description.length);
  const combined = (title + " " + description).toLowerCase();
  for (const phrase of ["today's workout", "free daily workout video", "simple workout at home", "daily home workout", "january challenge"]) {
    assert.ok(combined.includes(phrase), phrase);
  }
  const canonical = tags(html, "link").filter((l) => l.rel === "canonical");
  assert.deepEqual(canonical.map((l) => l.href), [SITE]);
  assert.match(meta("robots"), /^index, follow\b/);
  assert.doesNotMatch(meta("robots"), /noindex|nofollow/);
  const manifest = JSON.parse(read("manifest.webmanifest"));
  assert.equal(meta("theme-color"), manifest.theme_color);
});

test("Open Graph and Twitter previews use absolute URLs and describe the share image", () => {
  assert.equal(meta("og:type"), "website");
  assert.equal(meta("og:url"), SITE);
  assert.equal(meta("og:site_name"), "Today's Movement");
  assert.equal(meta("og:image"), SITE + "og.jpg");
  assert.equal(meta("og:image:type"), "image/jpeg");
  assert.equal(meta("og:image:width"), "1200");
  assert.equal(meta("og:image:height"), "630");
  assert.equal(meta("twitter:card"), "summary_large_image");
  assert.equal(meta("twitter:image"), meta("og:image"));
  for (const key of ["title", "description"]) assert.equal(meta("twitter:" + key), meta("og:" + key));
  text(meta("og:image:alt"), "og image alt");
  assert.equal(meta("twitter:image:alt"), meta("og:image:alt"));

  const jpg = file("og.jpg");
  assert.equal(jpg.readUInt16BE(0), 0xffd8);
  let offset = 2;
  let size = null;
  while (offset < jpg.length) {
    assert.equal(jpg[offset], 0xff);
    const marker = jpg[offset + 1];
    const length = jpg.readUInt16BE(offset + 2);
    if ([0xc0, 0xc1, 0xc2, 0xc3].includes(marker)) {
      size = [jpg.readUInt16BE(offset + 7), jpg.readUInt16BE(offset + 5)];
      break;
    }
    offset += 2 + length;
  }
  assert.deepEqual(size, [1200, 630]);
});

test("favicon and manifest point to existing icons of the declared sizes", () => {
  const manifest = JSON.parse(read("manifest.webmanifest"));
  assert.equal(manifest.name, "Today's Movement");
  assert.equal(manifest.lang, "en");
  assert.equal(new URL(manifest.start_url, SITE + "manifest.webmanifest").href, SITE);
  assert.equal(new URL(manifest.scope, SITE + "manifest.webmanifest").href, SITE);
  function pngSize(name) {
    const b = file(name.replace(/^\//, ""));
    assert.equal(b.subarray(1, 4).toString(), "PNG");
    return b.readUInt32BE(16) + "x" + b.readUInt32BE(20);
  }
  for (const icon of manifest.icons) assert.equal(pngSize(icon.src), icon.sizes);
  for (const l of tags(html, "link")) {
    if (l.rel === "manifest") assert.equal(l.href, "manifest.webmanifest");
    if (l.rel === "icon" && l.type === "image/png") assert.equal(pngSize(l.href), l.sizes);
    if (l.rel === "apple-touch-icon") assert.equal(pngSize(l.href), "180x180");
  }
  const ico = file("favicon.ico");
  assert.equal(ico.readUInt16LE(2), 1);
  assert.ok(ico.readUInt16LE(4) >= 1);
});

test("the static HTML contains the workout, five moves and intro without JavaScript", () => {
  const label = html.match(/<h1 id="day-label">([^<]+)<\/h1>/)[1];
  assert.equal((html.match(/<h1\b/g) || []).length, 1);
  const decode = (s) => s.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
  const workout = data.workouts.find((w) => w.day_label === decode(label));
  assert.ok(workout, label);
  const names = [...html.matchAll(/<span class="move-name">(.*?)<\/span>/g)].map((m) => decode(m[1]));
  const reps = [...html.matchAll(/<span class="move-reps">(.*?)<\/span>/g)].map((m) => decode(m[1]));
  assert.deepEqual(names, workout.moves.map((m) => m.name));
  assert.deepEqual(reps, workout.moves.map((m) => m.sets_reps));
  const intro = html.match(/<p id="intro">([\s\S]*?)<\/p>/)[1];
  assert.match(intro, /Vail Healthspan/);
  const video = ofType(staticGraph(), "VideoObject");
  assert.equal(video.length, 1);
  if (!workout.mp4_url) assert.equal(video[0].embedUrl, "https://www.youtube.com/embed/" + workout.youtube_id);
  assert.match(html, /<a class="coach" href="https:\/\/www\.vailhealthspan\.com">Planned by a Vail Healthspan coach<\/a>/);
  assert.doesNotMatch(html, /<nav\b/);
});

test("initial structured data describes the site, publisher and Day 1 video", () => {
  const all = parseJsonLd(html);
  assert.equal(all.length, 1);
  const g = all[0];
  validate(g);
  const [org] = ofType(g, "Organization");
  assert.equal(org.name, "Vail Healthspan");
  assert.equal(org.url, "https://www.vailhealthspan.com");
  assert.equal(org.parentOrganization.name, "Vail Health");
  assert.equal(ofType(g, "WebSite")[0].url, SITE);
  assert.equal(ofType(g, "WebPage")[0].url, SITE);
});

test("app.js replaces the daily video at each release and matches the visible workout", async () => {
  for (let i = 0; i < data.workouts.length; i++) {
    const w = data.workouts[i];
    const d = new Date(w.date + "T00:00:00Z");
    d.setUTCDate(d.getUTCDate() - 1);
    const previous = d.toISOString().slice(0, 10);
    const bits = previous.split("-").map(Number);
    let now;
    let expectedDate;
    for (const offset of [7, 6]) {
      const candidate = new Date(Date.UTC(bits[0], bits[1] - 1, bits[2], 19 + offset));
      const hour = new Intl.DateTimeFormat("en-US", { timeZone: "America/Denver", hour: "2-digit", hourCycle: "h23" }).format(candidate);
      if (hour === "19") {
        now = candidate.toISOString();
        expectedDate = previous + "T19:00:00-0" + offset + ":00";
      }
    }
    if (w.date === "2027-01-01") expectedDate = "2026-12-31";
    const el = await render({ now });
    const g = JSON.parse(el["daily-schema"].textContent);
    validate(g);
    const videos = ofType(g, "VideoObject");
    assert.equal(videos.length, 1);
    const v = videos[0];
    if (!w.mp4_url) {
      assert.deepEqual(v.thumbnailUrl, ["https://i.ytimg.com/vi/" + w.youtube_id + "/maxresdefault.jpg"]);
      assert.equal(v.embedUrl, "https://www.youtube.com/embed/" + w.youtube_id);
      assert.equal(v.contentUrl, "https://www.youtube.com/shorts/" + w.youtube_id);
    }
    assert.equal(v.uploadDate, w.upload_date || expectedDate);
    const plans = ofType(g, "ExercisePlan");
    assert.equal(plans.length, 1);
    assert.equal(plans[0].name, el["day-label"].textContent);
    assert.deepEqual(plans[0].step.map((s) => s.name), w.moves.map((m) => m.name));
  }
});

test("metadata follows video fallbacks, supports other video files and keeps static data offline", async () => {
  const workouts = structuredClone(data.workouts);
  workouts[1].youtube_id = "TBD";
  let el = await render({ now: "2027-01-02T02:00:00Z", workouts });
  let g = JSON.parse(el["daily-schema"].textContent);
  assert.equal(el["day-label"].textContent, workouts[0].day_label);
  assert.equal(ofType(g, "VideoObject")[0].embedUrl, "https://www.youtube.com/embed/" + workouts[0].youtube_id);

  const custom = structuredClone(data.workouts);
  custom[0].mp4_url = "videos/day-1.mp4";
  custom[0].poster_url = "videos/day-1.jpg";
  custom[0].upload_date = "2026-12-31T09:16:00-07:00";
  custom[0].moves[0].name = "Move <\/script><b>test</b>";
  el = await render({ workouts: custom });
  g = JSON.parse(el["daily-schema"].textContent);
  validate(g);
  let v = ofType(g, "VideoObject")[0];
  assert.equal(v.contentUrl, SITE + "videos/day-1.mp4");
  assert.deepEqual(v.thumbnailUrl, [SITE + "videos/day-1.jpg"]);
  assert.equal(v.uploadDate, custom[0].upload_date);
  assert.equal(v.embedUrl, undefined);
  assert.ok(!el["daily-schema"].textContent.includes("<"));

  const none = [structuredClone(data.workouts[0])];
  none[0].youtube_id = "TBD";
  el = await render({ workouts: none });
  g = JSON.parse(el["daily-schema"].textContent);
  validate(g);
  assert.equal(ofType(g, "VideoObject").length, 0);

  el = await render({ fail: true });
  assert.deepEqual(JSON.parse(el["daily-schema"].textContent), staticGraph());
});

test("every FAQ answer is visible on the page and matches its structured data", () => {
  const section = html.match(/<section class="faq"[\s\S]*?<\/section>/)[0];
  assert.doesNotMatch(section, /\shidden(?:\s|>|=)|aria-hidden="true"/);
  const visible = [...section.matchAll(/<h3 class="faq-question">(.*?)<\/h3>\s*<p class="faq-answer">(.*?)<\/p>/gs)].map((m) => [m[1], m[2]]);
  const faq = ofType(staticGraph(), "FAQPage")[0];
  assert.deepEqual(visible, faq.mainEntity.map((q) => [q.name, q.acceptedAnswer.text]));
  assert.ok(visible.length >= 4);
  assert.ok(html.indexOf('<section class="faq"') > html.indexOf("</ol>"));
});

test("robots, sitemap and llms.txt allow search and AI crawlers to find the site", () => {
  const robots = read("robots.txt");
  const groups = [];
  let group = null;
  for (const raw of robots.split("\n")) {
    const line = raw.replace(/#.*/, "").trim();
    if (!line) continue;
    const [key, ...rest] = line.split(":");
    const value = rest.join(":").trim();
    if (key.toLowerCase() === "user-agent") {
      if (!group || group.rules.length) {
        group = { agents: [], rules: [] };
        groups.push(group);
      }
      group.agents.push(value.toLowerCase());
    } else if (["allow", "disallow"].includes(key.toLowerCase())) {
      assert.ok(group);
      group.rules.push([key.toLowerCase(), value]);
    }
  }
  for (const bot of ["*", "GPTBot", "OAI-SearchBot", "ChatGPT-User", "PerplexityBot", "ClaudeBot", "Google-Extended", "Applebot-Extended", "Bingbot", "GrokBot", "Grok", "xAI"]) {
    const matches = groups.filter((g) => g.agents.includes(bot.toLowerCase()));
    assert.equal(matches.length, 1, bot);
    assert.deepEqual(matches[0].rules, [["allow", "/"]], bot);
  }
  assert.match(robots, /^Sitemap: https:\/\/todaysmovement\.com\/sitemap\.xml$/m);
  const sitemap = read("sitemap.xml");
  assert.match(sitemap, /<urlset xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9">/);
  assert.deepEqual([...sitemap.matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => m[1]), [SITE]);
  validDate(sitemap.match(/<lastmod>(.*?)<\/lastmod>/)[1]);
  const llms = read("llms.txt");
  assert.match(llms, /^# Today's Movement\n/);
  assert.ok(llms.includes(SITE));
  assert.ok(llms.includes("https://www.vailhealthspan.com"));
});

test("the 404 page links home using root paths and is not indexed", () => {
  const page = read("404.html");
  assert.match(page, /<html lang="en">/);
  assert.match(page, /<meta name="robots" content="noindex, follow">/);
  assert.match(page, /<a class="home-link" href="\/">/);
  for (const t of [...tags(page, "a"), ...tags(page, "link")]) {
    assert.ok(t.href.startsWith("/") || t.href.startsWith("https://"), t.href);
    if (t.href.startsWith("/") && t.href !== "/") assert.ok(fs.existsSync(new URL(".." + t.href, import.meta.url)), t.href);
  }
});

test("new search copy follows the wording rules", () => {
  const added = [
    html.match(/<title>(.*?)<\/title>/s)[1],
    ...tags(html, "meta").filter((m) => m.name !== "robots" && (m.property || ["description", "twitter:title", "twitter:description", "twitter:image:alt"].includes(m.name))).map((m) => m.content).filter((c) => !/^https?:|^[\w]+\/[\w]+$|^\d+$|^website$|^summary_large_image$|^en_US$/.test(c)),
    html.match(/<section class="about"[\s\S]*?<\/section>/)[0].replace(/<[^>]+>/g, " "),
    html.match(/<section class="faq"[\s\S]*?<\/section>/)[0].replace(/<[^>]+>/g, " "),
    read("404.html").match(/<body>[\s\S]*?<\/body>/)[0].replace(/<[^>]+>/g, " "),
    read("llms.txt").replace(/https?:\/\/[^)\s]+/g, ""),
  ];
  for (const n of nodes(staticGraph())) {
    for (const k of ["name", "description", "caption"]) {
      if (typeof n[k] === "string") added.push(n[k]);
    }
  }
  for (const copy of added) {
    assert.doesNotMatch(copy, /\b(seniors?|older|ages?|aged|ageing|aging|beginners?)\b/i, copy);
    // Existing exercise names keep their original compound words.
    let checked = copy;
    for (const w of data.workouts) for (const m of w.moves) checked = checked.split(m.name).join("");
    assert.doesNotMatch(checked, /[-‐‑‒–—―]/, copy);
  }
  const pageText = (html.match(/<body>([\s\S]*)<\/body>/)[1]).replace(/<[^>]+>/g, " ");
  assert.doesNotMatch(pageText, /\b(seniors?|older|ages?|aged|beginners?)\b/i);
});
