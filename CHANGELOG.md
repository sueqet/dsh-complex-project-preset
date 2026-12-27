# Changelog

这个文件记录每个版本对用户可见的变化（改了什么、为什么），不记录开发过程。

## 1.1.0

- **适配 DSH 0.4.0-rc.1，工具栈重新对齐 0.4.0 的内置「标准模式」**。DSH 0.3.0-rc.3 已整体移除 workflow / Ralph 工具与引擎，旧版预设里的 `@deepseek-ai/dsh-workflow-ptc`、`@deepseek-ai/dsh-tool-workflow`、`@deepseek-ai/dsh-tool-ralph` 三行引用的包不复存在，选中该预设开会话时整组挂载失败。1.1.0 删除这三行与只为它们服务的 `workflowEngine` 隔离，并去掉 0.4.0 `dsh-tool-subagent-control` 不再导出的 `./list-agents` 行。
- **补齐标准模式在 0.4.0 新增 / 此前遗漏的行**：`progress-updates`（进度更新）、`tool-cordis`、`tool-document`、`time-context`、`tool-schedule`，以及 `skill-filesystem` 的 `customSkillDirs`（否则 DSH 自带的 dsh-doc、office 等技能在这个预设下看不到）。
- **子代理配置改为 0.4.0 schema 真正读取的键**：`modelSelection: true` + `modelDiscovery: true`（旧的 `modelSelectionSettings` / `backgroundMode` 不在 schema 里，会被静默忽略，导致模型选择失效）；`tool-subagent-control` 与标准模式一样设 `interrupt: false`；删除依赖可选 bundle 的 codex / claude-code 行。plan-mode 提示词同步为 0.4.0 标准模式的措辞。
- **版本下限提高到 DSH ≥ 0.4.0-rc.1**（`engines.dsh`）。0.3.x 及更早的宿主请继续使用 1.0.1。
- `tools/smoke.mjs` 新增检查：不再引用已退役的包；标准模式的关键行齐全；子代理配置键正确；在能找到 DSH 安装（`DSH_INSTALL_DIR` 或 npm 全局安装）时，逐行校验每个子行引用的包与子路径真实存在。

## 1.0.1

- **补上 `engines.node: ">=22.19.0"`**：之前只声明了 `engines.dsh`。这个下限不是随手写的——DSH 自己的组合里用到 `process.getBuiltinModule`（Node 22.3 起才有），所以在更旧的 Node 上装 DSH 本身就跑不起来。
- **`tools/smoke.mjs` 不再使用模块级 top-level await**：检查逻辑收进 `main()` 后统一处理成功/失败，旧运行环境下报的是可读的失败信息而不是 ESM 解析栈。同时加了一条检查，要求清单里必须有 `engines.node`。
- **预设本体没有任何变化**：`cordis.patch.yml` 逐字节未改，已装 1.0.0 的会话不受影响，可以原地升级。

## 1.0.0

第一个发布版本。

- **预设本体**：`complex-project`（复杂项目模式），id 保持不变，因此本地已经用同名预设开过的会话可以继续沿用。
- **包含内容**：标准模式的完整工具栈 + persona 里的四条工作纪律（四文档制度、文档只写当前状态、未授权不提交推送、谨慎编码与大白话汇报）。
- **发布形态**：`dsh.bundle.patch` 指向仓库根的 `cordis.patch.yml`，装上即挂载；不含宿主代码与前端界面。
- **显式不设 `persona.suffix`**：DSH 只注册 `provider` 与 `model` 两个提示词变量，其它 `{{变量}}` 会让整轮对话在装配阶段失败。
