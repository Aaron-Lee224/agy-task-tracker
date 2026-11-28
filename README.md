<div align="center">
  <img src="assets/logo.svg" width="84" height="84" alt="agy-task-tracker logo" />
  <h1>agy-task-tracker · 任务进度看板</h1>
  <p>
    <strong>为 Google Antigravity 打造的实时任务进程可视化插件</strong><br/>
    告别模糊的 <code>Working...</code> —— 在<strong>主对话窗口</strong>与<strong>右侧边栏</strong>双端实时查看任务阶段、步骤进度条、运行中工具耗时与操作明细。
  </p>
  <p>
    <strong>简体中文</strong> · <a href="./README.en.md">English</a>
  </p>
</div>

---

## ✨ 为什么做这个插件？

在使用 Antigravity 处理多步编码、排查或终端任务时，界面常常长时间只显示一个笼统的 `Working`，你很难知道：
- Agent 现在到底是在思考、读文件、改代码，还是卡在某条终端命令上？
- 当前命令已经跑了多少秒？整个任务完成了几步、还剩几步？
- 派生的子代理正在干什么？

**`agy-task-tracker`** 通过 **Lifecycle Hooks + Transcript 增量解析 + MCP App 内嵌卡片 + Sidecar 侧边栏看板** 四位一体架构，彻底解决“黑盒等待”问题。

## 🚀 核心特性

- **每轮对话自动呈现实时进度卡片（主对话窗口内嵌）**
  - 基于官方 `@modelcontextprotocol/ext-apps` 打包的单文件 MCP App 卡片，零运行时依赖。
  - 每一轮涉及工具调用的任务都会自动在当前对话最新位置嵌入实时进度卡片，显示执行阶段、步骤进度条、运行中工具实时耗时与最近操作明细。
  - 本轮完成后旧卡片自动冻结为历史快照停止轮询，绝不浪费资源，也不与新一轮卡片冲突。
- **接管主窗口原生中文进度条与步骤清单**
  - 内置轻量规则（`rules/AGENTS.md`），自动引导 Agent 在每个阶段切换时用中文更新 `update_focus` 与 `update_steps`。
- **零延迟实时采集（6 大生命周期 Hook）**
  - 监听 `SessionStart`、`PreInvocation`、`PreToolUse`、`PostToolUse`、`PostInvocation`、`Stop` 全事件。
  - 在慢命令执行**之前**立即上报运行态与开始时间，毫秒级刷新计时器，只读观测不干预权限策略。
- **右侧常驻完整监控看板（Sidecar UI）**
  - 支持多对话下拉切换、按「全部 / 编辑 / 命令 / 异常」过滤时间线、点击展开完整参数与报错、并行子代理实时状态追踪。
  - 自动适配 Antigravity 深浅色主题，支持中英文一键切换。
  - 安装脚本自动修复 Windows 非 ASCII（中文）用户目录下 Sidecar `node.cmd` 无法启动的问题。

## 📦 快速安装

前置条件：**Node.js >= 20** & **Google Antigravity**

```bash
git clone https://github.com/Aaron-Lee224/agy-task-tracker.git
cd agy-task-tracker
node scripts/install.mjs
```

安装脚本会自动将插件复制到 `~/.gemini/config/plugins/task-tracker/`，**无需重启 Antigravity**，下一轮对话起自动生效。

### 卸载

直接删除插件目录，或在 Antigravity 左侧「插件 / Customizations」中关闭/卸载即可：

```bash
# macOS / Linux
rm -rf ~/.gemini/config/plugins/task-tracker

# Windows (PowerShell)
Remove-Item -Recurse -Force "$env:USERPROFILE\.gemini\config\plugins\task-tracker"
```

## 🛠️ 项目结构

```text
agy-task-tracker/
├── plugin.json                     # Antigravity 插件清单
├── hooks.json                      # 6 大生命周期 Hook 配置
├── mcp_config.json                 # MCP App 服务注册配置
├── rules/AGENTS.md                 # 每轮对话自动显示进度规则
├── assets/logo.svg                 # 插件图标
├── hooks/progress-hook.mjs         # 轻量只读状态采集器
├── lib/
│   ├── tool-labels.mjs             # 内置工具中英文语义描述
│   ├── state-store.mjs             # 原子化状态存储 (~/.agy-task-tracker)
│   ├── transcript-parser.mjs       # transcript.jsonl 增量缓存解析器
│   └── progress-aggregator.mjs     # Hook + Transcript 状态融合引擎
├── mcp/
│   ├── server.mjs                  # 零依赖 Stdio MCP App 服务端
│   └── widget.html                 # 打包后的单文件内嵌进度卡片
├── ui-src/
│   ├── widget.js                   # MCP App 前端源码 (@modelcontextprotocol/ext-apps)
│   └── build-widget.mjs            # esbuild 单文件打包脚本
├── sidecars/monitor/
│   ├── sidecar.json                # 侧边栏 UI 注册配置
│   ├── server.mjs                  # Sidecar 后端服务 (含独立预览模式)
│   ├── index.html / styles.css / app.js
├── skills/task-tracker/SKILL.md    # 快捷唤起技能
├── scripts/install.mjs             # 一键跨平台安装/更新脚本
└── test/verify.mjs                 # 端到端自动化测试 (Hook + Sidecar + MCP)
```

## 🧪 本地开发与测试

```bash
# 运行全部单元测试、Sidecar HTTP 测试与 MCP App 协议测试
node test/verify.mjs

# 独立启动右侧看板预览服务（可在浏览器调试 UI）
node sidecars/monitor/server.mjs --standalone

# 如修改了 ui-src/widget.js，重新打包单文件 MCP 卡片
npm install
npm run build:widget

# 同步更新到本机 Antigravity
node scripts/install.mjs
```

## 📄 开源协议

本项目基于 [MIT License](./LICENSE) 开源。欢迎提交 Issue 和 Pull Request！
