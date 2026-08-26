import { Activity, BadgeCheck, Building2, Check, ClipboardList, LayoutDashboard, UserCheck, UserX, Users } from "lucide-react";
import { useState } from "react";
import { AppShell, type NavItem } from "../components/AppShell";
import { Empty, Loading, Metric, Notice, PageHeader, Progress, StatusPill } from "../components/ui";
import { money, percent, post } from "../lib/api";
import { useApiData } from "../lib/useApiData";

const nav: NavItem[] = [
  { to: "/admin/overview", label: "全局概览", icon: LayoutDashboard },
  { to: "/admin/captains", label: "船长与团队", icon: Building2 },
  { to: "/admin/users", label: "用户管理", icon: Users },
  { to: "/admin/audit", label: "操作日志", icon: ClipboardList },
];

type Team = { id: string; name: string; employeeCount: number; target: number; actual: number; pendingCount: number };
type Overview = { metrics: { captains: number; employees: number; pending: number; todayReported: number }; teams: Team[] };
type Captain = { id: string; name: string; email: string; status: string; createdAt: string; employeeCount: number; roleCount: number; teamName?: string; requestedJobTitle?: string; teamDescription?: string; jobTitle?: string };
type ManagedCaptain = { id: string; name: string; email: string; jobTitle: string; target: number; skillRequirements: string[] };
type CaptainSkillReview = { id: string; captainId: string; captainName: string; skillName: string; grade: "A" | "B" | "C"; feedback: string; updatedAt: string };
type SystemUser = { id: string; name: string; email: string; role: string; status: string; captainName?: string; jobTitle?: string; createdAt: string };
type Audit = { id: string; actorName?: string; action: string; targetType: string; targetId: string; detail: string; createdAt: string };

function statusTone(status: string) {
  return status === "active" ? "success" : status === "pending" ? "warning" : "danger";
}

export function SuperAdminPage({ view }: { view: "overview" | "captains" | "users" | "audit" }) {
  return <AppShell roleLabel="超级管理员" nav={nav}>{view === "overview" ? <OverviewView /> : view === "captains" ? <CaptainsView /> : view === "users" ? <UsersView /> : <AuditView />}</AppShell>;
}

function OverviewView() {
  const { data, loading, error } = useApiData<Overview>("/api/super/overview");
  if (loading) return <Loading />;
  if (!data) return <Empty>{error}</Empty>;
  return (
    <div className="page-stack">
      <PageHeader eyebrow="全局运行状态" title="系统概览" />
      <section className="metrics-grid">
        <Metric label="运行团队" value={`${data.metrics.captains} 个`} hint="当前启用的船长团队" />
        <Metric label="正式员工" value={`${data.metrics.employees} 人`} hint="已通过船长确认" tone="teal" />
        <Metric label="待确认注册" value={`${data.metrics.pending} 人`} hint="等待所属船长处理" tone="gold" />
        <Metric label="今日已填报" value={`${data.metrics.todayReported} 人`} hint="全平台今日经营日报" />
      </section>
      <section className="panel-section">
        <div className="section-heading"><div><span className="eyebrow">团队状态</span><h2>目标完成与待处理</h2></div></div>
        <div className="team-grid">
          {data.teams.map((team) => {
            const rate = percent(team.actual, team.target);
            return <article className="team-summary" key={team.id}>
              <div className="team-summary-head"><div className="team-avatar">{team.name.slice(0, 1)}</div><div><strong>{team.name}</strong><span>{team.employeeCount} 名正式员工</span></div>{team.pendingCount > 0 && <StatusPill tone="warning">{team.pendingCount} 待确认</StatusPill>}</div>
              <div className="amount-row"><span>本月累计</span><strong>¥{money(team.actual)}</strong></div>
              <Progress value={rate} />
              <div className="amount-row amount-row-small"><span>目标 ¥{money(team.target)}</span><b>{rate}%</b></div>
            </article>;
          })}
        </div>
      </section>
    </div>
  );
}

function CaptainsView() {
  const list = useApiData<{ captains: Captain[] }>("/api/super/captains");
  const management = useApiData<{ captains: ManagedCaptain[]; skillReviews: CaptainSkillReview[]; month: string }>("/api/super/captain-management");
  const [notice, setNotice] = useState("");
  const [targets, setTargets] = useState<Record<string, string>>({});
  const [captainId, setCaptainId] = useState("");
  const [skillName, setSkillName] = useState("");
  const [grade, setGrade] = useState<"A" | "B" | "C">("B");
  const [feedback, setFeedback] = useState("");
  if (list.loading || management.loading) return <Loading />;
  if (!list.data || !management.data) return <Empty>{list.error || management.error}</Empty>;
  const pending = list.data.captains.filter((item) => item.status === "pending");
  const active = list.data.captains.filter((item) => item.status === "active");
  const selectedId = captainId || management.data.captains[0]?.id || "";
  const selected = management.data.captains.find((item) => item.id === selectedId);
  const selectedSkill = skillName && selected?.skillRequirements.includes(skillName) ? skillName : selected?.skillRequirements[0] || "";

  async function review(id: string, action: "approve" | "reject") { await post("/api/super/captains/" + id + "/" + action); setNotice(action === "approve" ? "船长申请已通过" : "船长申请已拒绝"); await Promise.all([list.reload(), management.reload()]); }
  async function saveTarget(item: ManagedCaptain) { const amount = Number(targets[item.id]); if (!amount) return; await post("/api/super/captain-targets", { captainId: item.id, amount, month: management.data?.month }); setNotice("已更新 " + item.name + " 的月度目标"); await management.reload(); }
  async function saveSkill(event: React.FormEvent) { event.preventDefault(); if (!selectedSkill) return; await post("/api/super/captain-skill-reviews", { captainId: selectedId, skillName: selectedSkill, grade, feedback }); setFeedback(""); setNotice("船长技能评价已保存"); await management.reload(); }

  return <div className="page-stack"><PageHeader eyebrow="组织治理与船长发展" title="船长与团队" />{notice && <Notice message={notice} onClose={() => setNotice("")} />}<section className="panel-section"><div className="section-heading"><div><span className="eyebrow">准入审核</span><h2>待审核船长申请</h2></div><StatusPill tone={pending.length ? "warning" : "success"}>{pending.length} 人</StatusPill></div>{pending.length ? <div className="approval-list">{pending.map((item) => <article className="approval-row captain-approval" key={item.id}><span className="avatar avatar-light">{item.name.slice(0, 1)}</span><div><strong>{item.name}</strong><small>{item.email}</small></div><div className="row-actions"><button className="secondary-button danger-button" type="button" onClick={() => review(item.id, "reject")}><UserX size={17} />拒绝</button><button className="primary-button" type="button" onClick={() => review(item.id, "approve")}><UserCheck size={17} />通过</button></div></article>)}</div> : <Empty>当前没有待审核船长</Empty>}</section>
    <section className="panel-section"><div className="section-heading"><div><span className="eyebrow">目标管理</span><h2>船长个人月度目标</h2></div></div><div className="data-table member-table"><div className="table-row table-head"><span>船长</span><span>个人岗位</span><span>当前目标</span><span>设置月目标</span><span>操作</span></div>{management.data.captains.map((item) => <div className="table-row" key={item.id}><span><strong>{item.name}</strong><small>{item.email}</small></span><span>{item.jobTitle}</span><span>¥{money(item.target)}</span><span><input className="compact-input" type="number" min="0" value={targets[item.id] || ""} onChange={(event) => setTargets((current) => ({ ...current, [item.id]: event.target.value }))} /></span><span><button className="icon-text-button" type="button" onClick={() => saveTarget(item)}><Check size={16} />保存</button></span></div>)}</div></section>
    <section className="two-column-layout"><form className="panel-section feedback-form" onSubmit={saveSkill}><div className="section-heading"><div><span className="eyebrow">超级管理员评价</span><h2>船长技能评价</h2></div></div><label><span>船长</span><select value={selectedId} onChange={(event) => { setCaptainId(event.target.value); setSkillName(""); }}>{management.data.captains.map((item) => <option key={item.id} value={item.id}>{item.name} · {item.jobTitle}</option>)}</select></label><label><span>技能项</span><select value={selectedSkill} onChange={(event) => setSkillName(event.target.value)}>{selected?.skillRequirements.map((item) => <option key={item}>{item}</option>)}</select></label><label><span>评级</span><select value={grade} onChange={(event) => setGrade(event.target.value as "A" | "B" | "C")}><option value="A">A · 已掌握</option><option value="B">B · 训练中</option><option value="C">C · 待突破</option></select></label><label><span>具体反馈</span><textarea value={feedback} onChange={(event) => setFeedback(event.target.value)} /></label><button className="primary-button" type="submit" disabled={!selectedSkill}><BadgeCheck size={17} />保存评价</button></form><section className="panel-section"><div className="section-heading"><div><span className="eyebrow">评价记录</span><h2>最近船长评价</h2></div></div><div className="skill-review-list">{management.data.skillReviews.length ? management.data.skillReviews.map((item) => <article key={item.id}><span className={"skill-grade grade-" + item.grade.toLowerCase()}>{item.grade}</span><div><strong>{item.captainName} · {item.skillName}</strong><p>{item.feedback || "暂无具体反馈"}</p><small>{new Date(item.updatedAt).toLocaleDateString("zh-CN")}</small></div></article>) : <Empty>还没有船长技能评价</Empty>}</div></section></section>
    <section className="table-panel"><div className="data-table"><div className="table-row table-head"><span>船长</span><span>状态</span><span>员工</span><span>岗位</span><span>创建时间</span></div>{active.map((item) => <div className="table-row" key={item.id}><span><strong>{item.name}</strong><small>{item.email}</small></span><span><StatusPill tone="success">正常</StatusPill></span><span>{item.employeeCount} 人</span><span>{item.jobTitle || item.roleCount + " 个岗位"}</span><span>{new Date(item.createdAt).toLocaleDateString("zh-CN")}</span></div>)}</div></section></div>;
}

function UsersView() {
  const { data, loading, error } = useApiData<{ users: SystemUser[] }>("/api/super/users");
  if (loading) return <Loading />;
  return <div className="page-stack"><PageHeader eyebrow="账号与归属" title="用户管理" />{!data ? <Empty>{error}</Empty> : <section className="table-panel"><div className="data-table"><div className="table-row table-head"><span>用户</span><span>身份</span><span>归属船长</span><span>岗位</span><span>状态</span></div>{data.users.map((item) => <div className="table-row" key={item.id}><span><strong>{item.name}</strong><small>{item.email}</small></span><span>{item.role === "super_admin" ? "超级管理员" : item.role === "captain" ? "船长" : "员工"}</span><span>{item.captainName || "全局"}</span><span>{item.jobTitle || "—"}</span><span><StatusPill tone={statusTone(item.status)}>{item.status}</StatusPill></span></div>)}</div></section>}</div>;
}

function AuditView() {
  const { data, loading, error } = useApiData<{ logs: Audit[] }>("/api/super/audit");
  if (loading) return <Loading />;
  return <div className="page-stack"><PageHeader eyebrow="安全与追溯" title="操作日志" />{!data ? <Empty>{error}</Empty> : <section className="timeline-panel">{data.logs.map((log) => <article className="timeline-item" key={log.id}><span className="timeline-icon"><Activity size={17} /></span><div><strong>{log.actorName || "系统"} · {log.action}</strong><p>{log.targetType} / {log.targetId}{log.detail ? ` · ${log.detail}` : ""}</p><small>{new Date(log.createdAt).toLocaleString("zh-CN")}</small></div></article>)}</section>}</div>;
}
