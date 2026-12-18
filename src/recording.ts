import type { GameSound } from "./gameSound";
import { readPreference } from "./preferences";

const fps=30;
const pendingKey="montante-pending-recording";
const formats=["video/mp4;codecs=avc1.42E01F,mp4a.40.2","video/webm;codecs=vp8,opus","video/mp4","video/webm"];

type Hud = {
  health:number;
  maximum:number;
  wave:string;
  kills:number;
  boss?:{name:string; health:number; maximum:number};
};

function drawHud(ctx:CanvasRenderingContext2D,hud:Hud) {
  const {width,height}=ctx.canvas;
  const unit=Math.max(1,Math.min(width/600,height/360));
  const margin=width*.04, top=16*unit;
  ctx.shadowColor="#100a09";
  ctx.shadowBlur=4*unit;
  ctx.fillStyle="#f5e6ca";
  ctx.font="600 "+12*unit+"px system-ui";
  ctx.textAlign="left";
  const shown=hud.health>0 ? Math.max(1,Math.floor(hud.health)) : 0;
  ctx.fillText(shown+" / "+hud.maximum,margin,top+10*unit);
  ctx.textAlign="right";
  ctx.fillText("SLAIN  "+String(hud.kills).padStart(2,"0"),width-margin,top+10*unit);
  ctx.textAlign="center";
  ctx.font=16*unit+"px Georgia, serif";
  ctx.fillText("WAVE "+hud.wave,width/2,top+11*unit);
  if(hud.boss)ctx.fillText(hud.boss.name,width/2,height-32*unit,width*.75);
  ctx.shadowBlur=0;
  function bar(x:number,y:number,w:number,fraction:number) {
    ctx.fillStyle="#a38d6c";
    ctx.fillRect(x,y,w,6*unit);
    ctx.fillStyle="#271918";
    ctx.fillRect(x+unit,y+unit,w-2*unit,4*unit);
    ctx.fillStyle="#dc7157";
    ctx.fillRect(x+unit,y+unit,(w-2*unit)*fraction,4*unit);
  }
  bar(margin,top+16*unit,width*.22,hud.health/hud.maximum);
  if(hud.boss)bar(width*.32,height-25*unit,width*.36,hud.boss.health/hud.boss.maximum);
}

export function gameplayRecorder(field:HTMLCanvasElement,sound:GameSound,readHud:()=>Hud) {
  const toggle=document.querySelector<HTMLInputElement>("#recording-enabled")!;
  const button=document.querySelector<HTMLButtonElement>("#record")!;
  const result=document.getElementById("recording-result")!;
  const status=document.getElementById("recording-status")!;
  const download=document.querySelector<HTMLAnchorElement>("#download-recording")!;
  const discard=document.querySelector<HTMLButtonElement>("#discard-recording")!;
  const mime=typeof MediaRecorder!=="undefined" && formats.find(type=>MediaRecorder.isTypeSupported(type));
  const supported=!!mime && !!field.captureStream && !!navigator.storage?.getDirectory
    && typeof FileSystemFileHandle!=="undefined" && "createWritable" in FileSystemFileHandle.prototype;
  toggle.disabled=!supported;
  if(!supported)toggle.parentElement!.textContent="Recording unavailable in this browser";
  try { toggle.checked=supported && readPreference(localStorage,"recording")==="1"; } catch {}

  let mode="ready", busy=false, downloaded=false;
  let clip:File | undefined;
  let active:MediaRecorder | undefined;
  let frame:((now:number)=>void) | undefined;
  let elapsed=0, started=0;

  function refresh() {
    button.hidden=!active && (!toggle.checked || mode!=="playing" || (!!clip && !downloaded));
    button.disabled=busy;
    button.toggleAttribute("data-active",!!active);
    toggle.disabled=!supported || busy || !!active;
    if(busy)button.textContent=active ? "Saving…" : "Preparing…";
    else if(!active)button.textContent="Record";
    else {
      const seconds=Math.floor((elapsed+(active.state==="recording" ? performance.now()-started : 0))/1000);
      const timer=String(Math.floor(seconds/60)).padStart(2,"0")+":"+String(seconds%60).padStart(2,"0");
      const label="Stop "+timer;
      if(button.textContent!==label)button.textContent=label;
    }
  }

  async function remove(name:string) {
    const dir=await navigator.storage.getDirectory();
    await dir.removeEntry(name);
  }

  function clearResult() {
    if(clip) {
      URL.revokeObjectURL(download.href);
      void remove(clip.name).catch(()=>{});
      try { if(localStorage.getItem(pendingKey)===clip.name)localStorage.removeItem(pendingKey); } catch {}
    }
    clip=undefined;
    downloaded=false;
    download.removeAttribute("href");
    result.hidden=true;
    refresh();
  }

  function show(file?:File) {
    clip=file;
    result.hidden=false;
    download.hidden=!file;
    discard.textContent=file ? "Discard" : "Close";
    status.textContent=file ? "" : "Couldn’t save video. Check browser storage and try again.";
    if(file) {
      download.href=URL.createObjectURL(file);
      download.download=file.name;
      try { localStorage.setItem(pendingKey,file.name); } catch {}
    }
    refresh();
  }

  async function start() {
    if(!mime || busy || active)return;
    clearResult();
    busy=true;
    refresh();
    const output=document.createElement("canvas");
    output.width=Math.max(2,field.width-field.width%2);
    output.height=Math.max(2,field.height-field.height%2);
    const ctx=output.getContext("2d",{alpha:false});
    const stream=new MediaStream();
    const stamp=new Date().toISOString().replace(/[:.]/g,"-");
    const name="Montante-"+stamp+(mime.startsWith("video/mp4") ? ".mp4" : ".webm");
    let audio:ReturnType<GameSound["recordingAudio"]>;
    let writer:FileSystemWritableFileStream | undefined;
    function release() {
      frame=undefined;
      active=undefined;
      audio?.disconnect();
      for(const track of stream.getTracks())track.stop();
      output.width=output.height=0;
    }
    try {
      if(!ctx)throw new Error();
      audio=sound.recordingAudio();
      for(const track of audio?.stream.getAudioTracks() ?? [])stream.addTrack(track);
      stream.addTrack(output.captureStream(fps).getVideoTracks()[0]);
      const recorder=new MediaRecorder(stream,{mimeType:mime,videoBitsPerSecond:5_000_000});
      const dir=await navigator.storage.getDirectory();
      const handle=await dir.getFileHandle(name,{create:true});
      const sink=writer=await handle.createWritable();
      let pending=Promise.resolve(), queued=0, failed=false;
      function fail() {
        failed=true;
        if(recorder.state!=="inactive")recorder.stop();
      }
      recorder.ondataavailable=({data})=>{
        if(!data.size || failed)return;
        queued+=data.size;
        if(queued>32*1024*1024){fail();return;}
        pending=pending.then(()=>sink.write(data)).then(()=>{queued-=data.size;}).catch(fail);
      };
      recorder.onerror=fail;
      recorder.onstop=async()=>{
        release();
        busy=true;
        refresh();
        try {
          await pending;
          if(failed)throw new Error();
          await sink.close();
          const file=await handle.getFile();
          if(!file.size)throw new Error();
          show(file);
        } catch {
          await sink.abort().catch(()=>{});
          await remove(name).catch(()=>{});
          show();
        } finally {
          busy=false;
          refresh();
        }
      };
      let next=0, nextTimer=0;
      frame=now=>{
        if(recorder.state!=="recording" || now<next)return;
        next=now+1000/fps-(now-next)%(1000/fps);
        const scale=Math.min(output.width/field.width,output.height/field.height);
        const w=field.width*scale,h=field.height*scale;
        ctx.fillStyle="#100d0c";
        ctx.fillRect(0,0,output.width,output.height);
        ctx.drawImage(field,(output.width-w)/2,(output.height-h)/2,w,h);
        drawHud(ctx,readHud());
        if(now>=nextTimer) {
          refresh();
          nextTimer=now+200;
        }
      };
      recorder.start(1000);
      active=recorder;
      elapsed=0;
      started=performance.now();
      busy=false;
      sync(mode);
    } catch {
      release();
      await writer?.abort().catch(()=>{});
      await remove(name).catch(()=>{});
      busy=false;
      show();
    }
  }

  function stop() {
    if(!active || active.state==="inactive")return;
    busy=true;
    active.stop();
    refresh();
  }

  function sync(state:string) {
    mode=state;
    if(active && active.state!=="inactive") {
      if(mode==="dead" || mode==="ready")stop();
      else if(document.hidden || mode==="paused" || mode==="menu") {
        if(active.state==="recording"){
          elapsed+=performance.now()-started;
          active.pause();
        }
      } else if(active.state==="paused"){
        started=performance.now();
        active.resume();
      }
    }
    refresh();
  }

  button.onclick=()=>{button.blur(); if(active)stop();else void start();};
  discard.onclick=clearResult;
  download.onclick=()=>{
    downloaded=true;
    if(clip) {
      try { localStorage.setItem(pendingKey,"saved:"+clip.name); } catch {}
    }
    result.hidden=true;
    refresh();
  };
  toggle.onchange=()=>{
    try { localStorage.setItem("montante-recording",toggle.checked ? "1" : "0"); } catch {}
    refresh();
  };
  if(supported) {
    try {
      const name=localStorage.getItem(pendingKey);
      if(name?.startsWith("saved:") && /^Montante-[0-9TZ-]+\.(mp4|webm)$/.test(name.slice(6))) {
        localStorage.removeItem(pendingKey);
        void remove(name.slice(6)).catch(()=>{});
      } else if(name && /^Montante-[0-9TZ-]+\.(mp4|webm)$/.test(name)){
        busy=true;
        void navigator.storage.getDirectory().then(dir=>dir.getFileHandle(name)).then(handle=>handle.getFile())
          .then(file=>show(file)).catch(()=>{}).finally(()=>{busy=false;refresh();});
      }
    } catch {}
  }
  return {sync,render:(now:number)=>frame?.(now)};
}
