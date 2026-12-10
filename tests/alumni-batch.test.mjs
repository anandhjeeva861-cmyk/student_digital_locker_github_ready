import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("Alumni portal has login protection and no registration path", async () => {
  const [index, login, dashboard, auth, alumni] = await Promise.all([
    read("index.html"), read("alumni-login.html"), read("alumni-dashboard.html"), read("js/auth.js"), read("js/alumni.js")
  ]);
  assert.match(index, /ALUMNI LOGIN/);
  assert.match(login, /id="alumniLoginForm"/);
  assert.doesNotMatch(login, /alumni-register\.html/);
  assert.match(dashboard, /ALUMNI\s*<\/b><small>DIGITAL LOCKER/);
  assert.match(auth, /alumni:\s*"\.\/alumni-dashboard\.html"/);
  assert.match(alumni, /protectPage\("alumni"/);
});

test("wrong-portal messages preserve successful authentication semantics", async () => {
  const auth = await read("js/auth.js");
  assert.match(auth, /Your student account has been converted to an Alumni account\. Please use the Alumni Login to continue\./);
  assert.match(auth, /This account is still registered as a Student\. Please use the Student Login\./);
  assert.match(auth, /This account belongs to the Teacher Portal\. Please use Teacher Login\./);
  assert.match(auth, /await logout\(\);[\s\S]*app\/wrong-portal/);
});

test("batch conversion is atomic, audited, and does not mutate document ownership", async () => {
  const service = await read("js/firebase-service.js");
  const graduation = service.slice(service.indexOf("export async function graduateBatch"), service.indexOf("export async function listTeacherAlumni"));
  const conversion = service.slice(service.indexOf("function queueAlumniConversion"), service.indexOf("export async function convertStudentToAlumni"));
  assert.match(graduation, /const batchWrite = writeBatch\(db\)/);
  assert.match(graduation, /batchWrite\.commit\(\)/);
  assert.match(graduation, /status:\s*"graduated"/);
  assert.match(conversion, /role:\s*"alumni"/);
  assert.match(conversion, /alumniConversionsCollection/);
  assert.doesNotMatch(conversion, /deleteDoc|deleteUser|ownerId|documentsCollection/);
});

test("Firestore rules enforce assigned-batch role conversion and deny open access", async () => {
  const [rules, service] = await Promise.all([read("firebase/firestore.rules"), read("js/firebase-service.js")]);
  assert.match(rules, /function teacherAssignedToBatch/);
  assert.match(rules, /validTeacherAlumniConversion/);
  assert.match(rules, /resource\.data\.role == "student"/);
  assert.match(rules, /request\.resource\.data\.role == "alumni"/);
  assert.match(rules, /timestamp\.date\(graduationYear, 6, 1\)/);
  assert.match(service, /new Date\(Date\.UTC\(batch\.graduationYear, 5, 1\)\)/);
  assert.match(rules, /allow delete: if false;/);
  assert.doesNotMatch(rules, /allow\s+(?:read|write|create|update|delete)(?:\s*,\s*\w+)*:\s*if\s+true/);
});

test("batch assignment uses an explicit unassigned marker", async () => {
  const [service, rules] = await Promise.all([read("js/firebase-service.js"), read("firebase/firestore.rules")]);
  const assignment = service.slice(service.indexOf("export async function listAssignableStudents"), service.indexOf("export async function assignStudentToBatch"));
  const teacherList = service.slice(service.indexOf("async function listTeacherStudentProfiles"), service.indexOf("export async function getTeacherDashboardSummary"));
  assert.match(service, /batchId:\s*""/);
  assert.match(assignment, /where\("batchId",\s*"==",\s*""\)/);
  assert.match(teacherList, /listTeacherBatches\(profile\)/);
  assert.match(teacherList, /getBatchMembers\(batch\.id\)/);
  assert.match(teacherList, /uniqueById\(students\)/);
  assert.match(rules, /request\.resource\.data\.batchId == ""/);
});

test("teacher dashboard supports multiple approved teaching batches", async () => {
  const [service, teacher, rules] = await Promise.all([read("js/firebase-service.js"), read("js/teacher.js"), read("firebase/firestore.rules")]);
  assert.match(service, /function approvalTeachingBatches/);
  assert.match(service, /export function teacherTeachingBatches/);
  assert.match(service, /approvedBatches\.includes\(teachingBatch\)/);
  assert.match(service, /teacherTeachingBatches\(profile\)\.flatMap/);
  assert.match(service, /teacherCanTeachBatch\(profile, batchLabel\)/);
  assert.match(teacher, /function teacherTeachingBatches/);
  assert.match(teacher, /batches\.map\(\(batch\) => `<option/);
  assert.match(rules, /function teacherCanTeachBatch/);
  assert.match(rules, /approval\.get\("teachingBatches"/);
});

test("admin portal exposes teacher approval workflow", async () => {
  const [login, dashboard, auth, admin, service, rules] = await Promise.all([
    read("admin-login.html"),
    read("admin-dashboard.html"),
    read("js/auth.js"),
    read("js/admin.js"),
    read("js/firebase-service.js"),
    read("firebase/firestore.rules")
  ]);
  assert.match(login, /id="adminLoginForm"/);
  const adminNavigation = dashboard.match(/<nav aria-label="Admin portal navigation">[\s\S]*?<\/nav>/)?.[0] || "";
  assert.doesNotMatch(adminNavigation, /data-open-view="approvals"/);
  assert.match(dashboard, /data-open-view="approvals"/);
  assert.match(dashboard, /id="approvalForm"/);
  assert.match(auth, /admin:\s*"\.\/admin-dashboard\.html"/);
  assert.match(admin, /protectPage\("admin"/);
  assert.match(service, /export async function saveTeacherApproval/);
  assert.match(service, /export async function updateTeacherTeachingBatches/);
  assert.match(service, /bootstrapAdmin/);
  assert.match(rules, /function isAdmin/);
  assert.match(rules, /function validBootstrapAdminProfile/);
  assert.match(rules, /match \/approvedTeachers\/\{email\}/);
});

test("teacher and Alumni pages expose required workflow sections", async () => {
  const [teacher, alumni] = await Promise.all([read("teacher-dashboard.html"), read("alumni-dashboard.html")]);
  for (const text of ["BATCH MANAGEMENT", "Previous Batches", "Current Batch", "REMOVE BATCH STUDENT", "ALUMNI DETAILS"]) {
    assert.ok(teacher.includes(text), `teacher dashboard missing ${text}`);
  }
  for (const text of ["MY DOCUMENTS", "CAREER PROFILE", "ACHIEVEMENTS", "MY PROFILE", "LOGOUT"]) {
    assert.ok(alumni.includes(text), `Alumni dashboard missing ${text}`);
  }
});

test("automatic student-to-alumni conversion path is removed", async () => {
  const [auth, alumni, service, rules] = await Promise.all([
    read("js/auth.js"), read("js/alumni.js"), read("js/firebase-service.js"), read("firebase/firestore.rules")
  ]);
  assert.doesNotMatch(auth, /autoConvertEligibleStudent|converted=automatic/);
  assert.doesNotMatch(alumni, /converted=automatic|automatically converted to Alumni/);
  assert.doesNotMatch(service, /autoConvertEligibleStudent|auto_\$\{|auto_\$\(/);
  assert.doesNotMatch(rules, /validStudentAutomaticAlumniConversion|auto_\$\(|currentProfile\(\)\.role == "student"/);
  assert.match(rules, /validTeacherAlumniConversion\(uid\)/);
});

test("admins can read academic documents but never private student documents", async () => {
  const rules = await read("firebase/firestore.rules");
  assert.match(rules, /resource\.data\.category == "academic" && \(isAdmin\(\) \|\| isTeacherFor\(resource\.data\)\)/);
  assert.match(rules, /data\.category == "academic" && \(isAdmin\(\) \|\| isTeacherFor\(data\)\)/);
});
