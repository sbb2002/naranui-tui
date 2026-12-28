// Per-agent auto-compact inspection and L4 40% proactive compact decisions.
const fs=require('node:fs')
const os=require('node:os')
const path=require('node:path')

const PROFILES={
  Claude:{command:'/compact',builtin:true,defaultThreshold:85},
  Codex:{command:'/compact',builtin:true,defaultThreshold:90},
  Antigravity:{command:'/compact',builtin:true,defaultThreshold:90},
  Gemini:{command:'/compress',builtin:true,defaultThreshold:70}
}

function readJson(file){
  try{return JSON.parse(fs.readFileSync(file,'utf8'))}catch{return null}
}

function inspectAgent(name){
  const base=PROFILES[name]
  if(!base)return {supported:false,command:'',builtin:false,builtinThreshold:null}
  const home=os.homedir()
  let builtin=base.builtin,builtinThreshold=base.defaultThreshold
  if(name==='Claude'){
    const envPct=Number(process.env.CLAUDE_AUTOCOMPACT_PCT_OVERRIDE)
    const disabled=process.env.DISABLE_AUTO_COMPACT==='1'||process.env.DISABLE_AUTO_COMPACT==='true'
    const cfg=readJson(path.join(home,'.claude.json'))
    const settings=readJson(path.join(home,'.claude','settings.json'))
    if(disabled||cfg?.autoCompactEnabled===false||settings?.autoCompactEnabled===false){
      builtin=false;builtinThreshold=null
    }else if(Number.isFinite(envPct)&&envPct>=10&&envPct<=100){
      builtinThreshold=Math.round(envPct)
    }
  }else if(name==='Codex'){
    try{
      const text=fs.readFileSync(path.join(home,'.codex','config.toml'),'utf8')
      const m=text.match(/^\s*model_auto_compact_token_limit\s*=\s*(\d+)/m)
      if(m){
        const tokens=Number(m[1])
        if(tokens>0&&tokens<=85000)builtinThreshold=Math.max(10,Math.round(tokens/2000))
      }
    }catch{}
  }else if(name==='Gemini'){
    const settings=readJson(path.join(home,'.gemini','settings.json'))
    const ratio=Number(settings?.model?.compressionThreshold??settings?.compressionThreshold)
    if(Number.isFinite(ratio)&&ratio>0&&ratio<=1)builtinThreshold=Math.round(ratio*100)
  }
  return {supported:true,command:base.command,builtin,builtinThreshold}
}

function shouldAutoCompact(peer,{targetPct=40,now=Date.now(),cooldownMs=90000}={}){
  if(!targetPct||targetPct<=0)return {run:false,reason:'disabled'}
  if(!peer||peer.mode===false||peer.level!=='L4')return {run:false,reason:'not_l4'}
  const info=peer.compactInfo||inspectAgent(peer.auto)
  if(!info.supported)return {run:false,reason:'unsupported'}
  if(peer.compacting)return {run:false,reason:'already_compacting'}
  if(peer.lastCompactAt&&now-peer.lastCompactAt<cooldownMs)return {run:false,reason:'cooldown'}
  if(peer.needsRecoveryCompact)return {run:true,command:info.command,reason:'quota_recovery',info}
  const pct=peer.contextPct
  if(typeof pct!=='number'||pct<targetPct)return {run:false,reason:'below_threshold'}
  if(info.builtin&&typeof info.builtinThreshold==='number'&&info.builtinThreshold<=targetPct)
    return {run:false,reason:'builtin_covers'}
  if(typeof peer.lastCompactTurn==='number'&&peer.lastCompactTurn>=0&&(peer.turnCount||0)<=peer.lastCompactTurn)
    return {run:false,reason:'same_turn'}
  return {run:true,command:info.command,reason:'context_threshold',info}
}

module.exports={PROFILES,inspectAgent,shouldAutoCompact}
