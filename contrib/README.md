# 发布与维护清单

本目录存放投稿到 dsh-market 精选目录 `awesome-dsh-plugin/awesome-dsh-plugin` 的条目源文件与维护说明；它不会被打进 npm 包，也不影响插件运行。

## 当前状态

- 仓库 `w6022511/dsh-reply-suggestion` 已发布 `v0.3.0`，精选目录条目已合并（[PR #24329](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/pull/24329)）。
- 条目带有审核方加入的披露：`注：注册了未接入 DSH 路由准入的 HTTP 路由。` 这是如实说明，请保留；只有未来接入路由准入并满足上游要求后，才适合提 PR 申请移除。
- npm 尚未发布（可选，见下文）。

## 每次发版后同步目录条目

1. 在插件仓库发布 GitHub Release，附上 `npm pack` 生成的 `dsh-reply-suggestion-<version>.tgz`：
   ```powershell
   npm pack
   gh release create v0.3.0 dsh-reply-suggestion-0.3.0.tgz --title "v0.3.0" --notes-file CHANGELOG.md
   ```
2. 更新 `contrib/awesome-dsh-plugin/data/plugins/w6022511__dsh-reply-suggestion.yml` 里的 `tarball`，钉住本次 release tag：
   ```yaml
   tarball: https://github.com/w6022511/dsh-reply-suggestion/releases/download/v0.3.0/dsh-reply-suggestion-0.3.0.tgz
   ```
   不要用 `releases/latest/download/`：资产文件名带版本号，下次发版会 404；每次发版都要同步改这个 URL。
3. Fork [awesome-dsh-plugin/awesome-dsh-plugin](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin)，基于上游最新 `main` 新建分支，把更新后的 `w6022511__dsh-reply-suggestion.yml` 放到 fork 的 `data/plugins/` 下，再提交 PR。
   - 只改自己这一条 `data/plugins/w6022511__dsh-reply-suggestion.yml`，不要手改自动生成的 README。
   - 精选目录合并后，dsh-market 通常会在 1 天内自动收录/刷新。

## 条目字段约定

- 允许的字段只有 `url`、`name`、`category`、`description.en`、`description.zh`、`icon`、`tarball`。**没有** `npm`/`version` 字段：npm 映射与版本由上游从 registry 和 Release tag 的 `package.json` 自动采集；发布 npm 后无需为它改条目。
- `description.en` 必填，单行，以句号结尾；`description.zh` 可选。描述只写功能，不写营销词；含 `: `（冒号加空格）时必须用引号。
- 声明 `tarball` 后，市场卡片会优先展示预构建安装命令（无 npm 映射时）：`dsh plugin --profile web add -w "<tarball>"`，并可从对应 tag 读取版本信息。

## 发布 npm（可选，想要下载量统计时）

- 本机先执行 `npm login`（在终端自行登录，不要把 token 写进仓库或对话），再到仓库根目录执行 `npm publish --registry=https://registry.npmjs.org`。本机默认 `~/.npmrc` 指向 `https://registry.npmmirror.com`，所以发布时要显式指定官方 registry。
- 发布后确认 `https://registry.npmjs.org/dsh-reply-suggestion` 的 `dist-tags.latest` 是预期版本且 `dist.tarball` 可下载；国内镜像可调用 `PUT https://registry.npmmirror.com/dsh-reply-suggestion/sync` 触发同步。
- npm 发布后可以把 `dsh plugin add dsh-reply-suggestion` 写进仓库 `README.md` 的安装章节；目录条目本身不需要改 npm/version 字段。
