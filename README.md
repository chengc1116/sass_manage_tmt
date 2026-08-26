# 个人战略罗盘 V2

面向超级管理员、船长和员工的团队目标与行动管理工作台。项目包含独立登录注册、分级审核、角色权限、月度目标、每日渠道填报、主管反馈、战略罗盘和周复盘。船长既是团队管理者，也是拥有完整个人工作台的业务用户。

## 技术结构

- `web/`: React + TypeScript + Vite，生产环境构建为静态文件
- `api/`: Node.js 标准库 HTTP API + Node 内置 SQLite
- `data/`: 本地数据库目录，不提交到 Git
- `deploy/`: Linux systemd 与 Nginx 配置示例
- `.github/workflows/`: Linux CI 构建与测试

项目不使用 Next.js、Express 或第三方数据库运行库。生产运行时只需要 Node.js 24，一个进程同时提供 API 和构建后的静态前端。

生产环境推荐让 Node 只监听 `127.0.0.1:8001`，由 Nginx 对外提供域名和 HTTPS。

## 本地启动

要求 Node.js 24 或更高版本。

```bash
npm install
npm run dev
```

- 前端开发地址：<http://127.0.0.1:5173>
- API 地址：<http://127.0.0.1:4000>

生产构建与本地预览：

```bash
npm run check
npm run test:e2e
npm start
```

默认访问地址为 <http://127.0.0.1:4000>。

## 默认账号

默认账号密码均为 `123456`。数据库初始化或升级时自动同步这套人员构成。

| 身份 | 登录账号 | 状态 |
|---|---|---|
| 最高管理员 | `lixiaobai@compass.local` | 正常，李小白 |
| 最高管理员 | `admin@compass.local` | 正常 |
| 船长 | `zhuhao@compass.local` | 正常，朱浩团队 |
| 船长 | `xugang@compass.local` | 正常，徐刚团队 |

系统不再创建虚构员工。员工通过注册页选择朱浩或徐刚，等待所属船长确认并分配岗位。

## 注册与权限

登录账号统一使用 `@compass.local` 后缀。员工输入姓名和密码并选择所属船长后，系统按姓名自动生成拼音账号，例如 `张三` → `zhangsan@compass.local`。员工注册后状态为 `pending`，只能进入等待页；船长确认并分配岗位后，员工才能访问个人经营数据。

船长在独立注册页选择“申请成为船长”，填写姓名、账号前缀和密码。船长申请由超级管理员审核；审核通过后，船长同时获得“我的工作台”和“团队管理”两组导航。

- 超级管理员查看所有团队、账号和审计日志，审核船长注册，设置船长个人月度目标，并负责船长技能评价。
- 船长可以使用个人工作台填写日报、查看目标、反馈、罗盘和复盘；同时管理自己的成员、岗位、目标和反馈。
- 员工只能填写和查看自己的日报、反馈、罗盘及复盘。

## 数据与备份

默认数据库为 `data/personal-compass.db`，并启用 SQLite WAL。生产环境应把 `DATABASE_PATH` 指向独立持久化目录，部署新版本时不要覆盖数据库文件。

建议每天备份数据库及 WAL 文件，并定期验证恢复流程。正式上线前还应加入管理员重置密码、登录限流、HTTPS 和数据库备份任务。

## Linux 部署

GitHub Actions 会在 Ubuntu 中完成 `npm ci`、类型检查、前端构建和 API 测试，并产出 Linux 部署包。服务器只需安装 Node.js 24，不需要执行 npm 安装或前端构建。

`deploy/` 中的配置假定：

- 应用目录：`/opt/personal-compass/current`
- 数据目录：`/var/lib/personal-compass`
- API 监听：`127.0.0.1:8001`
- Nginx 对外提供 HTTP/HTTPS 并转发到 API

将 `deploy/nginx-ssl.conf.example` 中的 `YOUR_DOMAIN`、证书路径和私钥路径替换为真实值。
