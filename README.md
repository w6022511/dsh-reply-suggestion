# dsh-reply-suggestion

**简体中文** | [English](README.en.md)

给 DeepSeek Harness 的输入框加几条会看语境的「下一句推荐回复」：助手回答完成后，它们先以 placeholder 出现；按 `Alt+↑` / `Alt+↓` 切换候选，按 `Tab` 采纳当前一条到草稿，再自由编辑或发送。

<table>
  <tr>
    <td align="center"><img src="assets/screenshots/01-suggestion-placeholder.png" width="280" alt="助手回复完成后，空输入框显示建议「好的」和 Tab 键帽"><br><sub>1. 回复完成后显示建议</sub></td>
    <td align="center"><img src="assets/screenshots/02-free-typing.png" width="280" alt="用户直接打字「自由输入测试」，建议自动隐藏"><br><sub>2. 可直接输入，建议自动让位</sub></td>
    <td align="center"><img src="assets/screenshots/03-tab-fills-draft.png" width="280" alt="按 Tab 后「好的」被填入输入框草稿"><br><sub>3. 按 Tab 采纳为可编辑草稿</sub></td>
  </tr>
</table>

> 截图来自真实桌面端 DSH Web 界面，仅保留中央测试对话与输入框，已裁掉侧栏、账户、工作区路径、模型与权限信息。截图为 v0.1.x 的单候选界面；v0.3 起默认显示 `1/3` 计数与 `Alt ↕` 提示，采纳方式不变。

## 它能做什么

- 主会话的一轮助手回复**正常完成**后，如果输入框为空，就在原 placeholder 位置显示一条简短的下一句建议，以及 `Tab` 键帽。默认一次请求最多生成 **3 条互不相同的候选**（`count` 可设 1–5）；多于一条时同时显示 `当前/总数` 计数与 `Alt ↕` 提示。
- 建议可见时按 `Alt+↓` / `Alt+↑` 在候选间循环切换，`Tab` 始终采纳**当前展示的那一条**。候选只切换展示，不会自动写入草稿或发送。
- 建议**不会自动发送，也不会提前写入草稿**；你仍然可以点击输入框，像平时一样输入任意内容。
- 一旦开始输入、添加附件，或输入框需要显示原生提示（例如运行中状态、斜杠命令菜单），建议自动让位。
- 当建议可见、焦点在对应输入框且按的是单独 `Tab` 时，建议会作为纯文本填入草稿，随后可继续修改。**发送始终由你决定。**

## 安装

要求：DeepSeek Harness `>= 0.2.1-rc.2`，使用桌面端或浏览器的 Web 会话界面。已在 DSH `0.2.1-rc.2` 桌面端验证。

### npm（推荐）

插件已发布到 npm（[dsh-reply-suggestion](https://www.npmjs.com/package/dsh-reply-suggestion)），国内网络默认走 npmmirror 镜像，无需访问 GitHub：

- 桌面端：打开左侧 **插件 → 添加插件**，在包名/安装源输入框填 `dsh-reply-suggestion`，点击 **安装**，完成后点击 **立即启用**；若没有立即启用，在已安装插件卡片中开启 `dsh-reply-suggestion`，再按界面提示刷新页面。
- CLI 管理的 profile：

```powershell
dsh plugin --profile <profile> add dsh-reply-suggestion
```

如果解析到旧版本缓存，可显式指定版本：`dsh-reply-suggestion@0.3.0`。

### 桌面端（本地 tgz，离线 / 回退方案）

桌面端的 `desktop` profile 由 Electron 应用托管，外部 `dsh plugin` 命令不能直接写入它。无法走 npm 时，可在应用内用 `.tgz` 安装：

1. 从 [Releases](https://github.com/w6022511/dsh-reply-suggestion/releases) 下载 `dsh-reply-suggestion-0.3.0.tgz`，记下它的绝对路径（例如 `D:\Downloads\dsh-reply-suggestion-0.3.0.tgz`）。
2. 打开左侧 **插件 → 添加插件**，在包名/安装源输入框粘贴该 `.tgz` 的绝对路径。该输入框接受包名、Git 地址、tarball 或本地绝对路径。
3. 点击 **安装**，完成后点击 **立即启用**；若没有立即启用，在已安装插件卡片中开启 `dsh-reply-suggestion`，再按界面提示刷新页面。
4. 更新版本时，先在插件管理页卸载旧版，再按上述步骤安装新 `.tgz`；需要卸载时，在插件管理页移除即可。

### CLI 管理的 profile（非桌面端）

仅当 profile 由 CLI 或自行运行的 Web 服务管理时，才使用命令行安装，并显式指定 profile 名称：

```powershell
dsh plugin --profile <profile> add ./dsh-reply-suggestion-0.3.0.tgz
```

不要对 Electron 桌面端的 `desktop` profile 执行 `dsh plugin --profile desktop add ...`：DSH 会以 `profile "desktop" is managed exclusively by the Electron application` 拒绝。只用桌面端时，按上一节操作即可。

### 从源码构建

```powershell
git clone https://github.com/w6022511/dsh-reply-suggestion.git
cd dsh-reply-suggestion
npm pack
```

随后安装生成的 `dsh-reply-suggestion-0.3.0.tgz`：桌面端在 **插件 → 添加插件** 中填入它的绝对路径；CLI 管理的 profile 使用 `dsh plugin --profile <profile> add ./dsh-reply-suggestion-0.3.0.tgz`。安装完成后确认插件已启用、输入框能正常工作。

## 使用

1. 在主会话发送一条普通消息，等待助手完整回答结束。
2. 输入框为空时，placeholder 位置会出现一条建议，例如 `好的` 和 `Tab` 键帽；有多条候选时右侧还会有 `1/3` 计数与 `Alt ↕` 提示。
3. 直接点击输入框打字：建议消失，输入不受影响。
4. 若建议仍在且有多条候选，按 `Alt+↓` 或 `Alt+↑` 切换，直到计数显示你想采纳的那一条（例如 `2/3`）。
5. 按 `Tab`：当前展示的那条建议成为输入框草稿，光标和编辑功能正常；你可以继续修改后自行发送。
6. 如果建议尚未出现，可能是本轮没有生成出可用文本、输入框被其它状态占用，或模型路由暂时不可用；此时输入框保持原生 placeholder，插件会安静回退。

`Shift+Tab`、带 `Ctrl` / `Alt` / `Meta` 的 `Tab`、输入法组合输入期间的 `Tab` 都不会被抢占；没有显示建议时，`Tab` 保持 DSH 原有行为。只有建议可见、焦点在对应输入框且候选多于一条时，无 `Shift`/`Ctrl`/`Meta` 的 `Alt+↑` / `Alt+↓` 才用于切换候选，不会影响输入框原有的方向键行为（单候选时完全不拦截）。每个会话在一轮完成后保留一批建议（最多 5 条），新的一轮开始或会话关闭时清空；新批次会重置到第 1 条。

## 配置

插件所有行为都有默认值，不写配置即可正常使用。需要调整时，在 profile 配置层写入本插件的 `config` 字段，按需覆盖下面任意一项。插件使用自带的 standard-schema 校验（不依赖 `@deepseek-ai/schemastery`），因此插件管理页不会为它生成可视化配置表单，配置只走配置层。

| 键 | 默认值 | 说明 |
| --- | --- | --- |
| `enabled` | `true` | 设为 `false` 时插件完全不注册路由、不发起任何模型调用。 |
| `provider` / `model` | 空 | 建议请求固定使用的路由。**必须成对填写**才生效；只填一半时继续跟随当前会话当轮的路由。 |
| `count` | `3` | 每轮请求的候选条数，范围 1–5。模型返回少于 `count` 行可用文本时如实展示，不追加请求补足。 |
| `maxChars` | `80` | 单条建议的最大字符数（按 Unicode 码点），超出时截断并补 `…`，硬上限 200。 |
| `maxTokens` | `320` | 单次建议请求的生成上限（多候选需要多行输出）。 |
| `temperature` | `0.3` | 建议请求的温度，范围 0–1.5。 |
| `timeoutMs` | `25000` | 单次请求超时（毫秒），范围 3000–120000。 |
| `retry` | `1` | 失败或结果不可用时的重试次数，范围 0–2；`0` 表示只请求一次。 |
| `dedupe` | `true` | 批内按规范化文本去重；同时与最近展示过的建议（跨轮保留最近 10 条）、会话里最近的用户原话做重复判定，重复候选被剔除，若全部重复则按失败处理（计入重试）。 |
| `language` | `auto` | 候选语言：`auto` 跟随用户最近消息的主要语言，`zh` 固定简体中文，`en` 固定英文。其它值回退 `auto`。 |
| `instructions` | 空 | 额外偏好提示（最多 300 字符，按码点截断），只影响候选内容、语气与风格，不改变条数和格式规则。 |

配置解析是**宽松纠正**而不是报错：越界数值夹到合法区间并取整，类型不符（例如 `maxChars: "40"` 这种数字字符串可以，`maxChars: {}` 不行）回退默认值，布尔项同时接受 `true/false`、`1/0`、`yes/no`、`on/off`、`是/否`、`开/关`，`language` 不区分大小写且未知值回退 `auto`。`instructions` 会自动去掉首尾空白；因此写错一项不会把插件拦在加载阶段，实际生效值可在插件日志中对照默认值确认。

```yaml
# profile 配置层示例（节选）
- insert:
    - id: dsh-reply-suggestion
      name: 'dsh-reply-suggestion'
      config:
        count: 3
        language: auto
        instructions: 更口语一点，少用敬语
        maxChars: 40
        retry: 0            # 不想多花配额时关掉重试
        dedupe: true
```

## 隐私与网络

- **不自动发送任何消息**：采纳只是写入草稿，发送按钮仍由你按。
- **会发起额外模型调用**：每轮助手完成后，插件通过 DSH Host 的 `ctx.llm` 沿用该轮实际的 provider、模型和参数，请求生成至多 `count` 条（默认 3 条）很短的候选建议。因此，最近对话的摘要会像正常对话一样发送给你在 DSH 中配置的模型服务商。
- **发送范围受限制**：只取最近对话中的真实用户消息与有正文的助手消息，最多 12 条；单条只保留尾部最多 1200 字符，总上下文预算不超过 6000 字符；整批候选一次请求生成，默认输出上限 320 tokens、温度 0.3、超时 25 秒、最多重试 1 次（均可在配置中调整；`retry: 0` 即每轮只请求一次；重试仅在整个批次没有可用候选时发生）。
- **不新增第三方服务**：插件没有遥测、统计、外链请求或第三方依赖；不创建新会话，不占用会话轮次，也不写回会话记录。
- **建议只存在内存里**：按会话保存在 Host 进程内，每批最多 5 条、单条默认最多 80 个 Unicode 码点，另保留最近 10 条已展示文本用于跨轮去重；Host 重启或插件停用即清空。浏览器通过受 DSH 认证保护的同源 SSE 接收建议。
- **不记录敏感正文**：插件日志只记录错误名称或错误码，不打印对话、建议正文或模型凭据。代码仓库中的截图已做裁剪，不含账户、邮箱、路径或服务商信息。

如果你不愿让当前对话再产生一次模型请求，请不要安装本插件；它的核心功能就是在每轮完成后读取最近上下文并向当前模型要一句建议。生成失败时最多按 `retry` 重试一次，不会形成重试轰炸，也不会显示报错弹窗。

## 实现概览

- **Host（`lib/index.js`）**：普通 DSH Host 入口，`inject = ['webServer', 'llm', 'sessions']`，配置契约在 `lib/config.js`（standard-schema v1，Cordis 加载时同步校验）。监听 `session/event`，在 `turn/end` 且 `reason.kind === 'completed'` 时触发；记录 `request/header` 路由，调用 `ctx.llm.prepareCall(route, signal)` 与 `call.stream(...)`。`buildSystemPrompt` 按 `count` / `language` / `instructions` 生成多行提示词；一次请求的输出经 `sanitizeSuggestions` 逐行净化、批内去重并截断超长行，最多保留 `count` 条；整批无可用候选（空正文或与跨轮历史/用户原话重复）才按 `retry` 重试。`turn/start`、新的完成轮次或 `session/disposed` 会清空旧建议并通过 `AbortSignal` 中止过期生成；子代理会话不触发。历史摘要、文本净化、跨轮去重与块流收集在 `lib/text.js`，按 `block-end` 的 text 块提取，忽略 reasoning / tool-call 块。
- **传输**：同源 `GET /__dsh-reply-suggestion/events` SSE（`auth: 'required'`，沿用 DSH 认证）；新连接或重连先收完整快照，每 20 秒注释心跳。快照中每个会话的条目包含 `id`、`text`（首条）与 `alternatives`（其余候选）；只推送，不开放跨源写入。
- **Client（`lib/client.js`）**：零构建手写 IIFE Bundle，经平台 `window.__ModuleLoader__` 加载，`inject = ['slots']`，React 从平台 `require('react')` 获取，不打包框架。通过低优先级 `conversation.input.placeholder` slot 链显示建议；由隐藏的 `conversation.input.overlay` 探针找到当前输入框卡片。每个会话按批次 `id` 记录当前浏览下标（新批次自动回到第 0 条），placeholder 组件通过订阅下标变化重渲染；多于一条时显示 `(index+1)/count` 与 `Alt ↕` 提示。
- **键盘保护**：捕获阶段只在焦点位于 `[data-composer-input]` 且该卡片内确有本插件建议时处理按键。`Tab` 要求 `event.key === 'Tab'` 且不带 `Shift`/`Alt`/`Ctrl`/`Meta`，拦截后调用 `inputActions.setDraft(当前候选)`；`Alt+↓` / `Alt+↑` 仅在候选多于一条且不带 `Shift`/`Ctrl`/`Meta` 时拦截并循环切换。输入法组合输入期间与 `event.defaultPrevented` 的按键不处理。已采纳的建议在本页内存中被抑制；若 `setDraft` 抛错则回滚标记与下标，恢复后可再次按 `Tab`。插件停用会清理监听、SSE、slot 注册和内存状态。

## 兼容性

- 仅面向 DSH 的浏览器 / 桌面 Web 壳；不修改 DSH 核心代码或预构建前端资源，不影响 CLI、TUI 等其它界面。
- `engines.dsh` 为 `>=0.2.1-rc.2`；实际验证版本为 `0.2.1-rc.2`，更高版本若 slots 或会话事件接口变化可能需要适配。
- 若该轮请求没有记录到可复用的模型路由、provider 不支持额外调用，或建议生成失败/超时，则安静回退到原生 placeholder。

## 开发与测试

Node.js ≥ 20 仅用于开发和运行测试；插件本身跟随 DSH 内置运行时，**无第三方依赖、无需构建**。GitHub Actions（`.github/workflows/test.yml`）会在 Node 20 / 24 上运行 `npm run check`。

```powershell
npm test        # 纯文本逻辑 + Host 生命周期/SSE 单测
npm run check   # 语法检查 + 全部单测
npm pack --dry-run
```

目录结构：

```text
dsh-reply-suggestion/
├─ package.json              # DSH Bundle 清单：Host 入口、Web Client、cordis patch
├─ cordis.patch.yml          # 向 profile 注入 dsh-reply-suggestion 加载条目
├─ lib/
│  ├─ index.js               # Host：会话事件、模型调用、内存状态、SSE
│  ├─ config.js              # 配置契约：standard-schema 校验 + 宽松归一化
│  ├─ text.js                # 纯文本：建议净化、历史摘要、块流收集
│  └─ client.js              # 浏览器 IIFE：placeholder slot、Tab 采纳
├─ test/                     # text / config / host 三组单测（含多候选、提示词与 SSE）
├─ .github/workflows/test.yml # CI：Node 20 / 24 上运行语法检查与单测
├─ locale/                   # 插件市场中文、英文元数据
├─ assets/                   # 市场图标 + 脱敏界面截图
├─ screenshots.json          # dsh-market 详情页截图清单
├─ CHANGELOG.md              # 版本变更记录
├─ README.md / README.en.md  # 中文（默认）/ 英文文档
└─ LICENSE                   # MIT
```

## 许可证

[MIT](LICENSE) © 2026 wang.y
