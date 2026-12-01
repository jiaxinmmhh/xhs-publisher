# scripts 使用说明

这些脚本通过 `puppeteer-core` 接管本机已登录 Chrome。视频旧脚本仍保留历史目录约定；新增的图文草稿流程不写死期号、标题或素材目录。

## 运行环境（三个都要设）

```bash
export NO_PROXY='127.0.0.1,localhost'
export NODE_PATH=/path/to/node_modules        # 需要 puppeteer-core
NODE=/path/to/node                             # node 可执行文件绝对路径
```

`batch-drafts.sh` 顶部的 `NODE=` 是硬编码的，改它。新图文脚本的截图默认落在被 gitignore 的 `skills/xhs-publish/.artifacts/`，也可用 `SHOT` 覆盖。

## 脚本清单

| 脚本 | 作用 | 用法 |
|---|---|---|
| `xhs-draft-ep.js` | 上传视频 + 填标题/正文/话题 + 原创 + 合集（不点保存） | `SERIES=xip EP=03 COLLECTION="合集名" NO_CHAPTER=1 node xhs-draft-ep.js` |
| `xhs-save-draft.js` | 在已填好的发布页上点「暂存离开」 | `EP=03 node xhs-save-draft.js` |
| `xhs-draft-image.js` | 上传图文并填标题、正文、精确话题、原创声明；**不保存、不发布** | `COPY=/abs/copy.txt IMAGES_DIR=/abs/cards TITLE="标题" node xhs-draft-image.js` |
| `xhs-confirm-draft.js` | 打开草稿箱 → 图文笔记，列出标题与保存时间并核对目标 | `TITLE="标题" node xhs-confirm-draft.js` |
| `batch-drafts.sh` | 批量串起上面两个，逐期入库 | `SERIES=xip COLLECTION="合集名" zsh batch-drafts.sh 03 05 06` |
| `xhs-drafts-dump.js` | 读草稿箱列表 → `drafts.json` | `node xhs-drafts-dump.js` |
| `xhs-full-scan.js` | 服务端笔记（tab 0/1/2/3）+ 草稿箱 → `nm-now.json` / `drafts.json` | `node xhs-full-scan.js` |
| `xhs-coverage2.js` | 本地文案 vs 已发布 vs 草稿的覆盖矩阵 → `coverage2.json` | `node xhs-coverage2.js` |
| `xhs-fix-draft.js` | 打开已有草稿补原创/合集后存回 | `SERIES=xip EP=22 COLLECTION="合集名" node xhs-fix-draft.js` |

## 图文笔记：只存草稿的三步流程

从仓库根目录运行。`COPY` 兼容 `【标题】/【正文】/【话题标签】` 与 `## 标题/## 正文/## 话题标签`；`IMAGES_DIR` 会按文件名排序读入 PNG/JPG/JPEG/WEBP，或改用 `IMAGES=/a/01.png,/a/02.png` 明确指定顺序。图片数量必须为 1–9 张，`TITLE` 是防止保存到错误编辑页的精确校验。

```bash
# 0. 离线检查：不连接 Chrome，不上传、不保存、不发布
COPY=skills/xhs-publish/examples/image-note-copy.example.txt \
IMAGES=avatars/expert.png \
DRY_RUN=1 \
node skills/xhs-publish/scripts/xhs-draft-image.js

# 1. 填图文；脚本只停在编辑页
COPY=/absolute/path/to/copy.txt \
IMAGES_DIR=/absolute/path/to/images \
TITLE="与文案一致的标题" \
node skills/xhs-publish/scripts/xhs-draft-image.js

# 2. 明确只点击白色“暂存离开”；不点击红色“发布”
TITLE="与文案一致的标题" \
node skills/xhs-publish/scripts/xhs-save-draft.js

# 3. 新开一个核对页，打开草稿箱的“图文笔记”并精确检查标题
TITLE="与文案一致的标题" \
node skills/xhs-publish/scripts/xhs-confirm-draft.js
```

所有三个新脚本均支持 `DRY_RUN=1`；该模式不连接 `127.0.0.1:9222`。`xhs-save-draft.js` 的旧参数 `DRY=1` 保留为“连接后扫描白色按钮但不点击”。

图文流程**没有、也不会添加**“挂车 / 添加商品 / 关联商品”的自动化。遇到“更多活动”等遮挡弹窗，保存脚本只会按 Escape 或关闭/取消，绝不点击关联活动、商品或发布。

## 目录约定

脚本默认按这个结构找素材，不用这个结构就改脚本顶部的 `VIDEO` / `COPY` 路径：

```
{系列前缀}-ep{NN}/
  ├── output.mp4
  └── xhs-copy.txt      # 【标题】/【正文】/【话题标签】 或 ## 标题/## 正文/## 话题标签
```

## 两个必须知道的运行前提

1. **Chrome 要先开着调试端口** `--remote-debugging-port=9222`，并且已登录小红书创作服务平台。
2. **长任务一定要后台跑**。`batch-drafts.sh` 15 期约 25 分钟，前台跑会被工具超时打断，脚本半途死掉，留下半截状态。

## 别做的事

- ❌ 别 kill 这个调试 Chrome。草稿存在浏览器本地 IndexedDB，强杀重启可能全量归零。
- ❌ 别让脚本点「发布」。批量脚本化发布会被判「利用 AI 托管运营账号」。
- ❌ 图文流程不自动化挂车、添加商品或关联商品；网页编辑器没有可复用入口。
- ❌ 别信单期耗时突然从 90 秒涨到 15 分钟时的日志——那是浏览器退化了，不是网络问题。
