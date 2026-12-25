// These are user-level workflow instructions, never a permission grant.
const fs=require('node:fs')
const path=require('node:path')
const {projectRoot}=require('../project.cjs')
const levels=['L1','L2','L3','L4']
const policies={L1:'보조 · 지시한 단위만 수행하고 설계 변경은 먼저 묻는다.',
  L2:'협업 · 설계와 범위를 승인받은 뒤 구현하고 설계 변경은 먼저 묻는다.',
  L3:'위임 · 합의한 설계 안에서 구현과 검증을 주도하고 설계 변경은 먼저 묻는다.',
  L4:'자율 · 승인된 최종 산출물까지 이어서 진행한다. 중간 검토는 보고로 대신하되 지정된 승인 지점과 권한은 지킨다.'}
const always=[['README.md','작업 절차'],['project.json','제약'],['pipeline.json','목표·완료 조건·진행 중인 블록'],['progress.md','마지막 기록만']]
const sometimes=[['design.md','설계도를 쓰거나 고칠 때'],['automation.md','승인 범위가 애매할 때'],
  ['decisions.md','설계를 바꾸거나 이유를 찾을 때'],['philosophy.md','설계 방향을 정할 때']]
const guides=path.join(__dirname,'..','templates')
const list=(dir,docs)=>docs.filter(([name])=>fs.existsSync(path.join(dir,name)))
const line=text=>text.replace(/[\x00-\x1f\x7f-\x9f\u2028\u2029]/g,' ')
// Short on purpose: what to do lives in files. Only files that exist are named, as seen from the agent's folder.
function instruction({level='L2',cwd,boundary}={}){
  const root=projectRoot(cwd,boundary),dev=root&&path.join(root,'.dev')
  const at=dev&&(path.relative(fs.realpathSync.native(cwd),dev).replaceAll('\\','/')+'/')
  const read=dev?list(dev,always):[],later=dev?list(dev,sometimes):[]
  const show=docs=>docs.map(([name,why])=>at+name+' ('+why+')')
  const has=name=>read.some(d=>d[0]===name)
  const extra=has('README.md')?[]:[path.join(guides,'README.md')+' (작업 절차와 명령이 필요할 때. 설계도 형식은 같은 폴더의 design.md)']
  const optional=[...show(later),...extra]
  return line(['NARANUI ON · '+level+' '+policies[level],
    ...read.length?['[항상 읽기] '+show(read).join(', ')+'.']:[],
    ...optional.length?['[필요할 때만 읽기] '+optional.join(', ')+'.']:[],
    ...has('pipeline.json')?[]:['설계도가 아직 없다. 구현 전에 목표를 확인하고 .dev/pipeline.json에 설계를 작성한다.'],
    '[작업 중] 블록을 시작할 때 nara step 블록ID, 마치거나 멈출 때 nara step --clear.',
    '[협업] 다른 AI와 상의하거나 일을 맡길 때는 nara ls로 열린 터미널을 찾아 nara send 주소 "내용"으로 한 번만 보내고 nara wait 30으로 답을 받는다. agy, codex, claude를 직접 실행하면 사용자에게 대화가 보이지 않으니 상대 터미널이 없을 때만 알리고 쓴다.',
    '지금은 목표와 재개 지점만 짧게 알리고 지시를 기다린다. 이 안내는 작업 승인이 아니다.'].join(' '))
}
const off='NARANUI OFF. 이 터미널의 나란히 절차와 설계도 갱신 의무를 해제하고 OFF를 확인해 주세요. 기존 사용자 지시와 권한 제한은 유지됩니다. 이 전환 자체는 구현 승인이 아닙니다.'
function text(peer){
  if(!peer.guide.on)return off
  return peer.guide.level?'NARANUI 단계 변경 · '+peer.level+' '+policies[peer.level]+' 이 변경은 작업 승인이 아니다.':instruction(peer)
}

// kept: this terminal was running before the window opened, so an agent in it is in the middle of something.
// resumed: the agent was started to go on with an old conversation.
function connect(peer,pid,resumed){
  const previous=peer.guide
  if(!pid||previous?.pid!==pid)peer.guide=pid&&peer.mode?{pid,on:true}:null
  if(peer.kept||resumed)skip(peer)
}
// An agent that is already in a conversation gets no instructions, unless the user asked for them with the switch.
function skip(peer){
  const g=peer.guide
  if(g?.on&&!g.read&&!g.asked)peer.guide={...g,read:true,skipped:true}
}
const told=g=>!!(g?.informed||g?.read&&!g.skipped)
function setMode(peer,value){
  if(peer.mode===value)return
  peer.mode=value
  // A newly disabled terminal needs no introductory turn. Cancel an unsent ON.
  const informed=told(peer.guide)
  peer.guide=peer.agent&&(value||informed)?{pid:peer.agent,on:value,informed,asked:true}:null
}
function setLevel(peer,level){
  if(!levels.includes(level)||peer.level===level)return
  peer.level=level
  // What still waits to be sent takes the new level along.
  if(peer.mode&&peer.agent&&(!peer.guide||peer.guide.read))
    peer.guide={pid:peer.agent,on:true,level:true,informed:told(peer.guide),asked:true}
}
function applyDefaults(peer,settings){
  peer.defaults={level:settings?.defaultLevel||'L2',mode:settings?.enabled!==false}
  if(!peer.modePinned)setMode(peer,peer.defaults.mode)
  if(!peer.levelPinned)setLevel(peer,peer.defaults.level)
}
function state(peer){
  const g=peer.guide
  return {pinned:!!(peer.modePinned||peer.levelPinned),level:peer.level,mode:peer.mode,
    notice:g?.delivery||(g?.skipped?'skipped':g?'queued':peer.auto&&!peer.agent?'indirect':'')}
}
module.exports={applyDefaults,levels,instruction,setLevel,connect,setMode,skip,state,text}
