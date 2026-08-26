import { useEffect, useState } from "react";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { api, post } from "../lib/api";
import { useAuth } from "../lib/auth";

type CaptainOption = { id: string; name: string };

export function RegisterPage() {
  const { refresh } = useAuth();
  const navigate = useNavigate();
  const [mode, setMode] = useState<"employee" | "captain">("employee");
  const [captains, setCaptains] = useState<CaptainOption[]>([]);
  const [form, setForm] = useState({ name: "", account: "", password: "", confirm: "", captainId: "" });
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    api<{ captains: CaptainOption[] }>("/api/public/captains").then(({ captains: items }) => {
      setCaptains(items);
      const captain = items[0];
      if (captain) setForm((current) => ({ ...current, captainId: captain.id }));
    }).catch((reason) => setError(reason.message));
  }, []);

  function update(key: keyof typeof form, value: string) { setForm((current) => ({ ...current, [key]: value })); }

  async function submit(event: React.FormEvent) {
    event.preventDefault(); setError("");
    if (form.password !== form.confirm) return setError("两次输入的密码不一致");
    setSubmitting(true);
    try {
      const result = await post<{ account: string }>("/api/auth/register", { ...form, registrationType: mode });
      await refresh();
      navigate("/pending", { replace: true, state: { account: result.account, mode } });
    } catch (reason) { setError(reason instanceof Error ? reason.message : "注册失败"); } finally { setSubmitting(false); }
  }

  return <main className="auth-layout auth-layout-register">
    <section className="auth-brand"><div className="auth-brand-inner"><span className="brand-mark brand-mark-large">罗盘</span><p>{mode === "captain" ? "申请成为船长" : "加入团队"}</p><h1>{mode === "captain" ? "创建你的团队与个人工作台" : "选择团队，进入个人工作台"}</h1><Link className="back-link" to="/login"><ArrowLeft size={17} />返回登录</Link></div></section>
    <section className="auth-panel"><form className="auth-form auth-form-wide" onSubmit={submit}>
      <div className="auth-title"><span className="eyebrow">注册账号</span><h2>{mode === "captain" ? "申请成为船长" : "注册员工账号"}</h2></div>
      <div className="auth-mode-tabs"><button type="button" className={mode === "employee" ? "active" : ""} onClick={() => setMode("employee")}>加入现有团队</button><button type="button" className={mode === "captain" ? "active" : ""} onClick={() => setMode("captain")}>申请成为船长</button></div>
      <div className="form-grid"><label><span>姓名</span><input value={form.name} onChange={(event) => update("name", event.target.value)} required /></label>
      {mode === "employee" ? <><label className="wide"><span>登录账号</span><div className="account-hint">系统将按姓名生成拼音账号，例如：张三 → zhangsan@compass.local</div></label><label className="wide"><span>所属船长</span><select value={form.captainId} onChange={(event) => update("captainId", event.target.value)} required>{captains.map((captain) => <option key={captain.id} value={captain.id}>{captain.name}</option>)}</select><small>岗位由船长审核时分配</small></label></> : <><label className="wide"><span>登录账号前缀</span><input value={form.account} onChange={(event) => update("account", event.target.value)} placeholder="例如 lin" pattern="[a-z][a-z0-9._-]{2,30}" required /><small className="account-suffix">@compass.local</small></label></>}
        <label><span>密码</span><input type="password" value={form.password} onChange={(event) => update("password", event.target.value)} minLength={8} required /></label><label><span>确认密码</span><input type="password" value={form.confirm} onChange={(event) => update("confirm", event.target.value)} minLength={8} required /></label></div>
      {error && <p className="form-error">{error}</p>}<button className="primary-button full-button" type="submit" disabled={submitting}>{submitting ? "正在提交" : "提交注册"}<ArrowRight size={18} /></button>
      <p className="form-hint">员工账号由姓名拼音自动生成；员工由船长确认，船长由超级管理员确认。</p>
    </form></section>
  </main>;
}
