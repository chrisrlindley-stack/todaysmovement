import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import test from "node:test";

const code = fs.readFileSync(new URL("../schedule.js", import.meta.url), "utf8");
const context = { Intl, Date, Number, String };
vm.createContext(context);
vm.runInContext(code, context);
const TM = context.TM;

const data = JSON.parse(fs.readFileSync(new URL("../workouts.json", import.meta.url), "utf8"));

function pick(iso) {
  return TM.selectWorkout(data.workouts, new Date(iso), data.release_hour);
}

test("before 7 PM MT on Dec 31, with no earlier entry, the first workout is shown", () => {
  // 6:59 PM MST on Dec 31, 2026 is 01:59 UTC on Jan 1, 2027
  const workout = pick("2027-01-01T01:59:00Z");
  assert.equal(workout.date, "2027-01-01");
  assert.equal(workout.youtube_id, "IlGzOKXycdI");
});

test("at 7 PM MT on Dec 31, January 1 is the active day", () => {
  const workout = pick("2027-01-01T02:00:00Z");
  assert.equal(TM.activeDate(new Date("2027-01-01T02:00:00Z"), 19), "2027-01-01");
  assert.equal(workout.date, "2027-01-01");
});

test("during January 1 before 7 PM MT, Day 1 stays up", () => {
  const workout = pick("2027-01-01T20:00:00Z"); // 1:00 PM MST
  assert.equal(workout.date, "2027-01-01");
});

test("Days 2 through 7 appear with their own videos at 7 PM MT the evening before", () => {
  const expected = [
    ["2027-01-02", "rujPi1f_lB4"],
    ["2027-01-03", "d25WyS6UXME"],
    ["2027-01-04", "Y1pNGhUNQLI"],
    ["2027-01-05", "cUglf7gecks"],
    ["2027-01-06", "RCNUIy_RgME"],
    ["2027-01-07", "Hwfm9rESlxw"],
  ];
  expected.forEach(([date, id], index) => {
    const release = new Date(date + "T02:00:00Z"); // 7 PM MST the evening before
    const before = TM.selectWorkout(data.workouts, new Date(release.getTime() - 1000), data.release_hour);
    assert.equal(before.date, data.workouts[index].date);
    const workout = TM.selectWorkout(data.workouts, release, data.release_hour);
    assert.equal(workout.date, date);
    assert.equal(workout.youtube_id, id);
  });
});

test("at 7 PM MT on January 1, a TBD Day 2 falls back to Day 1", () => {
  const workouts = data.workouts.map((item) =>
    item.date === "2027-01-02" ? { ...item, youtube_id: "TBD" } : item
  );
  const workout = TM.selectWorkout(workouts, new Date("2027-01-02T02:00:00Z"), 19);
  assert.equal(workout.date, "2027-01-01");
});

test("a released Day 2 is shown once its video id is set", () => {
  const workouts = data.workouts.map((item) =>
    item.date === "2027-01-02" ? { ...item, youtube_id: "abcdefghijk" } : item
  );
  const workout = TM.selectWorkout(workouts, new Date("2027-01-02T02:00:00Z"), 19);
  assert.equal(workout.date, "2027-01-02");
});

test("an mp4 counts as released even when the YouTube id is TBD", () => {
  const workouts = data.workouts.map((item) =>
    item.date === "2027-01-02"
      ? { ...item, mp4_url: "videos/day-2.mp4" }
      : item
  );
  const workout = TM.selectWorkout(workouts, new Date("2027-01-02T18:00:00Z"), 19);
  assert.equal(workout.date, "2027-01-02");
});

test("after the last entry, the most recent past day is used, then the last released day", () => {
  const workout = pick("2027-01-10T18:00:00Z");
  assert.equal(workout.date, "2027-01-07");
  assert.equal(workout.youtube_id, "Hwfm9rESlxw");

  const workouts = data.workouts.map((item) =>
    item.date === "2027-01-07" ? { ...item, youtube_id: "TBD" } : item
  );
  const fallback = TM.selectWorkout(workouts, new Date("2027-01-10T18:00:00Z"), 19);
  assert.equal(fallback.date, "2027-01-06");
});

test("TBD is not a released video", () => {
  assert.equal(TM.isReleased({ youtube_id: "TBD" }), false);
  assert.equal(TM.isReleased({ youtube_id: "IlGzOKXycdI" }), true);
});
