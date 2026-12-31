/**
 * World 配置段 worlds.companion 的形状、默认值与设置页表单声明。
 * 默认 enabled=false：没在部署配置里打开时不会运行。
 */

export interface CompanionConfig {
  enabled: boolean;
  /** 面板里显示的自定义称呼；空 = 默认大肥鱼。 */
  displayName: string;
  /** 可选 QQ（OneBot）通道；默认关闭。 */
  qqChannelEnabled: boolean;
  idleActivitiesEnabled: boolean;
  idleWritingEnabled: boolean;
  expressionLearningEnabled: boolean;
  companionOwnerQq: string;
  codexImageEnabled: boolean;
  selfieEnabled: boolean;
  selfieShareEnabled: boolean;
  selfiePreviewEnabled: boolean;
  selfieBaseUrl: string;
  selfieModel: string;
  selfieResponseFormat: 'auto' | 'b64_json' | 'default';
  selfieSize: 'auto' | '1024x1024' | '1536x1024' | '1024x1536';
  selfieReferencePath: string;
  selfieOutfit: string;
  selfieDailyLimit: number;
  idleQzoneEnabled: boolean;
  /** 可选 B站只读通道；默认关闭。 */
  biliChannelEnabled: boolean;
  /** 兼容旧 onebot_* 工具名；默认关闭，避免和已装旧 OneBot 扩展撞名。 */
  qqLegacyTools: boolean;
  /** B站 Cookie 文件；空 = 尝试读旧陪看扩展的 cookies.json。 */
  biliCookieFile: string;
  /** B站通知：把 @我 / 回复 / 私信直接推给主 session，不让模型自己轮询工具。 */
  biliInboxPushEnabled: boolean;
  biliInboxPollMinutes: number;
  /** 一起看使用的 Edge 路径；空用默认 Edge。 */
  biliBrowserPath: string;
  /** 可选：允许角色发 B站评论/私信（默认关闭）。 */
  biliReplyEnabled: boolean;
  /** 可选：允许角色点赞/投币/收藏/关注等账号动作。 */
  biliInteractEnabled: boolean;
  /** 评论时 @ 的主人 UID。 */
  biliOwnerUid: string;
  biliDailyComments: number;
  /** 原生 QQ：自动转写收到的语音。 */
  qqTranscribeVoice: boolean;
  qqAsr: 'deepseek' | 'tiny-auto' | 'tiny-zh' | 'tiny-ja' | 'tiny-en';
  qqImageDirectory: string;
  /** 旁听仅在明确列出的群生效，收消息仍受 QQ 通道接收范围限制。 */
  qqGroupListenEnabled: boolean;
  qqGroupListenIds: string;
  qqGroupListenCooldownMinutes: number;
  qqGroupListenDailyLimit: number;
  qqGroupListenQuietHours: string;
  deepseekBaseUrl: string;
  /** 按需联网问答；默认开启，模型只在需要最新信息时调用。 */
  webSearchEnabled: boolean;
  webSearchModel: string;
  webSearchMaxSearches: number;
  webSearchMaxTokens: number;
  /** 可选：允许角色截屏看桌面（默认关闭）。 */
  screenEnabled: boolean;
  screenProbeAfterMinutes: number;
  screenProbeSalience: number;
  screenProbeIdleLimitSeconds: number;
  /** B站自己看：允许角色在闲时决定里选择发现新片或重看。 */
  biliSpeechTranscription: boolean;
  biliAsr: 'whisper' | 'tiny-auto' | 'tiny-zh' | 'tiny-ja' | 'tiny-en';
  biliBurnedSubtitleOcr: boolean;
  biliSelfWatchEnabled: boolean;
  biliSelfWatchEveryMinutes: number;
  biliSelfWatchTopics: string;
  /** 自己看每天最多看几条文字视频（0=关闭）。 */
  biliSelfWatchTextDailyLimit: number;
  /** 自己看每天最多看几条带画面视频（0=关闭）。 */
  biliSelfWatchFramesDailyLimit: number;
  /** 自己看带画面时每次抽几帧；0 = 按片长自动。 */
  biliSelfWatchFramesCount: number;
  /** 自己看/自动找视频的最短时长（分钟）。 */
  biliSelfWatchMinMinutes: number;
  /** 自己看/自动找视频的最长时长（分钟）。 */
  biliMaxVideoMinutes: number;
  /** 一起看采样间隔（秒）。 */
  biliCaptureIntervalSec: number;
  biliTogetherLookahead: boolean;
  biliLookaheadSec: number;
  /** 一起看观察图集间隔（秒）。 */
  biliObserveIntervalSec: number;
  /** 单张观察图集最多几格。 */
  biliObserveCells: number;
  /** 主动联系总开关。 */
  proactiveEnabled: boolean;
  /** @deprecated 旧计时器参数，保留兼容，不再使用。 */
  proactiveMinGapMin: number;
  /** @deprecated 旧计时器参数，保留兼容，不再使用。 */
  proactiveJitterMin: number;
  /** 每天主动唤醒上限（0 = 不限制，不建议）。 */
  proactiveDailyCap: number;
  /** 开口决策：gate 旧闸门；shadow 只记效用不改行为；utility 用效用模型。 */
  proactiveDecision: '综合判断' | '只记录' | '固定阈值' | 'gate' | 'shadow' | 'utility';
  /** 黏人度 0-2：1 中性，越大越愿意开口（只放大由头值，不动打扰成本）。 */
  proactiveClinginess: number;
  /** 对方刚说过话后的静默窗口（分钟），窗口内不主动。 */
  idleGateMin: number;
  /** 免打扰开始（含）。 */
  quietStart: string;
  /** 免打扰结束（不含）。 */
  quietEnd: string;
  /** 睡觉开始（含）。 */
  sleepStart: string;
  /** 睡觉结束（不含）。 */
  sleepEnd: string;
  /** 是否自动生成每日节目单。 */
  agendaEnabled: boolean;
  /** 醒着时每小时掉的精力。 */
  energyDecayPerHour: number;
  /** 陪伴上下文里带几条最近日记（0 = 不带）。 */
  journalInPrompt: number;
  /** 内置记忆库开关。 */
  memoryEnabled: boolean;
  /** 是否自动捕获外部消息进原始事件层。 */
  memoryCapture: boolean;
  /** 原始事件保留天数。 */
  memoryRetentionDays: number;
  /** 常驻笔记进提示词的条数。 */
  memoryNotesInPrompt: number;
  /** 是否把「我对他的理解」注入上下文（有内容时替代 person 摘要）。 */
  userModelInPrompt: boolean;
  /** 是否把“今天聊过什么”放进上下文。 */
  workingMemoryInPrompt: boolean;
  /** 是否在对方有明显情绪时提示“上次同类情绪的原因”。 */
  emotionEchoEnabled: boolean;
  /** 空闲时是否允许胡思乱想（会多一次模型调用）。 */
  musingEnabled: boolean;
  /** 空闲多少小时后允许胡思乱想。 */
  musingIdleHours: number;
  /** 每天最多胡思乱想几次。 */
  musingDailyCap: number;
  /** 夜间是否把相似 episode 合并成摘要。 */
  mergeEnabled: boolean;
  /** 合并的相似度阈值（0.3-0.9，越高越保守）。 */
  mergeSimilarity: number;
  /** 是否启用天气触发（Open-Meteo，免费，无需 key）。 */
  weatherEnabled: boolean;
  /** 天气城市名；空 = 不查询。 */
  weatherCity: string;
  /** 是否启用节日触发（固定公历 + nager.date 中国法定节假日）。 */
  holidayEnabled: boolean;
  /** GitMem 工作区路径；空 = <botDir>/workspace。 */
  gitmemWorkspace: string;
  /** 主记忆没命中时，是否只读检索旧 GitMem 工作区。 */
  gitmemReadThrough: boolean;
  /** 心理活动日志级别：off 关闭，summary 只记决策摘要。 */
  mindLogLevel: 'off' | 'summary';
  /** 实验性：背景念头。off 关闭；shadow 只记念头；act 允许写日记/休息。 */
  cognitionMode: 'off' | 'shadow' | 'act';
  /** 两次背景念头之间的最小间隔（分钟）。 */
  cognitionIntervalMin: number;
  /** 实验性：contact 意图到期后 hold（默认，不发消息）或 send（过复核后发送）。 */
  cognitionContactMode: 'hold' | 'send';
  /** 实验性：导入图片时调用本地描述程序生成初始含义。 */
  mediaAutoCaptionEnabled: boolean;
  /** 本地图片描述程序；图片路径作为最后一个参数，stdout 作为含义。 */
  mediaCaptionCommand: string;
  /** 兼容 OpenAI 的本地视觉接口地址；留空则只用命令。 */
  mediaCaptionBaseUrl: string;
  /** 视觉模型 ID；留空自动找支持图片输入的模型。 */
  mediaCaptionModel: string;
  /** 优先用本地视觉识别 QQ 图片和表情包。 */
  preferLocalMediaVision: boolean;
  /** 实验性低优先心跳；默认关闭，只作为现有由头的补充。 */
  heartbeatEnabled: boolean;
  heartbeatMinIdleMinutes: number;
  heartbeatChancePercent: number;
  /** 追加到环境提示词里的个人风格补充。 */
  styleNote: string;
}

export const COMPANION_DEFAULTS: CompanionConfig = {
  enabled: false,
  displayName: '大肥鱼',
  qqChannelEnabled: false,
  idleActivitiesEnabled: true,
  idleWritingEnabled: true,
  expressionLearningEnabled: false,
  companionOwnerQq: '',
  codexImageEnabled: false,
  selfieEnabled: false,
  selfieShareEnabled: false,
  selfiePreviewEnabled: false,
  selfieBaseUrl: '',
  selfieModel: '',
  selfieResponseFormat: 'auto',
  selfieSize: 'auto',
  selfieReferencePath: '',
  selfieOutfit: '',
  selfieDailyLimit: 1,
  idleQzoneEnabled: false,
  biliChannelEnabled: false,
  qqLegacyTools: false,
  biliCookieFile: '',
  biliInboxPushEnabled: true,
  biliInboxPollMinutes: 3,
  biliBrowserPath: '',
  biliReplyEnabled: false,
  biliInteractEnabled: true,
  biliOwnerUid: '',
  biliDailyComments: 3,
  qqTranscribeVoice: true,
  qqAsr: 'deepseek',
  qqImageDirectory: '',
  qqGroupListenEnabled: false,
  qqGroupListenIds: '',
  qqGroupListenCooldownMinutes: 5,
  qqGroupListenDailyLimit: 15,
  qqGroupListenQuietHours: '',
  deepseekBaseUrl: 'https://api.deepseek.com',
  webSearchEnabled: true,
  webSearchModel: 'deepseek-flash',
  webSearchMaxSearches: 3,
  webSearchMaxTokens: 800,
  screenEnabled: true,
  screenProbeAfterMinutes: 10,
  screenProbeSalience: 0.7,
  screenProbeIdleLimitSeconds: 120,
  biliSpeechTranscription: false,
  biliAsr: 'whisper',
  biliBurnedSubtitleOcr: false,
  biliSelfWatchEnabled: false,
  biliSelfWatchEveryMinutes: 180,
  biliSelfWatchTopics: '',
  biliSelfWatchTextDailyLimit: 3,
  biliSelfWatchFramesDailyLimit: 1,
  biliSelfWatchFramesCount: 6,
  biliSelfWatchMinMinutes: 1,
  biliMaxVideoMinutes: 30,
  biliCaptureIntervalSec: 0.8,
  biliTogetherLookahead: false,
  biliLookaheadSec: 10,
  biliObserveIntervalSec: 5,
  biliObserveCells: 4,
  proactiveEnabled: true,
  proactiveMinGapMin: 90,
  proactiveJitterMin: 12,
  proactiveDailyCap: 4,
  proactiveDecision: '综合判断',
  proactiveClinginess: 1.3,
  idleGateMin: 15,
  quietStart: '23:00',
  quietEnd: '08:30',
  sleepStart: '00:30',
  sleepEnd: '07:30',
  agendaEnabled: true,
  energyDecayPerHour: 2.5,
  journalInPrompt: 1,
  memoryEnabled: true,
  memoryCapture: true,
  memoryRetentionDays: 45,
  memoryNotesInPrompt: 6,
  userModelInPrompt: true,
  workingMemoryInPrompt: true,
  emotionEchoEnabled: true,
  musingEnabled: true,
  musingIdleHours: 4,
  musingDailyCap: 2,
  mergeEnabled: true,
  mergeSimilarity: 0.5,
  weatherEnabled: false,
  weatherCity: '',
  holidayEnabled: false,
  gitmemWorkspace: '',
  gitmemReadThrough: false,
  mindLogLevel: 'summary',
  cognitionMode: 'off',
  cognitionIntervalMin: 10,
  cognitionContactMode: 'hold',
  mediaAutoCaptionEnabled: false,
  mediaCaptionCommand: '',
  mediaCaptionBaseUrl: 'http://127.0.0.1:8081/v1',
  mediaCaptionModel: '',
  preferLocalMediaVision: false,
  heartbeatEnabled: false,
  heartbeatMinIdleMinutes: 120,
  heartbeatChancePercent: 8,
  styleNote: '',
};

export function companionDefaults(): CompanionConfig {
  return { ...COMPANION_DEFAULTS };
}

const groupIdsPattern = /^(?:[1-9]\d{0,19}(?:[\s,，]+[1-9]\d{0,19}){0,49})?$/;
const groupQuietPattern = /^(?:((?:[01]\d|2[0-3]):[0-5]\d)\s*-\s*((?:[01]\d|2[0-3]):[0-5]\d))?$/;
const idsHint = '请填最多 50 个数字群号，用逗号或空格分隔，不支持 *';
const hoursHint = '请按 23:00-07:00 填写，或留空跟随免打扰';

/** 空列表不旁听任何群。有错误时整组停用，避免误收其他群。 */
export function parseQqGroupListenIds(value: unknown): string[] | null {
  if (typeof value !== 'string') return null;
  const input = value.trim();
  if (!groupIdsPattern.test(input)) return null;
  return input ? [...new Set(input.split(/[\s,，]+/))] : [];
}

/** 留空跟随免打扰，格式错误时返回 null，调用方暂停旁听。 */
export function parseQqGroupListenQuietHours(value: unknown): [string, string] | null | undefined {
  if (typeof value !== 'string') return null;
  const match = groupQuietPattern.exec(value.trim());
  if (!match) return null;
  return match[1] ? [match[1], match[2]!] : undefined;
}

export interface ConfigGroupSchema {
  type: 'object';
  title: string;
  description?: string;
  properties: Record<string, Record<string, unknown>>;
}

export interface CompanionConfigGroup {
  id: string;
  owner: string;
  schema: ConfigGroupSchema;
}

/** 设置页表单：键是 cfg 里的点分路径。 */
export const COMPANION_CONFIG_GROUP: CompanionConfigGroup = {
  id: 'world:companion',
  owner: 'world:companion',
  schema: {
    type: 'object',
    title: '我会永远陪着你',
    description: '为角色提供生活节奏、长期记忆与主动联系。配置大多即时生效；世界启停需要重启应用。',
    properties: {
      'worlds.companion.displayName': {
        type: 'string',
        title: '角色称呼',
        description: '角色在面板标题和互动中的显示称呼。默认「大肥鱼」，可按自己的设定修改。',
        'x-hot': true,
      },
      'worlds.companion.qqChannelEnabled': {
        type: 'boolean',
        title: 'QQ 通道（可选）',
        description: '开启后进入「QQ」页签，在「连接设置」填写 OneBot 正向 WebSocket 地址和 Token。若尚未看到页签，请刷新管理页面。',
        'x-hot': true,
      },
      'worlds.companion.biliChannelEnabled': {
        type: 'boolean',
        title: 'B站通道（可选）',
        description: '开启后进入「B站」页签，点击「扫码登录」绑定账号。若尚未看到页签，请刷新管理页面。',
        'x-hot': true,
      },
      'worlds.companion.biliCookieFile': {
        type: 'string',
        title: 'B站 Cookie 文件',
        description: '可选。首次使用可留空，在 B站面板扫码登录。指定文件时优先使用该文件，重启后读取。',
        'x-path': { kind: 'file', extensions: ['json'] },
      },
      'worlds.companion.biliInboxPushEnabled': {
        type: 'boolean',
        title: 'B站 @/私信直接推送',
        description: '后台定时读取 B站 @、回复和私信，新消息直接交给角色；角色可直接回复评论楼中楼或私信。',
      },
      'worlds.companion.biliBrowserPath': {
        type: 'string',
        title: '一起看浏览器路径',
        description: '一起看使用的浏览器程序。留空使用系统 Edge；使用普通窗口，不另起 app 窗口。',
        'x-path': { kind: 'file', extensions: ['exe'] },
      },
      'worlds.companion.biliInboxPollMinutes': {
        type: 'integer',
        title: 'B站通知轮询间隔（分钟）',
        minimum: 1,
        maximum: 60,
        description: '后台检查 B站通知的频率。默认 3 分钟；过短会增加请求次数。',
      },
      'worlds.companion.biliReplyEnabled': {
        type: 'boolean',
        title: '允许 B站评论/私信回复',
        description: '允许角色发 B站评论和私信。默认关闭；每次发送仍需要明确确认。',
      },
      'worlds.companion.biliInteractEnabled': {
        type: 'boolean',
        title: '允许 B站账号动作',
        description: '允许角色执行点赞、投币、收藏、关注等账号动作。默认开启。',
      },
      'worlds.companion.biliOwnerUid': {
        type: 'string',
        title: 'B站主人 UID',
        description: '评论时 @ 的账号 UID。留空时不自动 @。',
      },
      'worlds.companion.biliDailyComments': {
        type: 'integer',
        title: 'B站每天评论上限',
        minimum: 1,
        maximum: 20,
        description: '每天最多发几条 B站评论，成功发送才计数。',
      },
      'worlds.companion.qqTranscribeVoice': {
        type: 'boolean',
        title: '自动转写 QQ 语音',
        description: '收到 QQ 语音时自动转成文字再交给角色。关闭后只保留音频文件。',
      },
      'worlds.companion.qqAsr': {
        type: 'string', title: 'QQ 语音转写方式', 'x-hot': true,
        enum: ['deepseek','tiny-auto','tiny-zh','tiny-ja','tiny-en'],
        description: '默认 DeepSeek 官方。TinyASR 在本机处理，每条语音识别一种语言。',
      },
      'worlds.companion.qqImageDirectory': {
        type: 'string', title: 'QQ 发图授权目录', 'x-hot': true,
        description: '可选。只授权专用图片输出文件夹及其子目录，例如 ComfyUI 的 output。留空只允许附件句柄。',
        'x-path': { kind: 'directory' },
      },
      'worlds.companion.qqGroupListenEnabled': {
        type: 'boolean', title: '群聊旁听', 'x-hot': true,
        description: '将本群近期文字交给模型判断是否接话，会消耗 Token。被 @ 或引用时仍优先回复。',
      },
      'worlds.companion.qqGroupListenIds': {
        type: 'string', title: '旁听群号', 'x-hot': true,
        description: '用逗号或空格分隔，留空不旁听。还需在 QQ → 连接设置 → 接收会话中允许这些群。',
        pattern: groupIdsPattern.source, 'x-error': idsHint, 'x-placeholder': '123456, 234567',
      },
      'worlds.companion.qqGroupListenCooldownMinutes': {
        type: 'integer', title: '每群插话间隔', minimum: 1, maximum: 1440, 'x-suffix': '分钟', 'x-hot': true,
        description: '每群单独冷却。合并 8 秒内的消息，至少间隔 1 分钟才再次请求模型判断。',
      },
      'worlds.companion.qqGroupListenDailyLimit': {
        type: 'integer', title: '每群每日插话上限', minimum: 1, maximum: 100, 'x-suffix': '次', 'x-hot': true,
        description: '成功接话才计一次，不占用主动联系额度，也不计入「今日主动」。每日判断最多为该上限的 4 倍。',
      },
      'worlds.companion.qqGroupListenQuietHours': {
        type: 'string', title: '旁听静默时段', 'x-hot': true,
        description: '留空跟随免打扰，可跨午夜。角色睡觉时也不主动插话。',
        pattern: groupQuietPattern.source, 'x-error': hoursHint, 'x-placeholder': '23:00-07:00',
      },
      'worlds.companion.screenEnabled': {
        type: 'boolean',
        title: '看屏幕',
        description: '允许角色在需要时截取当前桌面。用户超过设定时间未回复时，角色会自动看一次屏幕，判断你是否在电脑前；不需要先有别的主动开口，同一段沉默只尝试一次，不会循环截图。屏幕上有隐私内容时可以关闭。',
      },
      'worlds.companion.screenProbeAfterMinutes': {
        type: 'number',
        title: '多久没回复后看屏幕（分钟）',
        description: '用户持续沉默超过这个时间后，角色最多自动看一次桌面。默认 10 分钟。',
        minimum: 1,
        maximum: 240,
        step: 1,
      },
      'worlds.companion.screenProbeSalience': {
        type: 'number',
        title: '看屏幕由头重要度',
        description: '这次自动查看桌面的内心由头强度，0–1；越高越容易主动开口。默认 0.7。',
        minimum: 0,
        maximum: 1,
        step: 0.05,
      },
      'worlds.companion.screenProbeIdleLimitSeconds': {
        type: 'number',
        title: '键鼠空闲多久算不在（秒）',
        description: '截图前检查 Windows 键鼠空闲时间；超过这个秒数就认为你不在电脑前，不截屏。默认 120 秒。',
        minimum: 30,
        maximum: 3600,
        step: 10,
      },
      'worlds.companion.idleActivitiesEnabled': {
        type: 'boolean', title: '鱼鱼闲时主动做事',
        description: '闲下来或日程、心情变化时，让角色选择自己想做的事，也可以什么都不做。',
      },
      'worlds.companion.idleWritingEnabled': {
        type: 'boolean', title: '闲时独立创作',
        description: '允许角色在空闲时写作、改稿和考虑分享。关闭后仍可在书架查看作品。',
      },
      'worlds.companion.expressionLearningEnabled': {
        type: 'boolean', title: '学习私聊表达',
        description: '在本地整理桌宠和指定主人 QQ 私聊中的说话习惯。在「表达」里采纳才会使用，关闭后停用。',
      },
      'worlds.companion.companionOwnerQq': {
        type: 'string', title: '主人 QQ 号',
        description: '用于识别允许学习的私聊，也是自拍唯一可发送的对象。留空时只学习桌宠对话，不能发送自拍。',
      },
      'worlds.companion.codexImageEnabled': {
        type: 'boolean', title: '用 Codex 后台生图',
        description: '在桌宠或主人 QQ 私聊里让鲸鲸画图或自拍。QQ 需要启用本扩展的 QQ 通道并填写主人 QQ，成图自动回原私聊。使用本机 Windows 版 Codex 的登录额度，将画面描述和自拍参考图提交给 OpenAI，无需填写接口、模型和密钥。若开启闲时自拍，也改用 Codex。',
      },
      'worlds.companion.selfieEnabled': {
        type: 'boolean', title: '允许闲时生成自拍',
        description: '生图服务可能收费。会向所选服务提交角色参考图、穿搭、活动和构图，不调用摄像头。默认只存本地相册。',
      },
      'worlds.companion.selfieShareEnabled': {
        type: 'boolean', title: '允许主动私发自拍',
        description: '需开启 QQ 与主动联系。只向指定主人私发，遵守免打扰和主动上限。关闭会取消未发送的预约。',
      },
      'worlds.companion.selfiePreviewEnabled': {
        type: 'boolean', title: '让鱼鱼看自拍预览',
        description: '聊天模型支持看图时，把缩略图交给它判断留存和分享。可能增加图片用量，并在聊天历史中保留预览。',
      },
      'worlds.companion.selfieBaseUrl': {
        type: 'string', title: '生图服务地址',
        description: '填支持图片编辑的兼容接口地址，包含 /v1。远程需 HTTPS，本机可用 http://127.0.0.1:端口/v1。',
      },
      'worlds.companion.selfieModel': {
        type: 'string', title: '生图模型',
        description: '填写服务提供的模型名，需支持带参考图的 /images/edits 和 base64 图片返回。',
      },
      'worlds.companion.selfieResponseFormat': {
        type: 'string', title: '自拍返回格式', enum: ['auto', 'b64_json', 'default'],
        description: '自动模式向兼容接口请求 Base64，直连 OpenAI 时省略 response_format。若接口不接受该参数，选「接口默认」。仅返回链接的图片无法保存。',
      },
      'worlds.companion.selfieSize': {
        type: 'string', title: '自拍尺寸', enum: ['auto', '1024x1024', '1536x1024', '1024x1536'],
        description: '自动时由生图服务决定尺寸。指定尺寸前请确认模型支持，费用可能随尺寸变化。',
      },
      'worlds.companion.selfieReferencePath': {
        type: 'string', title: '角色参考图',
        description: '选有权使用的 PNG、JPEG 或 WebP，最大 8 MB。留空用本项目的鱼鱼头像。',
        'x-path': { kind: 'file', extensions: ['png', 'jpg', 'jpeg', 'webp'] },
      },
      'worlds.companion.selfieOutfit': {
        type: 'string', title: '日常穿搭', description: '留空时优先参考通话面板已确认的桌宠装扮，没有近期装扮则沿用角色参考图。',
      },
      'worlds.companion.selfieDailyLimit': {
        type: 'integer', title: '每天最多尝试闲时自拍', minimum: 1, maximum: 5,
        description: '默认每天一次。提交前发现配置或参考图错误不占次数。已提交或结果不明时不自动重试。',
      },
      'worlds.companion.idleQzoneEnabled': {
        type: 'boolean', title: '允许闲时发 QQ 空间说说',
        description: 'QQ 在线且支持发表时，角色可自行发一条好友可见的文字动态，每天至多一次。',
      },
      'worlds.companion.biliSpeechTranscription': {
        type: 'boolean', title: '无字幕时看视频',
        description: '没有可用字幕轨时，下载音轨并在本机转写人声。默认关闭。',
      },
      'worlds.companion.biliAsr': {
        type: 'string', title: 'B 站本地转写方式', 'x-hot': true,
        enum: ['whisper','tiny-auto','tiny-zh','tiny-ja','tiny-en'],
        description: '默认使用已配置的 Whisper。TinyASR 每个分 P 识别一种主语言，片头语言不同可手动指定。',
      },
      'worlds.companion.biliBurnedSubtitleOcr': {
        type: 'boolean', title: '用本地视觉读画面字幕',
        description: '没有可用字幕轨时，逐帧检查画面下方变化，画面变化后逐张识字并合并重复字幕。长视频会花较长时间，关闭开关可中止识别。',
      },
      'worlds.companion.biliSelfWatchEnabled': {
        type: 'boolean',
        title: 'B站自己看',
        description: '允许鱼鱼在闲时自己决定看不看 B 站；不再定时自动抽片。之后由她决定要不要分享。',
      },
      'worlds.companion.biliSelfWatchEveryMinutes': {
        type: 'integer',
        title: '自己看间隔（旧定时器，已停用）',
        minimum: 30,
        maximum: 1440,
        description: '旧版定时抽片的间隔，现在不会再自动触发；保留仅为兼容旧配置。',
      },
      'worlds.companion.biliSelfWatchTopics': {
        type: 'string',
        title: '自己看主题',
        description: '找新视频时优先搜索这些兴趣关键词，找不到合适的视频或留空时从热门里挑。',
      },
      'worlds.companion.biliSelfWatchTextDailyLimit': {
        type: 'integer',
        title: '自己看文字视频每天上限',
        minimum: 0,
        maximum: 12,
        'x-suffix': '条',
        description: '每天最多看几条只看文字/字幕/评论的视频；0 表示不自动看文字视频。默认 3 条。',
      },
      'worlds.companion.biliSelfWatchFramesDailyLimit': {
        type: 'integer',
        title: '自己看带画面每天上限',
        minimum: 0,
        maximum: 6,
        'x-suffix': '条',
        description: '每天最多看几条带画面的视频；0 表示不自动看图。默认 1 条，避免每天消耗太多画面。',
      },
      'worlds.companion.biliSelfWatchFramesCount': {
        type: 'integer',
        title: '带画面每次随机抽几帧',
        minimum: 1,
        maximum: 6,
        'x-suffix': '帧',
        description: '自己看带画面时，每条视频默认随机截取 6 张，避开首尾极端位置；可调低到 1 张。',
      },
      'worlds.companion.biliSelfWatchMinMinutes': {
        type: 'integer',
        title: '自动找视频最短时长',
        minimum: 0,
        maximum: 120,
        'x-suffix': '分钟',
        description: '自己看/一起看自动挑视频时，太短的跳过。默认 1 分钟。',
      },
      'worlds.companion.biliMaxVideoMinutes': {
        type: 'integer',
        title: '自动找视频最长时长',
        minimum: 1,
        maximum: 240,
        'x-suffix': '分钟',
        description: '自己看/一起看自动挑视频时，超过这个时长的跳过。默认 30 分钟。',
      },
      'worlds.companion.biliCaptureIntervalSec': {
        type: 'number',
        title: '一起看采样间隔',
        minimum: 0.2,
        maximum: 5,
        multipleOf: 0.1,
        'x-suffix': '秒',
        description: '播放中每隔多久抽一张画面。默认 0.8 秒；太小会增加 CPU 和截图开销。',
      },
      'worlds.companion.biliTogetherLookahead': {
        type: 'boolean', title: '一起看时提前看', 'x-hot': true,
        description: '鱼鱼用当前模型提前看片段，想说话时等你看到画面再停约 0.8 秒，在播放器里回应。默认关闭。',
      },
      'worlds.companion.biliLookaheadSec': {
        type: 'integer', title: '提前看多少秒', minimum: 1, maximum: 60, multipleOf: 1,
        'x-suffix': '秒', 'x-hot': true, description: '按视频进度计算。默认提前 10 秒；模型较慢时可以调大。',
      },
      'worlds.companion.biliObserveIntervalSec': {
        type: 'number',
        title: '观察图集间隔',
        minimum: 2,
        maximum: 120,
        multipleOf: 1,
        'x-suffix': '秒',
        description: '每隔多久把最近几张画面拼成图集交给角色。默认 5 秒。',
      },
      'worlds.companion.biliObserveCells': {
        type: 'integer',
        title: '每张图集最多几格',
        minimum: 2,
        maximum: 9,
        'x-suffix': '格',
        description: '图集包含的最近画面数，默认 4 格。格数越多，单次观察消耗越大。',
      },
      'worlds.companion.proactiveEnabled': {
        type: 'boolean',
        title: '主动联系',
        description: '开启后角色会依据自己的状态和日程主动开口；关闭后只回应，不主动发起。',
        'x-hot': true,
      },
      'worlds.companion.proactiveDailyCap': {
        type: 'integer',
        title: '每天主动唤醒上限',
        description: '限制每天主动唤醒的次数，0 表示不限。唤醒后保持沉默仍会消耗额度，面板「今日主动」只统计实际开口的轮次。',
        minimum: 0,
        maximum: 24,
        'x-suffix': '次',
        'x-hot': true,
      },
      'worlds.companion.proactiveDecision': {
        type: 'string',
        title: '开口决策',
        description: '主动开口的决策方式：综合判断会权衡由头价值和打扰成本；只记录只观察不改变行为；固定阈值沿用旧版。默认综合判断。',
        enum: ['综合判断', '只记录', '固定阈值'],
        'x-hot': true,
      },
      'worlds.companion.proactiveClinginess': {
        type: 'number',
        title: '黏人度',
        description: '角色主动开口的积极程度：数值越高越愿意开口，但不会忽略忙碌、刚聊过和被忽略的成本。',
        minimum: 0,
        maximum: 2,
        multipleOf: 0.05,
        'x-hot': true,
      },
      'worlds.companion.idleGateMin': {
        type: 'integer',
        title: '刚聊完的静默窗口（分钟）',
        description: '对方刚说完话后的一段时间内不主动打扰。',
        minimum: 0,
        maximum: 240,
        'x-suffix': '分钟',
        'x-hot': true,
      },
      'worlds.companion.quietStart': {
        type: 'string',
        title: '免打扰开始',
        description: '免打扰开始时点（HH:MM）；与结束时间相同表示关闭。',
        'x-hot': true,
      },
      'worlds.companion.quietEnd': {
        type: 'string',
        title: '免打扰结束',
        description: '免打扰结束时点（HH:MM）。',
        'x-hot': true,
      },
      'worlds.companion.sleepStart': {
        type: 'string',
        title: '睡觉开始',
        description: '角色进入睡眠的时点；睡眠时精力恢复，也不会主动联系。',
        'x-hot': true,
      },
      'worlds.companion.sleepEnd': {
        type: 'string',
        title: '睡觉结束',
        description: '角色醒来的时点。',
        'x-hot': true,
      },
      'worlds.companion.agendaEnabled': {
        type: 'boolean',
        title: '每日节目单',
        description: '每天为角色自动安排几件小事。关闭后只移除自动生成的安排，手工日程当天仍然有效，次日清空。',
        'x-hot': true,
      },
      'worlds.companion.energyDecayPerHour': {
        type: 'number',
        title: '醒着时精力消耗（每小时）',
        description: '醒着时每小时减少的精力值；0 表示不消耗。',
        minimum: 0,
        maximum: 20,
        'x-scale': 1,
      },
      'worlds.companion.journalInPrompt': {
        type: 'integer',
        title: '上下文里带几条最近日记',
        description: '每轮放入上下文的最近日记条数；0 表示不带。',
        minimum: 0,
        maximum: 5,
        'x-suffix': '条',
        'x-hot': true,
      },
      'worlds.companion.memoryEnabled': {
        type: 'boolean',
        title: '内置记忆',
        description: '关闭后不再写入或召回记忆；已有记录仍保留在数据目录。',
        'x-hot': true,
      },
      'worlds.companion.memoryCapture': {
        type: 'boolean',
        title: '自动捕获对话',
        description: '记录外部消息、通话中你的文字和语音转写、棋室聊天，用于整理记忆。可设置原文保留天数。通话与对局的共同经历也跟随此开关。',
        'x-hot': true,
      },
      'worlds.companion.memoryRetentionDays': {
        type: 'integer',
        title: '原始事件保留天数',
        description: '原始对话事件在磁盘上的保留天数；过期自动裁剪。',
        minimum: 3,
        maximum: 365,
        'x-suffix': '天',
        'x-hot': true,
      },
      'worlds.companion.memoryNotesInPrompt': {
        type: 'integer',
        title: '常驻笔记进提示词条数',
        description: '常驻笔记进入上下文的条数；0 表示不带。',
        minimum: 0,
        maximum: 12,
        'x-suffix': '条',
        'x-hot': true,
      },
      'worlds.companion.userModelInPrompt': {
        type: 'boolean',
        title: '用户模型',
        description: '从记忆中归纳用户的身份、近况和关注点，作为角色理解对方的参考；推测会以不确定语气表达。',
        'x-hot': true,
      },
      'worlds.companion.workingMemoryInPrompt': {
        type: 'boolean',
        title: '工作记忆（今天聊过什么）',
        description: '把最近 24 小时最值得记住的 1-3 件事写进上下文，减少重复询问。',
        'x-hot': true,
      },
      'worlds.companion.emotionEchoEnabled': {
        type: 'boolean',
        title: '情绪回声',
        description: '用户表达疲惫、烦躁或开心时，提示角色回忆类似情绪的经历；是否提起由角色决定。',
        'x-hot': true,
      },
      'worlds.companion.musingEnabled': {
        type: 'boolean',
        title: '胡思乱想',
        description: '角色空闲时基于旧记忆做一次低权重联想；会额外消耗一次模型调用。',
        'x-hot': true,
      },
      'worlds.companion.musingIdleHours': {
        type: 'integer',
        title: '空闲多少小时后开始胡思乱想',
        description: '角色空闲达到多少小时后开始胡思乱想。',
        minimum: 1,
        maximum: 48,
        'x-suffix': '小时',
        'x-hot': true,
      },
      'worlds.companion.musingDailyCap': {
        type: 'integer',
        title: '每天胡思乱想上限',
        description: '每天最多进行几次空闲联想；0 表示关闭。',
        minimum: 0,
        maximum: 6,
        'x-suffix': '次',
        'x-hot': true,
      },
      'worlds.companion.mergeEnabled': {
        type: 'boolean',
        title: '合并式遗忘',
        description: '夜间把相似经历合并为摘要，原文保留可查；高权重记录不参与合并。',
        'x-hot': true,
      },
      'worlds.companion.mergeSimilarity': {
        type: 'number',
        title: '合并相似度阈值',
        description: '合并相似度阈值：越低越容易合并，越高越保守。',
        minimum: 0.3,
        maximum: 0.9,
        multipleOf: 0.05,
        'x-hot': true,
      },
      'worlds.companion.mindLogLevel': {
        type: 'string',
        title: '心理活动日志',
        description: '记录主动开口、记忆写入和夜间整理等决策，仅供面板查看，不进入模型上下文。',
        enum: ['off', 'summary'],
        'x-hot': true,
      },
      'worlds.companion.weatherEnabled': {
        type: 'boolean',
        title: '天气触发',
        description: '按城市查询天气，在降雨、降温或高温时产生主动开口的由头。默认关闭；未填城市不会请求。',
        'x-hot': true,
      },
      'worlds.companion.weatherCity': {
        type: 'string',
        title: '天气城市',
        description: '用于天气查询的城市名；留空则关闭天气触发。',
      },
      'worlds.companion.gitmemWorkspace': {
        type: 'string',
        title: 'GitMem 工作区',
        description: '旧 GitMem 工作区路径；留空使用角色数据目录下的 workspace。',
      },
      'worlds.companion.gitmemReadThrough': {
        type: 'boolean',
        title: '旧 GitMem 读穿',
        description: '主记忆没有命中时，只读查询旧 GitMem 笔记；不会写入主记忆。默认关闭。',
      },
      'worlds.companion.holidayEnabled': {
        type: 'boolean',
        title: '节日触发',
        description: '每天查询中国法定节假日并产生由头；失败时使用固定公历节日。默认关闭。',
        'x-hot': true,
      },
      'worlds.companion.mediaAutoCaptionEnabled': {
        type: 'boolean',
        title: '导入图片时自动描述',
        description: '开启后，图片导入时可调用本机的图片描述程序，先写一句初始含义，之后仍可用 qq_media_note 人工纠正。默认关闭。',
        'x-hot': true,
      },
      'worlds.companion.mediaCaptionBaseUrl': {
        type: 'string',
        title: '本地视觉接口地址',
        description: '兼容 OpenAI 的本地视觉服务地址，默认 http://127.0.0.1:8081/v1。模型必须支持图片输入；纯文字模型会跳过自动描述。',
      },
      'worlds.companion.mediaCaptionModel': {
        type: 'string',
        title: '本地视觉模型',
        description: '视觉模型 ID；留空时自动从 /v1/models 里找支持图片输入的模型。',
      },
      'worlds.companion.preferLocalMediaVision': {
        type: 'boolean',
        title: 'QQ 表情包和图片优先使用本地视觉模型',
        description: '开启后，先用本地视觉生成简短描述，成功时只把文字交给主模型，可减少图片 token 消耗。速度和识别效果取决于电脑配置和模型能力。识别失败时按原方式给主模型看图。',
        'x-hot': true,
      },
      'worlds.companion.mediaCaptionCommand': {
        type: 'string',
        title: '本地图片描述程序',
        description: '本机可执行文件路径；导入图片时会以图片路径作为最后一个参数调用它，取 stdout 第一行作为含义。留空则只导入、不自动描述。',
      },
      'worlds.companion.heartbeatEnabled': {
        type: 'boolean',
        title: '低优先心跳（试验）',
        description: '在现有由头系统之外，闲置很久时按很低概率自己醒来看看；默认关闭，只作为补充，不会替代原有的主动开口理由。',
        'x-hot': true,
      },
      'worlds.companion.heartbeatMinIdleMinutes': {
        type: 'number',
        title: '心跳前最少闲置（分钟）',
        description: '距离用户最后一条消息至少这么久才考虑低优先心跳；默认 120 分钟。',
        minimum: 30,
        maximum: 1440,
        step: 10,
      },
      'worlds.companion.heartbeatChancePercent': {
        type: 'number',
        title: '心跳触发概率（%）',
        description: '满足闲置条件后，每个检查周期触发的概率；默认 8%，只做低频补充。',
        minimum: 1,
        maximum: 50,
        step: 1,
      },
      'worlds.companion.cognitionMode': {
        type: 'string',
        title: '背景念头 → 意图',
        description: '实验性背景念头；记录模式只观察，行动模式会按念头写日记或休息，行为尚不稳定。',
        enum: ['off', 'shadow', 'act'],
        'x-hot': true,
      },
      'worlds.companion.cognitionIntervalMin': {
        type: 'number',
        title: '念头间隔（分钟）',
        description: '两次背景念头之间的最短间隔，默认 10 分钟。',
        minimum: 1,
        maximum: 60,
        'x-hot': true,
      },
      'worlds.companion.cognitionContactMode': {
        type: 'string',
        title: '意图联系',
        description: '实验性意图联系；hold 只保留想法，send 才会经过免打扰、额度和未回应检查后发送。',
        enum: ['hold', 'send'],
        'x-hot': true,
      },
      'worlds.companion.webSearchEnabled': {
        type: 'boolean',
        title: '按需联网',
        description: '允许角色在需要最新信息、或自己确实拿不准时联网查一次；日常闲聊不查。默认开启。',
        'x-hot': true,
      },
      'worlds.companion.webSearchModel': {
        type: 'string',
        title: '联网问答模型',
        description: '用于服务端联网搜索并综合回答的 DeepSeek 模型，默认 deepseek-flash。',
      },
      'worlds.companion.webSearchMaxSearches': {
        type: 'number',
        title: '单次最多搜索次数',
        description: '一次问题最多让服务端搜几次，越多越慢、越贵；默认 3 次。',
        minimum: 1,
        maximum: 10,
        step: 1,
      },
      'worlds.companion.webSearchMaxTokens': {
        type: 'number',
        title: '联网回答长度上限',
        description: '联网回答最多生成多少 token；默认 800，足够用一两段话说完。',
        minimum: 200,
        maximum: 4000,
        step: 100,
      },
      'worlds.companion.styleNote': {
        type: 'string',
        title: '风格补充',
        description: '追加到角色环境提示词末尾的写作风格、称呼和忌讳；留空不追加。',
      },
    },
  },
};

/** 分类后的设置页表单：记忆 / QQ / B站 / 试验性功能。 */
const FLAT_PROPERTIES = COMPANION_CONFIG_GROUP.schema.properties;
const property = (name: string): [string, Record<string, unknown>] => {
  const path = `worlds.companion.${name}`;
  const value = FLAT_PROPERTIES[path];
  if (!value) throw new Error(`配置项不存在：${path}`);
  return [path, value];
};
const pick = (names: string[]): Record<string, Record<string, unknown>> => Object.fromEntries(names.map(property));

const MEMORY_KEYS = [
  'displayName',
  'proactiveEnabled', 'proactiveDailyCap', 'proactiveDecision', 'proactiveClinginess',
  'idleGateMin', 'quietStart', 'quietEnd', 'sleepStart', 'sleepEnd',
  'agendaEnabled', 'energyDecayPerHour', 'journalInPrompt', 'idleActivitiesEnabled', 'idleWritingEnabled',
  'expressionLearningEnabled', 'companionOwnerQq', 'codexImageEnabled', 'selfieEnabled', 'selfieShareEnabled',
  'selfieBaseUrl', 'selfieModel', 'selfieResponseFormat', 'selfieSize', 'selfieReferencePath', 'selfieOutfit', 'selfieDailyLimit', 'selfiePreviewEnabled',
  'memoryEnabled', 'memoryCapture', 'memoryRetentionDays', 'memoryNotesInPrompt',
  'userModelInPrompt', 'workingMemoryInPrompt', 'emotionEchoEnabled',
  'musingEnabled', 'musingIdleHours', 'musingDailyCap',
  'mergeEnabled', 'mergeSimilarity', 'mindLogLevel',
  'weatherEnabled', 'weatherCity', 'holidayEnabled',
  'gitmemWorkspace', 'gitmemReadThrough', 'styleNote', 'screenEnabled', 'screenProbeAfterMinutes', 'screenProbeSalience', 'screenProbeIdleLimitSeconds',
  'webSearchEnabled', 'webSearchModel', 'webSearchMaxSearches', 'webSearchMaxTokens',
];
const QQ_LISTEN_KEYS = ['qqGroupListenEnabled', 'qqGroupListenIds', 'qqGroupListenCooldownMinutes',
  'qqGroupListenDailyLimit', 'qqGroupListenQuietHours'];
const QQ_KEYS = ['qqChannelEnabled', 'qqTranscribeVoice', 'qqAsr', 'qqImageDirectory', 'idleQzoneEnabled', ...QQ_LISTEN_KEYS];

/** 与设置页使用相同约束，直接调用 settings/save 也只接受合法的部分更新。 */
export function validateQqGroupListenSettings(patch: Record<string, unknown>): string {
  for (const key of QQ_LISTEN_KEYS) {
    if (!Object.hasOwn(patch, key)) continue;
    const value = patch[key];
    const schema = property(key)[1];
    if (key === 'qqGroupListenIds' && parseQqGroupListenIds(value) === null) return idsHint;
    if (key === 'qqGroupListenQuietHours' && parseQqGroupListenQuietHours(value) === null) return hoursHint;
    if (schema.type === 'boolean' && typeof value !== 'boolean') return '群聊旁听开关无效';
    if (schema.type === 'integer' && (typeof value !== 'number' || !Number.isInteger(value)
      || value < Number(schema.minimum) || value > Number(schema.maximum))) {
      return schema.title + '请填写 ' + schema.minimum + ' 到 ' + schema.maximum + ' 之间的整数';
    }
  }
  return '';
}

const BILI_KEYS = [
  'biliChannelEnabled', 'biliCookieFile', 'biliInboxPushEnabled', 'biliInboxPollMinutes',
  'biliBrowserPath', 'biliReplyEnabled', 'biliInteractEnabled', 'biliOwnerUid', 'biliDailyComments',
  'biliSpeechTranscription', 'biliAsr', 'biliBurnedSubtitleOcr', 'biliSelfWatchEnabled', 'biliSelfWatchEveryMinutes', 'biliSelfWatchTopics',
  'biliSelfWatchTextDailyLimit', 'biliSelfWatchFramesDailyLimit', 'biliSelfWatchFramesCount',
  'biliSelfWatchMinMinutes', 'biliMaxVideoMinutes',
  'biliTogetherLookahead', 'biliLookaheadSec', 'biliCaptureIntervalSec', 'biliObserveIntervalSec', 'biliObserveCells',
];
const EXPERIMENTAL_KEYS = ['cognitionMode', 'cognitionIntervalMin', 'cognitionContactMode', 'mediaAutoCaptionEnabled', 'mediaCaptionCommand', 'mediaCaptionBaseUrl', 'mediaCaptionModel', 'preferLocalMediaVision', 'heartbeatEnabled', 'heartbeatMinIdleMinutes', 'heartbeatChancePercent'];

export const COMPANION_CONFIG_GROUPS: CompanionConfigGroup[] = [
  {
    id: 'world:companion:memory',
    owner: 'world:companion',
    schema: {
      type: 'object',
      title: '记忆',
      description: '长期记忆、生活节奏、主动联系、角色风格与桌面感知。',
      properties: pick(MEMORY_KEYS),
    },
  },
  {
    id: 'world:companion:qq',
    owner: 'world:companion',
    schema: {
      type: 'object',
      title: 'QQ',
      description: '可选的原生 OneBot 通道；关闭时不连接、不显示面板，也不注册通道工具。',
      properties: pick(QQ_KEYS),
    },
  },
  {
    id: 'world:companion:bili',
    owner: 'world:companion',
    schema: {
      type: 'object',
      title: 'B站',
      description: '可选的 B站 通道、通知、账号动作、自己看与一起看观察。',
      properties: pick(BILI_KEYS),
    },
  },
  {
    id: 'world:companion:experimental',
    owner: 'world:companion',
    schema: {
      type: 'object',
      title: '试验性功能',
      description: '尚未稳定的实验能力，默认关闭或只记录，不建议一开始全开。',
      properties: pick(EXPERIMENTAL_KEYS),
    },
  },
];
