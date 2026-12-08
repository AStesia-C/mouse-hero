# 鼠鼠勇者 · 界面与技术审查报告（03-ux-tech-audit）

审查日期：2026-12-08（America/Los_Angeles）｜被审版本：`6aa4b3c`（Phase 5）｜方式：无头 Chrome + puppeteer，只读审查，**未改动 `/workspace/mouse-hero` 任何源码，未提交未推送**。
为了加性能探针，我把仓库复制到 `/workspace/mh-audit`（带插桩的副本，不是正式代码）里跑；探针补丁见 `research/scripts/perf-instrumentation.patch`。

截图：`research/ux-shots/`（桌面 `desktop-*`、手机竖屏 `portrait-*`、手机横屏 `landscape-*`，共 70 余张；`metrics-*.json` 是每屏的可点击尺寸、字号、溢出的自动度量）。
脚本：`research/scripts/`（`audit-ux.ts` 全流程截图，`audit-perf.ts`/`_simprof.ts`/`_iso.ts`/`_throttle.ts` 性能，`_savebrowser.ts` 存档破坏测试，`_fonts.ts` 字体阻塞测试，`_touch.ts` 触屏平移/捏合测试）。

---

## 0. 结论速览

| 项 | 结论 |
|---|---|
| 桌面 1280×800 | **良好**。信息层级清楚，教程步骤条 + 教练气泡 + 下一步卡片可用，无控制台报错。 |
| 手机能否玩 | **能走完整个流程并完成战斗指令，但体验差，算"可点、不好玩"**。手机横屏勉强，竖屏很差。详见 §1.3。 |
| 最大体验缺陷 | ① 手机端战场被缩得极小（竖屏缩放 0.16，横屏 0.25），无法捏合放大；② 训练报告在矮屏幕（手机横屏、小笔记本）上正文被 `overflow:hidden` 裁掉，**本炉首选卡片根本看不到**；③ 设置按钮压住指令栏。 |
| 性能 | 单步模拟 500 只仅 1.2 ms（30 Hz 步长，约占 3.5% 的帧预算）；浏览器主线程 89% 空闲。**帧率瓶颈不在 JS，而在 GPU 合成 / 填充率**（`backdrop-filter` 是最大的可见成本）。 |
| 工程健康 | 构建 1.7 MB（gzip 422 KB）、无报错、训练 Worker 有主线程回退，都是好的。主要风险：**损坏存档被静默当成新游戏并会被覆盖**、Google Fonts 阻塞首屏（深圳用户尤其）、发布了 10.9 MB 的 sourcemap、无任何无障碍标注。 |

---

## 1. 界面与引导

测试流程（桌面鼠标，手机用真实触摸 `touchscreen.tap` + CDP 触摸事件）：全新存档 → 标题 → 开场说明 → 出战（教程战）→ 集中网鼠 → 紧急散开 → 战报 → 回炉 → 批量训练 → 报告 → 工坊 / 样本库 / 档案 / 设施 / 图鉴 / 报表 → 设置 → 首领战。

### 1.1 桌面（1280×800）—— 基本没问题
- 层级：顶部三枚信息胶囊（目标 / 存活 / 样本）、中部战场、底部三个指令按钮，一眼能懂。教程步骤条 `1.看它们撞壳 → 2.用失败开炉 → 3.把首选存档 → 4.再战看走位` 贯穿战斗和工坊，效果好。
- 指令按钮有 `指令 1/2/3` 编号和一行说明，选了"集中网鼠"后按钮高亮，教练气泡提示"再点战场"。
- 小问题（都不阻塞）：
  1. 战斗里的 **"调试面板（默认收起）"** 暴露给了所有玩家（`GameApp.renderHud`，`<details class="debug">`），而且每 200 ms 还在刷新一段字符串。
  2. 工坊"下一步"卡片的正文用了暗棕色，在琥珀底上**对比度很低**（见 `desktop-12-furnace.png`），"知道了"按钮几乎隐形。
  3. 战斗日志框在没有日志时是一个**空的半透明框**（`desktop-06-battle-t9.png` 左下）。
  4. "开始批量训练"是吸底悬浮按钮，会盖住"训练目标"卡片的下半（`desktop-12-furnace.png`）。
  5. 战斗中没有暂停键，2× 速度要进设置抽屉才能开（提示文字说"左下角可调 2×"）。
  6. 点指令按钮会触发 `renderHud` 整块 DOM 重建（而不是 patch），按钮在点击瞬间被替换。

自动度量：桌面战斗界面最小字号 **11 px**（`.pill .k`、`.cmd .n`），可点目标里 `设置`（51×33）、`调试面板`（218×16）偏小。

### 1.2 手机（390×844 竖屏、844×390 横屏，DPR 2，iPhone UA，触屏）
全流程**无控制台报错、无横向滚动**（`scrollWidth` 等于视口宽），说明基础的响应式没崩。但有下列确认的问题（截图编号对应文件名前缀 `portrait-` / `landscape-`）：

**A. 战场太小，且不能捏合缩放（严重）** — `portrait-06-battle-t9.png`、`landscape-06-battle-t9.png`
- 战斗相机"适配整个战场"，战场是 2200×1400：竖屏缩放 **0.16**，战场只占屏幕上部 ~360 px，**下方 60% 是纯黑**；横屏缩放 **0.25**，右侧还有一条黑边。鼠鼠和敌人在竖屏几乎是色点。
- `BattleScene` 只处理 `wheel` 缩放，没有捏合；我用 CDP 做双指捏合，缩放值**完全不变**（0.251→0.251），双指只会被当作一次平移。单指拖动平移是正常的（但当缩放 ≤ 适配值时，镜头被 `setBounds` 夹死，拖也不动）。
- 因此手机上"集中网鼠"的落点精度很差：画面 1 px ≈ 世界 6 px，手指一抖就偏 50 px 以上。
- 提示文字"拖动平移 · 滚轮缩放 · 1/2/3 快捷指令"在 ≤860 px 被 CSS 隐藏了，手机玩家得不到任何操作提示；键盘快捷键对触屏无意义。

**B. 触屏能不能完成战斗指令** — 能
- 三个指令按钮（≈ 90–130×55 px）在竖屏、横屏都能用真实触摸点中。**集中网鼠 → 点战场 → 网落下** 全链路在触屏下通过（`metrics-*.json: netTest`，日志出现"网鼠正在赶往指定位置"，选中态正确复位）。
- 但 `≤860px` 时 `.log` 被隐藏，所以点完之后**没有任何文字反馈**，只有按钮高亮消失。
- 指令栏在竖屏换行成 2 行，第三个按钮"提前收兵"被"设置"按钮（`position:fixed; left:12px; bottom:12px`）压住一角（`portrait-06`、`portrait-22`）。

**C. 顶部 HUD 互相遮挡（中）** — `portrait-06-battle-t9.png`
- 教程步骤条（`top: 86px` 写死）和教练气泡（`top: 122px` 写死）在窄屏下盖在左侧目标胶囊上，"1. 看…"被腰斩；"调试面板"胶囊盖住存活条。位置是硬编码像素，不是随内容流式排布。

**D. 训练报告在矮屏幕上被裁切（严重，桌面小窗口也会触发）** — `landscape-13-report.png`、`portrait-13-report.png`
- `.report-body { overflow: hidden }`（`styles.css:396`）。实测 `scrollHeight/clientHeight`：桌面 516/516（OK），竖屏 **800/355**，横屏 **637/111**。横屏下"本炉首选"卡片（整个报告的核心）**完全看不见也滚不到**；竖屏下首选卡片的要点被腰斩（"评语：在铁壳虫上 3.9 秒破甲…"被截）。
- 同理战报弹窗在横屏被裁（`landscape-11-debrief.png`，底部文字截断），"回炉"按钮需要自己滚才出现，没有滚动提示。

**E. 工坊布局** — `portrait-12-furnace.png`、`portrait-14-workshop.png`、`landscape-12-furnace.png`
- 竖屏下左侧导航被压成 7 列的横向条，每个按钮只有约 39 px 宽，**"训练炉""样本库"被竖排成一字一行**，点击区域 39×79 px（可点但难看）。
- 设施剖面图 + 步骤条 + 下一步卡片 + 导航合计占掉**横屏 80% 的高度**，真正的内容区只剩约 100 px（`landscape-14-workshop.png`）。
- "下一步"卡片在竖屏被挤成窄栏，文字一行 5 个字。
- 复制车间的 `- / + / 移除` 控件在竖屏下换行错位。

**F. 其他**
- `<meta viewport>` 没有 `viewport-fit=cover`，也没有任何 `env(safe-area-inset-*)`：刘海屏横屏时左下的"设置"和指令栏会贴到圆角/Home 条。
- 没有 `touch-action: none` / `manipulation`：双击或捏合可能触发浏览器页面缩放（页面 `overflow:hidden` 下容易卡成半缩放状态）。
- Phaser 用 `Scale.RESIZE` 但没处理 DPR：在 2×/3× 手机上画布按 CSS 像素渲染后被拉伸，精灵偏糊（DOM 文字不受影响）。
- 没有"请横屏"提示，也没有方向锁定。
- 目标尺寸（≥44 px）：设置 51×33、"知道了" 71×34、各"小"按钮 ~41 px 高、横屏下导航 66×22。

### 1.3 手机端能否正常玩？
- **能玩完整流程**：开场、出战、点指令、网鼠落点、战报、训练、存档、再战，都能用触摸做到，没有报错、没有死路。
- **体验达不到"正常玩"**：竖屏几乎看不清战场（缩放 0.16、无法捏合）；横屏稍好（0.25）；训练报告的核心卡片在横屏看不到；设置按钮压指令栏。建议**当前把手机定位成"横屏勉强可玩，竖屏不推荐"**，并在 P1/P2 修完后再对外说"支持手机"。

### 1.4 教程是否清楚
- 流程式教程（步骤条 + 教练气泡 + "下一步"卡片 + 底部"重看开场说明"）桌面上**清楚、节奏合理**，而且可以在设置里关闭。
- 不足：手机端教练气泡与目标胶囊重叠；"下一步"卡片对比度低；没有教玩家**如何用触屏**（拖动/捏合/点战场）；首战"几乎会输"的设计通过标题页一句小字和战斗气泡交代，但**如果玩家在战斗里把设置抽屉打开，教学就被盖住**。

### 1.5 空状态与错误状态
- 空状态：样本库、档案室、图鉴在新档里都有说明性文字，不是空白（`desktop-15/16/18`）。✔
- 存档损坏（§3.2）：**没有任何错误提示**，直接当新游戏。✘
- 训练失败（Worker 异常）：会静默回退到主线程重算，玩家无感知，但会卡 UI 数秒。
- 无网/字体加载失败：见 §3.4，页面被阻塞。
- 浏览器禁用 localStorage / 容量满：`saveCampaign` 返回 `false`，**调用方忽略返回值**，玩家以为存了其实没存（`state.ts:106`、`GameApp.persist`）。

---

## 2. 性能

### 2.1 方法
1. 在 Node 中直接跑 `BattleSim`，给 `rebuildHash / updateMice / resolveCrowding / updateEnemies / updateHazards / refreshStats / checkOutcome` 打计时，并开 `--cpu-prof`（`_simprof.ts`）。
2. 在浏览器副本里给 `BattleScene.update` 的模拟、`syncUnits`、`drawHazards` 以及 Phaser 的 `prerender→postrender` 打计时，同时开 CDP `Profiler`（`audit-perf.ts`）。
3. 隔离实验：去掉 `backdrop-filter`、隐藏 UI 层、隐藏画布，看帧率变化（`_iso.ts`）。
4. 4× CPU 节流 + 手机视口（`_throttle.ts`）。

> 环境说明：无头 Chrome + SwiftShader（CPU 模拟 GPU），帧率是**下限**，绝对值不能代表真机；相对比较和 JS 耗时才有意义。同机多次测量有 ±20% 波动。

### 2.2 单位数 vs 耗时

模拟（Node，每 1/30 s 步进的平均耗时；`iron-hill`）：

| 鼠数 | 每步均值 | p95 | 其中 updateMice | resolveCrowding |
|---|---|---|---|---|
| 100 | 0.48 ms | 1.1 | 0.24 | 0.11 |
| 250 | 0.58 ms | 0.9 | 0.34 | 0.14 |
| 500 | 1.18–1.78 ms | 1.9–5.7 | 0.74–1.09 | 0.31–0.50 |
| 1000 | 2.1 ms | 2.6 | 1.32 | 0.65 |
| 1500 | 3.4 ms | 5.2 | 2.15 | 1.02 |
| 3000 | 7.3 ms | 9.2（max 34） | 4.6 | 2.3 |

最重的关卡是 `ant-pass`（蚁群 90+ 只敌人）：500 鼠每步 **2.3 ms，p95 5.1 ms，偶发 35 ms 尖峰**。随单位数近似线性增长，**没有二次爆炸**——空间哈希起了作用。

浏览器（SwiftShader，1280×800，每帧毫秒）：

| 请求数 | 实际鼠数 | FPS | 帧内 update | 其中 sim | syncUnits | Phaser 提交 |
|---|---|---|---|---|---|---|
| 100 | 100 | 23 | 0.4 | 0.29 | 0.06 | 0.32 |
| 250 | 247 | 14–33* | 2.2 | 1.8 | 0.24 | 0.74 |
| 500 | 496 | 25 | 1.4 | 1.2 | 0.14 | 0.68 |
| 1000 | 999 | 22 | 3.7 | 3.5 | 0.22 | 1.5 |
| 1500 | 1498 | 18 | 6.5 | 6.0 | 0.51 | 2.3 |
| ant-pass 500 | 397 + 96 敌 | 21 | 2.5 | 2.2 | 0.24 | 1.5 |

\*SwiftShader 抖动很大，100 只和 500 只 FPS 几乎一样，说明**帧率主要不由单位数决定**。CDP 采样 6.3 s：**主线程 89% 空闲**，JS 里 `updateMice` 82 ms（1.3%）、`resolveCrowding` 41 ms、`batchSprite` 18 ms、`syncUnits` 18 ms、`StableSort`（Phaser 深度排序）10 ms。

4× CPU 节流 + 844×390@2：500 只每帧 JS 约 **5 ms update + 2.3 ms 渲染提交 ≈ 7 ms**，仍在 16.7 ms 预算内；1000 只约 13 ms，开始贴线。**500 只在中端手机的 CPU 侧没有问题**。

### 2.3 隔离实验：GPU 合成才是大头

500 只，SwiftShader（FPS）：

| 视口 | 基线 | 去掉 `backdrop-filter` | 隐藏 UI 层 | 隐藏画布 |
|---|---|---|---|---|
| 1280×800@1 | 27.5 | 28.3 | 29.5 | 40.5 |
| 844×390@2（两次） | 40.5 / 22.3 | 60.3 / 43.3 | 58.5 / 41.0 | 48.5 / 38.3 |
| 390×844@3 | 29.8 | 44.8 | 37.0 | 36.5 |

在手机视口（DPR 2–3）下，**仅去掉 `.pill/.cmd-bar/.log/.debug/.coach` 的 `backdrop-filter: blur(6px)`（`styles.css:170`），帧率从约 22–40 升到 43–60（约 1.5–2×）**；桌面 DPR 1 几乎无影响。原因：半透明模糊层叠在每帧都在变的 WebGL 画布上，浏览器每帧都要重新对背景采样模糊。真 GPU 上差距会小一些，但手机集显上依然是已知的坑。

### 2.4 热点排名

**帧时间（用户感知）**
1. **GPU 合成 / 填充率**：`backdrop-filter` 叠在动态画布上；加上全战场 `TileSprite` 地面（2800×1800）、地形整图、DPR 2–3 的整屏重绘。这是目前最大的可优化项，且只要改 CSS。
2. **模拟 `updateMice`（含空间哈希邻域查询）**：CPU 剖析里 `SpatialHash.query` 自耗时 29%，`updateMice` 22%（Node，500–1500 只）。每只鼠每步做分离、找目标、局部质心等多次邻域查询。
3. **`resolveCrowding`（碰撞求解）**：自耗时 27.5%。每个 sim 步里**重建哈希 4 次**（`step` 里 2 次、`resolveCrowding` 里 2 次），分 2 遍求解，再对每只鼠扫描所有敌人（O(鼠×敌)，`ant-pass` 有 96 个敌人时放大）。

**其余（次要，当前不是瓶颈）**
- Phaser 渲染：每只鼠 2 个 Image（本体 + 影子），共 ~1000 个显示对象；阵亡的鼠永不销毁；每帧对每只活鼠调用 `setPosition/setScale/setTint/setDepth`，其中 `setDepth(5 + y/10000)` 每帧改变会触发 Phaser 的深度重排（`StableSort`），精灵来自程序化生成的多张独立纹理，**没有合图，合批会因纹理切换被打断**（`sprites.ts`/`generateTextures`）。
- `SpatialHash`：用 `Map<number, number[]>`，`clear()` 遍历历史上出现过的所有桶；每次 `query` 对每个格子做一次 `Map.get`。换成定长网格 + 计数排序（`Int32Array`）可砍掉大量哈希开销和 GC。
- DOM：HUD 每 200 ms 做一次 `patchHud`（只改 textContent），耗时在 profile 里排不上号；但 `useCommand` 会整块 `renderHud`，且 `debugText` 即使面板收起也在算。不是瓶颈。
- 尖峰：`ant-pass` 偶发 35 ms 单步（Node），疑为大量敌人同时寻路 + GC；会表现为偶尔一顿。

### 2.5 可落地优化方向
1. **CSS**：`.pill/.cmd-bar/.log/.debug/.coach` 去掉 `backdrop-filter`，改成更不透明的纯色背景（`rgba(26,20,16,.88)`）；移动端（`pointer: coarse`）强制关闭。**成本几行 CSS，收益最大。**
2. **哈希换结构**：`SpatialHash` 改为固定大小格子数组 + 一次计数排序重建（零分配、无 `Map`），并把一个 sim 步内的 4 次重建合并为 2 次（移动前一次、碰撞求解后一次，且碰撞求解内第二遍可用就地调整代替重建）。
3. **敌人碰撞**：`resolveCrowding` 里对敌人也建一个小哈希，或只对"靠近敌人的鼠"做检查（先用包围盒过滤）。
4. **减少每帧 Phaser 调用**：只在值变化时才 `setTint/setScale`；`setDepth` 改成按 y 分层的 8–16 个固定深度桶（或让 `sortChildrenFlag` 只在每 N 帧排一次）；阵亡单位回收到对象池或转成静态底图（`RenderTexture` 烘焙尸体）。
5. **合图**：把鼠/敌/特效纹理合成一个 atlas（启动时用 `RenderTexture` 或离线脚本拼），让单位全部走同一批次。
6. **LOD**：战场缩小到 `zoom < 0.3`（手机适配视图）时，不再画影子、不再算步态/挤压变形，鼠只画单色点（或 `Phaser.GameObjects.Blitter`）。手机适配缩放 0.16–0.25 时玩家本来就看不到这些细节。
7. **DOM**：`useCommand` 只切换按钮 class 而不整块重建；`debugText` 面板收起时跳过；`patchHud` 降到 4–5 Hz 已足够。
8. **Worker 化模拟（远期）**：当前 500 只每步 ~1.2 ms，不需要；若要上 1500 只以上再考虑把 sim 放进 Worker + `SharedArrayBuffer`。
9. **基准**：把 `scripts/perf.ts` 升级成"固定种子战斗 → 输出每步/每帧毫秒分解"，并加到 CI，防止回退（现在只有 FPS 一个数）。

---

## 3. 工程健康度

### 3.1 构建体积
- `vite build`：主包 **1,711 KB（gzip 422 KB）**，Worker 96 KB，CSS 22.7 KB（gzip 6 KB），HTML 0.9 KB。构建警告"chunk > 500 KB"。
- **sourcemap 一并发布到 Pages**：`index-*.js.map` 10.9 MB + `trainWorker-*.js.map` 0.3 MB（`vite.config.ts: build.sourcemap: true`，`deploy.yml` 把整个 `dist` 当产物）。浏览器正常不会下载，但**白白占 Pages 容量、也暴露了完整源码**；调试需要的话可改成 `"hidden"` 并上传为 CI 产物。
- Phaser 占主包约 3/4（1.2 MB+）。可选：`import Phaser from "phaser/src/phaser-core"` 或自定义 Phaser 构建、`manualChunks` 把 phaser 单拆（利于缓存，因为 phaser 版本几乎不变）。
- 没有 PWA / Service Worker，没有离线缓存；每次刷新重新下载 ~430 KB（有 Pages 的 304 缓存）。

### 3.2 存档与迁移（`src/app/state.ts`）
我用 17 种破坏性输入测了 `migrate()`，再用 6 种坏存档在真实浏览器里重载（`_savebrowser.ts`）：

| 输入 | 结果 |
|---|---|
| `{}` 空对象、`flags:null`、`lab:null`、`cleared:"abc"`、`reports:"x"`、`bestiary:[]`、`guideSeen:"abc"`、`archive:[{}]` | ✔ 正常回落到默认值 |
| `library:[null]`、`lastTemplates:[null]` | ✘ **`migrate` 抛 TypeError** |
| `library:"abc"` | ✘ **抛 TypeError**（`.map is not a function`） |
| `cheese:"abc"`（字符串/NaN） | ✘ **不校验数值**，基地显示 `奶酪 NaN`，且 NaN 被原样写回存档 |
| 非法 JSON | `loadCampaign` 返回 `null` → 当新游戏 |
| 版本号 `v:99`（未来版本） | ✘ **忽略 `v`，照常加载并以 v4 写回**，新版新增字段会被默默丢掉 |
| `v:1` 极简旧档 | ✔ 补全默认值 |

关键问题：
1. **`migrate()` 一旦抛错，`loadCampaign` 的 `catch` 返回 `null`，游戏当作新游戏启动；原存档仍在 localStorage，但第一次自动存档就会覆盖它，且没有备份、没有任何提示。** 对一个"养成"类游戏，这等于一次小 bug 抹掉全部进度。
2. **没有按版本号分步迁移**：`SAVE_VERSION` 是 4，但迁移逻辑是"全部字段用默认值补齐"，没有 `if (v < 3) …` 的步骤；`v` 只写不读。以后改数据结构（比如模板字段改名）会静默丢数据。
3. 缺少数值/类型校验层（`cheese/biomass/serial/lab 等级` 应夹到合法区间，数组元素过滤 `null`）。
4. `saveCampaign` 的返回值被忽略；容量满或隐私模式下玩家不会知道没存上。没有"导出/导入存档"，也没有多槽位。
5. 存档尺寸：`reports.slice(-16)`、`lastTemplates.slice(0,24)` 有上限，是好的；没有压缩，长期游玩 localStorage 5 MB 上限暂时够。

### 3.3 错误处理与控制台
- 三种视口的完整流程中 **0 个 `pageerror`、0 个 console error/warning、0 个失败请求**（见 `metrics-*.json: errors`）。
- 但**没有全局 `window.onerror` / `unhandledrejection`**，也没有错误边界：战斗回调里抛一个异常，画面会冻住，玩家只能刷新，且最近一次自动存档之后的进度会丢。
- 训练 Worker：`onmessage` 的 `error` 和 `onerror` 都会回退到主线程重算（好）；但回退会**阻塞主线程数秒**、没有给玩家任何说明；`requestId` 写死为 1，旧 Worker 迟到的消息会被当成新的（目前因 `terminate()` 不会出问题）。
- 页面不可见/切后台：Phaser 的 rAF 暂停，`delta` 被 `min(delta,200ms)` 限幅，不会一次性快进，**但音频合成仍可能继续**（未监听 `visibilitychange` 静音）。
- 调试钩子：`?debug` 才暴露 `__mhDebug`，`window.__mh` 总是暴露（含 `view/focus` 等），无害但建议在生产构建里去掉。

### 3.4 首屏与外部依赖（对深圳用户风险高）
- `index.html` 用 `<link rel="stylesheet" href="https://fonts.googleapis.com/…">` 加载 Noto Sans SC + ZCOOL XiaoWei，**这是渲染阻塞资源**。我在测试里把 `fonts.googleapis.com / gstatic.com` 请求挂起 8 秒：**标题页 9.6 秒后才可交互**（`_fonts.ts`，`desktop-24-fonts-blocked.png`）。Google Fonts 在中国大陆通常不可达或极慢，而用户本人和目标玩家都在大陆。
- 另外，Noto Sans SC 全量字体很大；CSS 里写了系统回退（`PingFang SC`、`sans-serif`），所以失败后仍可读，只是等待太久。

### 3.5 无障碍
- 好的：全部可交互元素是真正的 `<button>`，没有被 `outline:none` 抹掉焦点环；`<html lang="zh-CN">`；有 `prefers-reduced-motion` 与游戏内"减少特效"开关。
- 缺的：
  1. 没有 `aria-live`：战斗日志、教练气泡、训练完成都不会被读屏；
  2. 画布没有 `role="img"` / `aria-label`，战斗对读屏用户完全不可见（可接受，但应有文字说明）；
  3. 最小字号 11 px（`.pill .k`、`.cmd .n`、报告脚注），对比度偏低的暗色文本（`下一步`卡片、`.hud-steps .st`）；
  4. 触屏目标 < 44 px 的控件较多（§1.2-F）；
  5. 完全依赖颜色区分的状态（词条 chip 的颜色、红色风险备注）没有文字/图标补充；
  6. 设置抽屉是 `position:fixed` 的浮层，打开时没有焦点陷阱，也没有 `Esc` 关闭；
  7. 无高对比度/字号缩放选项。

### 3.6 代码可维护性（顺带）
- `GameApp.ts` 1,878 行，一个类管标题/基地/战斗 HUD/报告/设置/调试，`renderHud` 里有死代码（`cmdBtn` 里先建了一个 `b` 再 `void b`）。建议拆成 `screens/*.ts`。
- `BattleScene.syncUnits` 里每种敌人的动画写成 if 链，新增敌人要改三处（`ENEMY_TEXTURE/SCALE/SIDE_VIEW`、`makeEnemyGO`、`syncUnits`）。
- 没有任何自动化测试进 CI；`scripts/balance.ts` 等是手动跑的。`deploy.yml` 里 `npm run build` 包含 `tsc --noEmit`，类型检查是有的。

---

## 4. 改进方案 · 前 10 项（按 影响 / 工作量 排序）

排序依据：先看对"能不能玩、会不会丢进度、能不能打开"的影响，再看工作量。工作量：S ≤ 半天，M ≈ 1–2 天，L ≥ 3 天。

| # | 改进 | 影响 | 工作量 | 涉及文件 |
|---|---|---|---|---|
| **1** | **存档防丢**：`migrate` 每个字段做类型/范围校验并过滤 `null`；`loadCampaign` 失败时**不要静默当新档**——先把原始字符串备份到 `mouse-hero-save.bak`，再弹出"存档损坏，已备份，可导出/重新开始"；按 `v` 做分步迁移，`v` 高于当前版本时拒绝覆盖并提示；`saveCampaign` 失败要在 UI 提示；加"导出/导入存档"按钮。 | 高（养成游戏丢档致命） | S–M | `src/app/state.ts`、`src/app/GameApp.ts`（`persist`、标题页、设置抽屉） |
| **2** | **去掉 / 降级 `backdrop-filter`**：HUD 面板改纯色半透明；`@media (pointer: coarse)` 强制关闭；顺手把 `.log` 空状态隐藏。 | 高（手机帧率约 1.5–2×） | S | `src/styles.css`（约第 166–173 行） |
| **3** | **自托管 / 去阻塞字体**：移除 Google Fonts `<link>`；ZCOOL XiaoWei 做子集（只含游戏标题/标题用字）自托管，正文改用系统字体栈（`"PingFang SC","Microsoft YaHei","Noto Sans SC",sans-serif`），`font-display: swap`。 | 高（深圳玩家首屏可能卡 10 s 以上） | S–M | `index.html`、`src/styles.css`（`--font-*`）、`public/fonts/`（新增） |
| **4** | **手机战场可看清**：支持双指捏合缩放；按战场长宽比选择"覆盖式"而非"包含式"缩放（竖屏可优先适配战斗发生的那一半）；竖屏下让战场垂直居中；加 +/- 缩放键与"跟随主力"按钮；`touch-action:none` 给画布；处理 DPR（`scale.zoom` 或 `render.resolution`）。 | 高（手机能不能玩的关键） | M | `src/view/BattleScene.ts`（输入、`fitBattlefield`、相机边界）、`src/app/GameApp.ts`（HUD 按钮）、`src/styles.css` |
| **5** | **修矮屏裁切**：`.report-body`、战报弹窗、工坊内容改为 `overflow:auto` 并加滚动提示；"处理候选/存档"按钮吸底；横屏下折叠设施剖面图与导航（只在需要时显示）。 | 高（横屏手机和小笔记本看不到本炉首选） | S | `src/styles.css`（`.report-body`、`.report-sheet`、`.modal`、`@media`）、`src/app/GameApp.ts`（`showReport`、`showDebrief`） |
| **6** | **手机 HUD 重排**：≤860 px / 矮屏单独的布局——顶栏压缩成一行，教程步骤条和教练气泡改为流式（放进 HUD 栈里而不是写死 `top`）；指令栏横向 3 等分、高 ≥ 48 px；设置按钮移到右上并避开指令栏；恢复战斗日志（一行滚动）和操作提示；加 `viewport-fit=cover` 与 `env(safe-area-inset-*)`；横屏提示。 | 高 | M | `src/styles.css`、`index.html`、`src/app/GameApp.ts`（`renderHud`、`cmdBtn`）、`src/app/guide.ts`（`stepsEl`） |
| **7** | **模拟热点优化**：`SpatialHash` 改为 `Int32Array` 定长网格（计数排序重建）；每步重建哈希次数 4→2；`resolveCrowding` 对敌人碰撞用包围盒/小哈希过滤；`ant-pass` 排查 35 ms 尖峰并减少每步分配。预期 `updateMice+resolve` 降 30–50%，为 1000 只留空间。 | 中（现在不是瓶颈，但有余量与未来扩展价值） | M | `src/sim/spatialHash.ts`、`src/sim/battle.ts`（`rebuildHash`、`resolveCrowding`、`updateMice`、`step`） |
| **8** | **渲染降本**：合图 atlas 让单位同批次；`setDepth` 改成深度桶；变化才 `setTint/setScale`；阵亡单位烘焙成静态底图或回收；`zoom < 0.3` 时 LOD（无影子、无变形、无步态）；`prefers-reduced-motion`/低端机自动开"减少特效"。 | 中 | M–L | `src/view/BattleScene.ts`（`spawnUnits`、`syncUnits`）、`src/assets/sprites.ts`、`src/assets/manifest.ts` |
| **9** | **错误兜底与可观测**：加 `window.onerror`/`unhandledrejection` 友好错误页（含"导出存档/重新加载"）；Worker 回退时提示"正在用兼容模式训练"；生产构建去掉 `window.__mh`；sourcemap 改 `hidden`（不发布到 Pages）；调试面板仅在 `?debug` 显示；`visibilitychange` 时暂停战斗并静音。 | 中 | S | `src/main.ts`、`src/app/GameApp.ts`（`renderHud`、`startTrain`、`boot`）、`src/view/BattleScene.ts`（`exposeHook`）、`vite.config.ts`、`.github/workflows/deploy.yml` |
| **10** | **无障碍与可读性底线**：最小字号提到 12–13 px；"下一步"卡片、`hud-steps` 文字提高对比度；触屏目标 ≥ 44 px；日志/教练气泡加 `aria-live="polite"`；设置抽屉加 `role="dialog"`、焦点陷阱、`Esc` 关闭；战斗界面加暂停键与显性 2× 速度按钮。 | 中 | S–M | `src/styles.css`、`src/app/GameApp.ts`（`renderHud`、`mountSettings`）、`src/app/guide.ts`、`index.html` |

**建议的执行顺序**：先做 1、2、3、5（都是 S 档、收益立刻可见、风险低），再做 4 + 6（手机体验一整块），然后 9、10，最后是 7、8（性能深挖，等内容更多、单位数需求上去再做）。

---

## 附：关键数字与证据索引
- 手机战斗缩放：竖屏 0.16、横屏 0.25（`ux-shots/metrics-portrait.json`、`metrics-landscape.json` → `touchCam`）。
- 捏合无效：`landscape-23-after-pinch.png`，`_touch.ts` 输出 `zoom` 不变。
- 报告裁切：`landscape-13-report.png`（`reportScroll.sh=637, ch=111`）。
- 帧率隔离实验：`research/scripts/_iso.ts`；浏览器每帧分解：`research/scripts/perf-results.json`。
- Node 模拟分解：`research/scripts/_simprof.ts`（运行：`npx tsx`，需在带依赖的副本中）。
- 字体阻塞：`desktop-24-fonts-blocked.png`，标题页 9.6 s 才可交互。
- 存档破坏性测试：§3.2 表；复现脚本 `_savebrowser.ts`。
