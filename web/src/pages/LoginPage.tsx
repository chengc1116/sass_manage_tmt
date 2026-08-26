import { useState } from "react";
import { ArrowRight, UsersRound } from "lucide-react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { roleHome } from "../lib/api";

export function LoginPage() {
  const { user, login } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  if (user) return <Navigate to={roleHome(user.role, user.status)} replace />;

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      const nextUser = await login(email, password);
      navigate(roleHome(nextUser.role, nextUser.status), { replace: true });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "登录失败");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="auth-layout">
      <section className="auth-brand">
        <div className="auth-brand-inner">
          <span className="brand-mark brand-mark-large">罗盘</span>
          <p>淘玛特大航海</p>
          <h1>个人战略罗盘</h1>
          <div className="auth-signal"><UsersRound size={20} /><span>目标、行动与反馈在一个工作闭环中完成</span></div>
        </div>
      </section>
      <section className="auth-panel">
        <form className="auth-form" onSubmit={submit}>
          <div className="auth-title"><span className="eyebrow">欢迎回来</span><h2>登录工作台</h2></div>
          <label><span>登录账号</span><input value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="username" placeholder="姓名拼音@compass.local" required /><small className="login-account-hint">员工账号格式：姓名拼音@compass.local，例如 zhangsan@compass.local</small></label>
          <label><span>密码</span><input type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="current-password" required /></label>
          {error && <p className="form-error">{error}</p>}
          <button className="primary-button full-button" type="submit" disabled={submitting}>{submitting ? "正在登录" : "登录"}<ArrowRight size={18} /></button>
          <p className="auth-switch">还没有账号？<Link to="/register">员工注册或申请成为船长</Link></p>
        </form>
      </section>
    </main>
  );
}
