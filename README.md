# 我会永远陪着你 · Coopanion 版

**内置可迁移记忆 × 可选 QQ/B站通道**：记忆不是孤岛——QQ 的消息、B站的观看、主动开口的由头共用同一份上下文。

> 把 AstrBot 插件 [`astrbot_plugin_private_companion`](https://github.com/menglimi/astrbot_plugin_private_companion)（中文名同样是「我会永远陪着你」）里
> **“有自己的生活、会在合适的时候主动开口”** 这套机制，独立实现成 Coopanion 的 World 扩展。

npm：`cortico-world-private-companion` · 当前 `0.12.5`。首次升级请先备份 `records.json`/`.bak`/`state.json`。

## 致谢与来源

- **原作者：menglimi**，原项目：[menglimi/astrbot_plugin_private_companion](https://github.com/menglimi/astrbot_plugin_private_companion)（AstrBot 插件，7.0.0）。
  生活连续、主动联系、关系卡、表达分寸这些产品设计来自原作者，本项目只是把它们搬到桌宠上的另一种实现。
- 原插件文档：[插件 Wiki](https://vue.syuan.org)；提示词的组织方式可参考原仓库的 `docs/PROMPTS_INVENTORY_20261018.md`。
- **本项目是独立实现**：TypeScript 重写，不含上游 Python 代码；`ENV_PROMPT.md` 的分寸文案为本项目自写（只借鉴“要有由头、状态归属、别播报清单”这些结论），不是上游提示词的拷贝。
- 名字与显示名沿用原插件，作为来源标注；如果原作者认为不妥，改掉即可。
- 图标由使用者提供（蓝发精灵形象），仅用于本扩展的卡片头像。

## 首次连接 QQ 和 B站

在扩展设置中打开所需通道，然后进入同名页签。如果页签尚未出现，刷新管理页面。

- **B站**：点击「扫码登录」，使用手机哔哩哔哩 App 扫码并确认。昵称出现后即可使用观看记录等账号功能。登录态保存在本扩展的数据目录，下次启动自动读取。
- **已有 B站 Cookie 文件**：可以继续在设置中指定文件，重启后生效。留空时优先使用扫码保存的账号。
- **QQ**：在 OneBot 实现中开启正向 WebSocket 服务端，将其地址和 Token 填入 QQ 页签的「连接设置」，点击「保存设置」再点「连接」。
- **迁移到独立凭据**：以前依赖其他扩展登录态的用户，请在本扩展 B 站页扫码，或显式指定自己的 Cookie 文件，主人 UID 也在本扩展单独填写。QQ 新填的 Token 保存为 `COMPANION_ONEBOT_TOKEN`。开启 QQ 语音转写或按需联网时，在当前部署的 `.env` 中配置 `COMPANION_DEEPSEEK_API_KEY`。
- **发 QQ 语音**：配置 GPT-SoVITS 并确认语音预览可用后，`qq_send` 可传 `voice: true` 发送 OneBot 语音段。

在「试验性功能 → 本地视觉模型」下方可以开启「QQ 表情包和图片优先使用本地视觉模型」。默认关闭。开启后优先发送本地生成的文字描述，减少主模型的图片 token 消耗。识别速度和效果取决于本机硬件及模型，识别失败时回退到原有看图方式。

## 一起看时提前看

在「配置 → B 站」开启「一起看时提前看」，可将提前量设为 1–60 秒。开关默认关闭，提前量默认 10 秒。播放进度到达目标后，鱼鱼留约 0.8 秒再显示播放器气泡。启用了 GPT-SoVITS 本机外放且声音已备好时，气泡会带语音。

鱼鱼用当前支持图片的模型单独看目标画面，可以选择安静陪看。开启后会产生该模型的调用用量。暂停会等，跳走或反应太晚会略过；视频流或模型暂时不可用时恢复普通陪看。

## 记忆 × QQ × B站多功能联动

三个功能不是并排放，而是尽量互相补位、共享上下文：

- **QQ → 记忆**：聊天、图片含义、文件和语音转写进入同一套记忆；群里没点名的消息会成为主动开口的由头。
- **B站 → 记忆**：自己看、一起看、字幕和热评会留下 episode。鱼鱼看完后可以决定现在聊、晚点聊，或者自己留着。
- **B站私信 → 上下文**：分享会带 BV、标题和链接；主人私信会明确标注“主人本人”，不会和系统通知混淆。
- **主动开口**：QQ 群聊、B站观看、记忆里的未完成话头、日程/天气/节日一起进入效用判断，决定“现在值不值得开口”，而不是随机问候。
- **模型跨通道做事**：在 QQ 里看到 B站链接可以转去观看/一起看，在 B站看完也可以回到 QQ 分享；通道是工具，不抢对话。

「鱼鱼闲时主动做事」默认开启。清醒、有精力、未在忙且至少 30 分钟无人说话时，一段新的空闲、日程、心情或时段变化可以给鱼鱼一次选择。相同情境当天只问一次，两次至少隔 45 分钟。鱼鱼可以单纯想逛逛，也可以写一条生活手记，或什么都不做。手记在生活面板的日记中查看。开启 QQ 设置里的「允许闲时发 QQ 空间说说」后，已连接的 SnowLuma / NapCat 账号也可以发好友可见的文字动态，每个本地自然日最多尝试一次。

在扩展的「配置」页签可以按场景浏览或搜索全部配置。首页显示常用开关，分类里的字段直接展示；修改后约 700 毫秒自动保存，也可以点「保存修改」手动写入。

> **本版 B站本地字幕能力均为可选，默认关闭。** 使用前需要自行安装 Python / faster-whisper / 本地模型，或配置本地视觉服务；长视频首次处理会较慢，不调用收费接口。

在「配置 → B 站」打开「用本地视觉读画面字幕」后，鱼鱼优先读原字幕；没有可用字幕时用 FFmpeg 逐帧检查视频下方 46% 的画面变化，跳过字幕区域近似不变的帧，对其余帧逐张识字，每段视频上限 192 MiB。相邻重复字幕合并并保留时间轴。成功的字幕存在本机，长片或快速闪过的文字可能漏读。纯声音视频不会生成语音转写。

### 本地语音转写

「配置 → B 站 → 无字幕时看视频」默认关闭。开启后优先读取 B 站字幕轨，缺字幕时只下载本分 P 的音轨（最大 96 MiB），本地检测人声并生成带时间轴的文字。转写与本扩展的视觉模型排队使用显卡，转写进程在任务结束后退出。没有清晰人声时给出提示；若也开启画面字幕识别，则在没有转写文字时尝试画面。按 BV、分 P 和模型目录缓存转写结果。关闭转写时，鱼鱼自己选新片、重看或搜索都会优先带字幕的候选；主人点播仍按指定视频处理。

扩展包包含转写程序和一次性安装脚本。进入扩展目录，在具备 Python 3.10/3.11 的机器上执行下列命令安装依赖并下载约 1.6 GB 的 large-v3-turbo 权重。将数据目录替换为本机实际路径。默认安装 CPU 版本；CUDA 需要运行环境可加载兼容的 cuBLAS、cuDNN。准备完成后，转写使用本地文件，不调用收费接口。

```powershell
python src/channels/setup-local-asr.py --data-dir "D:/Coopanion/data/home/companion/data/private-companion"
```

已有模型和环境时，给同一个脚本附加 `--python <python.exe路径> --model-dir <CTranslate2模型目录> --device cuda`，即可直接复用，无需重复下载。

### 本地视觉进程

要让扩展管理本地 llama.cpp 视觉进程，在角色的 `private-companion/local-vision.json` 填写 `executable`（llama-server 路径）、`weights`（视觉 GGUF）、`projector`（对应 mmproj）、`base`（与设置相同的 127.0.0.1 HTTP 地址，包含 /v1）和 `model`（模型 ID）。`gpuLayers` 可选。扩展在有任务时启动模型，最后一个请求完成或失败时退出；已由其他程序启动的服务继续由原程序管理。自定义图片描述命令沿用自己的启动方式。

开启「B站自己看」后，选择时会列出新片和看过的旧片，也会提醒鱼鱼上次主动选了什么。鱼鱼点名 BV、选择文字或带画面。也可以按自己的兴趣搜新片，或凭记得的标题关键词查找清单外的老片，再决定看不看。点名的片子不可用时本次跳过。不再按固定间隔自动抽片，只在闲时活动里由她选择；每日文字/画面额度继续生效。看完后鱼鱼独立选择现在分享、延后或自己留着，并逐项决定评论、@、点赞和投币。想分享的感受会进入主动联系的由头系统，遵守原有免打扰和频率设置。

看完后鱼鱼也会考虑是否点赞、投一枚币或留条评论。决定评论后，她再判断要不要 @ 主人。点赞、投币和顶层评论都按账号与视频去重，仍使用现有互动开关和评论额度。

QQ 和 B站都可以单独关闭；只开记忆也完整可用，打开通道后才多出这层联动。

鱼鱼自己看完 B 站视频后，可以留一句下次想做的事，例如找同系列的下一集。最多同时保留 5 条，按各自的观看时间保留 7 天。相同文字合并，超过上限保留最近的 5 条。旧版单条想法自动沿用。闲下来时，鱼鱼可以按编号选一条继续、暂时搁着或明确放下。观看失败、跳过或改看其他片子都不会清除原来的想法。成功接续并投递观感后只收起对应的一条。

续接时可找短片，也可以直接指定确切的新片 BV，仍受最长时长和每日观看额度限制。已知 BV 时按 BV 判断观看记录，避免相似标题误伤不同集。

## 它做什么 / 不做什么

| 机制 | 这里有 | 说明 |
| --- | --- | --- |
| 角色状态 | ✅ | 精力、心情、在做什么、在哪、睡没睡；随真实时间演化，关机再回来按逝去时间补算 |
| 每日节目单 | ✅ | 按日期做种子生成几件小事，可被模型或人改写；日程会成为主动开口的由头 |
| 主动联系 | ✅ | 事件/状态触发、免打扰、每日上限、刚聊完静默、同由头 6h 冷却；由头必须从生活/记忆/状态里推出来，不再用计时器 |
| 开口效用 | ✅ | `由头值 − 打扰成本 ≥ 阈值`；忙/刚聊/刚主动/未回应/重复计入成本，黏人度可调；**记忆类由头绕过“刚聊过”**；`gate` 可一键回退旧阈值 |
| QQ / B站通道 | 🧪 | 可选：原生 OneBot 连接/消息/图片/动图抽帧/217 个 action 目录与 `qq_actions`/`qq_call`/接收策略/文件语音/引用回复/群管 UI/`qq_*` 与旧别名工具 + 独立 QQ 面板；B 站（搜索/信息/热评/弹幕/字幕/观看记录/自己看/抽帧/一起看；@/私信后台直推；显式评论/私信回复、点赞/投币/收藏/关注/分享/弹幕/评论操作、图片上传、观察帧分享；是否 @/私信主人由模型判断，账号签名/头像可改）；Screen 看屏幕（默认开启，可在设置关闭；沉默时会自动看一次桌面）+ `bili_*` 工具 + 独立 B站面板；支持面板扫码登录 |
| 可视化面板 | ✅ | 「记忆」（`life`，只读）：此刻、整行一天时间条（事件带文字标签）、主动联系决策、3D 记忆星图、全库搜索、概览/最近记忆、合并摘要/撤销合并、心理活动筛选、关系与用户模型；旧记忆面板已下线，导入审核继续走 CLI |
| 用户模型 | ✅ | 从记忆推导「我对他的理解」（身份/偏好/作息/近况/心情/假设），有内容时替代人物摘要；假设带「也许」 |
| 关系卡 | ✅ | 称呼、关系、生日、备注；支持多 key，模型可读写 |
| 日记 | ✅ | 按部署时区一天一页，每笔保留原文和时间，可翻阅旧日记。鱼鱼可以先读当天内容再追记。 |
| 内置记忆 | ✅ | 原始事件层 + 六类派生记录（episode/fact/person/thread/self/rule）；BM25（CJK 2-gram）+ 新近度 + 重要度 + 身份信息；规则常驻、人物摘要、工作记忆、情绪回声；完全重复与近似重复去重 |
| 复习与遗忘 | ✅ | `useCount` 强化 + 自适应半衰期；夜间复习队列；相似 episode 合并成摘要（原文归档、`mergedFrom` 可回查） |
| 胡思乱想 | ✅ | 空闲时基于人物/约定/最近经历写低权重 `episode`（tag `musing`），每天 1-2 次；不进默认上下文，可检索 |
| 记忆版本 | ✅ | `subjectKey` 同主语更新为版本，旧版本保留；thread 会从正文/`what` 自动推断主语，fact/person 需显式 `details.subject` / `personId`；`companion_memory_read` 看全文/历史，`companion_memory_timeline` 看时间线 |
| 记忆导入导出 | ✅ | 版本化 bundle（`companion-memory/2`）；`companion_memory` 的 stats/export/import/prune/forget；导入隔离区 + CLI 审核；v1→v2 迁移脚本 |
| GitMem 读穿 | ⚠️ 可选 | 主库仍是 `companion-memory/2`；主库没命中时只读检索旧 GitMem 的 `notes/handoffs`，不写回、不投影、不双向同步 |
| 原插件的记忆引擎 | ❌（未照搬） | 原插件 7.x 自带独立 SQLite 记忆（来源记忆/画像/共同经历 + 混合召回 + 每日反思）。本移植没有沿用它的实现，而是内置了自己的记忆库（0.2.0），旧数据可以用脚本导入 |
| 说话分寸 | ✅ | 一段可编辑的环境提示词（`ENV_PROMPT.md`），进 system 前缀 |
| 人格本身 | ❌（不归它管） | 人格仍由 `CONSTITUTION.md` 提供；本扩展只加“过日子”的那一层 |
| 对话管线 / 生图 / 识屏 | ❌ | 对话仍由 Coopanion 主 session 负责；本扩展只加生活、记忆和可选的 QQ/B站通道，不接管生图/识屏。 |

## 安装

### 从 npm（推荐，便于后续更新）

在 Coopanion 的扩展工作区里加依赖：

```powershell
cd "D:\Coopanion\data\extensions"
# package.json → dependencies 加：
#   "cortico-world-private-companion": "^0.12.5"
node "D:\Coopanion\resources\app\node_modules\pnpm\bin\pnpm.cjs" install --no-frozen-lockfile
```

重启 Coopanion，在 `data/home/companion/config.json` 的 `worlds` 里写 `"companion": { "enabled": true }`
（或在设置页开），再重启一次。扩展是 ESM，运行期不热替换。

> 市场页/`npm search` 对新包有延迟（按 `cortico-world` 关键字抓取），看不到时直接用上面的包名装。

### 本地开发（link）

```powershell
# package.json → "cortico-world-private-companion": "link:D:/path/to/this/package"
node "D:\Coopanion\resources\app\node_modules\pnpm\bin\pnpm.cjs" install --no-frozen-lockfile
```

> 必须用 Coopanion 自带的 pnpm（11.28.x）；`CI=true` 会默认 frozen-lockfile 并先把 `node_modules` 删掉再失败。

数据落在 `<Coopanion>/data/home/companion/data/private-companion/`：`state.json`、`profiles.json`、`journal.jsonl`，
记忆在 `memory/`（`records.json` 派生记录、`events.jsonl` 原始事件、`exports/` 导出）。

## 配置

| 键 | 默认 | 作用 |
| --- | --- | --- |
| `enabled` | false | 世界开关（必须为 true 才挂载） |
| `proactiveEnabled` | true | 主动联系总开关 |
| `proactiveDailyCap` | 4 | 每日唤醒上限，0 表示不限。面板「今日主动」单独统计实际开口轮次 |
| `proactiveDecision` | utility | 开口决策：`utility` 效用模型 / `shadow` 只记不改行为 / `gate` 旧固定阈值 |
| `proactiveClinginess` | 1.3 | 黏人度 0–2：越大越愿意开口；只放大由头值，不动打扰成本 |
| `idleGateMin` | 15 | 对方刚说完话的静默窗口 |
| `quietStart` / `quietEnd` | 23:00 / 08:30 | 免打扰时段（支持跨零点） |
| `sleepStart` / `sleepEnd` | 00:30 / 07:30 | 睡觉时段：精力回升，不主动 |
| `agendaEnabled` | true | 自动生成每日节目单；关闭时仍可手工排当天的日程，次日换日清空 |
| `energyDecayPerHour` | 2.5 | 醒着时每小时掉的精力 |
| `journalInPrompt` | 1 | 上下文里带几条最近日记 |
| `memoryEnabled` | true | 内置记忆总开关 |
| `memoryCapture` | true | 自动把外部消息追加进原始事件层 |
| `memoryRetentionDays` | 45 | 原始事件保留天数 |
| `memoryNotesInPrompt` | 6 | 常驻规则进提示词的条数 |
| `userModelInPrompt` | true | 「我对他的理解」进上下文；有内容时替代 `他：…` 摘要，没有则回退 |
| `workingMemoryInPrompt` | true | 把「今天聊过什么」压成一行进上下文 |
| `emotionEchoEnabled` | true | 对方有明显情绪时，提示「上次同类情绪的原因」 |
| `musingEnabled` | true | 空闲时允许胡思乱想（多一次模型调用） |
| `musingIdleHours` | 4 | 空闲多少小时后允许胡思乱想 |
| `musingDailyCap` | 2 | 每天最多几次 |
| `mergeEnabled` | true | 夜间是否合并相似经历（合并式遗忘） |
| `mergeSimilarity` | 0.5 | 合并相似度阈值（0.3 激进 / 0.9 保守） |
| `mindLogLevel` | summary | 心理活动日志：off 关闭 / summary 只记决策 |
| `cognitionMode` | off | 背景念头：off / shadow 只记念头 / act 允许写日记、记念头、休息（contact 默认 hold） |
| `cognitionIntervalMin` | 10 | 两次背景念头的最小间隔（分钟） |
| `weatherEnabled` | false | 开启天气触发（Open-Meteo，免费；需填城市） |
| `weatherCity` | 空 | 天气城市名，例如「杭州」「北京」；留空不查询 |
| `holidayEnabled` | false | 节日触发（固定公历 + nager.date 中国法定节假日） |
| `gitmemWorkspace` | 空 | GitMem 工作区；空 = `<botDir>/workspace` |
| `gitmemReadThrough` | false | 主库没命中时只读检索旧 GitMem 的 notes/handoffs；不投影、不写回 |
| `cognitionContactMode` | hold | 实验性：contact 意图到期后 hold（只记）或 send（过复核后发送） |
| 夜间补跑 | 自动 | 03:30 错过时 08:00 后补跑；archive-only 不记完成，30 分钟退避重试 |
| `styleNote` | 空 | 追加到环境提示词末尾的风格补充 |

## 工具（模型自己用）

- `companion_state` — 读/改自己的状态
- `companion_agenda` — 读/改今日节目单
- `companion_profile` — 读/写关系卡（`action=list` 列出所有卡）
- `companion_journal` — `today` 读当天，`write` 追记一笔，`read` 读最近几笔
- `companion_remember` — 写入记忆：`episode`（可带 `userEmotion`）/ `fact` / `person` / `thread` / `self` / `rule`；`tags: ["musing"]` 表示胡思乱想；`subjectKey` 用于同一事实/话头的新旧版本归并
- `companion_thread` — 收尾/更新未完成话头（`done` / `cancel` / `update`），配合 follow-up 复核
- `companion_recall` — 在记忆库里检索（记录 + 最近捕获的对话；`includeArchived` 可翻合并前的原文）
- `companion_memory_read` — 按 id 读完整记忆与版本历史
- `companion_memory_timeline` — 按 `subjectKey` 看同一件事的时间线
- `companion_memory` — 维护：`stats` / `export` / `import` / `prune` / `forget`（import 只读 `data/private-companion/imports/` 下的 `.json`）
- `companion_consolidate` — 夜间整理：`plan` 取材料，`apply` 提交 0-6 条记录
- `companion_proactive` — 检查现在会不会开口、被什么拦着，分开查看最近的唤醒由头和实际发言。`trigger` 仅供测试。`topic` 可以在主动回合里用已发出的原话补充说明隐晦的指代。

## 主动策略（直接启用）

最近一次直接聊天包括桌宠打字或语音、QQ 私聊和群里 @ 鱼鱼。其他聊天插件可将真人输入标为 `origin: "external"`、`type: "<插件名>.message"`（语音用 `.speech`）和 `meta.role: "user"`。普通群聊只归档，插件报时和状态通知也不会刷新静默窗口。用 `companion_proactive` 查看状态时可以核对上次直接聊天时间。

除了实验性的「念头 → 意图」，日常 proactive 本身已经带 P0/P1 策略：

- **候选评分**：由头/记忆证据先打分，低于阈值只记 `candidate/review`，不开口；
- **候选触发**：日程节点、醒来、低精力/低心情、到期话头、生日、节日、饭点、晚间锚点、长时间没说话、到期/临近/搁置话头、去年今天、天气变化、状态好等事件/状态变化产生候选；**不再用 90 分钟 + 抖动计时器**；
- **未回应降速**从本轮首次确认发言开始计时。3 小时没收到回复记一次，连续两次后暂停自动联系，包括试验心跳和自动看桌面。收到回复或距上次联系满 24 小时后恢复评估，仍遵守免打扰、刚聊完静默和由头有效期。
- **短期约定**可以在 `companion_remember` 写入 `kind=thread` 时用 `details.due` 记录期限，改期用 `companion_thread`。支持带时区的 ISO 时间、本地日期和时分。只给日期就按部署时区换日。临近 24 小时内或到期的约定都能被考虑，普通搁置话头仍要等三天。
- **发送前复核**保留免打扰、未回应限制和相似内容去重。临期时考虑过但没聊的约定，到点后当天仍可再考虑一次。是否发消息由角色决定，不能当作准点闹钟。
- **主动发言**以主会话正常结束的可见正文、QQ 发送成功回执、桌宠或控制台的本轮消息回录为准。同轮多条只算一次。单独请求合成语音、工具失败或选择沉默都不会开始等待回复。每日唤醒额度和唤醒间隔仍然生效。
- **等待期间**只在首次拦截、条件变化和解限时记录。相同由头暂停重复评分，已安排的视频保留原分享时间，认知联系意图保留剩余重试次数。过期的由头不会补发。
- **审计**：心理活动里能看到 `候选/复核/主动/行动`；
- **话题跟进**在本轮结束时核对实际发言。提到了原约定，收到回复后才交给角色复核。改聊视频时，按 BV 号、标题和观后感核对待分享记录，分不清就保留。视频作为由头交给角色考虑过一次后，即便没分享也不会反复唤醒。
- **动作选择**：精力太低时优先去休息，而不是硬聊；
- **实验性认知**：`cognitionMode` 默认 off，配置页和记忆面板都标「实验性」，不影响上面的正常主动。

## 记忆面板

World 页提供「生活与记忆」面板（`src/webui/client.js`）：

- **概览**：记录/事件数、kind 与 scope 分布、规则/人物/话头、归档、合并摘要、隔离区、上次巩固/合并/反思；
- **此刻**：心情/精力/正在做什么、今日实际主动开口次数与走神额度；
- **最近记忆**：最近 12 条，分「你的情绪」和「我当时的感受」两列，带类型、重要度；
- **心理活动**：只记决策的时间线（主动/回声/记忆/夜间/错误），可按类型过滤；
- **检索**：关键词 + scope（`main` / `qq:<号>` / `*`），只读；
- **合并摘要**：列出夜间合并的结果，可点「撤销合并」恢复原文（唯一写操作）；
- **导入审核仍然只走 CLI**：面板不提供批准/拒绝，避免把审核边界搬到浏览器。

## 事件

- `companion.context`（piggyback）在状态、日程、关系或记忆发生有意义的变化时更新，随下一批事件投递。
- `companion.proactive`（flush）：现在想开口，带一段由头，立即唤醒一轮由角色决定说不说。
- `companion.consolidate`（flush）：03:30 夜间整理；未投递/archive-only 会 30 分钟退避重试，最多 4 次/天。
- `companion.reflect`（flush）：周日 04:00 周反思；错过则在之后每天 08:00 补跑。
- `companion.muse`（flush）：空闲胡思乱想，每天最多 2 次，不主动发消息。

## 开发

```bash
node --test            # 92 个用例：时区/状态/主动/记忆库（损坏恢复、去重、检索、隔离区、导出 scope、裁剪、事件过滤、情绪/复习/合并/musing）
node tools/import-memory-extra.mjs --dry   # 预览从旧记忆库能导多少
node tools/eval-memory.mjs                 # 32 问记忆评测：recall@3 / 纯度 / p95
node tools/eval-persona.mjs                # 6 问人格卡评测（CONSTITUTION）
node tools/smoke.ts    # 假宿主冒烟：状态、工具、主动推送、webUi
node tools/gen-describe.mjs
```

发布流程见 [`PUBLISH.md`](./PUBLISH.md)。

## v1 → v2 迁移（类型收敛）

```bash
# 只报告，不写文件
node tools/migrate-v2.mjs --dry

# 写快照 + migration/records.v2.json（不覆盖 records.json）
node tools/migrate-v2.mjs

# v2 存储上线后正式切换（先快照）
node tools/migrate-v2.mjs --in-place

# 回滚到最近一次快照（字节一致）
node tools/migrate-v2.mjs --rollback
```

同一份 v1 重跑会被 manifest（`migration/v1-to-v2.json` 里的 `sourceHash` + `mappingVersion`）识别为已迁移，直接跳过；`--force` 可强制重跑。

## 从 `cortico-world-memory` 迁移

```bash
# 停掉 Coopanion 后（避免两边同时写）
node tools/import-memory-extra.mjs --data "D:/Coopanion/data/home/companion/data"
```

脚本只读旧库的 `memory-data.json` / `fact-store.json` / `user-profiles.json` / `knowledge-base.json` /
`reflection-data.json`，按类型写进 `private-companion/memory/records.json`；可重复跑（内容 hash 去重）。
QQ 事件日志、动作流水、`terrarium/bilibili/civ6` 等遥测域会被过滤掉，不当作记忆。
迁完后在配置里把 `worlds.memory.enabled` 关掉（或卸载 `cortico-world-memory-extra`），只留本扩展记忆。

## 许可

代码 MIT（见 `LICENSE`）。上游项目未声明许可证，本项目未复制其代码；如要再分发本扩展，请保留上面的致谢。
