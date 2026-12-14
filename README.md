# 图画消消大战 · 公开源码快照

这是《图画消消大战》的**源码 + 文档**公开快照，对应本地冻结版本 `b37831e`（`p3-freeze`）的源码状态。

- 公开标签：`p3-freeze-public`
- 公开内容：`core.js`、`game.js`、`js/`、`tools/`、`qa-*.cjs`、`wx-minigame` 源文件、`docs/` 文档与数据、`RELEASE-CLOSEOUT.md`。
- **不包含**：`assets/`、`dist/`、微信小游戏构建包、`wx-minigame/js/` 生成文件、`wx-minigame/images/`、`wx-minigame/fonts/`、`docs/screenshots/`、`.studio/`、本地历史与私有标签。
- 这是单提交的公开快照，不包含原仓库的完整提交历史；原 `p3-freeze` 标签仍在本地，不对应本快照。
- `wx-minigame/project.config.json` 中的生产 AppID 已脱敏为 `touristappid`；`RELEASE-CLOSEOUT.md` 中的 AppID 也已脱敏。运行前请填入自己的小游戏 AppID。

## 构建与测试

源码快照缺少美术资源、字体和生成产物，不能直接运行；完整构建需要私有素材。

```bash
node tools/build-wx.mjs
node qa-flows.cjs --enforce-ftue-time
node qa-flows.cjs --wechat --enforce-ftue-time
node qa-meta.cjs
node qa-social.cjs
```

## 当前状态

- 玩法、内容和存档格式对应 `p3-freeze` 快照。
- Gate 7A 为「跳过 / 风险接受（未验证）」：难度全量未完成，第 61 关未修，星级仍沿用归档锚点。
- 第 501–800 关胜率比目标上限高 1.43pp，作为已接受例外。
- 微信小程序上线仍需：后台类目/资质/备案、生产隐私配置、最低基础库真机验证、正式激励视频广告位与真机播放闭环。
- 广告位目前为空，走限免回退；未配置生产广告。

## 许可

本仓库未附开源许可证，默认保留所有权利；如需对外授权复用，请由权利人在 GitHub 添加许可证。
