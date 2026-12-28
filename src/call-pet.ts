import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

// 按 Coo 内置形象的 figure.json 映射。提示词只采用本地固定文案，绝不拼接客户端标签或 URL。
const palettes = {
  deepseek:'DeepSeek', harness:'DeepSeek Harness', chatgpt:'ChatGPT', claude:'Claude',
  gemini:'Gemini', qwen:'千问', kimi:'Kimi', minimax:'MiniMax',
};
const outfits = {
  maid:'女仆装（女仆裙和围裙）', cape:'冬装（鲸鱼兜帽、条纹围巾和斗篷）',
  crew:'店员装（单马尾、红色遮阳帽、耳麦、条纹衬衫和红裙）',
  xmas:'圣诞装（小鹿角、鲸鱼兜帽、斗篷和铃铛）',
  xmasnose:'圣诞装·红鼻子（小鹿角、鲸鱼兜帽、斗篷、铃铛和驯鹿红鼻子）',
};
const cooSlots = {
  palette:{mint:'薄荷绿',mono:'单色',navigator:'领航员',claude:'克劳德',fox:'红狐狸',purple:'虚式茈',
    lemon:'柠檬黄',lantern:'性相·灯',grail:'性相·杯',forge:'性相·铸',heart:'性相·心',winter:'性相·冬',naicoo:'奶Coo'},
  head:{cat:'猫耳',bear:'熊耳',bunny:'兔耳',antenna:'天线',halo:'光环',tophat:'礼帽',party:'派对帽',sailor:'水手帽'},
  side:{headphones:'耳机',feather:'耳羽',earring:'耳环',clip:'发夹',bow:'蝴蝶结'},
  glasses:{round:'圆框眼镜',square:'方框眼镜',monocle:'单片镜'},
  neck:{bowtie:'领结',bell:'铃铛',scarf:'围巾'},
};
function label(table:Record<string,string>, key:unknown) {
  return typeof key==='string' && Object.hasOwn(table,key) ? table[key] : '';
}
function describeLook(skin:Record<string,unknown>):string {
  if (skin.figure==='coo') {
    const picks = Object.entries(cooSlots).map(([key,table])=>label(table,skin[key]));
    return ['Coo',...picks].filter(Boolean).join('，');
  }
  if (typeof skin.scheme!=='string' || skin.scheme.length>32) return '';
  if (skin.figure==='kitten') {
    const color=label({original:'原版',deepseek:'DeepSeek',gemini:'Gemini',claude:'Claude',chatgpt:'ChatGPT'},skin.scheme);
    return color ? '哈基米，'+color+' 配色，四角星发饰、宽袖和短裙' : '';
  }
  if (skin.figure!=='whale') return '';
  const [scheme, outfit='maid', extra] = skin.scheme.split('-');
  const color=label(palettes,scheme), dress=label(outfits,outfit);
  return color && dress && extra===undefined ? '大肥鱼，'+color+' 配色，'+dress : '';
}

/** 仅保留通话面板最近确认显示的内置装扮。窗口意外退出时自动过期。 */
export class PetLook {
  private source = '';
  private text = '';
  private seen = 0;

  update(input:unknown):void {
    if (!input || typeof input!=='object' || Array.isArray(input)) return;
    const data=input as Record<string,unknown>;
    if (typeof data.source!=='string' || !/^[a-zA-Z0-9-]{1,64}$/.test(data.source)) return;
    const text=describeLook(data);
    // 另一窗口刚传来新装扮时，旧窗口的关闭不能清掉它。
    if (!text && this.source!==data.source) return;
    this.source=data.source;
    this.text=text;
    this.seen=Date.now();
  }

  current():string {
    const age=Date.now()-this.seen;
    return age>=0 && age<5*60_000 ? this.text : '';
  }
}

/** Coo 内置形象包通过 package exports 公开 web/*，其沙箱只加载贴图和脚本，
 * 需要父页面传模型描述。仅返回这两份公开资源，不接收文件名、请求地址或任意包。 */
export async function builtinPetModel(figure:unknown) {
  if (figure==='coo') return {model:null};
  if (figure!=='whale' && figure!=='kitten') throw new Error('仅支持 Coo 内置桌宠');
  try {
    // 桌面端以主程序的 cortico 解析器为锚，扩展安装目录不必另装桌宠。
    const fromHost=createRequire(import.meta.resolve('cortico/paths.ts'));
    const file=fromHost.resolve(figure==='whale'
      ? 'cortico-world-desktop-pet/web/whale/model.json'
      : 'cortico-world-desktop-pet/web/kitten/model.json');
    return {model:JSON.parse(readFileSync(file,'utf8'))};
  } catch {
    throw new Error('当前宿主未提供对应的内置桌宠素材');
  }
}
