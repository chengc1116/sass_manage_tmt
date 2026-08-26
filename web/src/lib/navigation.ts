import { BadgeCheck, BrainCircuit, BriefcaseBusiness, ClipboardPenLine, Compass, LayoutDashboard, MessageSquareText, Store, Target, Users } from "lucide-react";
import type { NavItem } from "../components/AppShell";

export const captainNav: NavItem[] = [
  { to: "/captain/work/today", label: "我的工作台", icon: LayoutDashboard },
  { to: "/captain/work/stores", label: "店铺管理", icon: Store },
  { to: "/captain/work/performance", label: "我的目标", icon: Target },
  { to: "/captain/work/feedback", label: "我的反馈", icon: MessageSquareText },
  { to: "/captain/work/compass", label: "我的罗盘", icon: Compass },
  { to: "/captain/work/reviews", label: "我的复盘", icon: ClipboardPenLine },
  { to: "/captain/work/ai", label: "AI 教练", icon: BrainCircuit },
  { to: "/captain/overview", label: "团队概览", icon: LayoutDashboard },
  { to: "/captain/members", label: "团队成员", icon: Users },
  { to: "/captain/roles", label: "岗位与技能", icon: BriefcaseBusiness },
  { to: "/captain/development", label: "团队成长", icon: BadgeCheck },
  { to: "/captain/feedback", label: "团队反馈", icon: MessageSquareText },
];
