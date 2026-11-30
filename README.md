<div align="center">
  <img src="assets/logo.svg" width="84" height="84" alt="agy-task-tracker logo" />
  <h1>agy-task-tracker · 任务进度与思考看板</h1>
  <p>
    <strong>为 Google Antigravity 打造的实时任务进度与思考规划可视化插件（100% 零依赖纯 Node.js）</strong><br/>
    告别模糊的 <code>Working...</code> 黑盒等待 —— 聚焦展示<strong>任务阶段进度</strong>与模型的<strong>深度思考及规划过程</strong>，无冗余卡片刷屏。
  </p>
  <p>
    <strong>简体中文</strong> · <a href="./README.en.md">English</a>
  </p>
</div>

---

## ✨ 为什么做这个插件？

在使用 Antigravity 时，执行文件读写或终端命令时往往能看到具体操作，但最容易让人心里没底的是 **思考与规划阶段**：界面一直停在 `Working`，你不知道模型到底在分析什么、卡在哪一步、准备采用什么方案。

**`agy-task-tracker v2.0`** 专注解决这两个核心问题：
1. **在主对话窗口原生透明化（无冗余卡片）**：实时用具体中文更新状态焦点、步骤勾选清单，并在关键节点用 1~2 句话简洁交代思考判断与下一步计划。
2. **在右侧边栏完整呈现「思考与规划」实时时间流**：实时显示正在思考的秒表计时、每一轮推理与规划的完整要点，以及每次思考后决定的下一步操作。

## 🚀 核心特性

- **实时思考与规划时间流（默认主视图，支持正文「中文 / 原文 / EN」一键切换）**
  - 模型处于思考/规划阶段时，顶部脉动展示 **「模型正在深度思考与规划下一步...」** 与实时计时器。
  - 完整提取本轮每一次 `PLANNER_RESPONSE` 的思考与规划内容，内置免 Key 翻译与本地磁盘缓存，默认自动将英文思考摘要翻成中文，支持顶部「中文 / 原文 / EN」一键切换及单条卡片「译文 · 看原文」对比，并关联展示 **「规划决策 → 下一步操作」** 标签。
- **清晰的任务进度条与步骤清单**
  - 自动同步 `update_steps` 任务步骤清单与 `update_focus` 焦点状态，实时渲染完成百分比。
  - 未显式提交步骤时，自动根据执行轨迹推断 4 阶段进度（理解需求 → 检索上下文 → 执行修改 → 验证输出）。
- **主对话窗口彩色进度与思考流（原生色块 + 动态图标 + 真实耗时/Token，无重复白框）**
  - 利用 Antigravity 原生彩色 Alert 区分不同状态：**🔵 思考规划 (`[!NOTE]` + `🧠`) → 🟣 执行推进 (`[!IMPORTANT]` + `⚡`) → 🟡 等待注意 (`[!WARNING]` + `⏳`) → 🟢 完成验收 (`[!TIP]` + `✅`) → 🔴 异常 (`[!CAUTION]` + `❌`)**；默认停用重复的素白 `update_steps` 步骤框，视觉更统一清爽。
  - 内置零开销统计脚本 `scripts/step-stats.mjs`，直接从 `transcript.jsonl` 读取**每一步真实的耗时与 Token 消耗（新增输入 / 缓存命中 / 输出）**，绝不编造估算。
- **跨窗口强生效 & 一键自动更新（`v2.8.0`）**
  - 通过 `PreInvocation` 生命周期 Hook 自动检测长对话或遗漏流程展示的会话，自适应注入极简强提醒，确保所有新老窗口都能稳定展示主对话彩色进度块。
  - 右侧看板左上角新增版本胶囊（支持检查 GitHub 最新版本、**一键原地升级并热重启**，以及开启 **「后台自动更新」** 开关），免去手动拉代码更新。
- **一键生成全窗口交接文档（复制 / 下载 `.md`）**
  - 点击右侧看板顶部 **「📋 交接文档」** 按钮，一键扫描当前窗口**全部历史轮次**，自动提炼原始目标、每轮演进脉络、全部新增/改动文件清单、关键验证命令与当前接手说明；支持预览编辑、**一键复制到剪贴板**（直接粘贴给新对话窗口）或 **下载 `.md` 文件**。
- **右侧边栏动态配色看板与每步 Token 标签**
  - 顶部状态卡随执行阶段自动切换渐变底色与动态图标（`🧠` 紫 / `⚡` 琥珀 / `✅` 翠绿 / `❌` 红），每条思考规划记录均附带 `⏱ 耗时` 与 `🪙 入/缓/出 Token` 胶囊。
- **零延迟 6 大生命周期 Hook + 操作明细标签页**
  - 只读监听 `SessionStart`、`PreInvocation`、`PreToolUse`、`PostToolUse`、`PostInvocation`、`Stop`，不干扰权限策略。
  - 按需切到 **「操作明细」** 标签即可查看与筛选全部文件/命令记录，并支持并行子代理追踪、多对话切换与深浅色主题自适应。
- **100% 零依赖 & Windows 中文目录兼容**
  - 无需 `npm install`，纯 Node.js 原生模块实现；安装脚本自动在 Windows 下锁定真实 `node.exe` 路径，规避中文用户目录下 Sidecar 启动失败问题。

## 📦 快速安装

前置条件：**Node.js >= 20** & **Google Antigravity**

```bash
git clone https://github.com/Aaron-Lee224/agy-task-tracker.git
cd agy-task-tracker
node scripts/install.mjs
```

安装脚本会自动将插件复制到 `~/.gemini/config/plugins/task-tracker/`（从 v1.x 升级时会自动清理旧版卡片文件），**无需重启 Antigravity**，下一轮对话起自动生效。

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
├── rules/AGENTS.md                 # 主窗口原生进度与思考规划规则
├── assets/logo.svg                 # 插件图标
├── hooks/progress-hook.mjs         # 轻量只读状态采集器
├── lib/
│   ├── tool-labels.mjs             # 内置工具中英文语义描述
│   ├── state-store.mjs             # 原子化状态存储 (~/.agy-task-tracker)
│   ├── transcript-parser.mjs       # transcript.jsonl 增量解析与思考流提取
│   └── progress-aggregator.mjs     # Hook + Transcript 状态融合引擎
├── sidecars/monitor/
│   ├── sidecar.json                # 侧边栏 UI 注册配置
│   ├── server.mjs                  # Sidecar 后端服务 (含独立预览模式)
│   ├── index.html / styles.css / app.js
├── skills/task-tracker/SKILL.md    # 快捷唤起技能
├── scripts/install.mjs             # 一键跨平台安装/更新脚本
└── test/verify.mjs                 # 自动化测试 (思考流解析 + Hook + Sidecar)
```

## 🧪 本地开发与测试

```bash
# 运行全部自动化测试
node test/verify.mjs

# 独立启动右侧看板预览服务（可在浏览器调试 UI）
node sidecars/monitor/server.mjs --standalone

# 同步更新到本机 Antigravity
node scripts/install.mjs
```

## 📄 开源协议

本项目基于 [MIT License](./LICENSE) 开源。欢迎提交 Issue 和 Pull Request！
