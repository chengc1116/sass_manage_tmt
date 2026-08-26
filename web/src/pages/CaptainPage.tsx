import { BadgeCheck, BriefcaseBusiness, Check, ChevronDown, ChevronLeft, ChevronRight, ClipboardCheck, Edit3, LayoutDashboard, MessageSquareText, Plus, Target, Trash2, UserCheck, UserX, X } from "lucide-react";
import { useMemo, useState } from "react";
import { AppShell } from "../components/AppShell";
import { Empty, Loading, Metric, Notice, PageHeader, Progress, StatusPill } from "../components/ui";
import { money, percent, post } from "../lib/api";
import { captainNav } from "../lib/navigation";
import { useApiData } from "../lib/useApiData";

type Member = { id: string; name: string; email: string; jobTitle: string; target: number; actual: number; reportedToday: number; openFeedback: number };
type CaptainSalesReport = { id: string | null; reportDate: string; totalAmount: number; note: string; channels: { id: string; channelName: string; amount: number }[] };
type CaptainSalesCalendarData = { employee: { id: string; name: string; jobTitle: string | null }; monthlyTarget: { amount: number; note: string } | null; dailySeries: CaptainSalesReport[]; calendarPeriod: { month: string; start: string; end: string; days: number; total: number; maxDaily: number; reportedDays: number }; today: string };
type MemberDetail = { id: string; name: string; email: string; status: string; createdAt: string; jobTitle: string; jobRoleId: string; targetMonth: string | null; targetAmount: number | null; targetNote: string | null; hasTarget: boolean };
type Capability = { id: string; name: string; description: string; evaluationStandard: string; subskills: Subskill[] };
type Subskill = { id: string; capabilityId?: string; employeeId?: string; employeeName?: string; creatorName?: string; creatorRole?: string; name: string; description: string; isActive?: boolean };
type Role = { id: string; title: string; layer: string; description: string; goals: string; skillRequirements: string[]; capabilities: Capability[] };
type RoleEmployee = { id: string; name: string; jobRoleId: string; jobTitle: string };
type Feedback = { id: string; title: string; content: string; priority: string; status: string; employeeResponse: string; createdAt: string; employeeName: string };
type DevelopmentEmployee = { id: string; name: string; jobTitle: string; skillRequirements: string[]; skillTree?: { capabilities: Capability[] } | null };
type SkillReview = { id: string; employeeId: string; employeeName: string; skillName: string; grade: "A" | "B" | "C"; feedback: string; updatedAt: string };
type CapabilityReview = { id: string; employeeId: string; employeeName: string; capabilityId: string; capabilityName: string; grade: "A" | "B" | "C"; feedback: string; nextAction: string; updatedAt: string };
type DailyReview = { id: string; employeeId: string; employeeName: string; reviewDate: string; focus: string; result: string; blocker: string; nextAction: string; updatedAt: string; capabilities?: { capabilityId: string; capabilityName: string; progressNote: string; selfGrade: string; subskills: { subskillId: string; subskillName: string }[] }[] };
type WeeklyReview = { id: string; employeeId: string; employeeName: string; weekStart: string; focus: string; result: string; nextAction: string; captainComment: string; createdAt: string };

export function CaptainPage({ view }: { view: "overview" | "members" | "roles" | "feedback" | "development" }) {
  return <AppShell roleLabel="船长工作台" nav={captainNav}>{view === "overview" ? <OverviewView /> : view === "members" ? <MembersView /> : view === "roles" ? <RolesView /> : view === "feedback" ? <FeedbackView /> : <DevelopmentView />}</AppShell>;
}

function OverviewView() {
  const { data, loading, error } = useApiData<{ month: string; members: Member[]; metrics: { active: number; pending: number; todayReported: number; feedbackPending: number } }>("/api/captain/overview");
  const [selectedEmployeeId, setSelectedEmployeeId] = useState("");
  if (loading) return <Loading />;
  if (!data) return <Empty>{error}</Empty>;
  const teamTarget = data.members.reduce((sum, item) => sum + Number(item.target), 0);
  const teamActual = data.members.reduce((sum, item) => sum + Number(item.actual), 0);
  const selectedMember = data.members.find((member) => member.id === selectedEmployeeId);
  return (
    <div className="page-stack">
      <PageHeader eyebrow={`${data.month} 团队经营`} title="团队概览" />
      <section className="metrics-grid">
        <Metric label="团队目标" value={`¥${money(teamTarget)}`} hint={`${data.metrics.active} 名正式员工`} />
        <Metric label="本月累计" value={`¥${money(teamActual)}`} hint={`整体完成 ${percent(teamActual, teamTarget)}%`} tone="teal" />
        <Metric label="今日已填报" value={`${data.metrics.todayReported}/${data.metrics.active}`} hint="未填报人员需要跟进" tone="gold" />
        <Metric label="待处理" value={`${data.metrics.pending + data.metrics.feedbackPending} 项`} hint={`${data.metrics.pending} 个注册，${data.metrics.feedbackPending} 条反馈`} />
      </section>
      <section className="panel-section">
        <div className="section-heading"><div><span className="eyebrow">员工状态</span><h2>目标进度与今日填报</h2></div></div>
        <div className="member-cards">
          {data.members.map((member) => {
            const rate = percent(Number(member.actual), Number(member.target));
            const selected = member.id === selectedEmployeeId;
            return <button className={`member-card member-card-button ${selected ? "selected" : ""}`} key={member.id} type="button" aria-pressed={selected} onClick={() => setSelectedEmployeeId(selected ? "" : member.id)}>
              <div className="member-card-head"><span className="avatar avatar-light">{member.name.slice(0, 1)}</span><div><strong>{member.name}</strong><small>{member.jobTitle}</small></div><StatusPill tone={member.reportedToday ? "success" : "warning"}>{member.reportedToday ? "今日已填" : "今日未填"}</StatusPill></div>
              <div className="amount-row"><span>¥{money(member.actual)} / ¥{money(member.target)}</span><b>{rate}%</b></div>
              <Progress value={rate} />
              <div className="member-card-foot"><span>{member.openFeedback ? `${member.openFeedback} 条反馈处理中` : "反馈已清"}</span><span className="member-card-action"><span>{selected ? "收起日历" : "查看月度销售"}</span><Target size={16} /></span></div>
            </button>;
          })}
        </div>
        {selectedMember && <CaptainMemberSalesCalendar member={selectedMember} />}
      </section>
    </div>
  );
}

const captainCalendarWeekdays = ["一", "二", "三", "四", "五", "六", "日"];

function CaptainMemberSalesCalendar({ member }: { member: Member }) {
  const [month, setMonth] = useState(currentMonthInput());
  const { data, loading, error } = useApiData<CaptainSalesCalendarData>(`/api/captain/members/${encodeURIComponent(member.id)}/performance?month=${encodeURIComponent(month)}`);
  if (loading) return <section className="panel-section sales-calendar-panel member-calendar-panel"><div className="member-calendar-loading">正在加载 {member.name} 的月度销售数据…</div></section>;
  if (!data) return <section className="panel-section sales-calendar-panel member-calendar-panel"><Empty>{error}</Empty></section>;

  const [year, monthNumber] = data.calendarPeriod.month.split("-").map(Number);
  const firstWeekday = (new Date(Date.UTC(year, monthNumber - 1, 1)).getUTCDay() + 6) % 7;
  const cells: (CaptainSalesReport | null)[] = [...Array.from({ length: firstWeekday }, () => null), ...data.dailySeries];
  while (cells.length % 7) cells.push(null);
  const heatLevel = (report: CaptainSalesReport) => {
    if (!report.id || report.totalAmount <= 0 || data.calendarPeriod.maxDaily <= 0) return 0;
    const ratio = report.totalAmount / data.calendarPeriod.maxDaily;
    if (ratio >= 0.75) return 4;
    if (ratio >= 0.5) return 3;
    if (ratio >= 0.25) return 2;
    return 1;
  };

  return <section className="panel-section sales-calendar-panel member-calendar-panel">
    <div className="member-calendar-target"><div><span>月度目标</span><strong>{data.monthlyTarget ? `¥${money(data.monthlyTarget.amount)}` : "未设置"}</strong></div><small>{data.monthlyTarget?.note || `${data.calendarPeriod.month} 的目标金额`}</small></div>
    <div className="section-heading calendar-heading"><div><span className="eyebrow">员工月度销售</span><h2>{data.employee.name} · 销售日历</h2><small className="section-caption">{data.employee.jobTitle || member.jobTitle} · {data.calendarPeriod.month} 共填报 {data.calendarPeriod.reportedDays} 天，月度合计 ¥{money(data.calendarPeriod.total)}</small></div><div className="calendar-month-control"><button type="button" aria-label="上一个月" onClick={() => setMonth(shiftMonth(month, -1))}><ChevronLeft size={18} /></button><label><span>查看月份</span><input aria-label="查看月份" type="month" value={month} onChange={(event) => event.target.value && setMonth(event.target.value)} /></label><button type="button" aria-label="下一个月" onClick={() => setMonth(shiftMonth(month, 1))}><ChevronRight size={18} /></button></div></div>
    <div className="sales-calendar-legend"><span>少</span>{[1, 2, 3, 4].map((level) => <i className={`heat-${level}`} key={level} />)}<span>多</span></div>
    <div className="sales-calendar" role="grid" aria-label={`${data.employee.name} ${data.calendarPeriod.month} 销售日历`}>
      {captainCalendarWeekdays.map((weekday) => <div className="calendar-weekday" role="columnheader" key={weekday}>周{weekday}</div>)}
      {cells.map((report, index) => report ? <div className={`calendar-day heat-${heatLevel(report)} ${report.reportDate === data.today ? "calendar-today" : ""} ${report.id ? "calendar-reported" : ""}`} role="gridcell" aria-label={`${report.reportDate}${report.id ? `，销售额${money(report.totalAmount)}元` : "，未填报"}`} key={report.reportDate}><span className="calendar-date-number">{Number(report.reportDate.slice(8))}</span>{report.id ? <><strong>¥{money(report.totalAmount)}</strong><small>{report.channels.length} 个渠道</small></> : <small>未填报</small>}</div> : <div className="calendar-day calendar-blank" role="presentation" key={`blank-${index}`} />)}
    </div>
  </section>;
}

function shiftMonth(month: string, offset: number) {
  const [year, monthNumber] = month.split("-").map(Number);
  const date = new Date(Date.UTC(year, monthNumber - 1 + offset, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

function MembersView() {
  const [selectedMonth, setSelectedMonth] = useState(currentMonthInput());
  const { data, loading, error, reload } = useApiData<{ members: MemberDetail[]; month: string; roles: Role[] }>(`/api/captain/members?month=${encodeURIComponent(selectedMonth)}`);
  const [notice, setNotice] = useState("");
  const [targetDraft, setTargetDraft] = useState<Record<string, string>>({});
  const [pendingRoles, setPendingRoles] = useState<Record<string, string>>({});
  const [activeRoles, setActiveRoles] = useState<Record<string, string>>({});
  if (loading) return <Loading />;
  if (!data) return <Empty>{error}</Empty>;
  const pending = data.members.filter((member) => member.status === "pending");
  const active = data.members.filter((member) => member.status === "active");
  const availableRoles = data.roles;

  async function review(id: string, action: "approve" | "reject") {
    const jobRoleId = pendingRoles[id] || availableRoles[0]?.id || "";
    await post(`/api/captain/members/${id}/${action}`, action === "approve" ? { jobRoleId } : {});
    setNotice(action === "approve" ? "员工已通过确认" : "注册申请已拒绝");
    await reload();
  }

  async function saveTarget(member: MemberDetail) {
    const rawAmount = targetDraft[member.id] ?? (member.targetAmount === null ? "" : String(member.targetAmount));
    if (rawAmount.trim() === "") {
      setNotice(`请先填写 ${member.name} ${formatMonth(selectedMonth)} 的目标金额`);
      return;
    }
    const amount = Number(rawAmount);
    if (!Number.isFinite(amount) || amount < 0) {
      setNotice("目标金额必须是非负数字");
      return;
    }
    await post("/api/captain/targets", { employeeId: member.id, month: selectedMonth, amount });
    setNotice(`已更新 ${member.name} ${formatMonth(selectedMonth)} 的月度目标`);
    setTargetDraft((current) => {
      const next = { ...current };
      delete next[member.id];
      return next;
    });
    await reload();
  }

  async function saveRole(member: MemberDetail) {
    const jobRoleId = activeRoles[member.id] || member.jobRoleId;
    if (!jobRoleId || jobRoleId === member.jobRoleId) return;
    await post(`/api/captain/members/${member.id}/role`, { jobRoleId }, "PATCH");
    setNotice(`已将 ${member.name} 调整为新岗位`);
    setActiveRoles((current) => ({ ...current, [member.id]: jobRoleId }));
    await reload();
  }

  return (
    <div className="page-stack">
      <PageHeader eyebrow="成员与归属" title="团队成员" />
      {notice && <Notice message={notice} onClose={() => setNotice("")} />}
      <section className="panel-section">
        <div className="section-heading"><div><span className="eyebrow">注册审核</span><h2>待确认员工</h2></div><StatusPill tone={pending.length ? "warning" : "success"}>{pending.length} 人</StatusPill></div>
        {pending.length ? <div className="approval-list">{pending.map((member) => <article className="approval-row employee-approval" key={member.id}><span className="avatar avatar-light">{member.name.slice(0, 1)}</span><div><strong>{member.name}</strong><small>{member.email}</small></div><label className="approval-role"><span>分配岗位</span><select value={pendingRoles[member.id] || availableRoles[0]?.id || ""} onChange={(event) => setPendingRoles((current) => ({ ...current, [member.id]: event.target.value }))}>{availableRoles.map((role) => <option key={role.id} value={role.id}>{role.title}</option>)}</select></label><div className="row-actions"><button className="secondary-button danger-button" type="button" onClick={() => review(member.id, "reject")}><UserX size={17} />拒绝</button><button className="primary-button" type="button" disabled={!availableRoles.length} onClick={() => review(member.id, "approve")}><UserCheck size={17} />通过</button></div></article>)}</div> : <Empty>当前没有待确认注册</Empty>}
      </section>
      <section className="panel-section">
        <div className="section-heading target-setting-heading"><div><span className="eyebrow">正式成员</span><h2>岗位与目标设置</h2><small className="section-caption">正在编辑 {formatMonth(selectedMonth)} 目标，切换月份后可查看和设置其他月度目标</small></div><label className="month-filter"><span>目标月份</span><input type="month" value={selectedMonth} onChange={(event) => { setSelectedMonth(event.target.value || currentMonthInput()); setTargetDraft({}); }} /></label></div>
        <div className="data-table member-table"><div className="table-row table-head"><span>员工</span><span>岗位</span><span>状态</span><span>{formatMonth(selectedMonth)} 目标</span><span>操作</span></div>{active.map((member) => <div className="table-row" key={member.id}><span><strong>{member.name}</strong><small>{member.email}</small></span><span><select className="compact-input" value={activeRoles[member.id] || member.jobRoleId} onChange={(event) => setActiveRoles((current) => ({ ...current, [member.id]: event.target.value }))}>{availableRoles.map((role) => <option key={role.id} value={role.id}>{role.title}</option>)}</select></span><span><StatusPill tone="success">正常</StatusPill></span><span><input className="compact-input" type="number" min="0" placeholder="未设置" value={targetDraft[member.id] ?? (member.targetAmount === null ? "" : String(member.targetAmount))} onChange={(event) => setTargetDraft((current) => ({ ...current, [member.id]: event.target.value }))} /></span><span className="member-row-actions"><button className="icon-text-button" type="button" disabled={!activeRoles[member.id] || activeRoles[member.id] === member.jobRoleId} onClick={() => saveRole(member)}><Check size={16} />保存岗位</button><button className="icon-text-button" type="button" onClick={() => saveTarget(member)}><Target size={16} />保存目标</button></span></div>)}</div>
      </section>
    </div>
  );
}

function currentMonthInput() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit" }).format(new Date());
}

function formatMonth(month: string) {
  const [year, monthNumber] = month.split("-");
  return `${year} 年 ${Number(monthNumber)} 月`;
}

function RolesView() {
  const { data, loading, error, reload } = useApiData<{ roles: Role[]; employees: RoleEmployee[] }>("/api/captain/roles");
  const [open, setOpen] = useState(false);
  const [editingRoleId, setEditingRoleId] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [notice, setNotice] = useState("");
  const [form, setForm] = useState({ title: "", layer: "渠道层", description: "", goals: "", capabilities: "" });
  const [subskillForm, setSubskillForm] = useState({ id: "", capabilityId: "", employeeId: "", name: "", description: "" });
  if (loading) return <Loading />;
  if (!data) return <Empty>{error}</Empty>;
  const roleEmployees = data.employees;

  function resetForm() { setForm({ title: "", layer: "渠道层", description: "", goals: "", capabilities: "" }); setEditingRoleId(null); setOpen(false); }
  function editRole(role: Role) { setEditingRoleId(role.id); setForm({ title: role.title, layer: role.layer, description: role.description, goals: role.goals, capabilities: role.capabilities.map((item) => item.name).join("\n") || role.skillRequirements.join("\n") }); setOpen(true); window.scrollTo({ top: 0, behavior: "smooth" }); }
  async function submit(event: React.FormEvent) { event.preventDefault(); const payload = { ...form, capabilities: form.capabilities.split(/[，,\n]/).map((item) => item.trim()).filter(Boolean) }; if (editingRoleId) { await post(`/api/captain/roles/${editingRoleId}`, payload, "PATCH"); setNotice("岗位已更新，大能力树已同步"); } else { await post("/api/captain/roles", payload); setNotice("岗位和大能力已创建"); } resetForm(); await reload(); }
  async function addCapability(role: Role) { const name = window.prompt(`给“${role.title}”新增大能力`); if (!name?.trim()) return; await post("/api/captain/capabilities", { jobRoleId: role.id, name: name.trim() }); setNotice("大能力已添加"); await reload(); }
  function startSubskill(role: Role, capability: Capability) {
    const employeeId = roleEmployees.find((employee) => employee.jobRoleId === role.id)?.id || "";
    setExpanded((current) => ({ ...current, [capability.id]: true }));
    setSubskillForm({ id: "", capabilityId: capability.id, employeeId, name: "", description: "" });
  }
  function editSubskill(item: Subskill) {
    setSubskillForm({ id: item.id, capabilityId: item.capabilityId || "", employeeId: item.employeeId || "", name: item.name, description: item.description || "" });
  }
  function cancelSubskill() { setSubskillForm({ id: "", capabilityId: "", employeeId: "", name: "", description: "" }); }
  async function saveSubskill(event: React.FormEvent) {
    event.preventDefault();
    const payload = { employeeId: subskillForm.employeeId, capabilityId: subskillForm.capabilityId, name: subskillForm.name.trim(), description: subskillForm.description.trim() };
    if (subskillForm.id) {
      await post(`/api/captain/subskills/${subskillForm.id}`, payload, "PATCH");
      setNotice("小能力已更新");
    } else {
      await post("/api/captain/subskills", payload);
      setNotice("小能力已添加到成员技能树");
    }
    cancelSubskill();
    await reload();
  }
  async function removeSubskill(item: Subskill) {
    if (!window.confirm(`确定删除“${item.name}”吗？历史复盘中的记录仍会保留。`)) return;
    await post(`/api/captain/subskills/${item.id}`, { isActive: false }, "PATCH");
    if (subskillForm.id === item.id) cancelSubskill();
    setNotice("小能力已删除，历史复盘记录仍保留");
    await reload();
  }

  return <div className="page-stack"><PageHeader eyebrow="岗位标准 · 技能树根节点" title="岗位与技能" actions={<button className="primary-button" type="button" onClick={() => { if (open) resetForm(); else setOpen(true); }}><BriefcaseBusiness size={17} />{open ? "关闭编辑" : "新建岗位"}</button>} />{notice && <Notice message={notice} onClose={() => setNotice("")} />}{open && <form className="panel-section editor-form" onSubmit={submit}><div className="section-heading"><div><span className="eyebrow">{editingRoleId ? "编辑岗位" : "新增岗位"}</span><h2>建立岗位与大能力</h2></div></div><div className="form-grid"><label><span>岗位名称</span><input value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} required /></label><label><span>所属层级</span><select value={form.layer} onChange={(event) => setForm({ ...form, layer: event.target.value })}><option>渠道层</option><option>品牌层</option><option>商品层</option><option>公司层</option></select></label><label className="wide"><span>岗位介绍</span><textarea value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} required /></label><label className="wide"><span>岗位目标</span><textarea value={form.goals} onChange={(event) => setForm({ ...form, goals: event.target.value })} required /></label><label className="wide"><span>岗位大能力（每行一项）</span><textarea value={form.capabilities} onChange={(event) => setForm({ ...form, capabilities: event.target.value })} placeholder="渠道运营能力\n数据分析能力\n销售转化能力" /></label></div><div className="row-actions"><button className="primary-button" type="submit"><Check size={17} />{editingRoleId ? "保存岗位修改" : "保存岗位"}</button>{editingRoleId && <button className="secondary-button" type="button" onClick={resetForm}>取消编辑</button>}</div></form>}
    <section className="role-grid">{data.roles.map((role) => { const membersForRole = roleEmployees.filter((employee) => employee.jobRoleId === role.id); return <article className="role-card skill-tree-role" key={role.id}><div className="role-card-head"><div><StatusPill tone="neutral">{role.layer}</StatusPill><h2>{role.title}</h2></div><button className="icon-text-button" type="button" onClick={() => editRole(role)}><Edit3 size={16} />编辑岗位</button></div><p>{role.description}</p><div className="role-goal"><Target size={17} /><span>{role.goals}</span></div><div className="skill-tree"><div className="skill-tree-root"><BriefcaseBusiness size={16} />岗位能力树</div>{role.capabilities.length ? role.capabilities.map((capability) => <div className="skill-tree-branch" key={capability.id}><button className="skill-tree-capability" type="button" onClick={() => setExpanded((current) => ({ ...current, [capability.id]: !current[capability.id] }))}>{expanded[capability.id] ? <ChevronDown size={16} /> : <ChevronRight size={16} />}<strong>{capability.name}</strong><span>{capability.subskills.length} 个成员小能力</span></button>{expanded[capability.id] && <div className="skill-tree-subskill-panel"><div className="skill-tree-subskills">{capability.subskills.length ? capability.subskills.map((item) => <div className="skill-tree-subskill-row" key={item.id}><span className="skill-tree-subskill-copy"><b><span aria-hidden="true">└</span>{item.name}</b>{item.description && <small>{item.description}</small>}<em>添加人：{item.creatorName || item.employeeName || "团队成员"}{item.creatorRole === "captain" && item.employeeName ? ` · 归属：${item.employeeName}` : ""}</em></span><span className="skill-tree-subskill-actions"><button className="icon-text-button" type="button" onClick={() => editSubskill(item)}><Edit3 size={14} />编辑</button><button className="icon-text-button danger-button" type="button" onClick={() => removeSubskill(item)}><Trash2 size={14} />删除</button></span></div>) : <small>该大能力下暂无小能力，成员或船长均可添加。</small>}</div>{subskillForm.capabilityId === capability.id ? <form className="subskill-editor" onSubmit={saveSubskill}><div className="subskill-editor-heading"><strong>{subskillForm.id ? "编辑小能力" : "新增小能力"}</strong><button className="icon-button" type="button" aria-label="关闭小能力编辑" onClick={cancelSubskill}><X size={15} /></button></div><label><span>归属成员</span>{subskillForm.id ? <input value={roleEmployees.find((employee) => employee.id === subskillForm.employeeId)?.name || ""} disabled /> : <select value={subskillForm.employeeId} onChange={(event) => setSubskillForm({ ...subskillForm, employeeId: event.target.value })} required><option value="">请选择成员</option>{membersForRole.map((employee) => <option key={employee.id} value={employee.id}>{employee.name}</option>)}</select>}</label><label><span>小能力名称</span><input value={subskillForm.name} onChange={(event) => setSubskillForm({ ...subskillForm, name: event.target.value })} maxLength={100} required /></label><label className="wide"><span>说明（可选）</span><input value={subskillForm.description} onChange={(event) => setSubskillForm({ ...subskillForm, description: event.target.value })} maxLength={500} /></label><div className="row-actions wide"><button className="primary-button" type="submit"><Check size={15} />保存小能力</button><button className="secondary-button" type="button" onClick={cancelSubskill}>取消</button></div></form> : <button className="text-button subskill-create-button" type="button" disabled={!membersForRole.length} onClick={() => startSubskill(role, capability)}><Plus size={15} />{membersForRole.length ? "船长新增小能力" : "该岗位暂无成员"}</button>}</div>}</div>) : <small>尚未设置大能力</small>}</div><button className="secondary-button skill-tree-add" type="button" onClick={() => addCapability(role)}><Plus size={16} />新增大能力</button></article>; })}</section></div>;
}

function FeedbackView() {
  const { data, loading, error, reload } = useApiData<{ feedback: Feedback[]; employees: Member[] }>("/api/captain/feedback");
  const [form, setForm] = useState({ employeeId: "", title: "", content: "", priority: "normal" });
  const [notice, setNotice] = useState("");
  const selectedEmployee = useMemo(() => form.employeeId || data?.employees[0]?.id || "", [form.employeeId, data]);
  if (loading) return <Loading />;
  if (!data) return <Empty>{error}</Empty>;

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    await post("/api/captain/feedback", { ...form, employeeId: selectedEmployee });
    setForm({ employeeId: selectedEmployee, title: "", content: "", priority: "normal" });
    setNotice("反馈已发送给员工");
    await reload();
  }

  return <div className="page-stack"><PageHeader eyebrow="管理闭环" title="反馈与评价" />{notice && <Notice message={notice} onClose={() => setNotice("")} />}
    <section className="two-column-layout"><form className="panel-section feedback-form" onSubmit={submit}><div className="section-heading"><div><span className="eyebrow">新反馈</span><h2>明确下一步动作</h2></div></div><label><span>员工</span><select value={selectedEmployee} onChange={(event) => setForm({ ...form, employeeId: event.target.value })}>{data.employees.map((employee) => <option key={employee.id} value={employee.id}>{employee.name} · {employee.jobTitle}</option>)}</select></label><label><span>优先级</span><select value={form.priority} onChange={(event) => setForm({ ...form, priority: event.target.value })}><option value="normal">普通</option><option value="high">高优先级</option></select></label><label><span>反馈标题</span><input value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} required /></label><label><span>具体要求</span><textarea value={form.content} onChange={(event) => setForm({ ...form, content: event.target.value })} required /></label><button className="primary-button" type="submit"><ClipboardCheck size={17} />发送反馈</button></form>
    <section className="panel-section"><div className="section-heading"><div><span className="eyebrow">反馈状态</span><h2>最近记录</h2></div></div><div className="feedback-list">{data.feedback.map((item) => <article className="feedback-item" key={item.id}><div><StatusPill tone={item.status === "done" ? "success" : item.priority === "high" ? "danger" : "warning"}>{item.status === "done" ? "已完成" : item.status === "acknowledged" ? "已确认" : "待处理"}</StatusPill><span>{item.employeeName}</span></div><h3>{item.title}</h3><p>{item.content}</p>{item.employeeResponse && <blockquote>{item.employeeResponse}</blockquote>}<small>{new Date(item.createdAt).toLocaleString("zh-CN")}</small></article>)}</div></section></section>
  </div>;
}

function DevelopmentView() {
  const { data, loading, error, reload } = useApiData<{ employees: DevelopmentEmployee[]; skillReviews: SkillReview[]; capabilityReviews: CapabilityReview[]; dailyReviews: DailyReview[]; weeklyReviews: WeeklyReview[] }>("/api/captain/development");
  const [employeeId, setEmployeeId] = useState("");
  const [capabilityId, setCapabilityId] = useState("");
  const [grade, setGrade] = useState<"A" | "B" | "C">("B");
  const [feedback, setFeedback] = useState("");
  const [nextAction, setNextAction] = useState("");
  const [comments, setComments] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState("");
  if (loading) return <Loading />;
  if (!data) return <Empty>{error}</Empty>;
  const activeEmployeeId = employeeId || data.employees[0]?.id || "";
  const activeEmployee = data.employees.find((item) => item.id === activeEmployeeId);
  const capabilities = activeEmployee?.skillTree?.capabilities || [];
  const activeCapabilityId = capabilityId && capabilities.some((item) => item.id === capabilityId) ? capabilityId : capabilities[0]?.id || "";
  const activeCapability = capabilities.find((item) => item.id === activeCapabilityId);
  const activeReviews = data.capabilityReviews.filter((item) => item.employeeId === activeEmployeeId);

  async function saveCapabilityReview(event: React.FormEvent) {
    event.preventDefault();
    if (!activeCapabilityId) return;
    await post("/api/captain/capability-reviews", { employeeId: activeEmployeeId, capabilityId: activeCapabilityId, grade, feedback, nextAction });
    setFeedback("");
    setNextAction("");
    setNotice("大能力评价已保存");
    await reload();
  }

  async function saveComment(review: WeeklyReview) {
    const comment = comments[review.id] ?? review.captainComment;
    if (!comment.trim()) return;
    await post(`/api/captain/weekly-reviews/${review.id}/comment`, { comment });
    setNotice("复盘评论已保存");
    await reload();
  }

  return <div className="page-stack"><PageHeader eyebrow="能力评价与管理复盘" title="成长与复盘" />{notice && <Notice message={notice} onClose={() => setNotice("")} />}
    <section className="two-column-layout development-layout">
      <form className="panel-section feedback-form" onSubmit={saveCapabilityReview}><div className="section-heading"><div><span className="eyebrow">大能力反馈</span><h2>按岗位能力树评定</h2></div></div>
        <label><span>员工</span><select value={activeEmployeeId} onChange={(event) => { setEmployeeId(event.target.value); setCapabilityId(""); }}>{data.employees.map((item) => <option key={item.id} value={item.id}>{item.name} · {item.jobTitle}</option>)}</select></label>
        <label><span>岗位大能力</span><select value={activeCapabilityId} onChange={(event) => setCapabilityId(event.target.value)}>{capabilities.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
        {activeCapability && <div className="skill-tree-compact"><strong>{activeCapability.name}</strong>{activeCapability.description && <p>{activeCapability.description}</p>}<small>下挂 {activeCapability.subskills.length} 项员工小能力</small></div>}
        <label><span>能力等级</span><select value={grade} onChange={(event) => setGrade(event.target.value as "A" | "B" | "C")}><option value="A">A · 已掌握</option><option value="B">B · 训练中</option><option value="C">C · 需加强</option></select></label>
        <label><span>具体反馈</span><textarea value={feedback} onChange={(event) => setFeedback(event.target.value)} placeholder="说明判断依据、表现和差距" /></label>
        <label><span>下一步训练动作</span><textarea value={nextAction} onChange={(event) => setNextAction(event.target.value)} placeholder="给出可执行的练习、任务或验证方式" /></label>
        <button className="primary-button" type="submit" disabled={!activeCapabilityId}><BadgeCheck size={17} />保存大能力评价</button>
      </form>
      <section className="panel-section"><div className="section-heading"><div><span className="eyebrow">评价记录</span><h2>最近大能力反馈</h2></div></div><div className="skill-review-list">{data.capabilityReviews.length ? data.capabilityReviews.map((item) => <article key={item.id}><span className={`skill-grade grade-${item.grade.toLowerCase()}`}>{item.grade}</span><div><strong>{item.employeeName} · {item.capabilityName}</strong><p>{item.feedback || "暂无具体反馈"}</p>{item.nextAction && <small>训练动作：{item.nextAction}</small>}<small>{new Date(item.updatedAt).toLocaleDateString("zh-CN")}</small></div></article>) : <Empty>还没有大能力评价</Empty>}</div></section>
    </section>
    <section className="two-column-layout review-overview">
      <section className="panel-section team-daily-review-panel"><div className="section-heading"><div><span className="eyebrow">左 · 员工日复盘</span><h2>团队成员今天的输入</h2></div><StatusPill tone={data.dailyReviews.length ? "success" : "neutral"}>{data.dailyReviews.length} 条</StatusPill></div>{data.dailyReviews.length ? <div className="team-daily-review-list">{data.dailyReviews.map((review) => <article className="team-daily-review-item" key={review.id}><div className="team-daily-review-head"><div><strong>{review.employeeName}</strong><small>{review.reviewDate} · {review.focus}</small></div><StatusPill tone="success">已提交</StatusPill></div>{review.capabilities?.length ? <div className="daily-review-capability-tags">{review.capabilities.map((item) => <div key={item.capabilityId}><strong>{item.capabilityName}</strong>{item.subskills.length > 0 && <small>小能力：{item.subskills.map((subskill) => subskill.subskillName).join("、")}</small>}{item.progressNote && <p>{item.progressNote}</p>}{item.selfGrade && <StatusPill tone={item.selfGrade === "A" ? "success" : item.selfGrade === "C" ? "danger" : "warning"}>{item.selfGrade} 自评</StatusPill>}</div>)}</div> : <p className="muted-text">本条复盘未关联岗位能力</p>}<p><b>今日结果</b>{review.result}</p>{review.blocker && <p><b>卡点</b>{review.blocker}</p>}<p><b>明日动作</b>{review.nextAction}</p></article>)}</div> : <Empty>团队成员还没有提交日复盘</Empty>}</section>
      <section className="panel-section team-weekly-review-panel"><div className="section-heading"><div><span className="eyebrow">右 · 员工周复盘</span><h2>结果、行动与船长评论</h2></div><StatusPill tone={data.weeklyReviews.length ? "success" : "neutral"}>{data.weeklyReviews.length} 条</StatusPill></div>{data.weeklyReviews.length ? <div className="captain-review-list">{data.weeklyReviews.map((review) => <article key={review.id}><div className="captain-review-head"><div><strong>{review.employeeName}</strong><span>{review.weekStart}</span></div><StatusPill tone={review.captainComment ? "success" : "warning"}>{review.captainComment ? "已评论" : "待评论"}</StatusPill></div><h3>{review.focus}</h3><p><b>结果</b>{review.result}</p><p><b>下一步</b>{review.nextAction}</p><div className="comment-editor"><input value={comments[review.id] ?? review.captainComment} onChange={(event) => setComments((current) => ({ ...current, [review.id]: event.target.value }))} placeholder="给出判断和下一步要求" /><button className="secondary-button" type="button" onClick={() => saveComment(review)}><Check size={16} />保存评论</button></div></article>)}</div> : <Empty>团队还没有周复盘</Empty>}</section>
    </section>
    <section className="panel-section team-skill-overview-panel"><div className="section-heading"><div><span className="eyebrow">成员技能总览</span><h2>选择成员，查看岗位技能树与当前水平</h2></div><StatusPill tone="neutral">{data.employees.length} 人</StatusPill></div>
      {data.employees.length ? <div className="team-skill-overview"><div className="team-skill-members">{data.employees.map((member) => { const tree = member.skillTree?.capabilities || []; const reviewed = data.capabilityReviews.filter((item) => item.employeeId === member.id).length; return <button className={`team-skill-member ${member.id === activeEmployeeId ? "active" : ""}`} key={member.id} type="button" onClick={() => { setEmployeeId(member.id); setCapabilityId(""); }}><span className="avatar avatar-light">{member.name.slice(0, 1)}</span><span><strong>{member.name}</strong><small>{member.jobTitle}</small></span><em>{reviewed}/{tree.length || 0}</em></button>; })}</div><div className="member-skill-detail"><div className="member-skill-detail-head"><div><strong>{activeEmployee?.name}</strong><span>{activeEmployee?.jobTitle} · 岗位能力树</span></div><StatusPill tone={activeReviews.length ? "success" : "warning"}>{activeReviews.length ? `${activeReviews.length} 项已评价` : "待评价"}</StatusPill></div>{capabilities.length ? <div className="skill-tree member-skill-tree">{capabilities.map((capability) => { const review = data.capabilityReviews.find((item) => item.employeeId === activeEmployeeId && item.capabilityId === capability.id); return <article className="skill-tree-branch" key={capability.id}><div className="skill-tree-capability"><ChevronRight size={15} /><strong>{capability.name}</strong><span className={`skill-grade ${review ? `grade-${review.grade.toLowerCase()}` : "grade-none"}`}>{review?.grade || "-"}</span></div>{capability.subskills.length ? <div className="skill-tree-subskills">{capability.subskills.map((subskill) => <div key={subskill.id}><span>└</span>{subskill.name}</div>)}</div> : <p className="muted-text">员工尚未添加小能力</p>}{review && <div className="skill-tree-feedback"><p>{review.feedback || "暂无反馈"}</p>{review.nextAction && <small>下一步：{review.nextAction}</small>}</div>}</article>; })}</div> : <Empty>该成员尚未设置岗位大能力</Empty>}</div></div> : <Empty>团队还没有正式成员</Empty>}
    </section>
  </div>;
}
