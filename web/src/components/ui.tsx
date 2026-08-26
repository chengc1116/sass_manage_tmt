import type { ReactNode } from "react";
import { AlertCircle, CheckCircle2, LoaderCircle, X } from "lucide-react";

export function PageHeader({ eyebrow, title, actions }: { eyebrow?: string; title: string; actions?: ReactNode }) {
  return (
    <header className="page-header">
      <div>{eyebrow && <span className="eyebrow">{eyebrow}</span>}<h1>{title}</h1></div>
      {actions && <div className="page-actions">{actions}</div>}
    </header>
  );
}

export function Metric({ label, value, hint, tone = "default" }: { label: string; value: ReactNode; hint: string; tone?: string }) {
  return <article className={`metric metric-${tone}`}><span>{label}</span><strong>{value}</strong><small>{hint}</small></article>;
}

export function StatusPill({ children, tone = "neutral" }: { children: ReactNode; tone?: string }) {
  return <span className={`status-pill status-${tone}`}>{children}</span>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty-state"><AlertCircle size={18} /><span>{children}</span></div>;
}

export function Loading() {
  return <div className="loading-state"><LoaderCircle size={22} className="spin" /><span>正在加载</span></div>;
}

export function Notice({ message, onClose, kind = "success" }: { message: string; onClose?: () => void; kind?: "success" | "error" }) {
  return (
    <div className={`notice notice-${kind}`} role="status">
      {kind === "success" ? <CheckCircle2 size={18} /> : <AlertCircle size={18} />}
      <span>{message}</span>
      {onClose && <button type="button" aria-label="关闭提示" onClick={onClose}><X size={16} /></button>}
    </div>
  );
}

export function Progress({ value }: { value: number }) {
  const safe = Math.max(0, Math.min(value, 100));
  return <div className="progress" aria-label={`完成 ${safe}%`}><i style={{ width: `${safe}%` }} /></div>;
}
