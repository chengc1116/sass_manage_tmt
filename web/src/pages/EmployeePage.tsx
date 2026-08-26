import { BarChart3, BrainCircuit, CalendarCheck, Check, ChevronLeft, ChevronRight, CircleGauge, ClipboardPenLine, Compass, Copy, Edit3, LayoutDashboard, Lightbulb, MessageSquareText, Plus, Save, Sparkles, Store, Target, Trash2, TrendingUp, Trophy } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { AppShell, type NavItem } from "../components/AppShell";
import { Empty, Loading, Metric, Notice, PageHeader, Progress, StatusPill } from "../components/ui";
import { api, money, percent, post } from "../lib/api";
import { useApiData } from "../lib/useApiData";
import { useAuth } from "../lib/auth";
import { captainNav } from "../lib/navigation";

const employeeNav: NavItem[] = [
  { to: "/employee/today", label: "今日工作台", icon: LayoutDashboard },
  { to: "/employee/stores", label: "店铺管理", icon: Store },
  { to: "/employee/performance", label: "我的目标", icon: Target },
  { to: "/employee/feedback", label: "主管反馈", icon: MessageSquareText },
  { to: "/employee/compass", label: "战略罗盘", icon: Compass },
  { to: "/employee/reviews", label: "日/周复盘", icon: ClipboardPenLine },
  { to: "/employee/ai", label: "AI 教练", icon: BrainCircuit },
];

type Overview = {
  user: { id: string; name: string; captainName: string; jobTitle: string; layer: string; description: string; goals: string };
  month: string;
  today: string;
  target: number;
  targetNote: string;
  actual: number;
  todayReport: Report | null;
  pendingFeedback: number;
  recentFeedback?: { id: string; title: string; priority: string; status: string; createdAt: string }[];
};
type Channel = { id?: string; channelName: string; amount: number | string };
type SalesChannel = { id: string; channelName: string; sortOrder: number; createdAt: string; updatedAt: string };
type Report = { id: string | null; reportDate: string; totalAmount: number; note: string; channels: Channel[] };
type Feedback = { id: string; title: string; content: string; priority: string; status: string; employeeResponse: string; createdAt: string; updatedAt: string };
type SkillReview = { id: string; skillName: string; grade: "A" | "B" | "C"; feedback: string; updatedAt: string };
type CompassEntry = { id: string; relationKey: string; relationName: string; status: string; objective: string; nextAction: string; dueDate: string; evidence: string; updatedAt: string };
type Review = { id: string; weekStart: string; focus: string; result: string; nextAction: string; captainComment: string; createdAt: string };
type Subskill = { id: string; capabilityId: string; name: string; description: string };
type Capability = { id: string; name: string; description: string; evaluationStandard: string; subskills: Subskill[] };
type SkillTree = { id: string; title: string; layer: string; description: string; goals: string; capabilities: Capability[] } | null;
type ReviewCapability = { capabilityId: string; capabilityName: string; subskills: { subskillId: string; subskillName: string }[]; progressNote: string; selfGrade: string };
type DailyReview = { id: string; reviewDate: string; focus: string; result: string; blocker: string; nextAction: string; createdAt: string; updatedAt: string; capabilities?: ReviewCapability[] };
type ReviewWeek = { weekStart: string; weekEnd: string; completedDays: number; totalDays: number; weeklyReviewSubmitted: boolean };
type Peer = { id: string; name: string; jobTitle: string; layer: string; target: number; actual: number; previousActual: number };
type Comparison = { previousMonth: string; previousActual: number; layer: string; peers: Peer[] };
type RoleProfile = { title: string; layer: string; description: string; goals: string; skillRequirements: string[] } | null;
type GrowthCell = { cellIndex: number; checked: boolean };

const growthGroups = [
  ["战略位置", "理解公司、品牌、品类和渠道战略"],
  ["目标结果", "年度、季度、月度和周目标清晰"],
  ["协同关系", "与七类协作对象真实发生连接"],
  ["方法沉淀", "把经验变成模板、SOP和检查表"],
  ["成长回报", "能力、机会和贡献形成正向回报"],
] as const;

export function EmployeePage({ view }: { view: "today" | "stores" | "performance" | "feedback" | "compass" | "reviews" | "ai" }) {
  const { user } = useAuth();
  const isCaptain = user?.role === "captain";
  return <AppShell roleLabel={isCaptain ? "船长工作台" : "员工工作台"} nav={isCaptain ? captainNav : employeeNav}>{view === "today" ? <TodayView /> : view === "stores" ? <StoreManagementView /> : view === "performance" ? <PerformanceView /> : view === "feedback" ? <FeedbackView /> : view === "compass" ? <CompassView /> : view === "reviews" ? <ReviewsView /> : <AiCoachView />}</AppShell>;
}

function TodayView() {
  const { data, loading, error, reload } = useApiData<Overview>("/api/employee/overview");
  if (loading) return <Loading />;
  if (!data) return <Empty>{error}</Empty>;
  const rate = percent(data.actual, data.target);
  return (
    <div className="page-stack">
      <PageHeader eyebrow={`${data.user.jobTitle} · ${data.user.captainName}团队`} title={`${data.user.name}，今天要完成什么？`} />
      <section className="employee-hero-band">
        <div><span>本月目标进度</span><strong>¥{money(data.actual)} <small>/ ¥{money(data.target)}</small></strong><Progress value={rate} /><p>{rate}% 已完成，剩余 ¥{money(Math.max(0, data.target - data.actual))}</p></div>
        <div className="today-state"><CalendarCheck size={24} /><span>今日填报</span><strong>{data.todayReport ? `¥${money(data.todayReport.totalAmount)}` : "待完成"}</strong><small>{data.today}</small></div>
      </section>
      <MonthlySalesPlan month={data.month} today={data.today} target={data.target} actual={data.actual} note={data.targetNote} />
      <section className="metrics-grid metrics-grid-three">
        <Metric label="月度完成率" value={`${rate}%`} hint={data.targetNote || "按每日经营数据自动汇总"} tone="teal" />
        <Metric label="待处理反馈" value={`${data.pendingFeedback} 条`} hint="确认主管要求并提交结果" tone="gold" />
        <Metric label="岗位坐标" value={data.user.jobTitle} hint={data.user.goals || "岗位目标待补充"} />
      </section>
      <section className="two-column-layout today-columns">
        <DailyReportForm date={data.today} report={data.todayReport} afterSave={reload} />
        <section className="panel-section">
          <div className="section-heading"><div><span className="eyebrow">主管反馈</span><h2>最近需要处理</h2></div></div>
          <div className="feedback-list compact-feedback">{data.recentFeedback?.length ? data.recentFeedback.map((item) => <article className="feedback-item" key={item.id}><div><StatusPill tone={item.status === "done" ? "success" : item.priority === "high" ? "danger" : "warning"}>{item.status === "done" ? "已完成" : item.status === "acknowledged" ? "已确认" : "待处理"}</StatusPill></div><h3>{item.title}</h3><small>{new Date(item.createdAt).toLocaleDateString("zh-CN")}</small></article>) : <Empty>当前没有待处理反馈</Empty>}</div>
        </section>
      </section>
    </div>
  );
}

function MonthlySalesPlan({ month, today, target, actual, note }: { month: string; today: string; target: number; actual: number; note: string }) {
  const [year, monthNumber] = month.split("-").map(Number);
  const daysInMonth = year && monthNumber ? new Date(year, monthNumber, 0).getDate() : 30;
  const currentDay = Math.min(Math.max(Number(today.slice(8, 10)) || 1, 1), daysInMonth);
  const dailyPlan = target / daysInMonth;
  const expected = dailyPlan * currentDay;
  const paceRate = expected > 0 ? Math.round((actual / expected) * 100) : 0;
  const ahead = actual - expected;
  const planProgress = percent(actual, target);

  return <section className="panel-section monthly-plan">
    <div className="section-heading"><div><span className="eyebrow">月度销售额计划</span><h2>{month} 目标拆解</h2></div><span className={`plan-status ${ahead >= 0 ? "on-track" : "behind"}`}>{ahead >= 0 ? "按计划推进" : "需要加速"}</span></div>
    <div className="monthly-plan-progress"><div><span>月度完成率</span><strong>{planProgress}%</strong></div><Progress value={planProgress} /><p>截至 {currentDay} 日，按日历进度应完成 ¥{money(expected)}，当前{ahead >= 0 ? `领先 ¥${money(ahead)}` : `落后 ¥${money(Math.abs(ahead))}`}。</p></div>
    <div className="monthly-plan-grid">
      <Metric label="月度销售目标" value={`¥${money(target)}`} hint={note || "船长尚未补充目标说明"} tone="teal" />
      <Metric label="每日计划额" value={`¥${money(dailyPlan)}`} hint={`按 ${daysInMonth} 天平均拆解`} />
      <Metric label="截至今日应完成" value={`¥${money(expected)}`} hint={`第 ${currentDay} / ${daysInMonth} 天`} />
      <Metric label="当前销售额" value={`¥${money(actual)}`} hint={paceRate ? `达成今日应有进度的 ${paceRate}%` : "暂无销售记录"} tone={ahead >= 0 ? "teal" : "gold"} />
    </div>
  </section>;
}

function DailyReportForm({ date, report, afterSave }: { date: string; report?: Report | null; afterSave: () => Promise<void> }) {
  const { data: channelData } = useApiData<{ channels: SalesChannel[] }>("/api/employee/sales-channels");
  const [channels, setChannels] = useState<Channel[]>(report?.channels.length ? report.channels : [{ channelName: "", amount: "" }]);
  const [note, setNote] = useState(report?.note || "");
  const [notice, setNotice] = useState("");
  const reportDate = report?.reportDate || date;
  const editing = Boolean(report?.id);
  const total = channels.reduce((sum, item) => sum + Number(item.amount || 0), 0);

  useEffect(() => {
    setChannels(report?.channels.length ? report.channels : channelData?.channels.length ? channelData.channels.map((channel) => ({ channelName: channel.channelName, amount: "" })) : [{ channelName: "", amount: "" }]);
    setNote(report?.note || "");
  }, [report, channelData]);

  function update(index: number, key: "channelName" | "amount", value: string) {
    setChannels((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, [key]: value } : item));
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    await post("/api/employee/reports", { reportDate, channels, note });
    setNotice(editing ? "日销数据已更新" : "今日经营数据已保存");
    await afterSave();
  }

  const channelOptions = Array.from(new Set([...(channelData?.channels.map((item) => item.channelName) || []), ...channels.map((item) => item.channelName).filter(Boolean)]));

  return <form className="panel-section daily-form" onSubmit={submit}><div className="section-heading"><div><span className="eyebrow">{editing ? "编辑历史日销" : "快速填报"}</span><h2>{editing ? `${reportDate} 渠道销售` : "今日渠道销售"}</h2><small className="section-caption">渠道名称来自店铺管理，未产生销售的渠道可留空</small></div><strong className="daily-total">¥{money(total)}</strong></div>{notice && <Notice message={notice} onClose={() => setNotice("")} />}
    <div className="channel-editor">{channels.map((channel, index) => <div className="channel-row" key={`${channel.channelName}-${index}`}><select aria-label={`渠道${index + 1}`} value={channel.channelName} onChange={(event) => update(index, "channelName", event.target.value)} required><option value="">选择销售渠道</option>{channelOptions.map((channelName) => <option value={channelName} key={channelName}>{channelName}</option>)}</select><input aria-label={`渠道${index + 1}金额`} type="number" min="0" step="0.01" placeholder="销售额（无销售可留空）" value={channel.amount} onChange={(event) => update(index, "amount", event.target.value)} /><button type="button" aria-label="删除渠道" onClick={() => setChannels((current) => current.filter((_, itemIndex) => itemIndex !== index))} disabled={channels.length === 1}><Trash2 size={17} /></button></div>)}</div>
    <button className="inline-add" type="button" onClick={() => setChannels((current) => [...current, { channelName: "", amount: "" }])}><Plus size={16} />添加渠道</button>
    <label><span>{editing ? "日销说明" : "今日说明"}</span><textarea placeholder="异常、进展或需要支持的问题" value={note} onChange={(event) => setNote(event.target.value)} /></label>
    <button className="primary-button" type="submit"><Save size={17} />{editing ? "更新日销数据" : "保存今日数据"}</button>
  </form>;
}

function StoreManagementView() {
  const { data, loading, error, reload } = useApiData<{ channels: SalesChannel[] }>("/api/employee/sales-channels");
  const [channelName, setChannelName] = useState("");
  const [editing, setEditing] = useState<SalesChannel | null>(null);
  const [notice, setNotice] = useState<{ message: string; kind: "success" | "error" } | null>(null);

  if (loading) return <Loading />;
  if (!data) return <Empty>{error}</Empty>;

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    try {
      if (editing) await post(`/api/employee/sales-channels/${editing.id}`, { channelName }, "PATCH");
      else await post("/api/employee/sales-channels", { channelName });
      setNotice({ message: editing ? "渠道名称已更新" : "销售渠道已添加，今日销售将自动显示", kind: "success" });
      setChannelName("");
      setEditing(null);
      await reload();
    } catch (reason) {
      setNotice({ message: reason instanceof Error ? reason.message : "保存渠道失败", kind: "error" });
    }
  }

  async function archive(channel: SalesChannel) {
    try {
      await api(`/api/employee/sales-channels/${channel.id}`, { method: "DELETE" });
      if (editing?.id === channel.id) {
        setEditing(null);
        setChannelName("");
      }
      setNotice({ message: `${channel.channelName} 已停用，历史日销数据仍会保留`, kind: "success" });
      await reload();
    } catch (reason) {
      setNotice({ message: reason instanceof Error ? reason.message : "停用渠道失败", kind: "error" });
    }
  }

  function edit(channel: SalesChannel) {
    setEditing(channel);
    setChannelName(channel.channelName);
    setNotice(null);
  }

  return <div className="page-stack">
    <PageHeader eyebrow="销售渠道基础设置" title="店铺管理" />
    {notice && <Notice message={notice.message} kind={notice.kind} onClose={() => setNotice(null)} />}
    <section className="store-layout">
      <form className="panel-section store-form" onSubmit={submit}>
        <div className="section-heading"><div><span className="eyebrow">{editing ? "编辑渠道" : "新增渠道"}</span><h2>{editing ? editing.channelName : "添加销售渠道"}</h2></div><Store size={22} /></div>
        <label><span>渠道名称</span><input aria-label="渠道名称" maxLength={60} placeholder="例如：抖音旗舰店、天猫、私域" value={channelName} onChange={(event) => setChannelName(event.target.value)} required /></label>
        <p className="form-hint">添加后会自动出现在“今日渠道销售”中，每天只需填写对应销售额。</p>
        <div className="row-actions"><button className="primary-button" type="submit"><Save size={17} />{editing ? "保存修改" : "添加渠道"}</button>{editing && <button className="secondary-button" type="button" onClick={() => { setEditing(null); setChannelName(""); }}>取消编辑</button>}</div>
      </form>
      <section className="panel-section store-list-panel">
        <div className="section-heading"><div><span className="eyebrow">已启用渠道</span><h2>{data.channels.length} 个销售渠道</h2></div></div>
        {data.channels.length ? <div className="store-list">{data.channels.map((channel, index) => <article key={channel.id}><span className="store-index">{index + 1}</span><div><strong>{channel.channelName}</strong><small>将自动带入每日销售填报</small></div><div className="row-actions"><button className="icon-text-button" type="button" onClick={() => edit(channel)}><Edit3 size={16} />编辑</button><button className="icon-text-button danger-action" type="button" onClick={() => archive(channel)}><Trash2 size={16} />停用</button></div></article>)}</div> : <Empty>还没有销售渠道，请先添加一个店铺或渠道</Empty>}
      </section>
    </section>
  </div>;
}

function PerformanceView() {
  const [calendarMonth, setCalendarMonth] = useState(todayInputDate().slice(0, 7));
  const [editingReport, setEditingReport] = useState<Report | null>(null);
  const { data, loading, error, reload } = useApiData<Overview & { reports: Report[]; dailySeries: Report[]; calendarPeriod: { month: string; start: string; end: string; days: number; total: number; maxDaily: number; reportedDays: number }; comparison: Comparison }>(`/api/employee/performance?month=${calendarMonth}`);
  if (loading) return <Loading />;
  if (!data) return <Empty>{error}</Empty>;
  const rate = percent(data.actual, data.target);
  const previousActual = data.comparison.previousActual;
  const monthOverMonth = previousActual > 0 ? Math.round(((data.actual - previousActual) / previousActual) * 100) : null;
  const salesRanking = [...data.comparison.peers].sort((a, b) => b.actual - a.actual);
  const achievementRanking = [...data.comparison.peers].sort((a, b) => percent(b.actual, b.target) - percent(a.actual, a.target));
  return <div className="page-stack"><PageHeader eyebrow={`${data.month} 经营结果`} title="我的目标" />
    <section className="target-banner"><div><CircleGauge size={26} /><span>完成率</span><strong>{rate}%</strong></div><div><span>本月累计</span><strong>¥{money(data.actual)}</strong></div><div><span>月度目标</span><strong>¥{money(data.target)}</strong></div><div><span>剩余差距</span><strong>¥{money(Math.max(0, data.target - data.actual))}</strong></div></section>
    <section className="metrics-grid comparison-metrics">
      <Metric label={`${data.comparison.previousMonth} 销售额`} value={`¥${money(previousActual)}`} hint="上月同期口径为整月累计" />
      <Metric label="月度环比" value={monthOverMonth === null ? "新增长" : `${monthOverMonth >= 0 ? "+" : ""}${monthOverMonth}%`} hint="本月累计相对上月累计" tone={monthOverMonth !== null && monthOverMonth < 0 ? "gold" : "teal"} />
      <Metric label="销售额排名" value={`第 ${salesRanking.findIndex((peer) => peer.id === data.user.id) + 1} 名`} hint={`${data.comparison.layer} · ${salesRanking.length} 人`} />
      <Metric label="目标达成率排名" value={`第 ${achievementRanking.findIndex((peer) => peer.id === data.user.id) + 1} 名`} hint="同层级目标完成率对标" tone="teal" />
    </section>
    <section className="panel-section peer-comparison">
      <div className="section-heading"><div><span className="eyebrow">同级员工对标</span><h2>{data.comparison.layer}经营排名</h2></div><StatusPill tone="neutral">{data.comparison.peers.length} 人</StatusPill></div>
      <div className="ranking-columns">
        <RankingList title="销售额排名" icon="sales" peers={salesRanking} employeeId={data.user.id} />
        <RankingList title="目标达成率排名" icon="rate" peers={achievementRanking} employeeId={data.user.id} />
      </div>
    </section>
    <SalesCalendar data={data.dailySeries} period={data.calendarPeriod} today={data.today} month={calendarMonth} onMonthChange={(month) => { setCalendarMonth(month); setEditingReport(null); }} onEdit={(report) => { setEditingReport(report); window.scrollTo({ top: document.body.scrollHeight, behavior: "smooth" }); }} />
    <DailyReportForm date={data.today} report={editingReport} afterSave={async () => { setEditingReport(null); await reload(); }} />
  </div>;
}

const calendarWeekdays = ["一", "二", "三", "四", "五", "六", "日"];

function shiftMonth(month: string, offset: number) {
  const [year, monthNumber] = month.split("-").map(Number);
  const date = new Date(Date.UTC(year, monthNumber - 1 + offset, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

function SalesCalendar({ data, period, today, month, onMonthChange, onEdit }: { data: Report[]; period: { month: string; start: string; end: string; days: number; total: number; maxDaily: number; reportedDays: number }; today: string; month: string; onMonthChange: (month: string) => void; onEdit: (report: Report) => void }) {
  const [year, monthNumber] = period.month.split("-").map(Number);
  const firstWeekday = (new Date(Date.UTC(year, monthNumber - 1, 1)).getUTCDay() + 6) % 7;
  const cells = [...Array.from({ length: firstWeekday }, () => null), ...data];
  while (cells.length % 7) cells.push(null);

  function heatLevel(report: Report) {
    if (!report.id || report.totalAmount <= 0 || period.maxDaily <= 0) return 0;
    const ratio = report.totalAmount / period.maxDaily;
    if (ratio >= 0.75) return 4;
    if (ratio >= 0.5) return 3;
    if (ratio >= 0.25) return 2;
    return 1;
  }

  return <section className="panel-section sales-calendar-panel">
    <div className="section-heading calendar-heading"><div><span className="eyebrow">按天日销</span><h2>月度销售日历</h2><small className="section-caption">{period.month} 共填报 {period.reportedDays} 天，月度合计 ¥{money(period.total)}；颜色越深代表当日销售额越高</small></div><div className="calendar-month-control"><button type="button" aria-label="上一个月" onClick={() => onMonthChange(shiftMonth(month, -1))}><ChevronLeft size={18} /></button><label><span>查看月份</span><input aria-label="查看月份" type="month" value={month} onChange={(event) => event.target.value && onMonthChange(event.target.value)} /></label><button type="button" aria-label="下一个月" onClick={() => onMonthChange(shiftMonth(month, 1))}><ChevronRight size={18} /></button></div></div>
    <div className="sales-calendar-legend"><span>少</span>{[1, 2, 3, 4].map((level) => <i className={`heat-${level}`} key={level} />)}<span>多</span></div>
    <div className="sales-calendar" role="grid" aria-label={`${period.month} 日销日历`}>
      {calendarWeekdays.map((weekday) => <div className="calendar-weekday" role="columnheader" key={weekday}>周{weekday}</div>)}
      {cells.map((report, index) => report ? <button type="button" role="gridcell" aria-label={`${report.reportDate}${report.id ? `，销售额${money(report.totalAmount)}元，点击编辑` : "，未填报"}`} className={`calendar-day heat-${heatLevel(report)} ${report.reportDate === today ? "calendar-today" : ""} ${report.id ? "calendar-reported" : ""}`} key={report.reportDate} onClick={() => report.id && onEdit(report)} disabled={!report.id}><span className="calendar-date-number">{Number(report.reportDate.slice(8))}</span>{report.id ? <><strong>¥{money(report.totalAmount)}</strong><small>{report.channels.length} 个渠道</small><em>编辑</em></> : <small>未填报</small>}</button> : <div className="calendar-day calendar-blank" role="presentation" key={`blank-${index}`} />)}
    </div>
  </section>;
}

function RankingList({ title, icon, peers, employeeId }: { title: string; icon: "sales" | "rate"; peers: Peer[]; employeeId: string }) {
  return <section className="ranking-list"><header>{icon === "sales" ? <BarChart3 size={19} /> : <Trophy size={19} />}<h3>{title}</h3></header>{peers.map((peer, index) => <article className={peer.id === employeeId ? "current" : ""} key={peer.id}><span className="rank-number">{index + 1}</span><div><strong>{peer.name}{peer.id === employeeId && <small>我</small>}</strong><span>{peer.jobTitle}</span></div><div className="rank-value"><strong>{icon === "sales" ? `¥${money(peer.actual)}` : `${percent(peer.actual, peer.target)}%`}</strong><span>目标 ¥{money(peer.target)}</span></div></article>)}</section>;
}

function FeedbackView() {
  const { data, loading, error, reload } = useApiData<{ feedback: Feedback[]; skillReviews: SkillReview[]; role: RoleProfile }>("/api/employee/feedback");
  const [response, setResponse] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState("");
  if (loading) return <Loading />;
  if (!data) return <Empty>{error}</Empty>;

  async function update(item: Feedback, status: "acknowledged" | "done") {
    await post(`/api/employee/feedback/${item.id}`, { status, response: response[item.id] || item.employeeResponse });
    setNotice(status === "done" ? "反馈已完成" : "已确认收到反馈");
    await reload();
  }

  const requirements = data.role?.skillRequirements?.length ? data.role.skillRequirements : data.skillReviews.map((item) => item.skillName);
  const reviewMap = new Map(data.skillReviews.map((item) => [item.skillName, item]));

  return <div className="page-stack"><PageHeader eyebrow="主管要求与处理结果" title="主管反馈" />{notice && <Notice message={notice} onClose={() => setNotice("")} />}
    <section className="panel-section skill-workbench"><div className="section-heading"><div><span className="eyebrow">岗位能力地图</span><h2>{data.role?.title || "当前岗位"} · 技能要求与航海技能树</h2></div><StatusPill tone="teal">{requirements.length} 项能力</StatusPill></div>
      {data.role && <p className="skill-role-summary">{data.role.description} 当前岗位目标：{data.role.goals}</p>}
      {requirements.length ? <div className="skill-tree-grid">{requirements.map((skill, index) => { const review = reviewMap.get(skill); const grade = review?.grade || ""; return <article className={`skill-node skill-node-${grade.toLowerCase() || "locked"}`} key={`${skill}-${index}`}><div className="skill-node-top"><span>技能 {index + 1}</span><strong>{skill}</strong><StatusPill tone={grade === "A" ? "success" : grade === "B" ? "warning" : grade === "C" ? "danger" : "neutral"}>{grade ? `${grade} · ${grade === "A" ? "已掌握" : grade === "B" ? "训练中" : "待突破"}` : "待评价"}</StatusPill></div><Progress value={grade === "A" ? 100 : grade === "B" ? 66 : grade === "C" ? 33 : 10} /><p>{review?.feedback || "等待船长评价，并在实际工作中提交证据。"}</p></article>; })}</div> : <Empty>当前岗位还没有技能要求</Empty>}
    </section>
    <section className="panel-section"><div className="section-heading"><div><span className="eyebrow">船长评价记录</span><h2>最近技能反馈</h2></div></div>{data.skillReviews.length ? <div className="skill-review-list">{data.skillReviews.map((item) => <article key={item.id}><span className={`skill-grade grade-${item.grade.toLowerCase()}`}>{item.grade}</span><div><strong>{item.skillName}</strong><p>{item.feedback || "暂无具体反馈"}</p><small>{new Date(item.updatedAt).toLocaleDateString("zh-CN")}</small></div></article>)}</div> : <Empty>船长还没有提交技能评价</Empty>}</section>
    <section className="feedback-board">{data.feedback.map((item) => <article className={`feedback-detail ${item.priority === "high" ? "feedback-high" : ""}`} key={item.id}><div className="feedback-detail-head"><div><StatusPill tone={item.status === "done" ? "success" : item.priority === "high" ? "danger" : "warning"}>{item.status === "done" ? "已完成" : item.status === "acknowledged" ? "处理中" : "待确认"}</StatusPill><small>{new Date(item.createdAt).toLocaleString("zh-CN")}</small></div><MessageSquareText size={20} /></div><h2>{item.title}</h2><p>{item.content}</p><label><span>我的处理说明</span><textarea value={response[item.id] ?? item.employeeResponse} onChange={(event) => setResponse((current) => ({ ...current, [item.id]: event.target.value }))} placeholder="写下处理计划或完成结果" /></label><div className="row-actions">{item.status === "pending" && <button className="secondary-button" type="button" onClick={() => update(item, "acknowledged")}><Check size={17} />确认收到</button>}{item.status !== "done" && <button className="primary-button" type="button" onClick={() => update(item, "done")}><Check size={17} />标记完成</button>}</div></article>)}</section>
  </div>;
}

function CompassView() {
  const { data, loading, error, reload } = useApiData<{ entries: CompassEntry[]; growthCells: GrowthCell[] }>("/api/employee/compass");
  const [selectedId, setSelectedId] = useState("");
  const [draft, setDraft] = useState<CompassEntry | null>(null);
  const [notice, setNotice] = useState("");
  const selected = useMemo(() => draft || data?.entries.find((entry) => entry.id === selectedId) || data?.entries[0] || null, [data, selectedId, draft]);
  if (loading) return <Loading />;
  if (!data || !selected) return <Empty>{error || "没有罗盘数据"}</Empty>;

  function choose(entry: CompassEntry) {
    setSelectedId(entry.id);
    setDraft({ ...entry });
  }

  async function save() {
    if (!selected) return;
    await post(`/api/employee/compass/${selected.id}`, selected);
    setNotice("战略关系已更新");
    setDraft(null);
    await reload();
  }

  async function toggleCell(cellIndex: number) {
    const cell = data?.growthCells.find((item) => item.cellIndex === cellIndex);
    if (!cell) return;
    await post("/api/employee/growth-cells", { cellIndex, checked: !cell.checked });
    await reload();
  }

  function update(key: keyof CompassEntry, value: string) {
    if (!selected) return;
    setDraft({ ...selected, [key]: value });
  }

  return <div className="page-stack"><PageHeader eyebrow="个人协同与行动" title="战略罗盘" />{notice && <Notice message={notice} onClose={() => setNotice("")} />}
    <section className="compass-layout"><nav className="compass-nav">{data.entries.map((entry) => <button type="button" key={entry.id} className={entry.id === selected.id ? "active" : ""} onClick={() => choose(entry)}><span>{entry.relationName}</span><StatusPill tone={entry.status === "已沉淀" ? "success" : entry.status === "需校准" ? "danger" : entry.status === "运行中" ? "teal" : "neutral"}>{entry.status}</StatusPill></button>)}</nav>
    <section className="panel-section compass-editor"><div className="section-heading"><div><span className="eyebrow">当前连接对象</span><h2>{selected.relationName}</h2></div></div><div className="form-grid"><label><span>当前状态</span><select value={selected.status} onChange={(event) => update("status", event.target.value)}><option>未开始</option><option>对齐中</option><option>运行中</option><option>需校准</option><option>已沉淀</option></select></label><label><span>截止时间</span><input type="date" value={selected.dueDate} onChange={(event) => update("dueDate", event.target.value)} /></label><label className="wide"><span>本周期目标</span><textarea value={selected.objective} onChange={(event) => update("objective", event.target.value)} /></label><label className="wide"><span>下一步动作</span><textarea value={selected.nextAction} onChange={(event) => update("nextAction", event.target.value)} /></label><label className="wide"><span>结果或证据</span><textarea value={selected.evidence} onChange={(event) => update("evidence", event.target.value)} /></label></div><button className="primary-button" type="button" onClick={save}><Save size={17} />保存关系进展</button></section></section>
    <GrowthGrid cells={data.growthCells} onToggle={toggleCell} />
  </div>;
}

function GrowthGrid({ cells, onToggle }: { cells: GrowthCell[]; onToggle: (cellIndex: number) => Promise<void> }) {
  const completed = cells.filter((cell) => cell.checked).length;
  return <section className="panel-section growth-grid-panel"><div className="section-heading"><div><span className="eyebrow">个人 100 格成长网格</span><h2>把战略动作变成可验证的成长记录</h2></div><strong className="growth-count">{completed} / 100</strong></div><div className="growth-groups">{growthGroups.map(([name, description], groupIndex) => <article key={name}><div><strong>{name}</strong><span>{description}</span></div><div className="growth-cells">{Array.from({ length: 20 }, (_, index) => { const cellIndex = groupIndex * 20 + index; const cell = cells[cellIndex]; return <button className={`growth-cell ${cell?.checked ? "checked" : ""}`} type="button" key={cellIndex} aria-label={`${name}第${index + 1}格`} aria-pressed={Boolean(cell?.checked)} onClick={() => onToggle(cellIndex)}>{cell?.checked ? "✓" : index + 1}</button>; })}</div></article>)}</div></section>;
}

function ReviewsView() {
  const today = todayInputDate();
  const { data, loading, error, reload } = useApiData<{ reviews: Review[]; dailyReviews: DailyReview[]; currentWeek: ReviewWeek }>("/api/employee/reviews");
  const { data: skillData, loading: skillLoading, reload: reloadSkills } = useApiData<{ skillTree: SkillTree }>("/api/employee/skills");
  const [dailyForm, setDailyForm] = useState({ reviewDate: today, focus: "", result: "", blocker: "", nextAction: "", capabilities: [] as { capabilityId: string; subskillIds: string[]; progressNote: string; selfGrade: string }[] });
  const [form, setForm] = useState({ weekStart: today, focus: "", result: "", nextAction: "" });
  const [notice, setNotice] = useState("");
  useEffect(() => {
    const saved = data?.dailyReviews.find((review) => review.reviewDate === dailyForm.reviewDate);
    setDailyForm((current) => ({
      ...current,
      focus: saved?.focus || "",
      result: saved?.result || "",
      blocker: saved?.blocker || "",
      nextAction: saved?.nextAction || "",
      capabilities: saved?.capabilities?.map((item) => ({ capabilityId: item.capabilityId, subskillIds: item.subskills.map((subskill) => subskill.subskillId), progressNote: item.progressNote || "", selfGrade: item.selfGrade || "" })) || [],
    }));
  }, [data, dailyForm.reviewDate]);
  if (loading || skillLoading) return <Loading />;
  if (!data) return <Empty>{error}</Empty>;
  const skillTree = skillData?.skillTree;
  const weekDays = weekDates(data.currentWeek.weekStart);
  const dailyReviewMap = new Map(data.dailyReviews.map((review) => [review.reviewDate, review]));
  const savedDailyReview = dailyReviewMap.get(dailyForm.reviewDate);
  function updateCapability(capabilityId: string, patch: Partial<{ subskillIds: string[]; progressNote: string; selfGrade: string }>) {
    setDailyForm((current) => {
      const existing = current.capabilities.find((item) => item.capabilityId === capabilityId);
      if (existing) return { ...current, capabilities: current.capabilities.map((item) => item.capabilityId === capabilityId ? { ...item, ...patch } : item) };
      return { ...current, capabilities: [...current.capabilities, { capabilityId, subskillIds: [], progressNote: "", selfGrade: "", ...patch }] };
    });
  }
  function toggleCapability(capabilityId: string, checked: boolean) {
    if (checked) updateCapability(capabilityId, {});
    else setDailyForm((current) => ({ ...current, capabilities: current.capabilities.filter((item) => item.capabilityId !== capabilityId) }));
  }
  function toggleSubskill(capabilityId: string, subskillId: string, checked: boolean) {
    const selected = dailyForm.capabilities.find((item) => item.capabilityId === capabilityId)?.subskillIds || [];
    updateCapability(capabilityId, { subskillIds: checked ? [...new Set([...selected, subskillId])] : selected.filter((id) => id !== subskillId) });
  }
  async function addSubskill(capability: Capability) {
    const name = window.prompt(`在“${capability.name}”下新增小能力名称`);
    if (!name?.trim()) return;
    const description = window.prompt("小能力说明（可选）") || "";
    await post("/api/employee/subskills", { capabilityId: capability.id, name: name.trim(), description });
    setNotice("小能力已添加");
    await reloadSkills();
  }
  async function submitDaily(event: React.FormEvent) {
    event.preventDefault();
    if (!dailyForm.capabilities.length) {
      setNotice("请至少关联一个岗位大能力");
      return;
    }
    await post("/api/employee/daily-reviews", dailyForm);
    setNotice("日复盘已保存");
    await reload();
  }
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    await post("/api/employee/reviews", form);
    setNotice("本周复盘已保存");
    setForm((current) => ({ ...current, focus: "", result: "", nextAction: "" }));
    await reload();
  }
  return <div className="page-stack"><PageHeader eyebrow="把每天的行动沉淀成每周的进步" title="日复盘与周复盘" />{notice && <Notice message={notice} onClose={() => setNotice("")} />}
    <section className="two-column-layout review-overview">
      <form className="panel-section review-form" onSubmit={submitDaily}><div className="section-heading"><div><span className="eyebrow">今天记录</span><h2>日复盘</h2></div><StatusPill tone={savedDailyReview ? "success" : "warning"}>{savedDailyReview ? "已保存" : "待完成"}</StatusPill></div><label><span>复盘日期</span><input type="date" min={data.currentWeek.weekStart} max={today} value={dailyForm.reviewDate} onChange={(event) => setDailyForm({ reviewDate: event.target.value, focus: "", result: "", blocker: "", nextAction: "", capabilities: [] })} /></label><label><span>今日重点</span><textarea value={dailyForm.focus} onChange={(event) => setDailyForm({ ...dailyForm, focus: event.target.value })} placeholder="今天最重要的工作是什么" required /></label><label><span>今日结果</span><textarea value={dailyForm.result} onChange={(event) => setDailyForm({ ...dailyForm, result: event.target.value })} placeholder="完成了什么，产生了什么结果" required /></label><label><span>遇到的卡点</span><textarea value={dailyForm.blocker} onChange={(event) => setDailyForm({ ...dailyForm, blocker: event.target.value })} placeholder="没有卡点可填写无" /></label><label><span>明日行动</span><textarea value={dailyForm.nextAction} onChange={(event) => setDailyForm({ ...dailyForm, nextAction: event.target.value })} placeholder="明天准备推进什么" required /></label>
        <div className="review-capability-picker"><div className="section-heading"><div><span className="eyebrow">岗位 → 大能力 → 小能力</span><h3>本次关联岗位能力</h3></div><small>至少选择一个大能力</small></div>{skillTree?.capabilities?.length ? skillTree.capabilities.map((capability) => { const selected = dailyForm.capabilities.find((item) => item.capabilityId === capability.id); return <article className="review-capability-item" key={capability.id}><label className="checkbox-row"><input type="checkbox" checked={Boolean(selected)} onChange={(event) => toggleCapability(capability.id, event.target.checked)} /><span><strong>{capability.name}</strong>{capability.description && <small>{capability.description}</small>}</span></label>{selected && <div className="review-capability-detail"><div className="review-subskill-list">{capability.subskills.map((subskill) => <label className="checkbox-row" key={subskill.id}><input type="checkbox" checked={selected.subskillIds.includes(subskill.id)} onChange={(event) => toggleSubskill(capability.id, subskill.id, event.target.checked)} /><span>{subskill.name}</span></label>)}<button className="text-button" type="button" onClick={() => addSubskill(capability)}><Plus size={15} />新增小能力</button></div><textarea value={selected.progressNote} onChange={(event) => updateCapability(capability.id, { progressNote: event.target.value })} placeholder="这项大能力今天有什么进步或问题？" /><select value={selected.selfGrade} onChange={(event) => updateCapability(capability.id, { selfGrade: event.target.value })}><option value="">员工自评（可选）</option><option value="A">A · 已掌握</option><option value="B">B · 训练中</option><option value="C">C · 需加强</option></select></div>}</article>; }) : <Empty>当前岗位还没有配置大能力，请联系船长。</Empty>}</div>
        <button className="primary-button" type="submit"><Save size={17} />保存日复盘</button></form>
      <section className="panel-section review-week-summary"><div className="section-heading"><div><span className="eyebrow">本周进度</span><h2>这一周的复盘情况</h2></div><strong className="review-week-count">{data.currentWeek.completedDays} / {data.currentWeek.totalDays} 天</strong></div><Progress value={(data.currentWeek.completedDays / data.currentWeek.totalDays) * 100} /><div className="daily-review-list">{weekDays.map(({ date, label }) => { const review = dailyReviewMap.get(date); return <article className={`daily-review-item ${review ? "daily-review-complete" : ""}`} key={date}><div><strong>{label}</strong><small>{date.slice(5)}</small></div><StatusPill tone={review ? "success" : "neutral"}>{review ? "已完成" : "未填写"}</StatusPill>{review && <p>{review.result}</p>}</article>; })}</div><div className="weekly-review-status"><span>本周周复盘</span><StatusPill tone={data.currentWeek.weeklyReviewSubmitted ? "success" : "warning"}>{data.currentWeek.weeklyReviewSubmitted ? "已提交" : "待提交"}</StatusPill></div></section>
    </section>
    <section className="two-column-layout"><form className="panel-section review-form" onSubmit={submit}><div className="section-heading"><div><span className="eyebrow">本周总结</span><h2>提交周复盘</h2></div></div><label><span>周起始日</span><input type="date" value={form.weekStart} onChange={(event) => setForm({ ...form, weekStart: event.target.value })} /></label><label><span>本周重点</span><textarea value={form.focus} onChange={(event) => setForm({ ...form, focus: event.target.value })} required /></label><label><span>产生的结果</span><textarea value={form.result} onChange={(event) => setForm({ ...form, result: event.target.value })} required /></label><label><span>下一步行动</span><textarea value={form.nextAction} onChange={(event) => setForm({ ...form, nextAction: event.target.value })} required /></label><button className="primary-button" type="submit"><Save size={17} />保存周复盘</button></form>
    <section className="review-history">{data.reviews.length ? data.reviews.map((review) => <article className="review-card" key={review.id}><div><StatusPill tone="neutral">{review.weekStart}</StatusPill><CalendarCheck size={18} /></div><h2>{review.focus}</h2><p><strong>结果</strong>{review.result}</p><p><strong>下一步</strong>{review.nextAction}</p>{review.captainComment && <blockquote><span>船长评论</span>{review.captainComment}</blockquote>}</article>) : <Empty>还没有周复盘记录</Empty>}</section></section>
  </div>;
}

function todayInputDate() {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function weekDates(weekStart: string) {
  const [year, month, day] = weekStart.split("-").map(Number);
  const monday = new Date(Date.UTC(year, month - 1, day));
  return Array.from({ length: 7 }, (_, index) => {
    const date = new Date(monday);
    date.setUTCDate(monday.getUTCDate() + index);
    return { date: date.toISOString().slice(0, 10), label: ["周一", "周二", "周三", "周四", "周五", "周六", "周日"][index] };
  });
}

type AiData = { overview: Overview; comparison: Comparison; skillReviews: { skillName: string; grade: "A" | "B" | "C"; feedback: string }[]; pendingFeedback: { title: string; content: string; priority: string }[]; role: RoleProfile };

function AiCoachView() {
  const { data, loading, error } = useApiData<AiData>("/api/employee/ai");
  const [question, setQuestion] = useState("");
  const [notice, setNotice] = useState("");
  if (loading) return <Loading />;
  if (!data) return <Empty>{error}</Empty>;

  const { overview, comparison } = data;
  const rate = percent(overview.actual, overview.target);
  const salesRanking = [...comparison.peers].sort((a, b) => b.actual - a.actual);
  const leader = salesRanking[0];
  const previousActual = comparison.previousActual;
  const monthOverMonth = previousActual > 0 ? Math.round(((overview.actual - previousActual) / previousActual) * 100) : null;
  const weakSkill = data.skillReviews.find((item) => item.grade === "C") || data.skillReviews.find((item) => item.grade === "B") || data.skillReviews[0];
  const remaining = Math.max(0, overview.target - overview.actual);
  const day = Number(overview.today.slice(8, 10)) || 1;
  const daysInMonth = new Date(Number(overview.month.slice(0, 4)), Number(overview.month.slice(5, 7)), 0).getDate();
  const daysLeft = Math.max(1, daysInMonth - day + 1);
  const dailyNeed = Math.ceil(remaining / daysLeft);
  const prompt = [
    "你是我的经营与成长教练，请基于以下真实数据给出判断、优先级和今天的三个动作。",
    `员工：${overview.user.name}，岗位：${data.role?.title || overview.user.jobTitle}。`,
    `本月销售：¥${money(overview.actual)} / ¥${money(overview.target)}，完成率 ${rate}%。`,
    `上月销售：¥${money(previousActual)}，月度环比：${monthOverMonth === null ? "新增长" : `${monthOverMonth}%`}。`,
    `同级：${comparison.layer}，当前销售额排名第 ${salesRanking.findIndex((peer) => peer.id === overview.user.id) + 1} / ${salesRanking.length}。`,
    `当前问题：${question.trim() || "我今天应该优先推进什么？"}`,
  ].join("\n");

  async function copyPrompt() {
    await navigator.clipboard?.writeText(prompt);
    setNotice("提问稿已复制");
  }

  return <div className="page-stack"><PageHeader eyebrow="经营数据 + 岗位能力 + 过程问题" title="AI 教练" />{notice && <Notice message={notice} onClose={() => setNotice("")} />}
    <section className="ai-input-panel panel-section"><div className="section-heading"><div><span className="eyebrow">先说清楚问题</span><h2>今天想让教练帮你判断什么？</h2></div><Sparkles size={22} className="ai-accent" /></div><textarea value={question} onChange={(event) => setQuestion(event.target.value)} placeholder="例如：我距离本月目标还有差距，今天应该先跟进哪些渠道？" /><div className="row-actions"><button className="primary-button" type="button" onClick={() => setQuestion((value) => value.trim() || "我今天应该优先推进什么？")}><BrainCircuit size={17} />生成经营建议</button><button className="secondary-button" type="button" onClick={copyPrompt}><Copy size={17} />复制提问稿</button></div></section>
    <section className="metrics-grid ai-metrics"><Metric label="目标进度" value={`${rate}%`} hint={`还差 ¥${money(remaining)}`} tone={rate >= 100 ? "teal" : "gold"} /><Metric label="每日追目标需求" value={`¥${money(dailyNeed)}`} hint={`剩余 ${daysLeft} 天`} /><Metric label="同级排名" value={`第 ${salesRanking.findIndex((peer) => peer.id === overview.user.id) + 1} 名`} hint={`${comparison.layer} · ${salesRanking.length} 人`} /><Metric label="当前短板" value={weakSkill?.skillName || "待评价"} hint={weakSkill?.feedback || "等待船长评价"} /></section>
    <section className="ai-advice-grid"><article className="panel-section ai-advice-card"><header><Lightbulb size={19} /><h2>当前判断</h2></header><p>{rate >= 100 ? "本月目标已经完成，重点从追量切换到复盘、复购和方法沉淀。" : `当前完成率为 ${rate}%，${monthOverMonth !== null && monthOverMonth >= 0 ? `相比上月增长 ${monthOverMonth}%，增长动作有效，` : "需要先恢复到目标节奏，"}今天应该围绕 ¥${money(dailyNeed)} 的缺口安排明确跟进。`}</p><div className="ai-signal"><TrendingUp size={17} /><span>{leader && leader.id !== overview.user.id ? `同级第一名是${leader.name}，当前相差 ¥${money(Math.max(0, leader.actual - overview.actual))}。` : "当前处于同级领先位置，重点保持过程动作稳定。"}</span></div></article><article className="panel-section ai-advice-card"><header><Target size={19} /><h2>今天的三个动作</h2></header><ol><li>锁定 ¥{money(dailyNeed)} 的销售缺口，列出 3 个最可能成交的渠道或链接。</li><li>围绕“{weakSkill?.skillName || "岗位核心技能"}”完成一次可验证的小练习，并记录结果。</li><li>{data.pendingFeedback[0] ? `先处理船长反馈：“${data.pendingFeedback[0].title}”。` : "提交一条带数据、影响和建议动作的问题给上级。"}</li></ol></article></section>
    <section className="panel-section ai-prompt-panel"><div className="section-heading"><div><span className="eyebrow">可复制给外部 AI</span><h2>结构化提问稿</h2></div></div><pre>{prompt}</pre></section>
  </div>;
}
