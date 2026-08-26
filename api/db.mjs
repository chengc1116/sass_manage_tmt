import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { DatabaseSync } from "node:sqlite";

const databasePath = resolve(process.env.DATABASE_PATH || "./data/personal-compass.db");
mkdirSync(dirname(databasePath), { recursive: true });

export const db = new DatabaseSync(databasePath);
db.exec("PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;");

export function hashPassword(password) {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

export function verifyPassword(password, stored) {
  const [salt, expectedHex] = String(stored || "").split(":");
  if (!salt || !expectedHex) return false;
  const actual = scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, "hex");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export function nowIso() {
  return new Date().toISOString();
}

export function currentMonth() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
  }).format(new Date());
}

export function localDate(offset = 0) {
  const date = new Date(Date.now() + offset * 86400000);
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

export function initializeDatabase() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password_hash TEXT NOT NULL,
      name TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('super_admin', 'captain', 'employee')),
      captain_id TEXT REFERENCES users(id),
      job_role_id TEXT REFERENCES job_roles(id),
      status TEXT NOT NULL CHECK (status IN ('pending', 'active', 'rejected', 'suspended')),
      created_at TEXT NOT NULL,
      approved_at TEXT,
      approved_by TEXT REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS job_roles (
      id TEXT PRIMARY KEY,
      captain_id TEXT NOT NULL REFERENCES users(id),
      title TEXT NOT NULL,
      layer TEXT NOT NULL,
      description TEXT NOT NULL,
      goals TEXT NOT NULL,
      skill_requirements TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS role_capabilities (
      id TEXT PRIMARY KEY,
      job_role_id TEXT NOT NULL REFERENCES job_roles(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      evaluation_standard TEXT NOT NULL DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(job_role_id, name)
    );

    CREATE TABLE IF NOT EXISTS employee_subskills (
      id TEXT PRIMARY KEY,
      employee_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      capability_id TEXT NOT NULL REFERENCES role_capabilities(id) ON DELETE CASCADE,
      created_by TEXT REFERENCES users(id),
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(employee_id, capability_id, name)
    );

    CREATE TABLE IF NOT EXISTS monthly_targets (
      id TEXT PRIMARY KEY,
      employee_id TEXT NOT NULL REFERENCES users(id),
      captain_id TEXT NOT NULL REFERENCES users(id),
      month TEXT NOT NULL,
      amount REAL NOT NULL CHECK (amount >= 0),
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(employee_id, month)
    );

    CREATE TABLE IF NOT EXISTS daily_reports (
      id TEXT PRIMARY KEY,
      employee_id TEXT NOT NULL REFERENCES users(id),
      captain_id TEXT NOT NULL REFERENCES users(id),
      report_date TEXT NOT NULL,
      total_amount REAL NOT NULL CHECK (total_amount >= 0),
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(employee_id, report_date)
    );

    CREATE TABLE IF NOT EXISTS daily_channels (
      id TEXT PRIMARY KEY,
      report_id TEXT NOT NULL REFERENCES daily_reports(id) ON DELETE CASCADE,
      channel_name TEXT NOT NULL,
      amount REAL NOT NULL CHECK (amount >= 0)
    );

    CREATE TABLE IF NOT EXISTS sales_channels (
      id TEXT PRIMARY KEY,
      employee_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      channel_name TEXT NOT NULL COLLATE NOCASE,
      is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(employee_id, channel_name)
    );

    CREATE TABLE IF NOT EXISTS feedback (
      id TEXT PRIMARY KEY,
      captain_id TEXT NOT NULL REFERENCES users(id),
      employee_id TEXT NOT NULL REFERENCES users(id),
      title TEXT NOT NULL,
      content TEXT NOT NULL,
      priority TEXT NOT NULL CHECK (priority IN ('normal', 'high')),
      status TEXT NOT NULL CHECK (status IN ('pending', 'acknowledged', 'done')),
      employee_response TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS weekly_reviews (
      id TEXT PRIMARY KEY,
      employee_id TEXT NOT NULL REFERENCES users(id),
      captain_id TEXT NOT NULL REFERENCES users(id),
      week_start TEXT NOT NULL,
      focus TEXT NOT NULL,
      result TEXT NOT NULL,
      next_action TEXT NOT NULL,
      captain_comment TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      UNIQUE(employee_id, week_start)
    );

    CREATE TABLE IF NOT EXISTS daily_reviews (
      id TEXT PRIMARY KEY,
      employee_id TEXT NOT NULL REFERENCES users(id),
      captain_id TEXT NOT NULL REFERENCES users(id),
      review_date TEXT NOT NULL,
      focus TEXT NOT NULL,
      result TEXT NOT NULL,
      blocker TEXT NOT NULL DEFAULT '',
      next_action TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(employee_id, review_date)
    );

    CREATE TABLE IF NOT EXISTS daily_review_capabilities (
      id TEXT PRIMARY KEY,
      daily_review_id TEXT NOT NULL REFERENCES daily_reviews(id) ON DELETE CASCADE,
      capability_id TEXT NOT NULL REFERENCES role_capabilities(id),
      capability_name_snapshot TEXT NOT NULL,
      progress_note TEXT NOT NULL DEFAULT '',
      self_grade TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      UNIQUE(daily_review_id, capability_id)
    );

    CREATE TABLE IF NOT EXISTS daily_review_subskills (
      id TEXT PRIMARY KEY,
      daily_review_capability_id TEXT NOT NULL REFERENCES daily_review_capabilities(id) ON DELETE CASCADE,
      subskill_id TEXT NOT NULL REFERENCES employee_subskills(id),
      subskill_name_snapshot TEXT NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE(daily_review_capability_id, subskill_id)
    );

    CREATE TABLE IF NOT EXISTS capability_reviews (
      id TEXT PRIMARY KEY,
      captain_id TEXT NOT NULL REFERENCES users(id),
      employee_id TEXT NOT NULL REFERENCES users(id),
      capability_id TEXT NOT NULL REFERENCES role_capabilities(id),
      grade TEXT NOT NULL CHECK (grade IN ('A', 'B', 'C')),
      feedback TEXT NOT NULL DEFAULT '',
      next_action TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(employee_id, capability_id)
    );

    CREATE TABLE IF NOT EXISTS skill_reviews (
      id TEXT PRIMARY KEY,
      captain_id TEXT NOT NULL REFERENCES users(id),
      employee_id TEXT NOT NULL REFERENCES users(id),
      skill_name TEXT NOT NULL,
      grade TEXT NOT NULL CHECK (grade IN ('A', 'B', 'C')),
      feedback TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(employee_id, skill_name)
    );

    CREATE TABLE IF NOT EXISTS compass_entries (
      id TEXT PRIMARY KEY,
      employee_id TEXT NOT NULL REFERENCES users(id),
      relation_key TEXT NOT NULL,
      relation_name TEXT NOT NULL,
      status TEXT NOT NULL,
      objective TEXT NOT NULL DEFAULT '',
      next_action TEXT NOT NULL DEFAULT '',
      due_date TEXT NOT NULL DEFAULT '',
      evidence TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL,
      UNIQUE(employee_id, relation_key)
    );

    CREATE TABLE IF NOT EXISTS growth_cells (
      id TEXT PRIMARY KEY,
      employee_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      cell_index INTEGER NOT NULL CHECK (cell_index >= 0 AND cell_index < 100),
      checked INTEGER NOT NULL DEFAULT 0 CHECK (checked IN (0, 1)),
      updated_at TEXT NOT NULL,
      UNIQUE(employee_id, cell_index)
    );

    CREATE TABLE IF NOT EXISTS captain_applications (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      team_name TEXT NOT NULL,
      job_title TEXT NOT NULL,
      team_description TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      reviewed_at TEXT,
      reviewed_by TEXT REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      actor_id TEXT REFERENCES users(id),
      action TEXT NOT NULL,
      target_type TEXT NOT NULL,
      target_id TEXT NOT NULL,
      detail TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_users_captain ON users(captain_id, status);
    CREATE INDEX IF NOT EXISTS idx_reports_employee_date ON daily_reports(employee_id, report_date);
    CREATE INDEX IF NOT EXISTS idx_sales_channels_employee ON sales_channels(employee_id, is_active, sort_order);
    CREATE INDEX IF NOT EXISTS idx_feedback_employee ON feedback(employee_id, status);
    CREATE INDEX IF NOT EXISTS idx_growth_cells_employee ON growth_cells(employee_id, cell_index);
  `);

  const subskillColumns = db.prepare("PRAGMA table_info(employee_subskills)").all();
  if (!subskillColumns.some((column) => column.name === "created_by")) {
    db.exec("ALTER TABLE employee_subskills ADD COLUMN created_by TEXT REFERENCES users(id)");
  }
  db.exec("UPDATE employee_subskills SET created_by = employee_id WHERE created_by IS NULL");

  db.exec(`
    INSERT OR IGNORE INTO sales_channels (id, employee_id, channel_name, is_active, sort_order, created_at, updated_at)
    SELECT 'channel-' || lower(hex(randomblob(16))), r.employee_id, c.channel_name, 1, 0, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
    FROM daily_channels c
    JOIN daily_reports r ON r.id = c.report_id
    WHERE trim(c.channel_name) != ''
    GROUP BY r.employee_id, c.channel_name;
  `);

  seedCoreData();
  migrateRoleCapabilities();
  ensureCaptainProfiles();
  migrateRoleCapabilities();
}

const defaultPassword = "123456";
const legacyDemoEmployees = ["usr-chen", "usr-li", "usr-wang", "usr-zhao", "usr-sun", "usr-liu"];

function removeLegacyDemoEmployees() {
  const placeholders = legacyDemoEmployees.map(() => "?").join(", ");
  db.prepare(`DELETE FROM daily_channels WHERE report_id IN (SELECT id FROM daily_reports WHERE employee_id IN (${placeholders}))`).run(...legacyDemoEmployees);
  for (const table of ["sessions", "monthly_targets", "daily_reports", "sales_channels", "feedback", "weekly_reviews", "daily_reviews", "skill_reviews", "compass_entries", "growth_cells"]) {
    const column = table === "sessions" ? "user_id" : "employee_id";
    db.prepare(`DELETE FROM ${table} WHERE ${column} IN (${placeholders})`).run(...legacyDemoEmployees);
  }
  db.prepare(`DELETE FROM audit_logs WHERE actor_id IN (${placeholders})`).run(...legacyDemoEmployees);
  db.prepare(`DELETE FROM users WHERE id IN (${placeholders})`).run(...legacyDemoEmployees);
}

function upsertCoreUser({ id, email, name, role }) {
  const existing = db.prepare("SELECT id FROM users WHERE id = ?").get(id);
  if (existing) {
    db.prepare(`UPDATE users SET email = ?, password_hash = ?, name = ?, role = ?, captain_id = NULL, status = 'active', approved_at = ?, approved_by = NULL WHERE id = ?`)
      .run(email, hashPassword(defaultPassword), name, role, nowIso(), id);
    return;
  }
  db.prepare(`INSERT INTO users (id, email, password_hash, name, role, captain_id, job_role_id, status, created_at, approved_at, approved_by) VALUES (?, ?, ?, ?, ?, NULL, NULL, 'active', ?, ?, NULL)`)
    .run(id, email, hashPassword(defaultPassword), name, role, nowIso(), nowIso());
}

function upsertCoreRole([id, captainId, title, layer, description, goals, skills]) {
  db.prepare(`
    INSERT INTO job_roles (id, captain_id, title, layer, description, goals, skill_requirements, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET captain_id = excluded.captain_id, title = excluded.title, layer = excluded.layer,
      description = excluded.description, goals = excluded.goals, skill_requirements = excluded.skill_requirements
  `).run(id, captainId, title, layer, description, goals, JSON.stringify(skills), nowIso());
}

function migrateRoleCapabilities() {
  const roles = db.prepare("SELECT id, skill_requirements AS skillRequirements FROM job_roles").all();
  const insert = db.prepare(`INSERT OR IGNORE INTO role_capabilities (id, job_role_id, name, description, evaluation_standard, sort_order, is_active, created_at, updated_at) VALUES (?, ?, ?, '', '', ?, 1, ?, ?)`);
  roles.forEach((role) => {
    let skills = [];
    try { skills = JSON.parse(role.skillRequirements || "[]"); } catch { skills = []; }
    skills.forEach((name, index) => {
      const cleanName = String(name || "").trim();
      if (cleanName) insert.run(`cap-${role.id}-${index + 1}`, role.id, cleanName, index, nowIso(), nowIso());
    });
  });
}

function ensureCompassEntries(userId) {
  const relations = [["company", "跟公司"], ["brand", "跟品牌"], ["partner", "跟品牌合伙人"], ["category", "跟品类"], ["channel", "跟渠道"], ["manager", "跟直接上级"], ["team", "跟协作伙伴"]];
  const statement = db.prepare(`INSERT OR IGNORE INTO compass_entries (id, employee_id, relation_key, relation_name, status, objective, next_action, due_date, evidence, updated_at) VALUES (?, ?, ?, ?, '未开始', '', '', '', '', ?)`);
  relations.forEach(([key, name]) => statement.run(`compass-${userId}-${key}`, userId, key, name, nowIso()));
}

function seedCoreData() {
  db.exec("BEGIN IMMEDIATE");
  try {
    removeLegacyDemoEmployees();
    [
      { id: "usr-super-lixiaobai", email: "lixiaobai@compass.local", name: "李小白", role: "super_admin" },
      { id: "usr-super", email: "admin@compass.local", name: "超级管理员", role: "super_admin" },
      { id: "usr-captain-lin", email: "zhuhao@compass.local", name: "朱浩", role: "captain" },
      { id: "usr-captain-zhou", email: "xugang@compass.local", name: "徐刚", role: "captain" },
    ].forEach(upsertCoreUser);
    const roles = [
      ["role-lin-content", "usr-captain-lin", "品牌内容编导", "品牌层", "把品牌定位、人群洞察和产品卖点转化为可执行内容。", "提升内容转化效率并沉淀可复制的表达标准。", ["选题策划", "脚本结构", "内容复盘"]],
      ["role-zhuhao-partner", "usr-captain-lin", "品牌合伙人减1", "品牌层", "把品牌合伙人的判断转化为项目推进和跨部门协同。", "保证品牌关键项目按节奏推进。", ["目标拆解", "项目推进", "跨部门协同"]],
      ["role-zhuhao-product", "usr-captain-lin", "产品经理", "商品打造层", "把用户需求和品类机会转化为产品定义。", "建立可销售、可复购、可证明的商品系统。", ["用户洞察", "产品定义", "项目推进"]],
      ["role-lin-channel", "usr-captain-lin", "渠道运营", "渠道层", "负责渠道经营、销售目标和市场反馈。", "提升渠道转化、复购和反馈效率。", ["目标拆解", "渠道运营", "数据复盘"]],
      ["role-xugang-content", "usr-captain-zhou", "品牌内容编导", "品牌层", "把品牌定位、人群洞察和产品卖点转化为可执行内容。", "提升内容转化效率并沉淀可复制的表达标准。", ["选题策划", "脚本结构", "内容复盘"]],
      ["role-xugang-partner", "usr-captain-zhou", "品牌合伙人减1", "品牌层", "把品牌合伙人的判断转化为项目推进和跨部门协同。", "保证品牌关键项目按节奏推进。", ["目标拆解", "项目推进", "跨部门协同"]],
      ["role-zhou-product", "usr-captain-zhou", "产品经理", "商品打造层", "把用户需求和品类机会转化为产品定义。", "建立可销售、可复购、可证明的商品系统。", ["用户洞察", "产品定义", "项目推进"]],
      ["role-zhou-shop", "usr-captain-zhou", "渠道运营", "渠道层", "负责渠道经营、销售目标和市场反馈。", "提升渠道转化、复购和反馈效率。", ["目标拆解", "渠道运营", "数据复盘"]],
    ];
    roles.forEach(upsertCoreRole);
    ensureCompassEntries("usr-captain-lin");
    ensureCompassEntries("usr-captain-zhou");
    db.prepare(`INSERT OR IGNORE INTO audit_logs (id, actor_id, action, target_type, target_id, detail, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`)
      .run("audit-core-users", "usr-super", "seed_core_users", "system", "accounts", "初始化老系统人员构成", nowIso());
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

function ensureCaptainProfiles() {
  const captains = db.prepare("SELECT id, name, job_role_id AS jobRoleId FROM users WHERE role = 'captain' AND status = 'active'").all();
  const insertRole = db.prepare(`INSERT OR IGNORE INTO job_roles (id, captain_id, title, layer, description, goals, skill_requirements, created_at) VALUES (?, ?, ?, '公司层', ?, ?, ?, ?)`);
  const updateUser = db.prepare("UPDATE users SET job_role_id = ? WHERE id = ? AND job_role_id IS NULL");
  captains.forEach((captain) => {
    if (captain.jobRoleId) return;
    const roleId = `role-self-${captain.id}`;
    insertRole.run(roleId, captain.id, "团队船长", `${captain.name}负责团队经营、目标拆解、人员发展和自身业务结果。`, "完成个人经营目标，并带领团队形成可持续增长能力。", JSON.stringify(["目标拆解", "团队经营", "人才发展"]), nowIso());
    updateUser.run(roleId, captain.id);
  });
}

initializeDatabase();
