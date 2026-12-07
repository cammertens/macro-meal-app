import test from "node:test";
import assert from "node:assert/strict";
import { buildPrompt, parseReply, stripNames, type AiOption } from "./planAi.ts";

const options: AiOption[] = [
  { key: "m:a", name: "Tacos (Alex)", tags: [], kcal: 600, protein: 40, fat: 20, carbs: 60 },
  { key: "r:b", name: "Steak", tags: ["dinner"], kcal: 700, protein: 60, fat: 35, carbs: 10 },
];

test("people's names never reach the AI", () => {
  const names = ["Alex", "Sam Rivera"];
  assert.equal(stripNames("sam wants tacos, Alex's pick", names), "someone wants tacos, someone's pick");
  assert.equal(stripNames("salsa and samosas", names), "salsa and samosas");
  const prompt = buildPrompt({ request: "Rivera likes steak", dayNames: ["Monday"], slots: ["Dinner"], options, twoNights: true, names });
  assert.doesNotMatch(prompt, /alex|rivera|\bsam\b/i);
  assert.match(prompt, /"id":"o1","type":"full meal"/);
  assert.match(prompt, /"id":"o2","type":"single recipe"/);
});

test("only real days, meal times and listed meals survive", () => {
  const reply = JSON.stringify({
    picks: [
      { day: 2, slot: "dinner", id: "o2" },
      { day: 1, slot: "Dinner", id: "o1" },
      { day: 1, slot: "Dinner", id: "o2" }, // second meal in the same spot
      { day: 9, slot: "Dinner", id: "o1" },
      { day: 1, slot: "Brunch", id: "o1" },
      { day: 1, slot: "Lunch", id: "o7" }, // made up
    ],
    note: "ok",
  });
  const out = parseReply("```json\n" + reply + "\n```", options, 2, ["Breakfast", "Lunch", "Dinner"]);
  assert.deepEqual(out?.picks, [{ day: 0, slot: "Dinner", key: "m:a" }, { day: 1, slot: "Dinner", key: "r:b" }]);
  assert.equal(parseReply("sorry, I can't", options, 2, ["Dinner"]), null);
});
