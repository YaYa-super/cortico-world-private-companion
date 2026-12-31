// Runs inside a disposable Node worker. Only local, integrity-checked artifacts are loaded.
const {parentPort, workerData: {dir, files}} = require('node:worker_threads');
const {readFileSync, openSync, readSync, closeSync} = require('node:fs');
const {join} = require('node:path');
const {createHash} = require('node:crypto');
const {gunzipSync} = require('node:zlib');

function asset(name) {
  const bytes = readFileSync(join(dir,name));
  if (createHash('sha256').update(bytes).digest('hex') !== files[name]) throw Error('asset');
  return name.endsWith('.gz') ? gunzipSync(bytes,{maxOutputLength:160*1024*1024}) : bytes;
}

const x = new WebAssembly.Instance(new WebAssembly.Module(asset('tinyasr.wasm')), {
  env: {now: () => performance.now()},
}).exports;
const put = b => {
  const p = x.tinyasr_alloc(b.length);
  new Uint8Array(x.memory.buffer,p,b.length).set(b);
  return [p,b.length];
};
const str = p => {
  const b = Buffer.from(x.memory.buffer);
  return b.toString('utf8',p,b.indexOf(0,p));
};
const packs = {zh:'zh.tzf.gz',ja:'ja.tzf.gz',en:'en-ru-uk.tzf.gz'};
const scratch = put(Buffer.alloc(512));
let lid, model, loaded;

function detect(samples) {
  if (!lid) {
    const data = put(asset('tinylid.bin.gz'));
    lid = x.tinylid_load(...data);
    x.tinyasr_dealloc(...data);
    if (!lid) throw Error('lid');
  }
  const count = x.tinylid_num_languages(lid);
  const out = x.tinylid_alloc(count * 4);
  const audio = put(new Uint8Array(samples.buffer,0,samples.byteLength));
  try {
    if (x.tinylid_predict(lid,audio[0],samples.length,16000,0,out)) throw Error('language');
    const probs = new Float32Array(x.memory.buffer,out,count).slice();
    let lang = 'zh', best = 0;
    for (let i=0;i<count;i++) {
      const code = str(x.tinylid_language(lid,i));
      if (Object.hasOwn(packs,code) && probs[i] > best) { best=probs[i]; lang=code; }
    }
    return lang;
  } finally {
    x.tinyasr_dealloc(...audio);
    x.tinylid_dealloc(out,count*4);
  }
}

function start(lang) {
  if (!Object.hasOwn(packs,lang)) throw Error('language');
  if (loaded !== lang) {
    if (model) x.tinyasr_free(model);
    const weights = put(asset(packs[lang])), vad = put(asset('silero_vad.onnx.gz'));
    model = x.tinyasr_load(...weights,...vad,...scratch);
    x.tinyasr_dealloc(...weights);
    x.tinyasr_dealloc(...vad);
    if (!model) throw Error('model');
    loaded=lang;
  }
  const code = put(Buffer.from((lang==='zh'?'zh-Hans':lang)+'\0'));
  const file = x.tinyasr_file_new(model,code[0],1,...scratch);
  x.tinyasr_dealloc(...code);
  if (!file) throw Error('file');
  return file;
}

function recognize({pcm,path,language}) {
  const fd = path ? openSync(path,'r') : undefined;
  const buffer = path ? Buffer.alloc(160000) : Buffer.from(pcm.buffer,pcm.byteOffset,pcm.length);
  function chunk(offset,size) {
    const bytes = path ? readSync(fd,buffer,0,size,offset) : Math.min(size,buffer.length-offset);
    const floats = new Float32Array(Math.max(0,bytes>>1));
    for(let i=0;i<floats.length;i++) floats[i]=buffer.readInt16LE(i*2)/32768;
    return floats;
  }
  let file;
  try {
    if (language==='auto') {
      // Up to 15 seconds of audible frames, skipping quiet stretches at the start.
      const probe = new Float32Array(15*16000);
      let n=0;
      for(let offset=0;n<probe.length && offset<120*32000;offset+=32000) {
        const frame=chunk(offset,32000);
        if(!frame.length) break;
        for(let i=0;i<frame.length && n<probe.length;i+=800) {
          const part=frame.subarray(i,Math.min(frame.length,i+800,i+probe.length-n));
          if (part.some(v=>Math.abs(v)>0.006)) {probe.set(part,n);n+=part.length;}
        }
      }
      language=n>=8000 ? detect(probe.subarray(0,n)) : 'zh';
    }
    file=start(language);
    const lines=[];
    function drain() {
      for(let p;(p=x.tinyasr_file_next(file));) {
        let current;
        for (const w of JSON.parse(str(p))) {
          if(!w.text || !Number.isFinite(w.start) || !Number.isFinite(w.end) || w.end<w.start) continue;
          if (!current || w.start-current.to>0.85 || w.start-current.from>7 || current.text.length>=60) {
            current={from:w.start,to:w.end,text:w.text};
            lines.push(current);
          } else {
            current.text+=(w.join?'':' ')+w.text;
            current.to=Math.max(current.to,w.end);
          }
        }
      }
    }
    for(let offset=0;;offset+=160000) {
      const data=chunk(offset,160000);
      if(!data.length) break;
      const mem=put(new Uint8Array(data.buffer));
      x.tinyasr_file_push(file,mem[0],data.length);
      x.tinyasr_dealloc(...mem);
      drain();
    }
    x.tinyasr_file_finish(file);
    drain();
    return {language,lines};
  } finally {
    if(file) x.tinyasr_file_free(file);
    if(fd!==undefined) closeSync(fd);
  }
}

parentPort.on('message', request => parentPort.postMessage(recognize(request)));
