import test from "node:test";
import assert from "node:assert/strict";
import { validateMilestoneInput } from "./milestones";

test("validateMilestoneInput accepts valid historical and present milestones", () => {
  const historical = validateMilestoneInput({
    year: 2007,
    title: "Daet Presbyterian Church begins",
    description: "Founded in Daet, Camarines Norte.",
    photo_url: "https://example.com/2007.jpg",
    photo_caption: "First worship service",
    is_present: false,
    is_published: true,
    sort_order: 10,
  });
  assert.equal(historical.error, null);
  assert.equal(historical.data?.year, 2007);
  assert.equal(historical.data?.is_present, false);

  const present = validateMilestoneInput({
    year: 2026,
    title: "One church family",
    description: "Growing together across seven ministries.",
    is_present: true,
  });
  assert.equal(present.error, null);
  assert.equal(present.data?.year, null);
  assert.equal(present.data?.is_present, true);
  assert.equal(present.data?.is_published, true);
});

test("validateMilestoneInput rejects missing title/description, bad years, and unsafe photo URLs", () => {
  assert.ok(validateMilestoneInput({ title: "", description: "Valid" }).error);
  assert.ok(validateMilestoneInput({ title: "Valid", description: "   " }).error);
  assert.ok(validateMilestoneInput({ title: "Valid", description: "Valid", year: 1500 }).error);
  assert.ok(validateMilestoneInput({ title: "Valid", description: "Valid", photo_url: "javascript:alert(1)" }).error);

  const dataUrl = validateMilestoneInput({
    title: "Valid",
    description: "Valid",
    photo_url: "data:image/jpeg;base64,/9j/4AAQSkZJRg==",
  });
  assert.equal(dataUrl.error, null);
});
