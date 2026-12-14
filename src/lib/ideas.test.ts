import test from "node:test";
import assert from "node:assert/strict";
import { buildIdeaPrompt, parseIdeaReply } from "./ideas.ts";

test("idea replies are checked: bad amounts and empty ideas are dropped", () => {
  const out = parseIdeaReply('```json\n{"ideas":[{"name":"Toast","ingredients":[{"name":"bread","grams":60},{"name":"milk","ml":30},{"name":"egg","grams":9000}]},{"name":"Nothing","ingredients":[]}]}\n```');
  assert.equal(out!.length, 1);
  assert.deepEqual(out![0].ingredients, [{ name: "bread", amount: 60, measure: "g" }, { name: "milk", amount: 30, measure: "ml" }]);
  assert.equal(parseIdeaReply("sorry"), null);
});

test("people's names are not sent", () => {
  const prompt = buildIdeaPrompt({ slot: "Breakfast", request: "something Sam likes", needs: [], have: ["Sam's bread"], names: ["Sam"] });
  assert.ok(!prompt.includes("Sam"));
});

test("idea replies in slightly wrong shapes are still read", () => {
  const reply = 'Here you go:\n[{"name":"Toast","ingredients":[{"name":"egg white raw","grams":"100 g"},{"name":"milk","amount":30,"unit":"ml"},{"name":"bread","amount":2,"unit":"slices"}]}]\nEnjoy!';
  const ideas = parseIdeaReply(reply);
  assert.deepEqual(ideas?.[0].ingredients, [
    { name: "egg white raw", amount: 100, measure: "g" },
    { name: "milk", amount: 30, measure: "ml" },
  ]);
});

test("what else is planned that day is sent, so its protein isn't repeated", () => {
  const prompt = buildIdeaPrompt({ slot: "Lunch", request: "", needs: [], have: [], planned: ["Shrimp, raw"], names: [] });
  assert.match(prompt, /Shrimp, raw.*different protein/);
  assert.doesNotMatch(buildIdeaPrompt({ slot: "Lunch", request: "", needs: [], have: [], names: [] }), /different protein/);
});
