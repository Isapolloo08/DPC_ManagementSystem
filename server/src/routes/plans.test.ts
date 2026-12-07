import test from "node:test";
import assert from "node:assert/strict";
import {
  validatePlanInput,
  validateTaskInput,
  validateNeedInput,
  validatePublishInput,
  canManagePlan,
  canViewPlan,
  canVolunteerUpdateTask,
} from "./plans";

test("validatePlanInput accepts valid event and ministry plans and rejects bad inputs", () => {
  const validEvent = validatePlanInput({
    title: "Youth Fellowship Night",
    plan_type: "event",
    ministry_id: 4,
    target_date: "2026-12-20",
    location: "Main Sanctuary",
  });
  assert.equal(validEvent.error, null);
  assert.equal(validEvent.data?.title, "Youth Fellowship Night");
  assert.equal(validEvent.data?.plan_type, "event");

  const validMinistry = validatePlanInput({
    title: "Kinder Teaching Materials",
    plan_type: "ministry",
    ministry_id: null,
    location: null,
    description: null,
  });
  assert.equal(validMinistry.error, null);
  assert.equal(validMinistry.data?.ministry_id, null);
  assert.equal(validMinistry.data?.location, "");
  assert.equal(validMinistry.data?.description, "");

  assert.ok(validatePlanInput({ title: "   ", plan_type: "event" }).error);
  assert.ok(validatePlanInput({ title: "Test", plan_type: "invalid" }).error);
  assert.ok(validatePlanInput({ title: "Test", plan_type: "ministry", target_date: "not-a-date" }).error);
});

test("validateTaskInput and validateNeedInput enforce required fields and valid statuses", () => {
  assert.equal(validateTaskInput({ title: "Setup sound system", status: "todo", due_date: "2026-12-18" }).error, null);
  assert.ok(validateTaskInput({ title: "" }).error);
  assert.ok(validateTaskInput({ title: "Test", status: "bogus" }).error);
  assert.ok(validateTaskInput({ title: "Test", due_date: "2026-99-99" }).error);

  assert.equal(validateNeedInput({ item_name: "HDMI Cable", quantity: "2 pcs", status: "needed" }).error, null);
  assert.ok(validateNeedInput({ item_name: "  " }).error);
  assert.ok(validateNeedInput({ item_name: "Chairs", status: "invalid" }).error);
});

test("canManagePlan enforces Admin/Pastor full access and Coordinator ministry isolation", () => {
  const admin = { id: 1, role_name: "Admin", ministry_ids: [] };
  const pastor = { id: 2, role_name: "Pastor", ministry_ids: [] };
  const youthCoord = { id: 3, role_name: "Coordinator", ministry_ids: [4] };
  const volunteer = { id: 4, role_name: "Volunteer", ministry_ids: [4] };

  const youthPlan = { ministry_id: 4, created_by: 1, status: "planning" };
  const kinderPlan = { ministry_id: 1, created_by: 1, status: "planning" };
  const churchWideAdminPlan = { ministry_id: null, created_by: 1, status: "published" };
  const churchWideOwnPlan = { ministry_id: null, created_by: 3, status: "planning" };

  assert.equal(canManagePlan(admin, kinderPlan), true);
  assert.equal(canManagePlan(pastor, youthPlan), true);
  assert.equal(canManagePlan(youthCoord, youthPlan), true);
  assert.equal(canManagePlan(youthCoord, kinderPlan), false);
  assert.equal(canManagePlan(youthCoord, churchWideAdminPlan), false);
  assert.equal(canManagePlan(youthCoord, churchWideOwnPlan), true);
  assert.equal(canManagePlan(volunteer, youthPlan), false);
});

test("canViewPlan and canVolunteerUpdateTask enforce Volunteer read/write boundaries", () => {
  const volunteer = { id: 10, role_name: "Volunteer", ministry_ids: [4] };
  const member = { id: 11, role_name: "Member", ministry_ids: [4] };

  assert.equal(canViewPlan(volunteer, { ministry_id: 4, created_by: 1, status: "planning" }, false), false);
  assert.equal(canViewPlan(volunteer, { ministry_id: 4, created_by: 1, status: "published" }, false), true);
  assert.equal(canViewPlan(volunteer, { ministry_id: 1, created_by: 1, status: "published" }, false), false);
  assert.equal(canViewPlan(volunteer, { ministry_id: 1, created_by: 1, status: "published" }, true), true);
  assert.equal(canViewPlan(member, { ministry_id: 4, created_by: 1, status: "published" }, true), false);

  const publishedPlan = { status: "published" };
  const planningPlan = { status: "planning" };
  const archivedPlan = { status: "archived" };

  assert.equal(canVolunteerUpdateTask(volunteer, publishedPlan, { assignee_user_id: 10 }, { status: "done" }), true);
  assert.equal(canVolunteerUpdateTask(volunteer, publishedPlan, { assignee_user_id: 99, assignee_user_ids: [99, 10] }, { status: "in_progress" }), true);
  assert.equal(canVolunteerUpdateTask(volunteer, planningPlan, { assignee_user_id: 10 }, { status: "done" }), false);
  assert.equal(canVolunteerUpdateTask(volunteer, archivedPlan, { assignee_user_id: 10 }, { status: "done" }), false);
  assert.equal(canVolunteerUpdateTask(volunteer, publishedPlan, { assignee_user_id: 99 }, { status: "done" }), false);
  assert.equal(canVolunteerUpdateTask(volunteer, publishedPlan, { assignee_user_id: 10 }, { status: "done", title: "Hacked" }), false);
  assert.equal(canVolunteerUpdateTask(volunteer, publishedPlan, { assignee_user_id: 10 }, { status: "invalid" }), false);
});

test("validatePublishInput requires valid start_time when publish_to_calendar is true", () => {
  assert.equal(validatePublishInput({ publish_to_calendar: false }).error, null);
  assert.ok(validatePublishInput({ publish_to_calendar: true }).error);
  assert.ok(validatePublishInput({ publish_to_calendar: true, start_time: "not-a-timestamp" }).error);
  const ok = validatePublishInput({
    publish_to_calendar: true,
    start_time: "2026-12-20T14:00:00+08:00",
    end_time: "2026-12-20T17:00:00+08:00",
    location: "Main Sanctuary",
  });
  assert.equal(ok.error, null);
  assert.equal(ok.publishToCalendar, true);
});
