import { createServer } from "node:http";
import { createReadStream, existsSync, statSync } from "node:fs";
import { extname, resolve, sep } from "node:path";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { pinyin } from "pinyin-pro";
import { db, currentMonth, hashPassword, localDate, nowIso, verifyPassword } from "./db.mjs";

const port = Number(process.env.PORT || 4000);
const host = process.env.HOST || "127.0.0.1";
const sessionDays = Math.max(1, Number(process.env.SESSION_DAYS || 7));
const serveWeb = process.env.SERVE_WEB === "1";
const webRoot = resolve("web/dist");
const sessionCookie = "compass_session";

function json(response, status, data) {
  const body = JSON.stringify(data);
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(body),
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    "x-frame-options": "DENY",
    "referrer-policy": "same-origin",
  });
  response.end(body);
  return true;
}

async function readJson(request) {
  if (!String(request.headers["content-type"] || "").includes("application/json")) {
    throw new HttpError(415, "请求格式必须是 JSON");
  }
  let body = "";
  for await (const chunk of request) {
    body += chunk;
    if (body.length > 1024 * 1024) throw new HttpError(413, "请求内容过大");
  }
  try {
    return body ? JSON.parse(body) : {};
  } catch {
    throw new HttpError(400, "JSON 格式不正确");
  }
}

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function parseCookies(request) {
  return Object.fromEntries(
    String(request.headers.cookie || "")
      .split(";")
      .map((part) => part.trim().split("="))
      .filter(([key]) => key),
  );
}

function tokenHash(token) {
  return createHash("sha256").update(token).digest("hex");
}

function currentUser(request) {
  const token = parseCookies(request)[sessionCookie];
  if (!token) return null;
  const user = db.prepare(`
    SELECT u.id, u.email, u.name, u.role, u.status, u.captain_id AS captainId,
           u.job_role_id AS jobRoleId, c.name AS captainName, j.title AS jobTitle
    FROM sessions s
    JOIN users u ON u.id = s.user_id
    LEFT JOIN users c ON c.id = u.captain_id
    LEFT JOIN job_roles j ON j.id = u.job_role_id
    WHERE s.token_hash = ? AND s.expires_at > ?
  `).get(tokenHash(token), nowIso());
  return user || null;
}

function requireUser(request) {
  const user = currentUser(request);
  if (!user) throw new HttpError(401, "请先登录");
  if (user.status === "suspended" || user.status === "rejected") throw new HttpError(403, "账号当前不可用");
  return user;
}

function requireRole(request, ...roles) {
  const user = requireUser(request);
  if (!roles.includes(user.role)) throw new HttpError(403, "没有访问权限");
  if (user.status !== "active") throw new HttpError(403, user.role === "captain" ? "账号仍在等待超级管理员确认" : "账号仍在等待船长确认");
  return user;
}

function setSession(response, userId) {
  const token = randomBytes(32).toString("base64url");
  const expires = new Date(Date.now() + sessionDays * 86400000);
  db.prepare("DELETE FROM sessions WHERE expires_at <= ?").run(nowIso());
  db.prepare("INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)")
    .run(tokenHash(token), userId, expires.toISOString(), nowIso());
  response.setHeader(
    "set-cookie",
    `${sessionCookie}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${sessionDays * 86400}${process.env.COOKIE_SECURE === "1" ? "; Secure" : ""}`,
  );
}

function clearSession(request, response) {
  const token = parseCookies(request)[sessionCookie];
  if (token) db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(tokenHash(token));
  response.setHeader("set-cookie", `${sessionCookie}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
}

function audit(actorId, action, targetType, targetId, detail = "") {
  db.prepare(`INSERT INTO audit_logs (id, actor_id, action, target_type, target_id, detail, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`)
    .run(randomUUID(), actorId || null, action, targetType, targetId, detail, nowIso());
}

function number(value, field) {
  const result = Number(value);
  if (!Number.isFinite(result) || result < 0) throw new HttpError(400, `${field}必须是非负数字`);
  return result;
}

function text(value, field, max = 500) {
  const result = String(value || "").trim();
  if (!result) throw new HttpError(400, `${field}不能为空`);
  if (result.length > max) throw new HttpError(400, `${field}内容过长`);
  return result;
}

function monthValue(value, fallback = currentMonth()) {
  const result = String(value || fallback).trim();
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(result)) throw new HttpError(400, "目标月份格式不正确");
  return result;
}

function weekRange(date = localDate()) {
  const [year, month, day] = String(date).split("-").map(Number);
  const current = new Date(Date.UTC(year, month - 1, day));
  const dayOfWeek = current.getUTCDay();
  const mondayOffset = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  current.setUTCDate(current.getUTCDate() + mondayOffset);
  const weekStart = current.toISOString().slice(0, 10);
  current.setUTCDate(current.getUTCDate() + 6);
  return { weekStart, weekEnd: current.toISOString().slice(0, 10) };
}

function accountForName(name) {
  const base = pinyin(name, { toneType: "none", type: "array" }).join("").toLowerCase().replace(/[^a-z0-9]/g, "") || "user";
  let localPart = base;
  let suffix = 2;
  while (db.prepare("SELECT 1 FROM users WHERE email = ?").get(`${localPart}@compass.local`)) localPart = `${base}${suffix++}`;
  return `${localPart}@compass.local`;
}

function ensurePersonalCompass(userId) {
  const relations = [["company", "跟公司"], ["brand", "跟品牌"], ["partner", "跟品牌合伙人"], ["category", "跟品类"], ["channel", "跟渠道"], ["manager", "跟直接上级"], ["team", "跟协作伙伴"]];
  const statement = db.prepare(`INSERT OR IGNORE INTO compass_entries (id, employee_id, relation_key, relation_name, status, objective, next_action, due_date, evidence, updated_at) VALUES (?, ?, ?, ?, '未开始', '', '', '', '', ?)`);
  relations.forEach(([key, name]) => statement.run(randomUUID(), userId, key, name, nowIso()));
}

function overviewForEmployee(employeeId) {
  const month = currentMonth();
  const today = localDate();
  const user = db.prepare(`
    SELECT u.id, u.name, u.email, u.status, c.name AS captainName,
           j.title AS jobTitle, j.layer, j.description, j.goals
    FROM users u
    LEFT JOIN users c ON c.id = u.captain_id
    LEFT JOIN job_roles j ON j.id = u.job_role_id
    WHERE u.id = ?
  `).get(employeeId);
  const target = db.prepare("SELECT amount, note FROM monthly_targets WHERE employee_id = ? AND month = ?").get(employeeId, month);
  const actual = db.prepare("SELECT COALESCE(SUM(total_amount), 0) AS value FROM daily_reports WHERE employee_id = ? AND report_date LIKE ?").get(employeeId, `${month}%`).value;
  const todayReport = db.prepare("SELECT id, report_date AS reportDate, total_amount AS totalAmount, note FROM daily_reports WHERE employee_id = ? AND report_date = ?").get(employeeId, today);
  if (todayReport) {
    todayReport.totalAmount = Number(todayReport.totalAmount);
    todayReport.channels = db.prepare("SELECT id, channel_name AS channelName, amount FROM daily_channels WHERE report_id = ? ORDER BY amount DESC").all(todayReport.id).map((channel) => ({ ...channel, amount: Number(channel.amount) }));
  }
  const pendingFeedback = db.prepare("SELECT COUNT(*) AS count FROM feedback WHERE employee_id = ? AND status != 'done'").get(employeeId).count;
  return {
    user,
    month,
    today,
    target: Number(target?.amount || 0),
    targetNote: target?.note || "",
    actual: Number(actual || 0),
    todayReport: todayReport || null,
    pendingFeedback: Number(pendingFeedback || 0),
  };
}

function previousMonth(month) {
  const [year, monthNumber] = String(month).split("-").map(Number);
  const date = new Date(Date.UTC(year, monthNumber - 2, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

function comparisonForEmployee(employee, month) {
  const priorMonth = previousMonth(month);
  const role = db.prepare("SELECT layer FROM job_roles WHERE id = ?").get(employee.jobRoleId);
  const peerCondition = employee.role === "captain"
    ? "u.role = 'captain' AND u.status = 'active'"
    : "u.captain_id = ? AND u.role = 'employee' AND u.status = 'active' AND j.layer = ?";
  const peers = db.prepare(`
    SELECT u.id, u.name, j.title AS jobTitle, j.layer,
      COALESCE((SELECT amount FROM monthly_targets t WHERE t.employee_id = u.id AND t.month = ?), 0) AS target,
      COALESCE((SELECT SUM(total_amount) FROM daily_reports r WHERE r.employee_id = u.id AND r.report_date LIKE ?), 0) AS actual,
      COALESCE((SELECT SUM(total_amount) FROM daily_reports r WHERE r.employee_id = u.id AND r.report_date LIKE ?), 0) AS previousActual
    FROM users u
    LEFT JOIN job_roles j ON j.id = u.job_role_id
    WHERE ${peerCondition}
    ORDER BY u.name
  `).all(...(employee.role === "captain"
    ? [month, `${month}%`, `${priorMonth}%`]
    : [month, `${month}%`, `${priorMonth}%`, employee.captainId, role?.layer || ""])).map((peer) => ({
    ...peer,
    target: Number(peer.target || 0),
    actual: Number(peer.actual || 0),
    previousActual: Number(peer.previousActual || 0),
  }));
  const self = peers.find((peer) => peer.id === employee.id);
  return {
    previousMonth: priorMonth,
    previousActual: Number(self?.previousActual || 0),
    layer: employee.role === "captain" ? "船长同级" : role?.layer || "同团队",
    peers,
  };
}

function roleProfileForEmployee(employee) {
  const role = db.prepare(`SELECT title, layer, description, goals, skill_requirements AS skillRequirements FROM job_roles WHERE id = ?`).get(employee.jobRoleId);
  return role ? { ...role, skillRequirements: JSON.parse(role.skillRequirements || "[]") } : null;
}

async function handleAuth(request, response, url) {
  if (request.method === "GET" && url.pathname === "/api/public/captains") {
    const captains = db.prepare("SELECT id, name FROM users WHERE role = 'captain' AND status = 'active' ORDER BY name").all();
    const roleStatement = db.prepare("SELECT id, title, layer FROM job_roles WHERE captain_id = ? ORDER BY title");
    return json(response, 200, { captains: captains.map((captain) => ({ ...captain, roles: roleStatement.all(captain.id) })) });
  }

  if (request.method === "POST" && url.pathname === "/api/auth/register") {
    const body = await readJson(request);
    const name = text(body.name, "姓名", 40);
    const password = String(body.password || "");
    if (password.length < 8) throw new HttpError(400, "密码至少需要 8 位");
    const registrationType = body.registrationType === "captain" ? "captain" : "employee";
    const id = randomUUID();
    let email;
    if (registrationType === "employee") {
      email = accountForName(name);
      const captain = db.prepare("SELECT id FROM users WHERE id = ? AND role = 'captain' AND status = 'active'").get(body.captainId);
      if (!captain) throw new HttpError(400, "请选择有效船长");
      db.prepare("INSERT INTO users (id, email, password_hash, name, role, captain_id, status, created_at) VALUES (?, ?, ?, ?, 'employee', ?, 'pending', ?)")
        .run(id, email, hashPassword(password), name, body.captainId, nowIso());
      audit(id, "register_employee", "user", id, "选择船长 " + body.captainId);
    } else {
      const account = String(body.account || "").trim().toLowerCase().replace(/@compass\.local$/, "");
      if (!/^[a-z][a-z0-9._-]{2,30}$/.test(account)) throw new HttpError(400, "船长账号需要使用 3-31 位英文字母、数字、点、下划线或短横线");
      email = account + "@compass.local";
      if (db.prepare("SELECT 1 FROM users WHERE email = ?").get(email)) throw new HttpError(409, "该账号已被使用");
      const teamName = String(body.teamName || `${name}团队`).trim().slice(0, 60);
      const jobTitle = String(body.jobTitle || "船长").trim().slice(0, 60);
      db.prepare("INSERT INTO users (id, email, password_hash, name, role, status, created_at) VALUES (?, ?, ?, ?, 'captain', 'pending', ?)")
        .run(id, email, hashPassword(password), name, nowIso());
      db.prepare("INSERT INTO captain_applications (user_id, team_name, job_title, team_description, created_at) VALUES (?, ?, ?, '', ?)")
        .run(id, teamName, jobTitle, nowIso());
      audit(id, "register_captain", "user", id, teamName);
    }
    ensurePersonalCompass(id);
    setSession(response, id);
    const user = currentUser(request) || { id, email, name, role: registrationType, status: "pending" };
    return json(response, 201, { user, account: email });
  }

  if (request.method === "POST" && url.pathname === "/api/auth/login") {
    const body = await readJson(request);
    const email = String(body.email || "").trim().toLowerCase();
    const user = db.prepare("SELECT * FROM users WHERE email = ?").get(email);
    if (!user || !verifyPassword(String(body.password || ""), user.password_hash)) throw new HttpError(401, "账号或密码不正确");
    if (["rejected", "suspended"].includes(user.status)) throw new HttpError(403, "账号当前不可用");
    setSession(response, user.id);
    audit(user.id, "login", "session", user.id);
    const safeUser = db.prepare(`SELECT id, email, name, role, status, captain_id AS captainId, job_role_id AS jobRoleId FROM users WHERE id = ?`).get(user.id);
    return json(response, 200, { user: safeUser });
  }

  if (request.method === "POST" && url.pathname === "/api/auth/logout") {
    const user = currentUser(request);
    clearSession(request, response);
    if (user) audit(user.id, "logout", "session", user.id);
    return json(response, 200, { ok: true });
  }

  if (request.method === "GET" && url.pathname === "/api/auth/me") {
    return json(response, 200, { user: currentUser(request) });
  }

  return false;
}

async function superRoutes(request, response, url) {
  if (!url.pathname.startsWith("/api/super/")) return false;
  const user = requireRole(request, "super_admin");
  const month = currentMonth();

  if (request.method === "GET" && url.pathname === "/api/super/overview") {
    const metrics = {
      captains: Number(db.prepare("SELECT COUNT(*) AS count FROM users WHERE role = 'captain' AND status = 'active'").get().count),
      employees: Number(db.prepare("SELECT COUNT(*) AS count FROM users WHERE role = 'employee' AND status = 'active'").get().count),
      pending: Number(db.prepare("SELECT COUNT(*) AS count FROM users WHERE role = 'employee' AND status = 'pending'").get().count),
      todayReported: Number(db.prepare("SELECT COUNT(DISTINCT employee_id) AS count FROM daily_reports WHERE report_date = ?").get(localDate()).count),
    };
    const teams = db.prepare(`
      SELECT c.id, c.name,
        (SELECT COUNT(*) FROM users e WHERE e.captain_id = c.id AND e.role = 'employee' AND e.status = 'active') AS employeeCount,
        (SELECT COALESCE(SUM(amount), 0) FROM monthly_targets t WHERE t.captain_id = c.id AND t.month = ?) AS target,
        (SELECT COALESCE(SUM(total_amount), 0) FROM daily_reports r WHERE r.captain_id = c.id AND r.report_date LIKE ?) AS actual,
        (SELECT COUNT(*) FROM users p WHERE p.captain_id = c.id AND p.status = 'pending') AS pendingCount
      FROM users c WHERE c.role = 'captain' AND c.status = 'active' ORDER BY c.name
    `).all(month, `${month}%`);
    return json(response, 200, { metrics, teams });
  }

  if (request.method === "GET" && url.pathname === "/api/super/captains") {
    const captains = db.prepare(`
      SELECT c.id, c.name, c.email, c.status, c.created_at AS createdAt, c.job_role_id AS jobRoleId,
        a.team_name AS teamName, a.job_title AS requestedJobTitle, a.team_description AS teamDescription,
        j.title AS jobTitle,
        (SELECT COUNT(*) FROM users e WHERE e.captain_id = c.id AND e.role = 'employee') AS employeeCount,
        (SELECT COUNT(*) FROM job_roles j WHERE j.captain_id = c.id) AS roleCount
      FROM users c
      LEFT JOIN captain_applications a ON a.user_id = c.id
      LEFT JOIN job_roles j ON j.id = c.job_role_id
      WHERE c.role = 'captain' ORDER BY CASE c.status WHEN 'pending' THEN 0 ELSE 1 END, c.created_at DESC
    `).all();
    return json(response, 200, { captains });
  }

  const captainApprovalMatch = url.pathname.match(/^\/api\/super\/captains\/([^/]+)\/(approve|reject)$/);
  if (request.method === "POST" && captainApprovalMatch) {
    const captain = db.prepare(`SELECT u.id, u.status, a.team_name AS teamName, a.job_title AS jobTitle, a.team_description AS teamDescription FROM users u JOIN captain_applications a ON a.user_id = u.id WHERE u.id = ? AND u.role = 'captain'`).get(captainApprovalMatch[1]);
    if (!captain) throw new HttpError(404, "船长申请不存在");
    if (captainApprovalMatch[2] === "reject") {
      db.prepare("UPDATE users SET status = 'rejected' WHERE id = ?").run(captain.id);
      db.prepare("UPDATE captain_applications SET reviewed_at = ?, reviewed_by = ? WHERE user_id = ?").run(nowIso(), user.id, captain.id);
      audit(user.id, "reject_captain", "user", captain.id);
      return json(response, 200, { ok: true });
    }
    const roleId = randomUUID();
    db.exec("BEGIN IMMEDIATE");
    try {
      db.prepare("INSERT INTO job_roles (id, captain_id, title, layer, description, goals, skill_requirements, created_at) VALUES (?, ?, ?, '公司层', ?, ?, ?, ?)")
        .run(roleId, captain.id, captain.jobTitle, captain.teamDescription || "负责团队经营与个人业务结果。", "完成个人经营目标，并带领团队持续成长。", JSON.stringify(["目标拆解", "团队经营", "人才发展"]), nowIso());
      db.prepare("UPDATE users SET status = 'active', job_role_id = ?, approved_at = ?, approved_by = ? WHERE id = ?").run(roleId, nowIso(), user.id, captain.id);
      db.prepare("UPDATE captain_applications SET reviewed_at = ?, reviewed_by = ? WHERE user_id = ?").run(nowIso(), user.id, captain.id);
      db.exec("COMMIT");
    } catch (error) { db.exec("ROLLBACK"); throw error; }
    audit(user.id, "approve_captain", "user", captain.id, captain.teamName);
    return json(response, 200, { ok: true });
  }

  if (request.method === "GET" && url.pathname === "/api/super/captain-management") {
    const captains = db.prepare(`SELECT u.id, u.name, u.email, j.title AS jobTitle, j.skill_requirements AS skillRequirements, COALESCE((SELECT amount FROM monthly_targets t WHERE t.employee_id = u.id AND t.month = ?), 0) AS target FROM users u LEFT JOIN job_roles j ON j.id = u.job_role_id WHERE u.role = 'captain' AND u.status = 'active' ORDER BY u.name`).all(month).map((item) => ({ ...item, skillRequirements: JSON.parse(item.skillRequirements || "[]") }));
    const skillReviews = db.prepare(`SELECT s.id, s.employee_id AS captainId, u.name AS captainName, s.skill_name AS skillName, s.grade, s.feedback, s.updated_at AS updatedAt FROM skill_reviews s JOIN users u ON u.id = s.employee_id WHERE u.role = 'captain' ORDER BY s.updated_at DESC`).all();
    return json(response, 200, { captains, skillReviews, month });
  }

  if (request.method === "POST" && url.pathname === "/api/super/captain-targets") {
    const body = await readJson(request);
    const captain = db.prepare("SELECT id FROM users WHERE id = ? AND role = 'captain' AND status = 'active'").get(body.captainId);
    if (!captain) throw new HttpError(404, "船长不存在");
    const amount = number(body.amount, "目标金额");
    const targetMonth = /^\d{4}-\d{2}$/.test(body.month) ? body.month : month;
    db.prepare(`INSERT INTO monthly_targets (id, employee_id, captain_id, month, amount, note, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(employee_id, month) DO UPDATE SET amount = excluded.amount, note = excluded.note, updated_at = excluded.updated_at`)
      .run(randomUUID(), captain.id, user.id, targetMonth, amount, String(body.note || "").slice(0, 300), nowIso(), nowIso());
    audit(user.id, "set_captain_target", "user", captain.id, targetMonth + ": " + amount);
    return json(response, 200, { ok: true });
  }

  if (request.method === "POST" && url.pathname === "/api/super/captain-skill-reviews") {
    const body = await readJson(request);
    const captain = db.prepare("SELECT id FROM users WHERE id = ? AND role = 'captain' AND status = 'active'").get(body.captainId);
    if (!captain) throw new HttpError(404, "船长不存在");
    const skillName = text(body.skillName, "技能名称", 100);
    const grade = ["A", "B", "C"].includes(body.grade) ? body.grade : "B";
    db.prepare(`INSERT INTO skill_reviews (id, captain_id, employee_id, skill_name, grade, feedback, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(employee_id, skill_name) DO UPDATE SET captain_id = excluded.captain_id, grade = excluded.grade, feedback = excluded.feedback, updated_at = excluded.updated_at`)
      .run(randomUUID(), user.id, captain.id, skillName, grade, String(body.feedback || "").slice(0, 1000), nowIso(), nowIso());
    audit(user.id, "review_captain_skill", "user", captain.id, skillName + ": " + grade);
    return json(response, 200, { ok: true });
  }

  if (request.method === "GET" && url.pathname === "/api/super/users") {
    const users = db.prepare(`
      SELECT u.id, u.name, u.email, u.role, u.status, u.created_at AS createdAt,
             c.name AS captainName, j.title AS jobTitle
      FROM users u LEFT JOIN users c ON c.id = u.captain_id LEFT JOIN job_roles j ON j.id = u.job_role_id
      ORDER BY CASE u.role WHEN 'super_admin' THEN 0 WHEN 'captain' THEN 1 ELSE 2 END, u.created_at DESC
    `).all();
    return json(response, 200, { users });
  }

  if (request.method === "GET" && url.pathname === "/api/super/audit") {
    const logs = db.prepare(`SELECT a.id, a.action, a.target_type AS targetType, a.target_id AS targetId, a.detail, a.created_at AS createdAt, u.name AS actorName FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_id ORDER BY a.created_at DESC LIMIT 100`).all();
    return json(response, 200, { logs, viewer: user.name });
  }
  return false;
}

async function captainRoutes(request, response, url) {
  if (!url.pathname.startsWith("/api/captain/")) return false;
  const captain = requireRole(request, "captain");
  const month = currentMonth();

  if (request.method === "GET" && url.pathname === "/api/captain/overview") {
    const members = memberRows(captain.id, month);
    const pending = Number(db.prepare("SELECT COUNT(*) AS count FROM users WHERE captain_id = ? AND status = 'pending'").get(captain.id).count);
    const todayReported = Number(db.prepare("SELECT COUNT(DISTINCT employee_id) AS count FROM daily_reports WHERE captain_id = ? AND report_date = ?").get(captain.id, localDate()).count);
    const feedbackPending = Number(db.prepare("SELECT COUNT(*) AS count FROM feedback WHERE captain_id = ? AND status != 'done'").get(captain.id).count);
    return json(response, 200, { month, members, metrics: { active: members.length, pending, todayReported, feedbackPending } });
  }

  const memberPerformanceMatch = url.pathname.match(/^\/api\/captain\/members\/([^/]+)\/performance$/);
  if (request.method === "GET" && memberPerformanceMatch) {
    const employeeId = memberPerformanceMatch[1];
    const employee = db.prepare(`
      SELECT u.id, u.name, j.title AS jobTitle
      FROM users u LEFT JOIN job_roles j ON j.id = u.job_role_id
      WHERE u.id = ? AND u.captain_id = ? AND u.role = 'employee' AND u.status = 'active'
    `).get(employeeId, captain.id);
    if (!employee) throw new HttpError(404, "员工不存在或不属于当前团队");

    const calendarMonth = monthValue(url.searchParams.get("month"), month);
    const target = db.prepare("SELECT amount, note FROM monthly_targets WHERE employee_id = ? AND captain_id = ? AND month = ?").get(employeeId, captain.id, calendarMonth);
    const [calendarYear, calendarMonthNumber] = calendarMonth.split("-").map(Number);
    const calendarDays = new Date(Date.UTC(calendarYear, calendarMonthNumber, 0)).getUTCDate();
    const calendarStart = `${calendarMonth}-01`;
    const calendarEnd = `${calendarMonth}-${String(calendarDays).padStart(2, "0")}`;
    const reports = db.prepare(`
      SELECT id, report_date AS reportDate, total_amount AS totalAmount, note
      FROM daily_reports
      WHERE employee_id = ? AND captain_id = ? AND report_date BETWEEN ? AND ?
      ORDER BY report_date DESC
    `).all(employeeId, captain.id, calendarStart, calendarEnd);
    const channelStatement = db.prepare("SELECT id, channel_name AS channelName, amount FROM daily_channels WHERE report_id = ? ORDER BY amount DESC");
    const reportRows = reports.map((report) => ({
      ...report,
      totalAmount: Number(report.totalAmount),
      channels: channelStatement.all(report.id).map((channel) => ({ ...channel, amount: Number(channel.amount) })),
    }));
    const reportMap = new Map(reportRows.map((report) => [report.reportDate, report]));
    const dailySeries = Array.from({ length: calendarDays }, (_, index) => {
      const reportDate = `${calendarMonth}-${String(index + 1).padStart(2, "0")}`;
      return reportMap.get(reportDate) || { id: null, reportDate, totalAmount: 0, note: "", channels: [] };
    });
    const calendarTotal = dailySeries.reduce((sum, report) => sum + Number(report.totalAmount || 0), 0);
    const maxDaily = dailySeries.reduce((maximum, report) => Math.max(maximum, Number(report.totalAmount || 0)), 0);
    return json(response, 200, {
      employee,
      monthlyTarget: target ? { amount: Number(target.amount), note: target.note || "" } : null,
      dailySeries,
      calendarPeriod: { month: calendarMonth, start: calendarStart, end: calendarEnd, days: calendarDays, total: calendarTotal, maxDaily, reportedDays: reportRows.length },
      today: localDate(),
    });
  }

  if (request.method === "GET" && url.pathname === "/api/captain/members") {
    const targetMonth = monthValue(url.searchParams.get("month"), month);
    const members = db.prepare(`
      SELECT u.id, u.name, u.email, u.status, u.created_at AS createdAt, j.title AS jobTitle, j.id AS jobRoleId,
             t.month AS targetMonth, t.amount AS targetAmount, t.note AS targetNote
      FROM users u
      LEFT JOIN job_roles j ON j.id = u.job_role_id
      LEFT JOIN monthly_targets t ON t.employee_id = u.id AND t.captain_id = ? AND t.month = ?
      WHERE u.captain_id = ? AND u.role = 'employee'
      ORDER BY CASE u.status WHEN 'pending' THEN 0 WHEN 'active' THEN 1 ELSE 2 END, u.created_at DESC
    `).all(captain.id, targetMonth, captain.id).map((member) => ({
      ...member,
      targetAmount: member.targetAmount === null || member.targetAmount === undefined ? null : Number(member.targetAmount),
      hasTarget: member.targetAmount !== null && member.targetAmount !== undefined,
    }));
    return json(response, 200, { members, month: targetMonth, roles: roleRows(captain.id) });
  }

  if (request.method === "GET" && url.pathname === "/api/captain/roles") {
    const employees = db.prepare(`
      SELECT u.id, u.name, u.job_role_id AS jobRoleId, j.title AS jobTitle
      FROM users u LEFT JOIN job_roles j ON j.id = u.job_role_id
      WHERE u.captain_id = ? AND u.role = 'employee' AND u.status = 'active'
      ORDER BY u.name
    `).all(captain.id);
    return json(response, 200, { roles: roleRows(captain.id), employees });
  }

  if (request.method === "POST" && url.pathname === "/api/captain/capabilities") {
    const body = await readJson(request);
    const role = db.prepare("SELECT id FROM job_roles WHERE id = ? AND captain_id = ?").get(body.jobRoleId, captain.id);
    if (!role) throw new HttpError(404, "岗位不存在或不属于当前团队");
    const name = text(body.name, "大能力名称", 100);
    const duplicate = db.prepare("SELECT id FROM role_capabilities WHERE job_role_id = ? AND name = ? COLLATE NOCASE AND is_active = 1").get(role.id, name);
    if (duplicate) throw new HttpError(409, "该岗位已经存在同名大能力");
    const sortOrder = Number(db.prepare("SELECT COALESCE(MAX(sort_order), -1) + 1 AS value FROM role_capabilities WHERE job_role_id = ?").get(role.id).value);
    const id = randomUUID();
    db.prepare("INSERT INTO role_capabilities (id, job_role_id, name, description, evaluation_standard, sort_order, is_active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)")
      .run(id, role.id, name, String(body.description || "").slice(0, 800), String(body.evaluationStandard || "").slice(0, 800), sortOrder, nowIso(), nowIso());
    audit(captain.id, "create_capability", "role_capability", id, name);
    return json(response, 201, { id, ...db.prepare("SELECT id, job_role_id AS jobRoleId, name, description, evaluation_standard AS evaluationStandard, sort_order AS sortOrder, is_active AS isActive FROM role_capabilities WHERE id = ?").get(id) });
  }

  const capabilityMatch = url.pathname.match(/^\/api\/captain\/capabilities\/([^/]+)$/);
  if (capabilityMatch && (request.method === "PATCH" || request.method === "PUT")) {
    const body = await readJson(request);
    const capability = db.prepare(`SELECT c.id, c.job_role_id AS jobRoleId FROM role_capabilities c JOIN job_roles r ON r.id = c.job_role_id WHERE c.id = ? AND r.captain_id = ?`).get(capabilityMatch[1], captain.id);
    if (!capability) throw new HttpError(404, "岗位大能力不存在");
    const name = text(body.name, "大能力名称", 100);
    db.prepare("UPDATE role_capabilities SET name = ?, description = ?, evaluation_standard = ?, is_active = ?, updated_at = ? WHERE id = ?")
      .run(name, String(body.description || "").slice(0, 800), String(body.evaluationStandard || "").slice(0, 800), body.isActive === false ? 0 : 1, nowIso(), capability.id);
    audit(captain.id, "update_capability", "role_capability", capability.id, name);
    return json(response, 200, capabilityRowsForRole(capability.jobRoleId).find((item) => item.id === capability.id));
  }

  if (request.method === "POST" && url.pathname === "/api/captain/subskills") {
    const body = await readJson(request);
    const capability = db.prepare(`
      SELECT c.id, c.job_role_id AS jobRoleId
      FROM role_capabilities c JOIN job_roles r ON r.id = c.job_role_id
      WHERE c.id = ? AND c.is_active = 1 AND r.captain_id = ?
    `).get(body.capabilityId, captain.id);
    if (!capability) throw new HttpError(404, "岗位大能力不存在或不属于当前团队");
    const employee = db.prepare(`
      SELECT id, name FROM users
      WHERE id = ? AND captain_id = ? AND role = 'employee' AND status = 'active' AND job_role_id = ?
    `).get(body.employeeId, captain.id, capability.jobRoleId);
    if (!employee) throw new HttpError(400, "请选择该岗位下的有效团队成员");
    const name = text(body.name, "小能力名称", 100);
    const duplicate = db.prepare("SELECT id FROM employee_subskills WHERE employee_id = ? AND capability_id = ? AND name = ? COLLATE NOCASE AND is_active = 1").get(employee.id, capability.id, name);
    if (duplicate) throw new HttpError(409, "该成员在此大能力下已经存在同名小能力");
    const existing = db.prepare("SELECT id FROM employee_subskills WHERE employee_id = ? AND capability_id = ? AND name = ? COLLATE NOCASE").get(employee.id, capability.id, name);
    const id = existing?.id || randomUUID();
    const sortOrder = Number(db.prepare("SELECT COALESCE(MAX(sort_order), -1) + 1 AS value FROM employee_subskills WHERE employee_id = ? AND capability_id = ?").get(employee.id, capability.id).value);
    if (existing) {
      db.prepare("UPDATE employee_subskills SET created_by = ?, description = ?, sort_order = ?, is_active = 1, updated_at = ? WHERE id = ?").run(captain.id, String(body.description || "").slice(0, 500), sortOrder, nowIso(), id);
    } else {
      db.prepare("INSERT INTO employee_subskills (id, employee_id, capability_id, created_by, name, description, sort_order, is_active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)").run(id, employee.id, capability.id, captain.id, name, String(body.description || "").slice(0, 500), sortOrder, nowIso(), nowIso());
    }
    audit(captain.id, existing ? "restore_subskill" : "create_subskill", "employee_subskill", id, name);
    return json(response, existing ? 200 : 201, subskillRow(id));
  }

  const captainSubskillMatch = url.pathname.match(/^\/api\/captain\/subskills\/([^/]+)$/);
  if (captainSubskillMatch && (request.method === "PATCH" || request.method === "PUT" || request.method === "DELETE")) {
    const subskill = db.prepare(`
      SELECT s.id, s.name, s.description, s.is_active AS isActive, s.employee_id AS employeeId,
             s.capability_id AS capabilityId, c.job_role_id AS jobRoleId
      FROM employee_subskills s JOIN role_capabilities c ON c.id = s.capability_id
      JOIN job_roles r ON r.id = c.job_role_id JOIN users u ON u.id = s.employee_id
      WHERE s.id = ? AND r.captain_id = ? AND u.captain_id = ? AND u.role = 'employee'
        AND u.status = 'active' AND u.job_role_id = c.job_role_id
    `).get(captainSubskillMatch[1], captain.id, captain.id);
    if (!subskill) throw new HttpError(404, "小能力不存在或不属于当前团队");
    const body = request.method === "DELETE" ? {} : await readJson(request);
    const name = request.method === "DELETE" ? subskill.name : text(body.name ?? subskill.name, "小能力名称", 100);
    const duplicate = db.prepare("SELECT id FROM employee_subskills WHERE employee_id = ? AND capability_id = ? AND name = ? COLLATE NOCASE AND id != ? AND is_active = 1").get(subskill.employeeId, subskill.capabilityId, name, subskill.id);
    if (duplicate) throw new HttpError(409, "该成员在此大能力下已经存在同名小能力");
    const isActive = request.method === "DELETE" || body.isActive === false ? 0 : 1;
    db.prepare("UPDATE employee_subskills SET name = ?, description = ?, is_active = ?, updated_at = ? WHERE id = ?").run(name, request.method === "DELETE" ? subskill.description : String(body.description ?? subskill.description).slice(0, 500), isActive, nowIso(), subskill.id);
    audit(captain.id, isActive ? "update_subskill" : "deactivate_subskill", "employee_subskill", subskill.id, name);
    return json(response, 200, subskillRow(subskill.id));
  }

  if (request.method === "GET" && url.pathname === "/api/captain/feedback") {
    const feedback = db.prepare(`
      SELECT f.id, f.title, f.content, f.priority, f.status, f.employee_response AS employeeResponse,
             f.created_at AS createdAt, f.updated_at AS updatedAt, u.name AS employeeName
      FROM feedback f JOIN users u ON u.id = f.employee_id WHERE f.captain_id = ? ORDER BY f.created_at DESC
    `).all(captain.id);
    return json(response, 200, { feedback, employees: memberRows(captain.id, month) });
  }

  if (request.method === "GET" && url.pathname === "/api/captain/development") {
    const employees = db.prepare(`
      SELECT u.id, u.name, j.title AS jobTitle, j.skill_requirements AS skillRequirements
      FROM users u JOIN job_roles j ON j.id = u.job_role_id
      WHERE u.captain_id = ? AND u.role = 'employee' AND u.status = 'active' ORDER BY u.name
    `).all(captain.id).map((item) => ({ ...item, skillRequirements: JSON.parse(item.skillRequirements || "[]"), skillTree: employeeSkillTree({ id: item.id, jobRoleId: db.prepare("SELECT job_role_id AS jobRoleId FROM users WHERE id = ?").get(item.id).jobRoleId }) }));
    const skillReviews = db.prepare(`
      SELECT s.id, s.employee_id AS employeeId, s.skill_name AS skillName, s.grade, s.feedback,
             s.updated_at AS updatedAt, u.name AS employeeName
      FROM skill_reviews s JOIN users u ON u.id = s.employee_id
      WHERE s.captain_id = ? ORDER BY s.updated_at DESC
    `).all(captain.id);
    const weeklyReviews = db.prepare(`
      SELECT w.id, w.employee_id AS employeeId, w.week_start AS weekStart, w.focus, w.result,
             w.next_action AS nextAction, w.captain_comment AS captainComment,
             w.created_at AS createdAt, u.name AS employeeName
      FROM weekly_reviews w JOIN users u ON u.id = w.employee_id
      WHERE w.captain_id = ? ORDER BY w.week_start DESC
    `).all(captain.id);
    const dailyReviews = db.prepare(`
      SELECT d.id, d.employee_id AS employeeId, d.review_date AS reviewDate, d.focus, d.result,
             d.blocker, d.next_action AS nextAction, d.updated_at AS updatedAt, u.name AS employeeName
      FROM daily_reviews d JOIN users u ON u.id = d.employee_id
      WHERE d.captain_id = ? AND d.review_date = ? ORDER BY d.updated_at DESC
    `).all(captain.id, localDate()).map((review) => ({
      ...review,
      capabilities: db.prepare(`SELECT c.id, c.capability_id AS capabilityId, c.capability_name_snapshot AS capabilityName, c.progress_note AS progressNote, c.self_grade AS selfGrade FROM daily_review_capabilities c WHERE c.daily_review_id = ? ORDER BY c.created_at`).all(review.id).map((capability) => ({
        ...capability,
        subskills: db.prepare(`SELECT subskill_id AS subskillId, subskill_name_snapshot AS subskillName FROM daily_review_subskills WHERE daily_review_capability_id = ? ORDER BY created_at`).all(capability.id),
      })),
    }));
    const capabilityReviews = db.prepare(`SELECT r.id, r.employee_id AS employeeId, r.capability_id AS capabilityId, r.grade, r.feedback, r.next_action AS nextAction, r.updated_at AS updatedAt, u.name AS employeeName, c.name AS capabilityName FROM capability_reviews r JOIN users u ON u.id = r.employee_id JOIN role_capabilities c ON c.id = r.capability_id WHERE r.captain_id = ? ORDER BY r.updated_at DESC`).all(captain.id);
    return json(response, 200, { employees, skillReviews, capabilityReviews, dailyReviews, weeklyReviews });
  }

  const approvalMatch = url.pathname.match(/^\/api\/captain\/members\/([^/]+)\/(approve|reject)$/);
  if (request.method === "POST" && approvalMatch) {
    const employee = db.prepare("SELECT id, status FROM users WHERE id = ? AND captain_id = ? AND role = 'employee'").get(approvalMatch[1], captain.id);
    if (!employee) throw new HttpError(404, "没有找到该员工");
    const nextStatus = approvalMatch[2] === "approve" ? "active" : "rejected";
    let jobRoleId = null;
    if (approvalMatch[2] === "approve") {
      const body = await readJson(request);
      const role = db.prepare("SELECT id FROM job_roles WHERE id = ? AND captain_id = ?").get(body.jobRoleId, captain.id);
      if (!role) throw new HttpError(400, "通过员工前需要分配有效岗位");
      jobRoleId = role.id;
    }
    db.prepare("UPDATE users SET status = ?, job_role_id = COALESCE(?, job_role_id), approved_at = ?, approved_by = ? WHERE id = ?").run(nextStatus, jobRoleId, nowIso(), captain.id, employee.id);
    audit(captain.id, approvalMatch[2], "user", employee.id);
    return json(response, 200, { ok: true });
  }

  const memberRoleMatch = url.pathname.match(/^\/api\/captain\/members\/([^/]+)\/role$/);
  if (request.method === "PATCH" && memberRoleMatch) {
    const body = await readJson(request);
    const employee = db.prepare("SELECT id FROM users WHERE id = ? AND captain_id = ? AND role = 'employee' AND status = 'active'").get(memberRoleMatch[1], captain.id);
    if (!employee) throw new HttpError(404, "员工不存在或尚未通过审核");
    const role = db.prepare("SELECT id, title FROM job_roles WHERE id = ? AND captain_id = ?").get(body.jobRoleId, captain.id);
    if (!role) throw new HttpError(400, "请选择当前团队的有效岗位");
    db.prepare("UPDATE users SET job_role_id = ? WHERE id = ?").run(role.id, employee.id);
    audit(captain.id, "update_member_role", "user", employee.id, role.title);
    return json(response, 200, { ok: true, jobRoleId: role.id, jobTitle: role.title });
  }

  if (request.method === "POST" && url.pathname === "/api/captain/targets") {
    const body = await readJson(request);
    const employee = db.prepare("SELECT id FROM users WHERE id = ? AND captain_id = ? AND status = 'active'").get(body.employeeId, captain.id);
    if (!employee) throw new HttpError(404, "员工不存在或尚未通过审核");
    const amount = number(body.amount, "目标金额");
    const targetMonth = monthValue(body.month, month);
    db.prepare(`
      INSERT INTO monthly_targets (id, employee_id, captain_id, month, amount, note, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(employee_id, month) DO UPDATE SET amount = excluded.amount, note = excluded.note, updated_at = excluded.updated_at
    `).run(randomUUID(), employee.id, captain.id, targetMonth, amount, String(body.note || "").slice(0, 300), nowIso(), nowIso());
    audit(captain.id, "set_target", "user", employee.id, `${targetMonth}: ${amount}`);
    return json(response, 200, { ok: true, employeeId: employee.id, month: targetMonth, amount });
  }

  if (request.method === "POST" && url.pathname === "/api/captain/feedback") {
    const body = await readJson(request);
    const employee = db.prepare("SELECT id FROM users WHERE id = ? AND captain_id = ? AND status = 'active'").get(body.employeeId, captain.id);
    if (!employee) throw new HttpError(404, "员工不存在或尚未通过审核");
    const id = randomUUID();
    db.prepare(`INSERT INTO feedback (id, captain_id, employee_id, title, content, priority, status, employee_response, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 'pending', '', ?, ?)`)
      .run(id, captain.id, employee.id, text(body.title, "反馈标题", 80), text(body.content, "反馈内容", 1000), body.priority === "high" ? "high" : "normal", nowIso(), nowIso());
    audit(captain.id, "create_feedback", "feedback", id, employee.id);
    return json(response, 201, { id });
  }

  if (request.method === "POST" && url.pathname === "/api/captain/skill-reviews") {
    const body = await readJson(request);
    const employee = db.prepare("SELECT id FROM users WHERE id = ? AND captain_id = ? AND status = 'active'").get(body.employeeId, captain.id);
    if (!employee) throw new HttpError(404, "员工不存在或尚未通过审核");
    const skillName = text(body.skillName, "技能名称", 100);
    const grade = ["A", "B", "C"].includes(body.grade) ? body.grade : "B";
    const id = randomUUID();
    db.prepare(`
      INSERT INTO skill_reviews (id, captain_id, employee_id, skill_name, grade, feedback, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(employee_id, skill_name) DO UPDATE SET grade = excluded.grade, feedback = excluded.feedback, updated_at = excluded.updated_at
    `).run(id, captain.id, employee.id, skillName, grade, String(body.feedback || "").slice(0, 1000), nowIso(), nowIso());
    audit(captain.id, "review_skill", "user", employee.id, `${skillName}: ${grade}`);
    return json(response, 200, { ok: true });
  }

  if (request.method === "POST" && url.pathname === "/api/captain/capability-reviews") {
    const body = await readJson(request);
    const employee = db.prepare("SELECT id, job_role_id AS jobRoleId FROM users WHERE id = ? AND captain_id = ? AND status = 'active'").get(body.employeeId, captain.id);
    if (!employee) throw new HttpError(404, "员工不存在或尚未通过审核");
    const capability = db.prepare("SELECT c.id, c.name FROM role_capabilities c WHERE c.id = ? AND c.job_role_id = ? AND c.is_active = 1").get(body.capabilityId, employee.jobRoleId);
    if (!capability) throw new HttpError(400, "请选择该员工岗位下有效的大能力");
    const grade = ["A", "B", "C"].includes(body.grade) ? body.grade : "B";
    const id = randomUUID();
    db.prepare(`INSERT INTO capability_reviews (id, captain_id, employee_id, capability_id, grade, feedback, next_action, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(employee_id, capability_id) DO UPDATE SET captain_id = excluded.captain_id, grade = excluded.grade, feedback = excluded.feedback, next_action = excluded.next_action, updated_at = excluded.updated_at`)
      .run(id, captain.id, employee.id, capability.id, grade, String(body.feedback || "").slice(0, 1000), String(body.nextAction || "").slice(0, 500), nowIso(), nowIso());
    audit(captain.id, "review_capability", "user", employee.id, `${capability.name}: ${grade}`);
    return json(response, 200, { ok: true, capabilityId: capability.id, grade });
  }

  const reviewCommentMatch = url.pathname.match(/^\/api\/captain\/weekly-reviews\/([^/]+)\/comment$/);
  if (request.method === "POST" && reviewCommentMatch) {
    const body = await readJson(request);
    const review = db.prepare("SELECT id FROM weekly_reviews WHERE id = ? AND captain_id = ?").get(reviewCommentMatch[1], captain.id);
    if (!review) throw new HttpError(404, "复盘记录不存在");
    db.prepare("UPDATE weekly_reviews SET captain_comment = ? WHERE id = ?").run(text(body.comment, "船长评论", 1000), review.id);
    audit(captain.id, "comment_weekly_review", "weekly_review", review.id);
    return json(response, 200, { ok: true });
  }

  if (request.method === "POST" && url.pathname === "/api/captain/roles") {
    const body = await readJson(request);
    const id = randomUUID();
    const skills = normalizeSkills(body.capabilities || body.skills);
    db.prepare(`INSERT INTO job_roles (id, captain_id, title, layer, description, goals, skill_requirements, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(id, captain.id, text(body.title, "岗位名称", 60), text(body.layer, "岗位层级", 40), text(body.description, "岗位说明", 800), text(body.goals, "岗位目标", 800), JSON.stringify(skills), nowIso());
    ensureRoleCapabilities(id, skills);
    audit(captain.id, "create_role", "job_role", id);
    return json(response, 201, { id });
  }
  const roleMatch = url.pathname.match(/^\/api\/captain\/roles\/([^/]+)$/);
  if ((request.method === "PATCH" || request.method === "PUT") && roleMatch) {
    const body = await readJson(request);
    const role = db.prepare("SELECT id FROM job_roles WHERE id = ? AND captain_id = ?").get(roleMatch[1], captain.id);
    if (!role) throw new HttpError(404, "岗位不存在或不属于当前团队");
    const skills = normalizeSkills(body.capabilities || body.skills);
    db.prepare(`UPDATE job_roles SET title = ?, layer = ?, description = ?, goals = ?, skill_requirements = ? WHERE id = ?`)
      .run(text(body.title, "岗位名称", 60), text(body.layer, "岗位层级", 40), text(body.description, "岗位说明", 800), text(body.goals, "岗位目标", 800), JSON.stringify(skills), role.id);
    ensureRoleCapabilities(role.id, skills);
    audit(captain.id, "update_role", "job_role", role.id);
    return json(response, 200, roleRows(captain.id).find((item) => item.id === role.id));
  }
  return false;
}

function normalizeSkills(value) {
  if (!Array.isArray(value)) return [];
  return value.map((item) => String(item || "").trim()).filter(Boolean).slice(0, 30).map((item) => item.slice(0, 100));
}

function ensureRoleCapabilities(roleId, names) {
  const items = normalizeSkills(names);
  const insert = db.prepare("INSERT OR IGNORE INTO role_capabilities (id, job_role_id, name, description, evaluation_standard, sort_order, is_active, created_at, updated_at) VALUES (?, ?, ?, '', '', ?, 1, ?, ?)");
  const update = db.prepare("UPDATE role_capabilities SET name = ?, sort_order = ?, is_active = 1, updated_at = ? WHERE id = ? AND job_role_id = ?");
  items.forEach((name, index) => {
    const id = `cap-${roleId}-${index + 1}`;
    insert.run(id, roleId, name, index, nowIso(), nowIso());
    update.run(name, index, nowIso(), id, roleId);
  });
}

function subskillRow(id) {
  const item = db.prepare(`
    SELECT s.id, s.capability_id AS capabilityId, s.employee_id AS employeeId, s.name, s.description,
           s.sort_order AS sortOrder, s.is_active AS isActive, u.name AS employeeName,
           COALESCE(creator.name, u.name) AS creatorName, COALESCE(creator.role, 'employee') AS creatorRole
    FROM employee_subskills s JOIN users u ON u.id = s.employee_id
    LEFT JOIN users creator ON creator.id = s.created_by
    WHERE s.id = ?
  `).get(id);
  return item ? { ...item, isActive: Boolean(item.isActive) } : null;
}

function capabilityRowsForRole(roleId, employeeId = null, includeTeamSubskills = false) {
  const teamSubskills = includeTeamSubskills ? db.prepare(`
    SELECT s.id, s.capability_id AS capabilityId, s.employee_id AS employeeId, s.name, s.description,
           s.sort_order AS sortOrder, s.is_active AS isActive, u.name AS employeeName,
           COALESCE(creator.name, u.name) AS creatorName, COALESCE(creator.role, 'employee') AS creatorRole
    FROM employee_subskills s JOIN users u ON u.id = s.employee_id
    LEFT JOIN users creator ON creator.id = s.created_by
    WHERE u.job_role_id = ? AND u.role = 'employee' AND u.status = 'active' AND s.is_active = 1
    ORDER BY s.capability_id, s.sort_order, s.created_at, u.name, s.name
  `).all(roleId).map((item) => ({ ...item, isActive: Boolean(item.isActive) })) : [];
  const capabilities = db.prepare(`SELECT id, job_role_id AS jobRoleId, name, description, evaluation_standard AS evaluationStandard, sort_order AS sortOrder, is_active AS isActive FROM role_capabilities WHERE job_role_id = ? AND is_active = 1 ORDER BY sort_order, created_at, name`).all(roleId).map((capability) => ({
    ...capability,
    isActive: Boolean(capability.isActive),
    subskills: includeTeamSubskills
      ? teamSubskills.filter((item) => item.capabilityId === capability.id)
      : employeeId
        ? db.prepare(`SELECT id, capability_id AS capabilityId, employee_id AS employeeId, name, description, sort_order AS sortOrder, is_active AS isActive FROM employee_subskills WHERE employee_id = ? AND capability_id = ? AND is_active = 1 ORDER BY sort_order, created_at, name`).all(employeeId, capability.id).map((item) => ({ ...item, isActive: Boolean(item.isActive) }))
        : [],
  }));
  return capabilities;
}

function roleRows(captainId) {
  return db.prepare(`SELECT id, title, layer, description, goals, skill_requirements AS skillRequirements FROM job_roles WHERE captain_id = ? ORDER BY title`).all(captainId).map((role) => ({
    ...role,
    skillRequirements: JSON.parse(role.skillRequirements || "[]"),
    capabilities: capabilityRowsForRole(role.id, null, true),
  }));
}

function employeeSkillTree(employee) {
  const role = db.prepare("SELECT id, title, layer, description, goals FROM job_roles WHERE id = ?").get(employee.jobRoleId);
  if (!role) return null;
  return { ...role, capabilities: capabilityRowsForRole(role.id, employee.id) };
}

function memberRows(captainId, month) {
  return db.prepare(`
    SELECT u.id, u.name, u.email, j.title AS jobTitle,
      COALESCE((SELECT amount FROM monthly_targets t WHERE t.employee_id = u.id AND t.month = ?), 0) AS target,
      COALESCE((SELECT SUM(total_amount) FROM daily_reports r WHERE r.employee_id = u.id AND r.report_date LIKE ?), 0) AS actual,
      EXISTS(SELECT 1 FROM daily_reports d WHERE d.employee_id = u.id AND d.report_date = ?) AS reportedToday,
      (SELECT COUNT(*) FROM feedback f WHERE f.employee_id = u.id AND f.status != 'done') AS openFeedback
    FROM users u LEFT JOIN job_roles j ON j.id = u.job_role_id
    WHERE u.captain_id = ? AND u.role = 'employee' AND u.status = 'active' ORDER BY u.name
  `).all(month, `${month}%`, localDate(), captainId);
}

function salesChannelRows(employeeId) {
  return db.prepare(`
    SELECT id, channel_name AS channelName, sort_order AS sortOrder, created_at AS createdAt, updated_at AS updatedAt
    FROM sales_channels
    WHERE employee_id = ? AND is_active = 1
    ORDER BY sort_order, created_at, channel_name
  `).all(employeeId);
}

async function employeeRoutes(request, response, url) {
  if (!url.pathname.startsWith("/api/employee/")) return false;
  const employee = requireRole(request, "employee", "captain");
  const reviewerId = employee.captainId || db.prepare("SELECT id FROM users WHERE role = 'super_admin' AND status = 'active' ORDER BY created_at LIMIT 1").get()?.id;

  if (request.method === "GET" && url.pathname === "/api/employee/skills") {
    return json(response, 200, { skillTree: employeeSkillTree(employee) });
  }

  if (request.method === "POST" && url.pathname === "/api/employee/subskills") {
    const body = await readJson(request);
    const capability = db.prepare(`SELECT c.id FROM role_capabilities c JOIN users u ON u.job_role_id = c.job_role_id WHERE c.id = ? AND u.id = ? AND c.is_active = 1`).get(body.capabilityId, employee.id);
    if (!capability) throw new HttpError(400, "请选择自己岗位下有效的大能力");
    const name = text(body.name, "小能力名称", 100);
    const duplicate = db.prepare("SELECT id FROM employee_subskills WHERE employee_id = ? AND capability_id = ? AND name = ? COLLATE NOCASE AND is_active = 1").get(employee.id, capability.id, name);
    if (duplicate) throw new HttpError(409, "该大能力下已经存在同名小能力");
    const sortOrder = Number(db.prepare("SELECT COALESCE(MAX(sort_order), -1) + 1 AS value FROM employee_subskills WHERE employee_id = ? AND capability_id = ?").get(employee.id, capability.id).value);
    const id = randomUUID();
    db.prepare("INSERT INTO employee_subskills (id, employee_id, capability_id, created_by, name, description, sort_order, is_active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)")
      .run(id, employee.id, capability.id, employee.id, name, String(body.description || "").slice(0, 500), sortOrder, nowIso(), nowIso());
    audit(employee.id, "create_subskill", "employee_subskill", id, name);
    return json(response, 201, { id, skillTree: employeeSkillTree(employee) });
  }

  const employeeSubskillMatch = url.pathname.match(/^\/api\/employee\/subskills\/([^/]+)$/);
  if (employeeSubskillMatch && (request.method === "PATCH" || request.method === "PUT")) {
    const body = await readJson(request);
    const subskill = db.prepare("SELECT id FROM employee_subskills WHERE id = ? AND employee_id = ?").get(employeeSubskillMatch[1], employee.id);
    if (!subskill) throw new HttpError(404, "小能力不存在");
    db.prepare("UPDATE employee_subskills SET name = ?, description = ?, is_active = ?, updated_at = ? WHERE id = ?")
      .run(text(body.name, "小能力名称", 100), String(body.description || "").slice(0, 500), body.isActive === false ? 0 : 1, nowIso(), subskill.id);
    audit(employee.id, "update_subskill", "employee_subskill", subskill.id);
    return json(response, 200, { ok: true, skillTree: employeeSkillTree(employee) });
  }

  if (request.method === "GET" && url.pathname === "/api/employee/sales-channels") {
    return json(response, 200, { channels: salesChannelRows(employee.id) });
  }

  if (request.method === "POST" && url.pathname === "/api/employee/sales-channels") {
    const body = await readJson(request);
    const channelName = text(body.channelName, "渠道名称", 60);
    const existing = db.prepare("SELECT id, is_active AS isActive FROM sales_channels WHERE employee_id = ? AND channel_name = ? COLLATE NOCASE").get(employee.id, channelName);
    if (existing?.isActive) throw new HttpError(409, "该销售渠道已经存在");
    const id = existing?.id || randomUUID();
    const nextOrder = Number(db.prepare("SELECT COALESCE(MAX(sort_order), -1) + 1 AS value FROM sales_channels WHERE employee_id = ?").get(employee.id).value);
    if (existing) {
      db.prepare("UPDATE sales_channels SET channel_name = ?, is_active = 1, sort_order = ?, updated_at = ? WHERE id = ?")
        .run(channelName, nextOrder, nowIso(), id);
    } else {
      db.prepare("INSERT INTO sales_channels (id, employee_id, channel_name, is_active, sort_order, created_at, updated_at) VALUES (?, ?, ?, 1, ?, ?, ?)")
        .run(id, employee.id, channelName, nextOrder, nowIso(), nowIso());
    }
    audit(employee.id, existing ? "restore_sales_channel" : "create_sales_channel", "sales_channel", id, channelName);
    return json(response, existing ? 200 : 201, salesChannelRows(employee.id).find((item) => item.id === id));
  }

  const salesChannelMatch = url.pathname.match(/^\/api\/employee\/sales-channels\/([^/]+)$/);
  if ((request.method === "PATCH" || request.method === "PUT") && salesChannelMatch) {
    const body = await readJson(request);
    const channel = db.prepare("SELECT id, channel_name AS channelName FROM sales_channels WHERE id = ? AND employee_id = ? AND is_active = 1").get(salesChannelMatch[1], employee.id);
    if (!channel) throw new HttpError(404, "销售渠道不存在");
    const channelName = text(body.channelName, "渠道名称", 60);
    const duplicate = db.prepare("SELECT id FROM sales_channels WHERE employee_id = ? AND channel_name = ? COLLATE NOCASE AND id != ?").get(employee.id, channelName, channel.id);
    if (duplicate) throw new HttpError(409, "该销售渠道已经存在");
    db.prepare("UPDATE sales_channels SET channel_name = ?, updated_at = ? WHERE id = ?").run(channelName, nowIso(), channel.id);
    audit(employee.id, "update_sales_channel", "sales_channel", channel.id, `${channel.channelName} -> ${channelName}`);
    return json(response, 200, salesChannelRows(employee.id).find((item) => item.id === channel.id));
  }

  if (request.method === "DELETE" && salesChannelMatch) {
    const channel = db.prepare("SELECT id, channel_name AS channelName FROM sales_channels WHERE id = ? AND employee_id = ? AND is_active = 1").get(salesChannelMatch[1], employee.id);
    if (!channel) throw new HttpError(404, "销售渠道不存在");
    db.prepare("UPDATE sales_channels SET is_active = 0, updated_at = ? WHERE id = ?").run(nowIso(), channel.id);
    audit(employee.id, "archive_sales_channel", "sales_channel", channel.id, channel.channelName);
    return json(response, 200, { ok: true });
  }

  if (request.method === "GET" && url.pathname === "/api/employee/overview") {
    const overview = overviewForEmployee(employee.id);
    const recentFeedback = db.prepare(`SELECT id, title, priority, status, created_at AS createdAt FROM feedback WHERE employee_id = ? ORDER BY created_at DESC LIMIT 3`).all(employee.id);
    return json(response, 200, { ...overview, recentFeedback });
  }

  if (request.method === "GET" && url.pathname === "/api/employee/performance") {
    const overview = overviewForEmployee(employee.id);
    const calendarMonth = monthValue(url.searchParams.get("month"), currentMonth());
    const [calendarYear, calendarMonthNumber] = calendarMonth.split("-").map(Number);
    const calendarDays = new Date(Date.UTC(calendarYear, calendarMonthNumber, 0)).getUTCDate();
    const calendarStart = `${calendarMonth}-01`;
    const calendarEnd = `${calendarMonth}-${String(calendarDays).padStart(2, "0")}`;
    const reports = db.prepare(`SELECT id, report_date AS reportDate, total_amount AS totalAmount, note FROM daily_reports WHERE employee_id = ? AND report_date BETWEEN ? AND ? ORDER BY report_date DESC`).all(employee.id, calendarStart, calendarEnd);
    const channelStatement = db.prepare("SELECT id, channel_name AS channelName, amount FROM daily_channels WHERE report_id = ? ORDER BY amount DESC");
    const comparison = comparisonForEmployee(employee, overview.month);
    const reportRows = reports.map((report) => ({ ...report, totalAmount: Number(report.totalAmount), channels: channelStatement.all(report.id).map((channel) => ({ ...channel, amount: Number(channel.amount) })) }));
    const reportMap = new Map(reportRows.map((report) => [report.reportDate, report]));
    const dailySeries = Array.from({ length: calendarDays }, (_, index) => {
      const reportDate = `${calendarMonth}-${String(index + 1).padStart(2, "0")}`;
      return reportMap.get(reportDate) || { id: null, reportDate, totalAmount: 0, note: "", channels: [] };
    });
    const calendarTotal = dailySeries.reduce((sum, report) => sum + Number(report.totalAmount || 0), 0);
    const maxDaily = dailySeries.reduce((maximum, report) => Math.max(maximum, Number(report.totalAmount || 0)), 0);
    return json(response, 200, {
      ...overview,
      comparison,
      reports: reportRows,
      dailySeries,
      calendarPeriod: { month: calendarMonth, start: calendarStart, end: calendarEnd, days: calendarDays, total: calendarTotal, maxDaily, reportedDays: reportRows.length },
    });
  }

  if (request.method === "POST" && url.pathname === "/api/employee/reports") {
    const body = await readJson(request);
    const reportDate = /^\d{4}-\d{2}-\d{2}$/.test(body.reportDate) ? body.reportDate : localDate();
    const channels = Array.isArray(body.channels) ? body.channels.slice(0, 20).filter((item) => String(item?.channelName || "").trim() || String(item?.amount ?? "").trim()).map((item) => ({
      channelName: text(item.channelName, "渠道名称", 60),
      amount: number(item.amount, "渠道金额"),
    })).filter((item) => item.amount > 0) : [];
    if (!channels.length) throw new HttpError(400, "至少填写一个有效渠道明细");
    const total = channels.reduce((sum, item) => sum + item.amount, 0);
    const existing = db.prepare("SELECT id FROM daily_reports WHERE employee_id = ? AND report_date = ?").get(employee.id, reportDate);
    const reportId = existing?.id || randomUUID();
    db.exec("BEGIN IMMEDIATE");
    try {
      db.prepare(`
        INSERT INTO daily_reports (id, employee_id, captain_id, report_date, total_amount, note, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(employee_id, report_date) DO UPDATE SET total_amount = excluded.total_amount, note = excluded.note, updated_at = excluded.updated_at
      `).run(reportId, employee.id, reviewerId, reportDate, total, String(body.note || "").slice(0, 500), nowIso(), nowIso());
      db.prepare("DELETE FROM daily_channels WHERE report_id = ?").run(reportId);
      const insertChannel = db.prepare("INSERT INTO daily_channels (id, report_id, channel_name, amount) VALUES (?, ?, ?, ?)");
      channels.forEach((item) => insertChannel.run(randomUUID(), reportId, item.channelName, item.amount));
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
    audit(employee.id, existing ? "update_report" : "create_report", "daily_report", reportId, `${reportDate}: ${total}`);
    return json(response, 200, { id: reportId, total });
  }

  if (request.method === "GET" && url.pathname === "/api/employee/feedback") {
    const feedback = db.prepare(`SELECT id, title, content, priority, status, employee_response AS employeeResponse, created_at AS createdAt, updated_at AS updatedAt FROM feedback WHERE employee_id = ? ORDER BY created_at DESC`).all(employee.id);
    const skillReviews = db.prepare(`SELECT id, skill_name AS skillName, grade, feedback, updated_at AS updatedAt FROM skill_reviews WHERE employee_id = ? ORDER BY updated_at DESC`).all(employee.id);
    return json(response, 200, { feedback, skillReviews, role: roleProfileForEmployee(employee) });
  }

  const feedbackMatch = url.pathname.match(/^\/api\/employee\/feedback\/([^/]+)$/);
  if (request.method === "POST" && feedbackMatch) {
    const body = await readJson(request);
    const item = db.prepare("SELECT id FROM feedback WHERE id = ? AND employee_id = ?").get(feedbackMatch[1], employee.id);
    if (!item) throw new HttpError(404, "反馈不存在");
    const status = body.status === "done" ? "done" : "acknowledged";
    db.prepare("UPDATE feedback SET status = ?, employee_response = ?, updated_at = ? WHERE id = ?")
      .run(status, String(body.response || "").slice(0, 1000), nowIso(), item.id);
    audit(employee.id, "respond_feedback", "feedback", item.id, status);
    return json(response, 200, { ok: true });
  }

  if (request.method === "GET" && url.pathname === "/api/employee/compass") {
    const entries = db.prepare(`SELECT id, relation_key AS relationKey, relation_name AS relationName, status, objective, next_action AS nextAction, due_date AS dueDate, evidence, updated_at AS updatedAt FROM compass_entries WHERE employee_id = ? ORDER BY rowid`).all(employee.id);
    const savedCells = new Map(db.prepare(`SELECT cell_index AS cellIndex, checked FROM growth_cells WHERE employee_id = ?`).all(employee.id).map((cell) => [Number(cell.cellIndex), Boolean(cell.checked)]));
    const growthCells = Array.from({ length: 100 }, (_, cellIndex) => ({ cellIndex, checked: savedCells.get(cellIndex) || false }));
    return json(response, 200, { entries, growthCells });
  }

  if (request.method === "POST" && url.pathname === "/api/employee/growth-cells") {
    const body = await readJson(request);
    const cellIndex = Number(body.cellIndex);
    if (!Number.isInteger(cellIndex) || cellIndex < 0 || cellIndex >= 100) throw new HttpError(400, "成长格编号无效");
    const checked = body.checked ? 1 : 0;
    db.prepare(`
      INSERT INTO growth_cells (id, employee_id, cell_index, checked, updated_at)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(employee_id, cell_index) DO UPDATE SET checked = excluded.checked, updated_at = excluded.updated_at
    `).run(randomUUID(), employee.id, cellIndex, checked, nowIso());
    audit(employee.id, "update_growth_cell", "growth_cell", `${employee.id}:${cellIndex}`, checked ? "点亮" : "取消");
    return json(response, 200, { cellIndex, checked: Boolean(checked) });
  }

  if (request.method === "GET" && url.pathname === "/api/employee/ai") {
    const overview = overviewForEmployee(employee.id);
    const comparison = comparisonForEmployee(employee, overview.month);
    const skillReviews = db.prepare(`SELECT skill_name AS skillName, grade, feedback FROM skill_reviews WHERE employee_id = ? ORDER BY updated_at DESC`).all(employee.id);
    const pendingFeedback = db.prepare(`SELECT title, content, priority FROM feedback WHERE employee_id = ? AND status != 'done' ORDER BY priority DESC, created_at DESC LIMIT 5`).all(employee.id);
    return json(response, 200, { overview, comparison, skillReviews, pendingFeedback, role: roleProfileForEmployee(employee) });
  }

  const compassMatch = url.pathname.match(/^\/api\/employee\/compass\/([^/]+)$/);
  if (request.method === "POST" && compassMatch) {
    const body = await readJson(request);
    const entry = db.prepare("SELECT id FROM compass_entries WHERE id = ? AND employee_id = ?").get(compassMatch[1], employee.id);
    if (!entry) throw new HttpError(404, "罗盘关系不存在");
    const allowedStatuses = ["未开始", "对齐中", "运行中", "需校准", "已沉淀"];
    const status = allowedStatuses.includes(body.status) ? body.status : "未开始";
    db.prepare("UPDATE compass_entries SET status = ?, objective = ?, next_action = ?, due_date = ?, evidence = ?, updated_at = ? WHERE id = ?")
      .run(status, String(body.objective || "").slice(0, 500), String(body.nextAction || "").slice(0, 500), String(body.dueDate || "").slice(0, 10), String(body.evidence || "").slice(0, 500), nowIso(), entry.id);
    audit(employee.id, "update_compass", "compass_entry", entry.id, status);
    return json(response, 200, { ok: true });
  }

  if (request.method === "GET" && url.pathname === "/api/employee/reviews") {
    const reviews = db.prepare(`SELECT id, week_start AS weekStart, focus, result, next_action AS nextAction, captain_comment AS captainComment, created_at AS createdAt FROM weekly_reviews WHERE employee_id = ? ORDER BY week_start DESC`).all(employee.id);
    const { weekStart, weekEnd } = weekRange();
    const dailyReviews = db.prepare(`
      SELECT id, review_date AS reviewDate, focus, result, blocker, next_action AS nextAction,
             created_at AS createdAt, updated_at AS updatedAt
      FROM daily_reviews
      WHERE employee_id = ? AND review_date BETWEEN ? AND ?
      ORDER BY review_date DESC
    `).all(employee.id, weekStart, weekEnd).map((review) => ({
      ...review,
      capabilities: db.prepare(`SELECT d.id, d.capability_id AS capabilityId, d.capability_name_snapshot AS capabilityName, d.progress_note AS progressNote, d.self_grade AS selfGrade FROM daily_review_capabilities d WHERE d.daily_review_id = ? ORDER BY d.created_at`).all(review.id).map((capability) => ({
        ...capability,
        subskills: db.prepare(`SELECT subskill_id AS subskillId, subskill_name_snapshot AS subskillName FROM daily_review_subskills WHERE daily_review_capability_id = ? ORDER BY created_at`).all(capability.id),
      })),
    }));
    const weeklyReviewSubmitted = Boolean(db.prepare("SELECT id FROM weekly_reviews WHERE employee_id = ? AND week_start = ?").get(employee.id, weekStart));
    const dailyReviewDates = new Set(dailyReviews.map((review) => review.reviewDate));
    return json(response, 200, {
      reviews,
      dailyReviews,
      currentWeek: {
        weekStart,
        weekEnd,
        completedDays: dailyReviewDates.size,
        totalDays: 7,
        weeklyReviewSubmitted,
      },
    });
  }

  if (request.method === "POST" && url.pathname === "/api/employee/daily-reviews") {
    const body = await readJson(request);
    const reviewDate = /^\d{4}-\d{2}-\d{2}$/.test(body.reviewDate) ? body.reviewDate : localDate();
    const existing = db.prepare("SELECT id FROM daily_reviews WHERE employee_id = ? AND review_date = ?").get(employee.id, reviewDate);
    const reviewId = existing?.id || randomUUID();
    db.prepare(`
      INSERT INTO daily_reviews (id, employee_id, captain_id, review_date, focus, result, blocker, next_action, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(employee_id, review_date) DO UPDATE SET
        focus = excluded.focus, result = excluded.result, blocker = excluded.blocker,
        next_action = excluded.next_action, captain_id = excluded.captain_id, updated_at = excluded.updated_at
    `).run(
      reviewId,
      employee.id,
      reviewerId,
      reviewDate,
      text(body.focus, "今日重点", 500),
      text(body.result, "今日结果", 1000),
      String(body.blocker || "").trim().slice(0, 500),
      text(body.nextAction, "明日行动", 1000),
      nowIso(),
      nowIso(),
    );
    db.prepare("DELETE FROM daily_review_capabilities WHERE daily_review_id = ?").run(reviewId);
    const selectedCapabilities = Array.isArray(body.capabilities) ? body.capabilities.slice(0, 10) : [];
    for (const item of selectedCapabilities) {
      const capability = db.prepare(`SELECT c.id, c.name FROM role_capabilities c WHERE c.id = ? AND c.job_role_id = ? AND c.is_active = 1`).get(item?.capabilityId, employee.jobRoleId);
      if (!capability) continue;
      const capabilityReviewId = randomUUID();
      db.prepare("INSERT INTO daily_review_capabilities (id, daily_review_id, capability_id, capability_name_snapshot, progress_note, self_grade, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
        .run(capabilityReviewId, reviewId, capability.id, capability.name, String(item?.progressNote || "").slice(0, 800), ["A", "B", "C"].includes(item?.selfGrade) ? item.selfGrade : "", nowIso());
      const subskillIds = Array.isArray(item?.subskillIds) ? item.subskillIds.slice(0, 20) : [];
      const insertSubskill = db.prepare("INSERT INTO daily_review_subskills (id, daily_review_capability_id, subskill_id, subskill_name_snapshot, created_at) VALUES (?, ?, ?, ?, ?)");
      subskillIds.forEach((subskillId) => {
        const subskill = db.prepare("SELECT id, name FROM employee_subskills WHERE id = ? AND employee_id = ? AND capability_id = ? AND is_active = 1").get(subskillId, employee.id, capability.id);
        if (subskill) insertSubskill.run(randomUUID(), capabilityReviewId, subskill.id, subskill.name, nowIso());
      });
    }
    audit(employee.id, existing ? "update_daily_review" : "create_daily_review", "daily_review", reviewId, reviewDate);
    return json(response, 200, { id: reviewId, reviewDate });
  }

  if (request.method === "POST" && url.pathname === "/api/employee/reviews") {
    const body = await readJson(request);
    const requestedWeekStart = /^\d{4}-\d{2}-\d{2}$/.test(body.weekStart) ? body.weekStart : localDate();
    const weekStart = weekRange(requestedWeekStart).weekStart;
    db.prepare(`
      INSERT INTO weekly_reviews (id, employee_id, captain_id, week_start, focus, result, next_action, captain_comment, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, '', ?)
      ON CONFLICT(employee_id, week_start) DO UPDATE SET focus = excluded.focus, result = excluded.result, next_action = excluded.next_action
    `).run(randomUUID(), employee.id, reviewerId, weekStart, text(body.focus, "本周重点", 500), text(body.result, "本周结果", 1000), text(body.nextAction, "下周行动", 1000), nowIso());
    audit(employee.id, "save_weekly_review", "weekly_review", `${employee.id}:${weekStart}`);
    return json(response, 200, { ok: true });
  }
  return false;
}

function serveStatic(request, response, url) {
  if (!serveWeb || !existsSync(webRoot)) return false;
  let requested = decodeURIComponent(url.pathname);
  if (requested === "/") requested = "/index.html";
  const candidate = resolve(webRoot, `.${requested}`);
  const safe = candidate === webRoot || candidate.startsWith(`${webRoot}${sep}`);
  const filePath = safe && existsSync(candidate) && statSync(candidate).isFile() ? candidate : resolve(webRoot, "index.html");
  if (!existsSync(filePath)) return false;
  const mime = {
    ".html": "text/html; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".svg": "image/svg+xml",
    ".json": "application/json; charset=utf-8",
  }[extname(filePath)] || "application/octet-stream";
  response.writeHead(200, { "content-type": mime, "cache-control": extname(filePath) === ".html" ? "no-cache" : "public, max-age=31536000, immutable", "x-content-type-options": "nosniff" });
  createReadStream(filePath).pipe(response);
  return true;
}

export const server = createServer(async (request, response) => {
  const url = new URL(request.url || "/", `http://${request.headers.host || "localhost"}`);
  try {
    if (url.pathname === "/api/health") return json(response, 200, { ok: true, time: nowIso() });
    if (await handleAuth(request, response, url)) return;
    if (await superRoutes(request, response, url)) return;
    if (await captainRoutes(request, response, url)) return;
    if (await employeeRoutes(request, response, url)) return;
    if (url.pathname.startsWith("/api/")) return json(response, 404, { error: "接口不存在" });
    if (serveStatic(request, response, url)) return;
    json(response, 404, { error: "页面不存在" });
  } catch (error) {
    if (error instanceof HttpError) return json(response, error.status, { error: error.message });
    console.error(error);
    return json(response, 500, { error: "服务器处理请求失败" });
  }
});

if (process.env.NODE_ENV !== "test") {
  server.listen(port, host, () => {
    console.log(`API ready at http://${host}:${port}`);
    if (serveWeb) console.log(`Web app served from ${webRoot}`);
  });
}
