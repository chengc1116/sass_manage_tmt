import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import test, { after, before } from "node:test";

const testDb = `/private/tmp/personal-compass-test-${process.pid}.db`;
process.env.NODE_ENV = "test";
process.env.DATABASE_PATH = testDb;

const { server } = await import("./server.mjs");
let baseUrl = "";
let employeeEmail = "";
let employeeId = "";

before(async () => {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  baseUrl = `http://127.0.0.1:${address.port}`;
  const publicResponse = await request("/api/public/captains");
  const captain = (await publicResponse.json()).captains.find((item) => item.name === "朱浩");
  const registerResponse = await request("/api/auth/register", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name: "测试员工", password: "Secure123!", captainId: captain.id }),
  });
  const registration = await registerResponse.json();
  employeeEmail = registration.account;
  employeeId = registration.user.id;
  const captainCookie = await login("zhuhao@compass.local");
  const members = await (await request("/api/captain/members", { headers: { cookie: captainCookie } })).json();
  const pending = members.members.find((member) => member.id === employeeId);
  const approval = await request(`/api/captain/members/${employeeId}/approve`, {
    method: "POST",
    headers: { cookie: captainCookie, "content-type": "application/json" },
    body: JSON.stringify({ jobRoleId: members.roles[0].id }),
  });
  assert.ok(pending);
  assert.equal(approval.status, 200);
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  for (const suffix of ["", "-shm", "-wal"]) rmSync(`${testDb}${suffix}`, { force: true });
});

async function request(path, options = {}) {
  return fetch(`${baseUrl}${path}`, options);
}

async function login(email, password = "123456") {
  const response = await request("/api/auth/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  assert.equal(response.status, 200);
  return response.headers.get("set-cookie").split(";")[0];
}

test("each role can access its own dashboard and not another role dashboard", async () => {
  const cases = [
    ["lixiaobai@compass.local", "/api/super/overview"],
    ["admin@compass.local", "/api/super/overview"],
    ["zhuhao@compass.local", "/api/captain/overview"],
    ["xugang@compass.local", "/api/captain/overview"],
    [employeeEmail, "/api/employee/overview", "Secure123!"],
  ];
  for (const [email, path, password] of cases) {
    const cookie = await login(email, password);
    assert.equal((await request(path, { headers: { cookie } })).status, 200);
  }
  const employeeCookie = await login(employeeEmail, "Secure123!");
  assert.equal((await request("/api/super/overview", { headers: { cookie: employeeCookie } })).status, 403);
});

test("captain can edit an existing role introduction and skill requirements", async () => {
  const cookie = await login("zhuhao@compass.local");
  const rolesResponse = await request("/api/captain/roles", { headers: { cookie } });
  const role = (await rolesResponse.json()).roles[0];
  const update = await request(`/api/captain/roles/${role.id}`, {
    method: "PATCH",
    headers: { cookie, "content-type": "application/json" },
    body: JSON.stringify({
      title: role.title,
      layer: role.layer,
      description: "更新后的岗位介绍",
      goals: "更新后的岗位目标",
      skills: ["技能甲", "技能乙"],
    }),
  });
  assert.equal(update.status, 200);
  const saved = await update.json();
  assert.equal(saved.description, "更新后的岗位介绍");
  assert.deepEqual(saved.skillRequirements, ["技能甲", "技能乙"]);
});

test("captain can change an active member's role within the team", async () => {
  const cookie = await login("zhuhao@compass.local");
  const membersResponse = await request("/api/captain/members", { headers: { cookie } });
  const members = await membersResponse.json();
  const employee = members.members.find((item) => item.id === employeeId);
  assert.ok(employee);
  const nextRole = members.roles.find((role) => role.id !== employee.jobRoleId);
  assert.ok(nextRole);

  const update = await request(`/api/captain/members/${employee.id}/role`, {
    method: "PATCH",
    headers: { cookie, "content-type": "application/json" },
    body: JSON.stringify({ jobRoleId: nextRole.id }),
  });
  assert.equal(update.status, 200);
  assert.equal((await update.json()).jobRoleId, nextRole.id);

  const refreshed = await (await request("/api/captain/members", { headers: { cookie } })).json();
  assert.equal(refreshed.members.find((item) => item.id === employeeId).jobRoleId, nextRole.id);
});

test("captain targets are stored and returned independently by month", async () => {
  const cookie = await login("zhuhao@compass.local");
  for (const [month, amount] of [["2026-08", 50000], ["2026-09", 60000]]) {
    const saved = await request("/api/captain/targets", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ employeeId, month, amount }),
    });
    assert.equal(saved.status, 200);
    assert.deepEqual(await saved.json(), { ok: true, employeeId, month, amount });
  }

  const august = await (await request("/api/captain/members?month=2026-08", { headers: { cookie } })).json();
  const september = await (await request("/api/captain/members?month=2026-09", { headers: { cookie } })).json();
  assert.equal(august.month, "2026-08");
  assert.equal(september.month, "2026-09");
  assert.equal(august.members.find((member) => member.id === employeeId).targetAmount, 50000);
  assert.equal(september.members.find((member) => member.id === employeeId).targetAmount, 60000);

  const invalid = await request("/api/captain/members?month=2026-13", { headers: { cookie } });
  assert.equal(invalid.status, 400);
});

test("free registration remains pending until the selected captain approves it", async () => {
  const publicResponse = await request("/api/public/captains");
  const { captains } = await publicResponse.json();
  const captain = captains[0];
  const registerResponse = await request("/api/auth/register", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      name: "测试员工",
      password: "Secure123!",
      captainId: captain.id,
    }),
  });
  assert.equal(registerResponse.status, 201);
  const registration = await registerResponse.json();
  assert.match(registration.account, /^ceshiyuangong\d*@compass\.local$/);
  const employeeCookie = registerResponse.headers.get("set-cookie").split(";")[0];
  assert.equal((await request("/api/employee/overview", { headers: { cookie: employeeCookie } })).status, 403);

  const captainEmail = captain.id === "usr-captain-lin" ? "zhuhao@compass.local" : "xugang@compass.local";
  const captainCookie = await login(captainEmail);
  const membersResponse = await request("/api/captain/members", { headers: { cookie: captainCookie } });
  const members = (await membersResponse.json()).members;
  const pending = members.find((member) => member.email === registration.account);
  assert.ok(pending);
  const approvalResponse = await request(`/api/captain/members/${pending.id}/approve`, {
    method: "POST",
    headers: { cookie: captainCookie, "content-type": "application/json" },
    body: JSON.stringify({ jobRoleId: captain.roles[0].id }),
  });
  assert.equal(approvalResponse.status, 200);
  assert.equal((await request("/api/employee/overview", { headers: { cookie: employeeCookie } })).status, 200);
});

test("captain registration requires super administrator approval and then receives a personal workspace", async () => {
  const account = "captain" + process.pid;
  const registerResponse = await request("/api/auth/register", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ registrationType: "captain", name: "测试船长", account, password: "Secure123!" }),
  });
  assert.equal(registerResponse.status, 201);
  const captainCookie = registerResponse.headers.get("set-cookie").split(";")[0];
  assert.equal((await request("/api/employee/overview", { headers: { cookie: captainCookie } })).status, 403);
  const adminCookie = await login("admin@compass.local");
  const captainsResponse = await request("/api/super/captains", { headers: { cookie: adminCookie } });
  const application = (await captainsResponse.json()).captains.find((item) => item.email === account + "@compass.local");
  assert.ok(application);
  const approval = await request("/api/super/captains/" + application.id + "/approve", { method: "POST", headers: { cookie: adminCookie, "content-type": "application/json" }, body: "{}" });
  assert.equal(approval.status, 200);
  const overview = await request("/api/employee/overview", { headers: { cookie: captainCookie } });
  assert.equal(overview.status, 200);
  assert.equal((await overview.json()).user.jobTitle, "船长");
});

test("daily report total is calculated from channel details", async () => {
  const cookie = await login(employeeEmail, "Secure123!");
  const reportResponse = await request("/api/employee/reports", {
    method: "POST",
    headers: { cookie, "content-type": "application/json" },
    body: JSON.stringify({
      reportDate: "2026-08-03",
      channels: [
        { channelName: "抖音", amount: 1200.5 },
        { channelName: "私域", amount: 800.25 },
      ],
      note: "自动化测试",
    }),
  });
  assert.equal(reportResponse.status, 200);
  assert.equal((await reportResponse.json()).total, 2000.75);

  const updateResponse = await request("/api/employee/reports", {
    method: "POST",
    headers: { cookie, "content-type": "application/json" },
    body: JSON.stringify({
      reportDate: "2026-08-03",
      channels: [{ channelName: "抖音", amount: 99.99 }],
      note: "编辑后的日销",
    }),
  });
  assert.equal(updateResponse.status, 200);
  assert.equal((await updateResponse.json()).total, 99.99);

  const performance = await (await request("/api/employee/performance?month=2026-08", { headers: { cookie } })).json();
  const edited = performance.reports.find((report) => report.reportDate === "2026-08-03");
  assert.equal(edited.totalAmount, 99.99);
  assert.equal(edited.channels[0].amount, 99.99);
  assert.equal(performance.calendarPeriod.month, "2026-08");
  assert.equal(performance.calendarPeriod.days, 31);
  assert.equal(performance.calendarPeriod.total, 99.99);
  assert.equal(performance.calendarPeriod.reportedDays, 1);
  assert.equal(performance.dailySeries.length, 31);
  assert.equal(performance.dailySeries[0].reportDate, "2026-08-01");
  assert.equal(performance.dailySeries.at(-1).reportDate, "2026-08-31");
});

test("captain can inspect a team member's daily sales calendar by month", async () => {
  const captainCookie = await login("zhuhao@compass.local");
  const augustResponse = await request(`/api/captain/members/${employeeId}/performance?month=2026-08`, { headers: { cookie: captainCookie } });
  assert.equal(augustResponse.status, 200);
  const august = await augustResponse.json();
  assert.equal(august.employee.id, employeeId);
  assert.deepEqual(august.monthlyTarget, { amount: 50000, note: "" });
  assert.equal(august.calendarPeriod.month, "2026-08");
  assert.equal(august.calendarPeriod.days, 31);
  assert.equal(august.calendarPeriod.total, 99.99);
  assert.equal(august.dailySeries.find((report) => report.reportDate === "2026-08-03").totalAmount, 99.99);

  const july = await (await request(`/api/captain/members/${employeeId}/performance?month=2026-07`, { headers: { cookie: captainCookie } })).json();
  assert.equal(july.monthlyTarget, null);
  assert.equal(july.calendarPeriod.days, 31);
  assert.equal(july.calendarPeriod.total, 0);

  const otherCaptainCookie = await login("xugang@compass.local");
  const forbidden = await request(`/api/captain/members/${employeeId}/performance?month=2026-08`, { headers: { cookie: otherCaptainCookie } });
  assert.equal(forbidden.status, 404);
});

test("employee can manage reusable sales channels without changing report history", async () => {
  const cookie = await login(employeeEmail, "Secure123!");
  const createResponse = await request("/api/employee/sales-channels", {
    method: "POST",
    headers: { cookie, "content-type": "application/json" },
    body: JSON.stringify({ channelName: "天猫旗舰店" }),
  });
  assert.equal(createResponse.status, 201);
  const created = await createResponse.json();

  const listResponse = await request("/api/employee/sales-channels", { headers: { cookie } });
  assert.equal(listResponse.status, 200);
  assert.ok((await listResponse.json()).channels.some((channel) => channel.channelName === "天猫旗舰店"));

  const renameResponse = await request(`/api/employee/sales-channels/${created.id}`, {
    method: "PATCH",
    headers: { cookie, "content-type": "application/json" },
    body: JSON.stringify({ channelName: "天猫品牌店" }),
  });
  assert.equal(renameResponse.status, 200);
  assert.equal((await renameResponse.json()).channelName, "天猫品牌店");

  const archiveResponse = await request(`/api/employee/sales-channels/${created.id}`, {
    method: "DELETE",
    headers: { cookie },
  });
  assert.equal(archiveResponse.status, 200);
  const channelsAfterArchive = await (await request("/api/employee/sales-channels", { headers: { cookie } })).json();
  assert.ok(!channelsAfterArchive.channels.some((channel) => channel.id === created.id));

  const performance = await (await request("/api/employee/performance?month=2026-08", { headers: { cookie } })).json();
  const historicalReport = performance.reports.find((report) => report.reportDate === "2026-08-03");
  assert.equal(historicalReport.channels[0].channelName, "抖音");
});

test("daily reviews are persisted, editable by date, and isolated per account", async () => {
  const employeeCookie = await login(employeeEmail, "Secure123!");
  const initialResponse = await request("/api/employee/reviews", { headers: { cookie: employeeCookie } });
  assert.equal(initialResponse.status, 200);
  const initial = await initialResponse.json();
  const reviewDate = initial.currentWeek.weekStart;
  const saveResponse = await request("/api/employee/daily-reviews", {
    method: "POST",
    headers: { cookie: employeeCookie, "content-type": "application/json" },
    body: JSON.stringify({ reviewDate, focus: "完成重点工作", result: "交付了第一版", blocker: "等待数据", nextAction: "明天补齐数据" }),
  });
  assert.equal(saveResponse.status, 200);
  const updateResponse = await request("/api/employee/daily-reviews", {
    method: "POST",
    headers: { cookie: employeeCookie, "content-type": "application/json" },
    body: JSON.stringify({ reviewDate, focus: "更新后的重点", result: "更新后的结果", blocker: "", nextAction: "更新后的行动" }),
  });
  assert.equal(updateResponse.status, 200);
  const saved = await (await request("/api/employee/reviews", { headers: { cookie: employeeCookie } })).json();
  assert.equal(saved.dailyReviews.length, 1);
  assert.equal(saved.dailyReviews[0].result, "更新后的结果");
  assert.equal(saved.currentWeek.completedDays, 1);
  const weeklySave = await request("/api/employee/reviews", {
    method: "POST",
    headers: { cookie: employeeCookie, "content-type": "application/json" },
    body: JSON.stringify({ weekStart: reviewDate, focus: "本周重点", result: "本周结果", nextAction: "下周行动" }),
  });
  assert.equal(weeklySave.status, 200);
  const withWeekly = await (await request("/api/employee/reviews", { headers: { cookie: employeeCookie } })).json();
  assert.equal(withWeekly.currentWeek.weeklyReviewSubmitted, true);

  const captainCookie = await login("zhuhao@compass.local");
  const captainSave = await request("/api/employee/daily-reviews", {
    method: "POST",
    headers: { cookie: captainCookie, "content-type": "application/json" },
    body: JSON.stringify({ reviewDate, focus: "船长自己的重点", result: "船长自己的结果", nextAction: "船长自己的行动" }),
  });
  assert.equal(captainSave.status, 200);
  const unchanged = await (await request("/api/employee/reviews", { headers: { cookie: employeeCookie } })).json();
  assert.equal(unchanged.dailyReviews[0].result, "更新后的结果");
});

test("captain development only returns today's team daily reviews", async () => {
  const employeeCookie = await login(employeeEmail, "Secure123!");
  const overview = await (await request("/api/employee/overview", { headers: { cookie: employeeCookie } })).json();
  const today = overview.today;
  const yesterdayDate = new Date(`${today}T00:00:00Z`);
  yesterdayDate.setUTCDate(yesterdayDate.getUTCDate() - 1);
  const yesterday = yesterdayDate.toISOString().slice(0, 10);

  for (const [reviewDate, result] of [[yesterday, "昨天的复盘"], [today, "今天的复盘"]]) {
    const response = await request("/api/employee/daily-reviews", {
      method: "POST",
      headers: { cookie: employeeCookie, "content-type": "application/json" },
      body: JSON.stringify({ reviewDate, focus: "测试重点", result, nextAction: "继续推进" }),
    });
    assert.equal(response.status, 200);
  }

  const captainCookie = await login("zhuhao@compass.local");
  const development = await (await request("/api/captain/development", { headers: { cookie: captainCookie } })).json();
  const employeeReviews = development.dailyReviews.filter((review) => review.employeeId === employeeId);
  assert.equal(employeeReviews.length, 1);
  assert.equal(employeeReviews[0].reviewDate, today);
  assert.equal(employeeReviews[0].result, "今天的复盘");
});

test("岗位大能力、员工小能力和能力反馈形成技能树闭环", async () => {
  const employeeCookie = await login(employeeEmail, "Secure123!");
  const skillsResponse = await request("/api/employee/skills", { headers: { cookie: employeeCookie } });
  assert.equal(skillsResponse.status, 200);
  const skillTree = (await skillsResponse.json()).skillTree;
  assert.ok(skillTree);
  assert.ok(skillTree.capabilities.length > 0);
  const capability = skillTree.capabilities[0];

  const subskillResponse = await request("/api/employee/subskills", {
    method: "POST",
    headers: { cookie: employeeCookie, "content-type": "application/json" },
    body: JSON.stringify({ capabilityId: capability.id, name: "测试小能力", description: "用于验证技能树闭环" }),
  });
  assert.equal(subskillResponse.status, 201);
  const subskill = await subskillResponse.json();
  assert.ok(subskill.id);

  const overview = await (await request("/api/employee/overview", { headers: { cookie: employeeCookie } })).json();
  const dailyResponse = await request("/api/employee/daily-reviews", {
    method: "POST",
    headers: { cookie: employeeCookie, "content-type": "application/json" },
    body: JSON.stringify({ reviewDate: overview.today, focus: "能力树测试", result: "完成能力关联", nextAction: "继续训练", capabilities: [{ capabilityId: capability.id, subskillIds: [subskill.id], progressNote: "完成一次练习", selfGrade: "B" }] }),
  });
  assert.equal(dailyResponse.status, 200);
  const reviews = await (await request("/api/employee/reviews", { headers: { cookie: employeeCookie } })).json();
  const daily = reviews.dailyReviews.find((item) => item.reviewDate === overview.today);
  assert.equal(daily.capabilities[0].capabilityId, capability.id);
  assert.equal(daily.capabilities[0].subskills[0].subskillId, subskill.id);

  const captainCookie = await login("zhuhao@compass.local");
  const captainRoles = await (await request("/api/captain/roles", { headers: { cookie: captainCookie } })).json();
  const visibleSubskill = captainRoles.roles.flatMap((role) => role.capabilities).find((item) => item.id === capability.id).subskills.find((item) => item.id === subskill.id);
  assert.equal(visibleSubskill.employeeName, "测试员工");
  assert.equal(visibleSubskill.creatorName, "测试员工");
  assert.equal(visibleSubskill.creatorRole, "employee");

  const captainSubskillResponse = await request("/api/captain/subskills", {
    method: "POST",
    headers: { cookie: captainCookie, "content-type": "application/json" },
    body: JSON.stringify({ employeeId, capabilityId: capability.id, name: "船长创建的小能力", description: "验证船长维护权限" }),
  });
  assert.equal(captainSubskillResponse.status, 201);
  const captainSubskill = await captainSubskillResponse.json();
  assert.equal(captainSubskill.employeeName, "测试员工");
  assert.equal(captainSubskill.creatorName, "朱浩");
  assert.equal(captainSubskill.creatorRole, "captain");

  const updatedSubskillResponse = await request(`/api/captain/subskills/${captainSubskill.id}`, {
    method: "PATCH",
    headers: { cookie: captainCookie, "content-type": "application/json" },
    body: JSON.stringify({ name: "船长编辑后的小能力", description: "修改后的说明" }),
  });
  assert.equal(updatedSubskillResponse.status, 200);
  assert.equal((await updatedSubskillResponse.json()).name, "船长编辑后的小能力");

  const otherCaptainCookie = await login("xugang@compass.local");
  const forbiddenUpdate = await request(`/api/captain/subskills/${captainSubskill.id}`, {
    method: "PATCH",
    headers: { cookie: otherCaptainCookie, "content-type": "application/json" },
    body: JSON.stringify({ name: "越权修改" }),
  });
  assert.equal(forbiddenUpdate.status, 404);

  const deactivateSubskill = await request(`/api/captain/subskills/${captainSubskill.id}`, {
    method: "DELETE",
    headers: { cookie: captainCookie },
  });
  assert.equal(deactivateSubskill.status, 200);
  assert.equal((await deactivateSubskill.json()).isActive, false);
  const rolesAfterDeactivate = await (await request("/api/captain/roles", { headers: { cookie: captainCookie } })).json();
  assert.equal(rolesAfterDeactivate.roles.flatMap((role) => role.capabilities).flatMap((item) => item.subskills).some((item) => item.id === captainSubskill.id), false);

  const feedbackResponse = await request("/api/captain/capability-reviews", {
    method: "POST",
    headers: { cookie: captainCookie, "content-type": "application/json" },
    body: JSON.stringify({ employeeId, capabilityId: capability.id, grade: "A", feedback: "能力表现稳定", nextAction: "独立完成一次复盘" }),
  });
  assert.equal(feedbackResponse.status, 200);
  const development = await (await request("/api/captain/development", { headers: { cookie: captainCookie } })).json();
  assert.ok(development.employees.find((item) => item.id === employeeId).skillTree.capabilities.some((item) => item.id === capability.id));
  assert.ok(development.capabilityReviews.some((item) => item.employeeId === employeeId && item.capabilityId === capability.id && item.grade === "A"));
});

test("employee workspace exposes comparisons, skills, growth grid, and AI context", async () => {
  const cookie = await login(employeeEmail, "Secure123!");

  const performanceResponse = await request("/api/employee/performance", { headers: { cookie } });
  assert.equal(performanceResponse.status, 200);
  const performance = await performanceResponse.json();
  assert.match(performance.comparison.previousMonth, /^\d{4}-\d{2}$/);
  assert.ok(performance.comparison.peers.some((peer) => peer.id === employeeId));

  const feedbackResponse = await request("/api/employee/feedback", { headers: { cookie } });
  const feedback = await feedbackResponse.json();
  assert.ok(feedback.role.skillRequirements.length > 0);

  const compassResponse = await request("/api/employee/compass", { headers: { cookie } });
  const compass = await compassResponse.json();
  assert.equal(compass.growthCells.length, 100);
  const toggleResponse = await request("/api/employee/growth-cells", {
    method: "POST",
    headers: { cookie, "content-type": "application/json" },
    body: JSON.stringify({ cellIndex: 99, checked: true }),
  });
  assert.equal(toggleResponse.status, 200);
  assert.equal((await toggleResponse.json()).checked, true);

  const aiResponse = await request("/api/employee/ai", { headers: { cookie } });
  const ai = await aiResponse.json();
  assert.equal(ai.overview.user.id, employeeId);
  assert.ok(Array.isArray(ai.skillReviews));
});
