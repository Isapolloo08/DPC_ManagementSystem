import test from "node:test";
import assert from "node:assert/strict";
import { resolveSuggestedMinistry, evaluateMinistryTransition, MinistryLike } from "./ministryPlacement";

const MINISTRIES: MinistryLike[] = [
  { id: 1, name: "Kinder", min_age: 3, max_age: 5 },
  { id: 2, name: "Elementary", min_age: 6, max_age: 12 },
  { id: 3, name: "Highschool", min_age: 13, max_age: 16 },
  { id: 4, name: "Youth", min_age: 17, max_age: 21 },
  { id: 5, name: "Young Adult", min_age: 22, max_age: 35 },
  { id: 6, name: "Junior Adult", min_age: 36, max_age: 55 },
  { id: 7, name: "Old Adult", min_age: 56, max_age: null },
];

test("Single adults 22+ stay in Young Adult regardless of age (39, 60)", () => {
  assert.equal(resolveSuggestedMinistry({ age: 22, civilStatus: "Single", ministries: MINISTRIES })?.name, "Young Adult");
  assert.equal(resolveSuggestedMinistry({ age: 39, civilStatus: "Single", ministries: MINISTRIES })?.name, "Young Adult");
  assert.equal(resolveSuggestedMinistry({ age: 60, civilStatus: "Single", ministries: MINISTRIES })?.name, "Young Adult");

  const t39 = evaluateMinistryTransition({ age: 39, civilStatus: "Single", currentMinistryId: 5, ministries: MINISTRIES });
  assert.equal(t39.isAgingOut, false);
  const t60 = evaluateMinistryTransition({ age: 60, civilStatus: "Single", currentMinistryId: 5, ministries: MINISTRIES });
  assert.equal(t60.isAgingOut, false);
});

test("Married members move to Junior Adult (<56) even under 36, and Old Adult at 56+", () => {
  assert.equal(resolveSuggestedMinistry({ age: 25, civilStatus: "Married", ministries: MINISTRIES })?.name, "Junior Adult");
  assert.equal(resolveSuggestedMinistry({ age: 55, civilStatus: "Married", ministries: MINISTRIES })?.name, "Junior Adult");
  assert.equal(resolveSuggestedMinistry({ age: 56, civilStatus: "Married", ministries: MINISTRIES })?.name, "Old Adult");

  const t25 = evaluateMinistryTransition({ age: 25, civilStatus: "Married", currentMinistryId: 5, ministries: MINISTRIES });
  assert.equal(t25.isAgingOut, true);
  assert.equal(t25.suggestedMinistry?.name, "Junior Adult");

  const t56 = evaluateMinistryTransition({ age: 56, civilStatus: "Married", currentMinistryId: 6, ministries: MINISTRIES });
  assert.equal(t56.isAgingOut, true);
  assert.equal(t56.suggestedMinistry?.name, "Old Adult");
});

test("Widowed and Separated depend on hasChildren and age", () => {
  // Without children -> Young Adult
  assert.equal(resolveSuggestedMinistry({ age: 40, civilStatus: "Widowed", hasChildren: false, ministries: MINISTRIES })?.name, "Young Adult");
  assert.equal(resolveSuggestedMinistry({ age: 60, civilStatus: "Separated", hasChildren: false, ministries: MINISTRIES })?.name, "Young Adult");

  // With children -> Junior Adult (<56) or Old Adult (56+)
  assert.equal(resolveSuggestedMinistry({ age: 28, civilStatus: "Widowed", hasChildren: true, ministries: MINISTRIES })?.name, "Junior Adult");
  assert.equal(resolveSuggestedMinistry({ age: 42, civilStatus: "Separated", hasChildren: true, ministries: MINISTRIES })?.name, "Junior Adult");
  assert.equal(resolveSuggestedMinistry({ age: 58, civilStatus: "Widowed", hasChildren: true, ministries: MINISTRIES })?.name, "Old Adult");
  assert.equal(resolveSuggestedMinistry({ age: 62, civilStatus: "Separated", hasChildren: true, ministries: MINISTRIES })?.name, "Old Adult");
});

test("Kids and Youth under 22 follow age brackets when not married", () => {
  assert.equal(resolveSuggestedMinistry({ age: 4, civilStatus: "Single", ministries: MINISTRIES })?.name, "Kinder");
  assert.equal(resolveSuggestedMinistry({ age: 10, civilStatus: "Single", ministries: MINISTRIES })?.name, "Elementary");
  assert.equal(resolveSuggestedMinistry({ age: 15, civilStatus: "Single", ministries: MINISTRIES })?.name, "Highschool");
  assert.equal(resolveSuggestedMinistry({ age: 19, civilStatus: "Single", ministries: MINISTRIES })?.name, "Youth");

  const youthToYA = evaluateMinistryTransition({ age: 22, civilStatus: "Single", currentMinistryId: 4, ministries: MINISTRIES });
  assert.equal(youthToYA.isAgingOut, true);
  assert.equal(youthToYA.suggestedMinistry?.name, "Young Adult");
});
