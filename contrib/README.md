# 发布清单

本目录存放投稿到 dsh-market 精选目录 `awesome-dsh-plugin/awesome-dsh-plugin` 的待提交文件；它不会被打进 npm 包，也不影响插件运行。

## 1. 创建 GitHub 公开仓库并推送

仓库名：`dsh-reply-suggestion`，公开（Public）。

```powershell
git push -u origin main
```

在仓库页面 **About** 中：

- Description：`DeepSeek Harness plugin: show a model-generated next-reply suggestion in the composer after each assistant turn; press Tab to accept it as an editable draft.`
- Topics：添加 `dsh-plugin`（精选目录的检索要求）。

## 2. 发布 GitHub Release

```powershell
npm pack            # 生成 dsh-reply-suggestion-<version>.tgz（当前 0.3.0）
gh release create v0.3.0 dsh-reply-suggestion-0.3.0.tgz --title "v0.3.0" --notes-file CHANGELOG.md
```

## 3. 投稿到 dsh-market 精选目录

Fork [awesome-dsh-plugin/awesome-dsh-plugin](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin)，把 `contrib/awesome-dsh-plugin/data/plugins/w6022511__dsh-reply-suggestion.yml` 原样复制到 fork 的 `data/plugins/` 下，然后提交 PR。

- 只新增这一个 YAML，不要改动自动生成的 README。
- 精选目录合并后，dsh-market 通常会在 1 天内自动收录；应用仓库本身不接收插件条目 PR。
- 可选：注册 npm 包后，把 `dsh plugin add dsh-reply-suggestion` 写进 README 安装章节。
