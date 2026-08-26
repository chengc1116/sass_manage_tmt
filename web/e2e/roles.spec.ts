import { expect, test, type Page } from "@playwright/test";

let employeeEmail = "";
let pendingEmail = "";

test.beforeAll(async ({ request }) => {
  const captains = await (await request.get("/api/public/captains")).json();
  const captain = captains.captains.find((item: { name: string }) => item.name === "朱浩");
  const register = await request.post("/api/auth/register", { data: { name: "端到端员工", password: "Secure123!", captainId: captain.id } });
  const registration = await register.json();
  employeeEmail = registration.account;
  const pendingRegister = await request.post("/api/auth/register", { data: { name: "待审核员工", password: "Secure123!", captainId: captain.id } });
  pendingEmail = (await pendingRegister.json()).account;
  const captainLogin = await request.post("/api/auth/login", { data: { email: "zhuhao@compass.local", password: "123456" } });
  const cookie = captainLogin.headers()["set-cookie"].split(";")[0];
  const membersResponse = await request.get("/api/captain/members", { headers: { cookie } });
  const members = await membersResponse.json();
  const employee = members.members.find((item: { email: string }) => item.email === employeeEmail);
  const approval = await request.post(`/api/captain/members/${employee.id}/approve`, { headers: { cookie }, data: { jobRoleId: members.roles[0].id } });
  expect(approval.ok()).toBe(true);
});

async function login(page: Page, email: string, password = "123456") {
  await page.goto("/login");
  await page.getByLabel("登录账号").fill(email);
  await page.getByLabel("密码").fill(password);
  await page.getByRole("button", { name: "登录", exact: true }).click();
}

test("super administrator reaches the global overview", async ({ page }) => {
  await login(page, "admin@compass.local");
  await expect(page).toHaveURL(/\/admin\/overview$/);
  await expect(page.getByRole("heading", { name: "系统概览" })).toBeVisible();
  await expect(page.getByText("团队状态")).toBeVisible();
});

test("captain reaches a team-specific dashboard", async ({ page }) => {
  await login(page, "zhuhao@compass.local");
  await expect(page).toHaveURL(/\/captain\/work\/today$/);
  await expect(page.getByRole("heading", { name: /今天要完成什么/ })).toBeVisible();
  if ((page.viewportSize()?.width || 1000) <= 900) await page.getByRole("button", { name: "菜单", exact: true }).click();
  const navigationBefore = await page.locator(".app-sidebar nav").innerText();
  await page.getByRole("link", { name: "团队概览" }).click();
  await expect(page).toHaveURL(/\/captain\/overview$/);
  await expect(page.getByRole("heading", { name: "团队概览" })).toBeVisible();
  await expect(page.getByText("员工状态")).toBeVisible();
  const navigationAfter = await page.locator(".app-sidebar nav").innerText();
  expect(navigationAfter).toBe(navigationBefore);
  expect(navigationAfter).toContain("AI 教练");
});

test("captain can open a member's monthly sales calendar", async ({ page }) => {
  await login(page, "zhuhao@compass.local");
  if ((page.viewportSize()?.width || 1000) <= 900) await page.getByRole("button", { name: "菜单", exact: true }).click();
  await page.getByRole("link", { name: "团队概览" }).click();
  const memberCard = page.locator(".member-card-button").filter({ hasText: "端到端员工" }).first();
  await expect(memberCard).toBeVisible();
  await memberCard.click();
  await expect(page.getByRole("heading", { name: "端到端员工 · 销售日历" })).toBeVisible();
  await expect(page.getByText("月度目标", { exact: true })).toBeVisible();
  const monthInput = page.getByLabel("查看月份");
  const currentMonth = await monthInput.inputValue();
  await page.getByRole("button", { name: "上一个月" }).last().click();
  await expect(monthInput).not.toHaveValue(currentMonth);
  await expect(page.locator(".member-calendar-panel .sales-calendar")).toBeVisible();
});

test("employee can see and submit the daily report form", async ({ page }) => {
  await login(page, employeeEmail, "Secure123!");
  await expect(page).toHaveURL(/\/employee\/today$/);
  await expect(page.getByText("今日渠道销售")).toBeVisible();
  await expect(page.getByRole("button", { name: "保存今日数据" })).toBeVisible();
});

test("managed sales channels are reused in today's report", async ({ page }, testInfo) => {
  const channelName = `小红书测试店-${testInfo.project.name}`;
  await login(page, employeeEmail, "Secure123!");
  if ((page.viewportSize()?.width || 1000) <= 900) await page.getByRole("button", { name: "菜单", exact: true }).click();
  await page.getByRole("link", { name: "店铺管理" }).click();
  await expect(page).toHaveURL(/\/employee\/stores$/);
  await page.getByLabel("渠道名称").fill(channelName);
  await page.getByRole("button", { name: "添加渠道", exact: true }).click();
  await expect(page.getByText("销售渠道已添加，今日销售将自动显示")).toBeVisible();

  if ((page.viewportSize()?.width || 1000) <= 900) await page.getByRole("button", { name: "菜单", exact: true }).click();
  await page.getByRole("link", { name: "今日工作台" }).click();
  await expect(page.getByLabel("渠道1", { exact: true })).toHaveValue(channelName);
});

test("daily sales are shown in a monthly calendar and can be edited", async ({ page }, testInfo) => {
  await login(page, employeeEmail, "Secure123!");
  await expect(page).toHaveURL(/\/employee\/today$/);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const month = today.slice(0, 7);
  const reportDate = `${month}-${testInfo.project.name === "mobile" ? "02" : "01"}`;
  const amount = testInfo.project.name === "mobile" ? 2345.67 : 1234.56;
  const cookies = await page.context().cookies();
  const cookie = cookies.map(({ name, value }) => `${name}=${value}`).join("; ");
  const save = await page.request.post("/api/employee/reports", {
    headers: { cookie },
    data: { reportDate, channels: [{ channelName: "日历测试渠道", amount }], note: "日历测试" },
  });
  expect(save.ok()).toBe(true);

  if ((page.viewportSize()?.width || 1000) <= 900) await page.getByRole("button", { name: "菜单", exact: true }).click();
  await page.getByRole("link", { name: "我的目标" }).click();
  await expect(page.getByRole("heading", { name: "月度销售日历" })).toBeVisible();
  await expect(page.getByLabel("查看月份")).toHaveValue(month);
  const amountText = amount.toLocaleString("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const reportCell = page.getByRole("gridcell", { name: new RegExp(`^${reportDate}，销售额${amountText.replace(".", "\\.")}元`) });
  await expect(reportCell).toContainText(`¥${amountText}`);
  await reportCell.click();
  await expect(page.getByRole("heading", { name: `${reportDate} 渠道销售` })).toBeVisible();

  await page.getByRole("button", { name: "上一个月" }).click();
  const [year, monthNumber] = month.split("-").map(Number);
  const previousDate = new Date(Date.UTC(year, monthNumber - 2, 1));
  const previousMonth = `${previousDate.getUTCFullYear()}-${String(previousDate.getUTCMonth() + 1).padStart(2, "0")}`;
  await expect(page.getByLabel("查看月份")).toHaveValue(previousMonth);
});

test("captain can see who added a subskill and manage it in the role skill tree", async ({ page }, testInfo) => {
  await login(page, employeeEmail, "Secure123!");
  await expect(page).toHaveURL(/\/employee\/today$/);
  const employeeCookies = await page.context().cookies();
  const employeeCookie = employeeCookies.map(({ name, value }) => `${name}=${value}`).join("; ");
  const skillTree = (await (await page.request.get("/api/employee/skills", { headers: { cookie: employeeCookie } })).json()).skillTree;
  const capability = skillTree.capabilities[0];
  const employeeSkillName = `员工小能力-${testInfo.project.name}`;
  const employeeCreated = await page.request.post("/api/employee/subskills", {
    headers: { cookie: employeeCookie },
    data: { capabilityId: capability.id, name: employeeSkillName, description: "员工自行添加" },
  });
  expect(employeeCreated.ok()).toBe(true);

  await page.request.post("/api/auth/logout", { headers: { cookie: employeeCookie } });
  await page.context().clearCookies();
  await login(page, "zhuhao@compass.local");
  if ((page.viewportSize()?.width || 1000) <= 900) await page.getByRole("button", { name: "菜单", exact: true }).click();
  await page.getByRole("link", { name: "岗位与技能" }).click();
  await expect(page).toHaveURL(/\/captain\/roles$/);

  const capabilityButton = page.getByRole("button", { name: new RegExp(`^${capability.name}.*个成员小能力`) });
  await capabilityButton.click();
  const branch = capabilityButton.locator("..");
  const employeeSkillRow = branch.locator(".skill-tree-subskill-row", { hasText: employeeSkillName });
  await expect(employeeSkillRow).toContainText(`添加人：端到端员工`);

  await branch.getByRole("button", { name: "船长新增小能力" }).click();
  const captainSkillName = `船长小能力-${testInfo.project.name}`;
  await branch.getByLabel("归属成员").selectOption({ label: "端到端员工" });
  await branch.getByLabel("小能力名称").fill(captainSkillName);
  await branch.getByLabel("说明（可选）").fill("船长补充的岗位训练项");
  await branch.getByRole("button", { name: "保存小能力" }).click();
  await expect(page.getByText("小能力已添加到成员技能树")).toBeVisible();

  const captainSkillRow = branch.locator(".skill-tree-subskill-row", { hasText: captainSkillName });
  await expect(captainSkillRow).toContainText("添加人：朱浩 · 归属：端到端员工");
  await captainSkillRow.getByRole("button", { name: "编辑" }).click();
  await branch.getByLabel("小能力名称").fill(`${captainSkillName}-已编辑`);
  await branch.getByRole("button", { name: "保存小能力" }).click();
  await expect(page.getByText("小能力已更新")).toBeVisible();

  const editedSkillRow = branch.locator(".skill-tree-subskill-row", { hasText: `${captainSkillName}-已编辑` });
  page.once("dialog", (dialog) => dialog.accept());
  await editedSkillRow.getByRole("button", { name: "删除" }).click();
  await expect(page.getByText("小能力已删除，历史复盘记录仍保留")).toBeVisible();
  await expect(editedSkillRow).toHaveCount(0);
});

test("pending employee is restricted to the waiting page", async ({ page }) => {
  await login(page, pendingEmail, "Secure123!");
  await expect(page).toHaveURL(/\/pending$/);
  await expect(page.getByRole("heading", { name: "等待船长确认" })).toBeVisible();
});

test("page does not overflow horizontally", async ({ page }) => {
  await login(page, employeeEmail, "Secure123!");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  expect(overflow).toBe(false);
});

test("registration only asks for the agreed fields", async ({ page }) => {
  await page.goto("/register");
  await expect(page.getByLabel("姓名")).toBeVisible();
  await expect(page.getByLabel("所属船长")).toBeVisible();
  await expect(page.getByLabel("密码", { exact: true })).toBeVisible();
  await expect(page.getByLabel("岗位", { exact: true })).toHaveCount(0);
  await expect(page.getByLabel("邮箱", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "申请成为船长" }).click();
  await expect(page.getByLabel("姓名")).toBeVisible();
  await expect(page.getByLabel("登录账号前缀")).toBeVisible();
  await expect(page.getByLabel("密码", { exact: true })).toBeVisible();
  await expect(page.getByLabel("申请说明", { exact: true })).toHaveCount(0);
  await expect(page.getByLabel("所属岗位层级", { exact: true })).toHaveCount(0);
});
