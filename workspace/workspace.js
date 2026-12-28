const $=id=>document.getElementById(id)
const desk=$('desk'), menu=document.querySelector('details')
const sessions=new Map()
let next=0, visible=false, focus=1, boxes=[]
// The window holds two areas, terminals and 설계도, with an adjustable divider. The terminal area divides into panes, each a set of tabs.
const mode={axis:'x',first:'term',big:'term',ratio:2/3}
// The open projects, listed on the left like Herdr's Spaces. Each has its own panes, focus and 설계도 tabs.
// Those of the project on screen live in root, focus, visible, plans, plan and opened; enter() swaps them.
const spaces=[]
let space
let root=null // a pane, or {axis,a,b,ratio}
const pane=(...ids)=>({ids,active:ids[0]})
const leaves=n=>!n?[]:n.ids?[n]:[...leaves(n.a),...leaves(n.b)]
const find=id=>leaves(root).find(g=>g.ids.includes(id))
// Puts value where old is; without a value the other half takes the space.
function replace(n,old,value){
  if(n===old)return value
  if(n.ids)return n
  n.a=replace(n.a,old,value);n.b=replace(n.b,old,value)
  return !n.a?n.b:!n.b?n.a:n
}
const blank=()=>{const plan={};return {root:null,focus:null,visible:false,plans:[plan],plan,opened:new Set()}}
function enter(to){
  if(space)Object.assign(space,{root,focus,visible,plans,plan,opened})
  space=to;({root,focus,visible,plans,plan,opened}=to)
  document.body.classList.toggle('landing',!to.dir)
}
function openSpace(dir){
  let found=spaces.find(s=>s.dir===dir)
  if(!found){
    found={dir,...blank()}
    spaces.push(found)
    spaceRow(found)
    readBranch(found)
  }
  enter(found)
}
function spaceRow(sp){
  const row=sp.row=element('project','div',$('spaces')),btn=element('select','button',row),end=element('end','button',row)
  const name=sp.dir.split(/[\\/]/).filter(Boolean).pop()
  element('name','span',btn).textContent=name
  element('branch','span',btn)
  element('status','span',btn)
  // What the row tells is one click away: a terminal that waits for the user comes first, with several one after another.
  btn.onclick=()=>{
    const waiting=['needs','error'].includes(row.dataset.status)?[...sessions].filter(([,s])=>s.space===sp&&(s.override||s.status)===row.dataset.status).map(([id])=>id):[]
    enter(sp)
    select(waiting[(waiting.indexOf(focus)+1)%waiting.length]??focus)
  }
  end.textContent='×';end.title=name+' 프로젝트 닫기';end.setAttribute('aria-label',end.title)
  end.onclick=()=>{
    const ids=[...sessions.keys()].filter(id=>sessions.get(id).space===sp)
    askClose(ids,name+' 프로젝트 닫기 · 터미널 '+ids.length+'개')
  }
}
async function readBranch(sp){
  sp.branch=await host.branch(sp.dir)
  paintSpaces()
}
// A project shows the most urgent state of its terminals, in Herdr's order plus Error.
const urgency=['needs','error','done','running','starting','idle','ended']
function paintSpaces(){
  for(const sp of spaces){
    const all=[...sessions.values()].filter(s=>s.space===sp).map(s=>s.override||s.status)
    const status=urgency.find(v=>all.includes(v))||'starting',[btn]=sp.row.children
    sp.row.dataset.status=status
    btn.setAttribute('aria-current',sp===space)
    btn.title=[sp.dir,sp.branch,labels[status],['needs','error'].includes(status)&&'누르면 그 터미널로'].filter(Boolean).join(' · ')
    btn.querySelector('.branch').textContent=sp.branch
    btn.querySelector('.status').textContent=labels[status]
  }
  $('project').disabled=sessions.size>=12
  $('project').title=sessions.size>=12?'터미널은 12개까지 열 수 있습니다.':'프로젝트 추가'
}
const LEAST={x:180,y:102}
const labels={idle:'대기 중',running:'작업 중',needs:'확인 필요',done:'응답 완료',error:'오류',ended:'종료됨',starting:'시작 중'} // the words of the blueprint, see agentStates there
const reports={working:'running',blocked:'needs',error:'error'}
const gates={working:'working',blocked:'permission',error:'error'}
function watch(id,session,status){
  if(session.watched===status)return
  session.watched=status
  clearTimeout(session.alert)
  if(!['needs','error'].includes(status))return
  session.alert=setTimeout(()=>{
    session.alert=null
    if(sessions.get(id)!==session||(session.override||session.status)!==status)return
    if(!document.hasFocus())host.shell('alert',id,status,session.name||'Terminal '+id)
  },1000)
}
let pointed // the setting under the pointer or the focus
let turnState={used:0,limit:5,bonus:0,effective:5,remaining:5,autoReset:true,reached:false}
function paintTurns(turns){
  if(!turns)return
  turnState=turns
  const limit=$('turnLimit'),count=$('turnCount'),ext=$('turnExtend'),rst=$('turnReset'),auto=$('turnAutoReset')
  if(limit&&document.activeElement!==limit)limit.value=String(turns.limit)
  if(auto)auto.checked=turns.autoReset!==false
  const label=turns.effective?turns.used+'/'+turns.effective:turns.used+'/∞'
  if(count){
    count.textContent=label
    count.toggleAttribute('data-limit',!!turns.reached)
  }
  if(ext)ext.disabled=!turns.limit
  if(rst)rst.disabled=!turns.used&&!turns.bonus
  const mailBtn=$('mail')
  if(mailBtn){
    mailBtn.toggleAttribute('data-limit',!!turns.reached)
    mailBtn.title=turns.reached?`전송 기록 · 협업 턴 제한 도달 (${label})`:'전송 기록 · AI끼리 주고받은 메시지'
  }
  const bar=$('mailTurnBar'),txt=$('mailTurns')
  if(bar&&txt){
    bar.hidden=!turns.limit&&!turns.used
    bar.toggleAttribute('data-limit',!!turns.reached)
    txt.textContent='협업 턴 '+label
    $('mailTurnExtend').hidden=!turns.limit
    $('mailTurnReset').disabled=!turns.used&&!turns.bonus
  }
}
function paintMode(){
  const s=sessions.get(focus),button=$('workflow')
  const notice={queued:'지침 전송 대기',draft:'지침 초안 확인 필요',submitted:'지침 전송됨',skipped:'사용 중이라 지침 생략',indirect:'에이전트 직접 실행 필요'}[s?.notice]
  const on=s?.mode!==false
  button.disabled=!s||s.ended||s.mode===undefined
  button.setAttribute('aria-pressed',String(on))
  button.toggleAttribute('data-wait',!!notice&&!['submitted','skipped'].includes(s.notice))
  button.setAttribute('aria-label','n'+focus+' 나란히 '+(on?'ON':'OFF')+' · '+(notice||'설계도와 협업 설정 제어 (입장·전환 시 자동 발송 안 함)'))
  $('sendGuide').disabled=!s||s.ended||!s.agent
  $('useDefaults').hidden=!s?.pinned
  $('level').disabled=button.disabled||!on
  const level=$('level').querySelector('[value='+(s?.level||'L2')+']')
  level.checked=true
  const cBtn=$('compactNow'),cInfo=$('compactInfo')
  if(cBtn&&cInfo){
    const info=s?.compactInfo
    cBtn.disabled=!s||s.ended||!s.agent||!info?.supported
    cBtn.toggleAttribute('data-wait',!!s?.compactRecommended)
    if(!s?.agent){
      cInfo.textContent=''
    }else if(!info?.supported){
      cInfo.textContent=(s.auto||'에이전트')+' · /compact 미지원'
    }else{
      const parts=[]
      if(typeof s.contextPct==='number')parts.push('컨텍스트 '+s.contextPct+'%')
      else parts.push('컨텍스트 대기')
      if(info.builtin&&info.builtinThreshold)parts.push('내장 ~'+info.builtinThreshold+'%')
      if(s.compacting)parts.push('압축 중')
      else if(s.needsRecoveryCompact)parts.push('한도 복구 압축 대기')
      else if(s.compactRecommended)parts.push(s.level==='L4'?'L4 자동 압축 대기':'압축 권장')
      cInfo.textContent=parts.join(' · ')
    }
  }
  // One line tells what is pointed at, otherwise what holds for this terminal.
  $('scope').textContent=(pointed?.isConnected&&!pointed.hidden?pointed:button.hasAttribute('data-wait')||!on?button:level).ariaLabel
}
const settings=menu.querySelector('section')
const point=el=>{pointed=el?.closest('label')?.control||el?.closest('button,input,select');paintMode()}
settings.onpointerover=e=>point(e.target)
settings.onpointerleave=()=>point()
settings.addEventListener('focusin',e=>point(e.target))
menu.addEventListener('toggle',()=>point())
$('useDefaults').onclick=()=>host.shell('defaults',focus)
$('sendGuide').onclick=()=>{
  const s=sessions.get(focus)
  if(s&&!s.ended&&s.agent){host.shell('guide',focus);s.term.focus()}
}
$('compactNow').onclick=()=>{
  const s=sessions.get(focus)
  if(s&&!s.ended&&s.agent){host.shell('compact',focus);s.term.focus()}
}
$('turnLimit').onchange=e=>{
  const v=Math.max(0,Math.min(50,Math.round(Number(e.target.value)||0)))
  e.target.value=String(v)
  host.messages('turnLimit',v).then(d=>paintTurns(d.turns))
}
$('turnAutoReset').onchange=e=>host.messages('turnAutoReset',e.target.checked).then(d=>paintTurns(d.turns))
$('turnReset').onclick=()=>host.messages('turnReset').then(d=>paintTurns(d.turns))
$('turnExtend').onclick=()=>host.messages('turnExtend',3).then(d=>paintTurns(d.turns))
$('compactPct').onchange=e=>host.messages('compactPct',Number(e.target.value))
$('level').onchange=e=>host.shell('level',focus,e.target.value)
$('workflow').onclick=()=>{
  const s=sessions.get(focus)
  if(s&&!s.ended){host.shell('mode',focus,!s.mode);s.term.focus()}
}
function paintStatus(id){
  if(id===focus)paintMode()
  const session=sessions.get(id)
  const status=session.override||session.status
  watch(id,session,status)
  queueActivity()
  paintSpaces()
  const tab=desk.querySelector('[data-tab="'+id+'"]')
  if(!tab)return
  tab.dataset.status=status
  const btn=tab.querySelector('button'),face=btn.querySelector('.face'),kind=session.auto?agentKind(session.auto):''
  if(face.dataset.kind!==kind){face.dataset.kind=kind;face.innerHTML=kind&&agentFace(kind)}
  const name=session.name||'Terminal '+id
  const label=btn.querySelector('.name')
  label.textContent=name
  label.dataset.count=session.unread||0
  tab.toggleAttribute('data-unread',!!session.unread)
  btn.title=name+' · n'+id+' · '+labels[status]+(session.override?' (직접 설정)':'')+(typeof session.contextPct==='number'?' · 컨텍스트 '+session.contextPct+'%':'')+(session.compactRecommended?' · 압축 권장':'')+' · 끌어서 이동'
  btn.setAttribute('aria-label',btn.title)
  tab.querySelector('.end').title=name+' 닫기'
  btn.querySelector('.status').textContent=labels[status]
  spill(tab.parentElement)
}
// Tells that the agent is in a conversation, so that it gets no opening instructions any more.
function used(id){
  const s=sessions.get(id)
  if(s.used)return
  s.used=true
  host.shell('used',id)
}
function status(id,value){
  const s=sessions.get(id)
  if(!s||s.ended||value===s.status)return
  if(s.status==='running')s.rested=Date.now()
  if(['idle','done'].includes(value))s.guess=null
  s.status=value
  if(value==='done'&&s.auto&&id===focus)follow()
  host.shell('state',id,value)
  paintStatus(id)
}
host.peer(info=>{
  if(info.turns)paintTurns(info.turns)
  if(info.letter)for(const d of designs.values())d.el?.contentWindow.postMessage({letter:info.letter},'*')
  if(!info.id)return
  const id=Number(info.id.slice(1))
  const s=sessions.get(id)
  if(!s||s.ended)return
  const changed=s.agent!==info.agent||(s.auto||'')!==(info.auto||'')
  if(info.offline){s.ready=false;clearTimeout(s.settle);s.settle=null}
  const was=s.reported||''
  s.reported=info.reported||''
  if(info.pasting!==undefined)s.pasting=info.pasting
  Object.assign(s,{step:info.step,pinned:info.pinned,level:info.level,mode:info.mode,notice:info.notice,name:info.name,auto:info.auto,agent:info.agent,override:info.override,unread:info.unread,
    contextPct:info.contextPct,compacting:info.compacting,compactInfo:info.compactInfo,compactRecommended:info.compactRecommended,needsRecoveryCompact:info.needsRecoveryCompact})
  if(changed||info.step)s.guess=null
  if(changed){
    clearTimeout(s.settle);s.settle=null
    s.dirty=!!info.auto&&!!s.dirty;s.ready=false;s.launch='';s.used=false;s.pasting='';s.quotaNotified=false
    if(info.auto||s.status!=='error')status(id,'idle')
    if(info.auto)host.where(id).then(dir=>moved(id,dir))
    inspectPrompt(id)
  }else if(info.probe&&s.agent&&!info.ready&&!s.settle){
    // A message is waiting and the broker is not ready. If this side thinks it is, look again: otherwise both wait forever.
    s.ready=false
    inspectPrompt(id)
  }else if(s.agent&&info.submitted&&!info.override){
    if(!['needs','error'].includes(s.status)){
      s.ready=false;s.started=Date.now();status(id,'running');inspectPrompt(id)
    }
  }
  if(s.reported!==was){
    // The program's own report decides these states; the screen only decides whether the prompt is empty.
    if(reports[s.reported])status(id,reports[s.reported])
    else if(reports[was]&&s.auto){
      s.started=0
      if(s.status==='error')status(id,'idle')
      else finish(id)
    }
    inspectPrompt(id)
  }
  paintStatus(id)
  if($('mailbox').open)refreshMail()
})
function finish(id){
  const s=sessions.get(id)
  if(!s || s.ended)return
  if(s.status==='starting')status(id,'idle')
  else if(['running','needs'].includes(s.status))status(id,'done')
}
const quotaBlocked=/(?:insufficient credits|quota exceeded|rate[ _-]?limit(?: exceeded)?|usage limit|hit your (?:usage )?limit|reached your (?:usage )?limit|5-hour limit|weekly limit|resource_exhausted|limit resets|try again in \d+)/i
const blocked=new RegExp('(?:'+quotaBlocked.source+'|api error|invalid api key|login (?:required|failed)|authentication (?:required|failed)|not logged in|please (?:log|sign) in|(?:mandatory update|update required|must update|upgrade required)|로그인(?:이)? (?:필요|실패)|필수 업데이트|업데이트가 필요)','i')
const approval=/(?:\[\s*y(?:es)?\s*\/\s*n(?:o)?\s*\]|\(\s*y(?:es)?\s*\/\s*n(?:o)?\s*\)|\[Y\].*\[N\]|press enter to (?:continue|confirm)|would you like to (?:proceed|run)|승인하시겠습니까|계속하시겠습니까|허용하시겠습니까)/i
const rowText=(b,i)=>b.getLine(i)?.translateToString(true).trim()||''
// Placeholders are dim or grey; typed text is not.
function blankPrompt(b,s){
  const row=b.baseY+b.cursorY,line=b.getLine(row)
  if(!line)return false
  const text=rowText(b,row)
  const boxed=/^[│┃]\s*[›❯>](?:\s|$)/.test(text)
  const maxX=boxed?4:2
  if(b.cursorX>maxX||(!boxed&&!/^[›❯>](?:\s|$)/.test(text)))return false
  // NO_COLOR removes Claude's dim attribute. Never trust the text of a user edit.
  if(s?.auto==='Claude'&&!s.dirty&&b.cursorX===2&&
     /^❯\u00a0Try "[^"]+"\s*$/.test(line.translateToString(true))&&
     [row-1,row+1].every(i=>/^─{3,}\s*$/.test(b.getLine(i)?.translateToString(true)||'')))return true
  const end=boxed?line.length-1:line.length
  for(let x=maxX;x<end;x++){
    const cell=line.getCell(x)
    if(!cell||!cell.getChars().trim())continue
    if(boxed&&/[│┃]/.test(cell.getChars()))continue
    if(cell.isDim()||(cell.isFgPalette()&&cell.getFgColor()===8))continue
    return false
  }
  return true
}
// Parse context usage % and active compacting status from the visible terminal chrome.
function parseContext(text){
  const compacting=/\b(?:compacting(?:\s+(?:conversation|context))?|auto-?compacting|compressing\s+(?:chat|context))\b/i.test(text)
  let pct=null
  const left=text.match(/(\d{1,3})%\s*(?:context|ctx)\s*(?:left|remaining)/i)||text.match(/(?:context|ctx)\s*(?:left|remaining)[^0-9\n]{0,24}(\d{1,3})%/i)
  if(left)pct=Math.max(0,Math.min(100,100-Number(left[1])))
  else{
    const usedMatch=text.match(/(\d{1,3})%\s*(?:context|ctx)(?:\s*(?:used|full))?/i)||text.match(/(?:context|ctx)\s*[:(]\s*(\d{1,3})%/i)
    if(usedMatch)pct=Math.max(0,Math.min(100,Number(usedMatch[1])))
    else{
      const frac=text.match(/(\d+(?:\.\d+)?)\s*[kK]\s*\/\s*(\d+(?:\.\d+)?)\s*[kK]/)
      if(frac){
        const u=Number(frac[1]),t=Number(frac[2])
        if(t>=32&&t<=2000&&u>=0&&u<=t*1.1)pct=Math.min(100,Math.round(u/t*100))
      }
    }
  }
  return {pct,compacting}
}
function scanContext(id,b,row){
  const s=sessions.get(id)
  if(!s?.auto)return
  const rows=new Set()
  const bottomStart=b.baseY+Math.max(0,s.term.rows-8),bottomEnd=b.baseY+s.term.rows-1
  for(let i=bottomStart;i<=bottomEnd;i++)rows.add(i)
  for(let i=Math.max(b.baseY,row-2);i<=Math.min(bottomEnd,row+4);i++)rows.add(i)
  const text=[...rows].sort((a,c)=>a-c).map(i=>b.getLine(i)?.translateToString(true)||'').join('\n')
  const {pct,compacting}=parseContext(text)
  if((pct!==null&&pct!==s.seenContextPct)||compacting!==!!s.seenCompacting){
    if(pct!==null)s.seenContextPct=pct
    s.seenCompacting=compacting
    host.shell('context',id,pct,compacting)
  }
}
// Post-Enter verification: report whether our pasted message/command is still sitting unsubmitted in the active input box.
host.verifySubmit(({token,id,probe})=>{
  const s=sessions.get(id)
  if(!s||s.ended)return host.verifyResult(token,'unknown')
  if(s.reported==='working'||s.status==='needs'||s.status==='error')return host.verifyResult(token,s.reported==='working'?'working':'blocked')
  const b=s.term.buffer.active,row=b.baseY+b.cursorY
  if(blankPrompt(b,s))return host.verifyResult(token,'working')
  const top=Math.max(b.baseY,row-18),bottom=Math.min(b.baseY+s.term.rows-1,row+4)
  const all=[]
  for(let i=top;i<=bottom;i++)all.push({i,text:b.getLine(i)?.translateToString(true).trim()||''})
  if(all.some(r=>/^(?:would you like to (?:proceed|run)|do you want to (?:proceed|allow|trust)|do you trust the contents of this project|[❯›>]?\s*1[.)]\s*yes,? (?:proceed|allow)|allow this|requesting permission|권한 요청)/i.test(r.text)))
    return host.verifyResult(token,'blocked')
  // Walk upward from cursor row to locate the active prompt block only (do not match old submitted lines in scrollback).
  let start=row
  for(let i=row;i>=top;i--){
    const t=b.getLine(i)?.translateToString(true).trim()||''
    if(i<row&&/^─{3,}$/.test(t)){start=i+1;break}
    if(/^[│┃]?\s*[›❯>]/.test(t)){start=i;break}
    if(i<row&&!t){start=i+1;break}
    start=i
  }
  const curText=b.getLine(row)?.translateToString(true).trim()||''
  if(!curText&&row>start)return host.verifyResult(token,'working')
  const borderBelow=all.find(r=>r.i>row&&/^─{3,}$/.test(r.text))
  const activeEnd=borderBelow?borderBelow.i-1:row
  const activeText=all.filter(r=>r.i>=start&&r.i<=activeEnd).map(r=>r.text).join(' ')
  const afterText=all.filter(r=>r.i>activeEnd).map(r=>r.text).join('\n')
  if(/(?:esc to interrupt|ctrl\+c to interrupt|compacting(?:\s+(?:conversation|context))?|working\b)/i.test(afterText))
    return host.verifyResult(token,'working')
  if(/^(?:esc to interrupt|ctrl\+c to interrupt)/i.test(curText))
    return host.verifyResult(token,'working')
  const startText=b.getLine(start)?.translateToString(true).trim()||''
  const isPromptBlock=/^[│┃]?\s*[›❯>]/.test(startText)
  const stillThere=isPromptBlock&&!!probe&&activeText.includes(probe)
  host.verifyResult(token,stillThere?'stuck':'working')
})
// What an agent is doing, by the last line on its screen that names a tool. Wording of Claude Code 2.1, Codex 0.180 and agy, 2026-12.
const tools=Object.entries({
  plan:/^(?:Updated Plan|Update Todos|TodoWrite|Updating plan)/,
  edit:/^(?:(?:Update|Write|Edit|MultiEdit|NotebookEdit|Create|Delete)\(|(?:Edit(?:ed|ing)|Added|Deleted|Writ(?:ing|ten)|Wrote|Creat(?:ed|ing)) )/,
  search:/^(?:(?:Search|Grep|Glob|Web ?Search|Web ?Fetch|Fetch)\(|Search(?:ed|ing)?\b|Fetch(?:ed|ing)\b|Exploring|List(?:ed|ing)?\b)/,
  read:/^(?:Read(?:ing)?\b|Explored\b|Viewed\b)/,
  run:/^(?:(?:Bash|PowerShell|Shell)\(|(?:Ran|Running|Waited for|Waiting for background)\b)/
})
function toolOn(lines){
  for(const line of [...lines].reverse()){
    if(/^[❯›>] \S/.test(line))return // the request: what stands above belongs to an earlier answer
    // Claude folds finished calls into a line without a bullet. A └ line is output, unless it names a tool as Codex does.
    const [,mark,words]=line.match(/^ {0,4}([●•○◦⏺⠀-⣿]|└|(?=(?:Searched|Searching|Read|Reading|Ran|Running)\b.* \d+ )) ?(\S.*)/)||[]
    if(!words||/^Working|esc to (?:interrupt|stop)/.test(words))continue
    const tool=tools.find(([,test])=>test.test(words))
    if(tool||mark!=='└')return tool?.[0]
  }
}
function watchTool(id){
  const s=sessions.get(id)
  if(!s?.auto||s.looking)return
  s.looking=setTimeout(()=>{
    s.looking=null
    if(s.ended||(s.override||s.status)!=='running')return
    const b=s.term.buffer.active,lines=[]
    for(let i=b.baseY;i<b.baseY+b.cursorY;i++)lines.push(b.getLine(i)?.translateToString(true)||'')
    const doing=toolOn(lines)
    if(doing===s.doing)return
    s.doing=doing
    queueActivity()
  },300)
}
function inspectPrompt(id){
  const s=sessions.get(id)
  if(!s||s.ended||s.composing)return
  const b=s.term.buffer.active
  const row=b.baseY+b.cursorY
  const line=b.getLine(row)?.translateToString(true).trim()||''
  if(/^PS .+>.+/.test(line))return
  const prompt=/^PS .+>+$/.test(line)
  if(s.auto&&!prompt){
    scanContext(id,b,row)
    if(reports[s.reported]){
      if(s.reported==='working'){used(id);s.quotaNotified=false}
      clearTimeout(s.settle);s.settle=null
      if(s.ready){s.ready=false;host.shell('ready',id,0)}
      if(s.gate!==gates[s.reported]){s.gate=gates[s.reported];host.shell('gate',id,s.gate)}
      return status(id,reports[s.reported])
    }
    const rawLines=[]
    for(let i=Math.max(b.baseY,row-6);i<=Math.min(b.baseY+s.term.rows-1,row+4);i++){
      rawLines.push({i,text:b.getLine(i)?.translateToString(true).trim()||''})
    }
    // Exclude our own pasted <nara> payload (and slash-command autocomplete bar during /compact) from false-positive detection.
    const pastedPrompt=!!s.pasting&&rawLines.some(r=>/^[›❯>]\s*(?:#\s*<nara|#\s*NARANUI|\/(?:compact|compress)\b)/.test(r.text)||/<\/nara>|nara reply n\d+/.test(r.text))
    const lines=(pastedPrompt?rawLines.filter(r=>{
      const t=r.text
      if(/^[›❯>]/.test(t)||/<nara\b|<\/nara>|# NARANUI|nara reply n\d+/.test(t))return false
      if(s.pasting==='command'&&/(?:enter (?:to )?select|esc to cancel|tab complete|↑\/↓ navigate)/i.test(t))return false
      if(r.i<=row&&!/^─{3,}$/.test(t))return false
      return true
    }):rawLines).map(r=>r.text)
    const screen=lines.join('\n')
    const empty=blankPrompt(b,s)
    const error=lines.some(t=>blocked.test(t.replace(/^[⎿✗!⚠\s]+/,''))&&!/^[›❯>]/.test(t))
    const isQuota=error&&lines.some(t=>quotaBlocked.test(t.replace(/^[⎿✗!⚠\s]+/,''))&&!/^[›❯>]/.test(t))
    const needs=lines.some(t=>/^(?:would you like to (?:proceed|run)|do you want to (?:proceed|allow|trust)|do you trust the contents of this project|[❯›>]?\s*1[.)]\s*yes,? (?:proceed|allow)|allow this|requesting permission|권한 요청)/i.test(t))
    const busy=/esc to (?:interrupt|cancel|stop)|esc (?:interrupt|cancel)|ctrl\+c to interrupt/i.test(screen)
    const choice=/enter (?:to )?select|esc dismiss|enter to confirm|enter confirm|↑↓ choose/i.test(screen)
    const gate=needs?'permission':error?'error':busy?'working':choice?'menu':!empty?'input_not_empty_or_unknown':'checking'
    if(s.gate!==gate){s.gate=gate;host.shell('gate',id,gate)}
    if(choice&&s.pasting!=='command')host.shell('menu',id)
    if(empty&&!choice&&!busy&&!needs&&!error&&(s.ready||s.settle))return
    clearTimeout(s.settle)
    s.settle=null
    if(s.ready){s.ready=false;host.shell('ready',id,0)}
    if(error){
      if(isQuota&&!s.quotaNotified){s.quotaNotified=true;host.shell('quota',id)}
      return status(id,'error')
    }
    s.quotaNotified=false
    if(needs)return status(id,'needs')
    if(busy){used(id);s.started=0;return status(id,'running')}
    if(empty&&!choice){
      const settle=()=>{
        s.settle=null
        if(s.ended||!s.auto)return
        const b=s.term.buffer.active
        if(!blankPrompt(b,s))return
        // A multi-line draft can leave blank rows, so a dirty prompt needs proof: a full-width border below it (untrimmed: drafts are indented),
        // or the dim placeholder that Codex, which draws no border, shows only while its input is empty. blankPrompt has ruled out typed text.
        const row=b.baseY+b.cursorY
        if(s.dirty&&!/^[─╰└]{3,}\s*$/.test(b.getLine(row+1)?.translateToString(true)||'')&&!(s.auto==='Codex'&&/^› \S/.test(rowText(b,row)))){
          s.gate='draft_not_excluded'
          host.shell('gate',id,s.gate)
          return
        }
        s.dirty=false
        finish(id)
        s.ready=true;s.gate=''
        host.shell('ready',id,s.agent)
      }
      s.settle=setTimeout(settle,Math.max(350,(s.started||0)+1400-Date.now()))
    }
    return
  }
  // Enter can arrive before the command is echoed. That row still looks like an empty prompt, so look again later.
  const early=(s.entered||0)+1000-Date.now()
  if(prompt&&row+1===s.commandRow&&early>0){
    clearTimeout(s.recheck)
    s.recheck=setTimeout(()=>inspectPrompt(id),early)
    return
  }
  if(s.repaint)return
  // cmd and bash report their prompt too, but it does not look like PowerShell's.
  if(prompt)s.nested=s.prompted=false
  else if(s.prompted&&line&&!line.startsWith('PS ')){
    s.prompted=false;s.nested=true;s.launch=''
    return finish(id)
  }
  if(s.launch&&!prompt)return
  if(prompt)s.launch=''
  if(['running','needs'].includes(s.status)){
    const recent=[line]
    for(let i=row-1;i>=Math.max(0,row-4,s.commandRow??0);i--){
      const previous=b.getLine(i)?.translateToString(true).trim()||''
      if(/^PS .+>/.test(previous))break
      recent.push(previous)
    }
    if(recent.some(text=>blocked.test(text)))return status(id,'error')
    if(!prompt&&recent.some(text=>approval.test(text)))return status(id,'needs')
  }
  if(prompt)finish(id)
}
let theme='dark',town=true // town: the blueprint is drawn as a town with the agents in it
function terminalTheme(){
  return theme==='light'?{background:'#ffffff',foreground:'#191b33',cursor:'#c2136f',selectionBackground:'#f6c9e0'}:
    {background:'#0b0d18',foreground:'#e1e8fb',cursor:'#ff5cad',selectionBackground:'#5b2a55'}
}
function setTheme(value){
  theme=value
  document.body.dataset.theme=value
  for(const btn of document.querySelectorAll('button[data-theme]'))btn.setAttribute('aria-pressed',btn.dataset.theme===value)
  for(const s of sessions.values())s.term.options.theme=terminalTheme()
  for(const d of designs.values())d.el?.contentWindow.postMessage({theme,town},'*')
}
for(const btn of document.querySelectorAll('button[data-theme]'))btn.onclick=()=>{
  setTheme(btn.dataset.theme)
  host.messages('theme',theme)
}
function create(cwd,kept){
  const id=kept||++next
  next=Math.max(next,id)
  const term=new Terminal({fontFamily:'Consolas, "Malgun Gothic", monospace',fontSize:14,lineHeight:1.13,
    minimumContrastRatio:4.5,cursorBlink:true,scrollback:5000,theme:terminalTheme()})
  const fit=new FitAddon.FitAddon()
  term.loadAddon(fit)
  const el=document.createElement('div')
  el.className='panel';el.dataset.session=id
  desk.append(el)
  term.open(el)
  // A restored terminal may hold a draft from before, so its prompt is checked as strictly as an edited one.
  sessions.set(id,{term,el,fit,cwd,space,status:'starting',dirty:!!kept,repaint:!!kept})
  term.onWriteParsed(()=>{inspectPrompt(id);watchTool(id)})
  term.parser.registerOscHandler(9,data=>{
    if(data.startsWith('9;')){
      sessions.get(id).prompted=true
      moved(id,data.slice(2).replace(/^[a-z]:\/.*/i,p=>p.replaceAll('/','\\')),true) // Git Bash writes C:/
    }
    return true
  })
  term.parser.registerOscHandler(133,data=>{
    const [event,code]=data.split(';')
    if(event==='C')status(id,'running')
    if(event==='D'&&Number(code)>0)status(id,'error')
    else if(event==='A'||event==='D')finish(id)
    return false
  })
  // Text being composed (Korean IME) is not in the terminal yet, so hold messages until it is.
  term.textarea.addEventListener('compositionstart',()=>{
    const s=sessions.get(id)
    s.composing=true;s.ready=false
    clearTimeout(s.settle);s.settle=null
    host.shell('input',id)
  })
  term.textarea.addEventListener('compositionend',()=>{
    sessions.get(id).composing=false
    setTimeout(()=>inspectPrompt(id),50) // after xterm has sent the text, if any
  })
  // Real key presses cancel a pending Enter, even ones whose bytes look like terminal reports (Shift+F3).
  term.onKey(()=>host.shell('touch',id))
  term.onData(text=>{
    const s=sessions.get(id)
    // Terminal queries and mouse reports also emit data. Only user edits should block delivery.
    const mouse=/^\x1b\[<(\d+);\d+;\d+[Mm]$|^\x1b\[M([\s\S])[\s\S]{2}$/.exec(text)
    if(mouse){
      // Motion (button codes 32-63) is ignored; a click or wheel may cancel a pending Enter.
      const button=mouse[1]!==undefined?Number(mouse[1]):mouse[2].charCodeAt(0)-32
      if(button<32||button>63)host.shell('touch',id)
      return host.shell('write',id,text)
    }
    if(/^(?:\x1b\[(?:[IO]|[?>\d;]+[cRn]|\?\d+u|\?[\d;]+\$y)|\x1b\][\s\S]*(?:\x07|\x1b\\)|\x1bP[\s\S]*\x1b\\)$/.test(text))return host.shell('write',id,text)
    // Home/End move the cursor but cannot create text. Preserve any existing dirty flag.
    const navigation=/^\x1b(?:\[[HF]|O[HF]|\[[1478]~)$/.test(text)
    if(!s.auto){
      if(text==='\r'||text==='\x03')s.dirty=false
      else if(!navigation&&text!=='\x1b')s.dirty=true
    }else{
      host.shell('input',id)
      s.gate=''
      s.ready=false
      clearTimeout(s.settle)
      s.settle=null
      acknowledge(id)
      if(text==='\r'||text==='\x03'){
        // A request or a return to an old conversation, not an answer in a menu or another command.
        const b=term.buffer.active
        if(text==='\r'&&s.dirty&&/^[›❯>]\s*(?:\/(?:resume|continue)\b|(?![/\d])\S)/.test(rowText(b,b.baseY+b.cursorY)))used(id)
        if(text==='\r'&&s.dirty)host.shell('humanSubmit',id)
        if(text.includes('\r')&&(s.dirty||s.status==='needs')){
          s.started=Date.now()
          status(id,'running')
        }
        s.dirty=false
      }else if(!navigation&&text!=='\x1b')s.dirty=true
      host.shell('write',id,text)
      return
    }
    if(/[\r\x03]/.test(text)){
      const b=term.buffer.active
      const s=sessions.get(id)
      s.commandRow=b.baseY+b.cursorY+1
      s.entered=Date.now()
      const line=b.getLine(s.commandRow-1)?.translateToString(true)||''
      s.launch=/^PS .+>\s*(agy|gemini|claude|codex|qwen|grok)(?:\.exe)?(?:\s|$)/i.exec(line)?.[1]
      status(id,s.launch?'idle':'running')
    }
    host.shell('write',id,text)
  })
  term.onResize(({cols,rows})=>host.shell('size',id,cols,rows))
  term.attachCustomKeyEventHandler(e=>{
    if(e.type!=='keydown'||!e.ctrlKey||e.altKey)return true
    if(e.code==='KeyC'&&term.hasSelection()){host.clip(term.getSelection());term.clearSelection();return false}
    if(e.code==='KeyV'){e.preventDefault();if(!e.repeat)paste(id);return false}
    return true
  })
  el.onpointerdown=e=>{
    acknowledge(id)
    if(focus!==id){mark(id);follow()}
    // Programs that take the mouse (Claude Code) select and copy by themselves; then there is no selection here.
    if(e.button===0)window.addEventListener('mouseup',()=>{if(term.hasSelection())host.clip(term.getSelection())},{once:true})
  }
  // The right button belongs to the pane menu, so the program never sees it.
  el.addEventListener('mousedown',e=>{if(e.button===2){e.preventDefault();e.stopPropagation()}},true)
  el.addEventListener('contextmenu',e=>{e.preventDefault();e.stopPropagation();paneMenu(id,e.clientX,e.clientY)},true)
  host.shell('open',id,cwd,space.dir)
  return id
}
host.output((id,text,ended)=>{
  const s=sessions.get(id)
  if(!s)return
  // Reattaching clears and repaints. A half-painted screen can end at an old prompt, so a shell is not judged until it settles.
  if(text==='\x1bc'&&(s.repaint||s.status!=='starting')){
    s.repaint=true
    clearTimeout(s.painted)
    s.painted=setTimeout(()=>{
      s.repaint=false
      inspectPrompt(id)
      if(s.status==='starting')status(id,'running') // restored without a prompt: a program is still running
    },1500)
  }
  s.term.write(text)
  // The last program of a project: close the project, not only the tab.
  const own=[...sessions].filter(([,t])=>t.space===s.space)
  if(ended==='normal'&&own.every(([,t])=>t===s||t.ended)){
    for(const [n] of own)disposeTab(n)
    return
  }
  if(ended){s.override='';status(id,ended==='error'?'error':'ended');s.ended=true;paintStatus(id);s.term.write('\r\n[세션 종료]')}
})
async function paste(id){
  const {term,auto,nested,status:now}=sessions.get(id)
  host.shell('input',id) // no message may slip in while the clipboard is read
  const text=await host.clip()
  if(!sessions.has(id))return
  // No text: the program may take an image itself. Several lines at a PowerShell prompt: PSReadLine inserts them without running each one.
  if(!text||/[\r\n]/.test(text)&&!term.modes.bracketedPasteMode&&!auto&&!nested&&now!=='running')term.input('\x16')
  else term.paste(text)
}
function paneMenu(id,x,y){
  const box=$('paneMenu')
  sessions.get(id).term.focus() // where focus returns when the menu closes
  const {g,room}=boxes.find(b=>b.g===find(id))
  for(const btn of box.querySelectorAll('button')){
    const axis=btn.dataset.split
    if(axis){
      btn.disabled=!room[axis]||sessions.size>=12
      btn.title=sessions.size>=12?'터미널은 12개까지 열 수 있습니다.':room[axis]?'':'더 나누기에는 칸이 좁습니다.'
    }
    btn.onclick=()=>{
      box.hidePopover()
      if(axis)splitPane(g,create(sessions.get(id).cwd),axis,true)
      else if(btn.id==='closeAll')closePane(...g.ids)
      else closePane(id)
    }
  }
  box.hidePopover()
  box.showPopover()
  box.style.left=Math.min(x,innerWidth-box.offsetWidth-4)+'px'
  box.style.top=Math.min(y,innerHeight-box.offsetHeight-4)+'px'
}
// Puts a tab into a new pane next to g, sharing its space.
function splitPane(g,id,axis,after){
  const fresh=pane(id),[a,b]=after?[g,fresh]:[fresh,g]
  root=replace(root,g,{axis,a,b,ratio:.5})
  select(id)
}
function detach(id){
  const g=find(id),index=g.ids.indexOf(id)
  if(g.active===id)g.active=g.ids[index+1]??g.ids[index-1]
  g.ids.splice(index,1)
  if(!g.ids.length)root=replace(root,g,null)
  return g
}
let activeSent
function mark(id){
  if(id&&activeSent!==id){activeSent=id;host.shell('active',id)}
  focus=id
  paintMode()
  for(const strip of desk.querySelectorAll('.strip'))strip.classList.toggle('focus',strip.dataset.active===String(id))
}
function acknowledge(id){
  const s=sessions.get(id)
  if(s?.status==='done')status(id,'idle')
  if(s?.override==='done')host.shell('ack',id)
}
function select(id){
  enter(sessions.get(id).space)
  acknowledge(id)
  find(id).active=id
  focus=id
  draw()
  sessions.get(id)?.term.focus()
  follow()
}
// 설계도 tabs. The first follows the focused terminal; the user picks the project of every other one.
let plans=[{}],plan=plans[0],opened=new Set(),problem=''
// One frame per project, never removed: it holds the user's notes.
const designs=new Map()
let queued=false
const busy=s=>['running','needs','error'].includes(s.override||s.status)
const within=(s,project)=>s.project?s.project===project:(s.cwd+'\\').startsWith(project+'\\') // its project is unknown until its tab has been open
// The agents at work in a project: which block each has reported, what it does next and its state.
// Without a report, guess tells that the block comes from the code that changed. edited: when the code of a block last changed.
function activityFor(project){
  const agents=[],resting=[]
  for(const [id,s] of sessions){
    if(s.ended||s.mode===false)continue
    const status=s.override||s.status,step=s.step?.root===project?s.step:null
    if(!step&&!(s.auto&&within(s,project)))continue
    const kind=agentKind(s.auto||''),who={id:'n'+id,name:s.name||'Terminal',kind,face:faces[kind],status,doing:status==='running'?s.doing:undefined}
    if(!step&&!busy(s)){resting.push(who);continue}
    const guess=!step&&s.guess?.root===project?s.guess.id:undefined
    agents.push({...who,step:step?step.id:guess,guess:!!guess,next:step?.next||[]})
  }
  const edited=Object.entries(looks.get(project)?.edited||{}).filter(([,at])=>Date.now()-at<FRESH)
  return {agents,resting,edited:Object.fromEntries(edited)}
}
// Compares the code of the blocks with the last look, a second or two ago. After a longer break nobody can tell when it changed.
const looks=new Map(),FRESH=60000,GAP=10000
function observe(project,live){
  const now=Date.now(),last=looks.get(project)||{at:0,live:{},edited:{}}
  const changed=now-last.at>GAP?[]:Object.keys(live).filter(id=>last.live[id]?.link===live[id].link&&last.live[id].area!==live[id].area)
  looks.set(project,{at:now,live:{...last.live,...live},edited:{...last.edited,...Object.fromEntries(changed.map(id=>[id,now]))}})
  if(!changed.length)return
  // Only when a single agent was at work since then can it be the one. An agent that reports its blocks stays where it says.
  const [s,other]=[...sessions.values()].filter(s=>s.auto&&!s.ended&&within(s,project)&&((s.override||s.status)==='running'||s.rested>last.at))
  if(s&&!other&&!s.step&&busy(s)&&!changed.includes(s.guess?.id))s.guess={root:project,id:changed[0]}
  setTimeout(queueActivity,FRESH+50)
  queueActivity()
}
function queueActivity(){
  if(queued)return
  queued=true
  queueMicrotask(()=>{
    queued=false
    for(const [project,d] of designs){
      if(!d.el||!d.data.pipeline)continue
      const activity=activityFor(project), key=JSON.stringify(activity)
      if(key===d.activityKey)continue
      d.activityKey=key
      d.el.contentWindow.postMessage({activity},'*')
    }
  })
}
function store(data){
  const {notes,notesError,live,...rest}=data,memo=JSON.stringify([notes,notesError])
  delete data.live // seen once, or an old look would come back with the next memo
  if(live)observe(data.root,live)
  const old=designs.get(data.root),json=JSON.stringify(rest)
  if(old&&old.memo!==memo){
    old.memo=memo
    Object.assign(old.data,{notes,notesError})
    sendNotes(old)
  }
  if(old?.json===json)return false
  designs.set(data.root,{...old,data,json,memo})
  if(data.pipeline)old?.el?.contentWindow.postMessage({theme,check:data.check,activity:activityFor(data.root),pipeline:data.pipeline},'*')
  return true
}
function sendNotes(d){
  if(!d.data.pipeline)return
  d.el?.contentWindow.postMessage({notes:d.data.notes||{}},'*')
  if(d.data.notesError)d.el?.contentWindow.postMessage({notice:d.data.notesError},'*')
}
const requestBox=$('blockRequest'),drafts=new Map()
let requestPending=false
// ask: words to begin with, unless a draft for this block is still there
async function askEdit(project,id,ask=''){
  if(requestBox.open||requestPending)return
  const dir=project.data.root,key=JSON.stringify([dir,id])
  const form=$('requestForm'),target=$('requestTarget'),body=$('requestBody')
  const output=$('requestResult'),send=$('sendRequest')
  const info=await host.review('prepare',dir,id)
  if(info.error||requestBox.open||plan.root!==dir||!visible){
    if(info.error)project.el.contentWindow.postMessage({notice:info.error},'*')
    return
  }
  const c=info.context
  $('blockName').textContent=project.data.name+'  /  '+c.name
  $('blockContext').textContent=JSON.stringify(c,null,2)
  $('contextDetails').open=false
  target.replaceChildren(...info.targets.map(t=>new Option([t.name+' '+t.id,labels[sessions.get(Number(t.id.slice(1)))?.status],t.level].filter(Boolean).join(' · '),t.id)))
  if(info.targets.some(t=>t.id==='n'+focus))target.value='n'+focus
  body.value=drafts.get(key)||ask
  body.oninput=()=>drafts.set(key,body.value)
  send.disabled=!info.targets.length
  target.disabled=!info.targets.length
  output.textContent=info.targets.length?'':'이 프로젝트에서 나란히를 켜고 에이전트를 직접 실행하세요.'
  form.onsubmit=async e=>{
    e.preventDefault()
    const t=info.targets.find(t=>t.id===target.value)
    if(requestPending||!t||!body.value.trim())return
    send.disabled=requestPending=target.disabled=body.disabled=true
    output.textContent='빈 입력창과 대상 세션 확인 중…'
    try{
      const result=await host.review('send',dir,id,{dst:t.id,agent:t.agent,level:t.level,
        request:body.value,revision:info.revision})
      if(result.error)throw Error(result.error)
      drafts.delete(key)
      output.textContent=result.delivery==='submitted'?t.id+'에 전송됨 · 전송 기록에서 확인할 수 있습니다.':
        t.id+'에 초안만 입력됨 · 해당 터미널에서 확인하세요.'
    }catch(error){
      output.textContent=error.message
      send.disabled=target.disabled=false
    }finally{requestPending=body.disabled=false}
  }
  body.disabled=false
  requestBox.showModal()
  body.focus()
}
$('dismissRequest').onclick=()=>{if(!requestPending)requestBox.close()}
requestBox.oncancel=e=>{if(requestPending)e.preventDefault()}
window.addEventListener('message',async e=>{
  const d=[...designs.values()].find(d=>d.el?.contentWindow===e.source)
  if(!d?.data.pipeline)return
  const dir=d.data.root
  if(e.data==='pipeline-ready'){
    e.source.postMessage({theme,sprites:SPRITES,town,check:d.data.check,activity:activityFor(dir),pipeline:d.data.pipeline},'*')
    sendNotes(d)
    return
  }
  if(e.data?.action==='town'&&typeof e.data.on==='boolean'){
    town=e.data.on
    for(const other of designs.values())if(other!==d)other.el?.contentWindow.postMessage({town},'*')
    host.messages('town',town)
  }
  // Someone in the town was clicked.
  if(e.data?.action==='terminal'){
    const {agents,resting}=activityFor(dir),who=[...agents,...resting].find(a=>a.id===e.data.id)
    if(who)select(Number(who.id.slice(1)))
    return
  }
  if(!visible||plan.root!==dir||d.el.hidden||!host.review)return
  if(e.data?.action==='editBlock'&&Object.hasOwn(d.data.pipeline.nodes,e.data.id))await askEdit(d,e.data.id,String(e.data.ask||'').slice(0,1000))
  if(e.data?.action==='note'){
    const {op,node,id,body}=e.data
    const result=await host.review('note',dir,node,{op,id,body})
    if(result.error)e.source.postMessage({notice:result.error},'*')
    else{
      const now=designs.get(dir)
      if(now)store({...now.data,notes:result.notes,notesError:undefined})
    }
  }
  if(e.data?.action==='baseline'){
    const result=await host.review('save',dir,null,JSON.stringify(d.data.pipeline))
    if(!result.error&&designs.get(dir)===d)store({...d.data,check:{...d.data.check,base:result}})
    e.source.postMessage({notice:result.error||'현재 설계를 비교 기준으로 저장했습니다.'},'*')
  }
})
// A prompt also comes after every command, so the file is read again even in the same folder.
function moved(id,dir,prompt){
  const s=sessions.get(id)
  if(!s||!dir||dir===s.cwd&&!prompt)return
  if(dir!==s.cwd){s.cwd=dir;s.project=null;s.step=null;s.plan='';queueActivity();host.shell('cwd',id,dir)}
  if(id===focus)follow()
}
async function follow(){
  const id=focus,s=sessions.get(id),dir=s?.cwd,from=s?.plan||dir
  readBranch(space)
  const data=from?await host.plan(from,false,space.dir):null
  if(id!==focus||dir!==s?.cwd||from!==(s?.plan||dir))return
  if(s&&!s.plan){s.project=data?.root;queueActivity()}
  const apart=!!s?.plan,first=plans[0]
  const changed=data?store(data):false,same=first.root===data?.root&&!first.missing&&first.apart===apart
  Object.assign(first,{root:data?.root,missing:'',apart})
  $('folder').textContent=(data?.name||(dir||'').split(/[\\/]/).filter(Boolean).pop()||'')+(problem?' · 기본 터미널':'')
  $('folder').title=(dir||'')+(problem?'\nHerdr Core를 사용할 수 없어 세션을 유지하지 않습니다. '+problem:'')
  // Opens by itself once per project; after that the user's choice stays.
  if((data?.pipeline||data?.error)&&!opened.has(data.root)){
    opened.add(data.root)
    if(!visible)return toggle()
    if(first.closed){first.closed=false;return draw()}
  }
  if(visible&&(changed||!same))draw()
}
async function pick(p){
  const id=focus
  const got=await host.plan(plans[0].root||space.dir,true)
  if(!got||!plans.includes(p))return
  const {data,dir,name}=got,s=sessions.get(id)
  p.missing=data?'':name
  if(!data){
    if(p!==plans[0])p.root=undefined
    return draw()
  }
  store(data)
  if(p!==plans[0])p.root=data.root
  else if(!sessions.size)return add(null,dir)
  else if(s&&goTo(s,dir)){
    s.term.input(goTo(s,dir))
    s.term.input('\r')
  }else if(s){s.plan=dir;return follow()} // busy: only the 설계도 changes, until this terminal moves
  draw()
}
// The cd command for the shell in front. Empty unless its prompt is: no agent, no running command, no draft.
function goTo(s,dir){
  const b=s.term.buffer.active,line=rowText(b,b.baseY+b.cursorY)
  if(s.auto||s.ended||s.composing||!['idle','done'].includes(s.status))return ''
  // PowerShell also ends a quoted text at curly quotes. cmd expands %names% even inside quotes.
  if(line==='PS '+s.cwd+'>')return "cd -LiteralPath '"+dir.replace(/['‘’‚‛]/g,'$&$&')+"'"
  if(line===s.cwd+'>'&&!dir.includes('%'))return 'cd /d "'+dir+'"'
  if(line==='$'&&s.nested)return "cd '"+dir.replaceAll("'","'\\''")+"'"
  return ''
}
function toggle(){
  if(!sessions.size)return
  visible=!visible
  if(visible)plans[0].closed=false
  draw()
  if(!visible)sessions.get(focus)?.term.focus()
}
host.toggle(toggle)
$('gui').onclick=toggle
// Local raster images only. No project scripts or supplied HTML run here.
const viewer=$('viewer'),images=$('images'),resultImage=$('resultImage')
let files=[],index=0
function showImage(step){
  if(!files.length)return
  index=(index+files.length+step)%files.length
  const file=files[index]
  URL.revokeObjectURL(resultImage.src)
  resultImage.src=URL.createObjectURL(file)
  $('caption').textContent=(index+1)+' / '+files.length+'　'+file.name+' · '+new Date(file.lastModified).toLocaleString()
  $('prevImage').disabled=$('nextImage').disabled=files.length===1
}
$('preview').onclick=()=>images.click()
images.onchange=()=>{
  files=[...images.files].filter(f=>['image/png','image/jpeg','image/webp'].includes(f.type))
  images.value=''
  if(!files.length)return
  index=0
  showImage(0)
  viewer.showModal()
}
$('prevImage').onclick=()=>showImage(-1)
$('nextImage').onclick=()=>showImage(1)
$('closeViewer').onclick=()=>viewer.close()
viewer.onkeydown=e=>{
  if(e.key==='ArrowLeft'||e.key==='ArrowRight')showImage(e.key==='ArrowLeft'?-1:1)
}
viewer.onclose=()=>{
  URL.revokeObjectURL(resultImage.src)
  resultImage.removeAttribute('src')
  files=[]
}
function add(target,cwd=space.dir){
  if(sessions.size>=12)return
  const id=create(target?sessions.get(target.active).cwd:cwd)
  if(target)target.ids.push(id)
  else root=pane(id)
  select(id)
}
// 'axis x first term' → {axis:'x',first:'term'}
const layoutOf=btn=>Object.fromEntries(btn.dataset.mode.match(/\w+ \w+/g).map(pair=>pair.split(' ')))
for(const btn of document.querySelectorAll('[data-mode]'))btn.onclick=()=>{
  const chosen=layoutOf(btn)
  menu.open=false
  Object.assign(mode,chosen)
  if(chosen.big)mode.ratio=chosen.big==='term'?2/3:1/3
  if(visible)draw()
  else toggle()
  sessions.get(focus)?.term.focus()
}
document.addEventListener('pointerdown',e=>{if(!menu.contains(e.target))menu.open=false})
function closePane(...ids){
  const [id]=ids
  askClose(ids,ids.length>1?'이 칸의 터미널 '+ids.length+'개 모두 닫기':(sessions.get(id).name||'Terminal '+id)+' · n'+id+' 닫기')
}
function askClose(ids,title){
  const live=ids.filter(id=>!sessions.get(id)?.ended)
  const close=()=>{
    for(const id of ids)if(sessions.has(id))disposeTab(id)
    sessions.get(focus)?.term.focus()
  }
  if(!live.length)return close()
  const dialog=$('confirmClose')
  $('closeTitle').textContent=title
  dialog.returnValue=''
  dialog.onclose=()=>{
    if(dialog.returnValue==='close')close()
    else sessions.get(focus)?.term.focus()
  }
  dialog.showModal()
}
// Closing the app: the choices come from the main process, the first one is to stay. The safest way out stands on top.
host.ask(question=>{
  const box=$('leave')
  if(!question){box.oncancel=box.onclose=null;return box.close()}
  const {buttons,notes,message,detail}=question
  let told=false
  const tell=choice=>{
    if(told)return
    told=true
    box.close();host.answer(choice)
    if(!choice)sessions.get(focus)?.term.focus()
  }
  $('leaveTitle').textContent=message
  box.querySelector('p').textContent=detail
  box.lastElementChild.replaceChildren(...buttons.map((name,i)=>{
    const btn=element('','button',box)
    btn.append(name)
    if(notes[i])element('','span',btn).textContent=notes[i]
    btn.classList.toggle('danger',i===1)
    btn.onclick=()=>tell(i)
    return btn
  }).reverse())
  box.oncancel=()=>tell(0)
  box.onclose=()=>{if(!box.open)tell(0)} // comes late, maybe when the next question is open
  box.showModal()
  box.lastElementChild.lastElementChild.focus()
  host.answer('shown')
})
function disposeTab(id){
  const s=sessions.get(id),front=space
  clearTimeout(s.alert)
  host.shell('close',id)
  s.term.dispose();s.el.remove();sessions.delete(id);queueActivity()
  enter(s.space)
  const g=detach(id)
  if(id===focus)focus=g.active??leaves(root)[0]?.active
  const at=root?-1:spaces.indexOf(space)
  if(at>=0){
    spaces.splice(at,1)
    space.row.remove()
  }
  if(s.space!==front){enter(front);return draw()} // behind another project: leave the user's focus alone
  if(!spaces.length)return landing()
  if(at>=0)enter(spaces[at]||spaces[at-1])
  select(focus)
}
function place(el,{x,y,w,h}){
  Object.assign(el.style,{left:x+'px',top:y+'px',width:w+'px',height:h+'px'})
}
function element(cls,tag='div',parent=desk){
  const el=document.createElement(tag);el.className=cls;parent.append(el);return el
}
// beat: the lights of running terminals. An animation without end would draw the whole window anew at the speed of the screen.
setInterval(()=>{if(!document.hidden&&!matchMedia('(prefers-reduced-motion: reduce)').matches)document.body.toggleAttribute('data-beat')},650)
let map // the design on screen. Hiding it, even for a moment, would take the cursor out of a memo or the search.
function draw(){
  boxes=[]
  paintSpaces()
  desk.querySelectorAll('.strip,.handle').forEach(e=>e.remove())
  $('gui').setAttribute('aria-pressed',visible)
  for(const btn of document.querySelectorAll('[data-mode]'))
    btn.setAttribute('aria-pressed',Object.entries(layoutOf(btn)).every(([key,value])=>mode[key]===value))
  for(const [id,s] of sessions)s.el.hidden=find(id)?.active!==id
  $('noPlan')?.remove()
  map=null
  layout({x:0,y:0,w:desk.clientWidth,h:desk.clientHeight})
  for(const d of designs.values())if(d.el)d.el.hidden=d.el!==map
  mark(focus)
}
// A row of tabs with its + beside it. Tabs that do not fit are counted next to the +, which leads to them.
function tabBar(r,kind,hint){
  const strip=element('strip'),row=element('tabs','div',strip),more=element('more','button',strip),plus=element(kind,'button',strip)
  place(strip,{...r,h:34})
  more.hidden=true
  plus.textContent='+';plus.title=hint;plus.setAttribute('aria-label',hint)
  row.onscroll=()=>spill(row)
  row.onwheel=e=>{if(!e.deltaX)row.scrollLeft+=e.deltaY}
  return {strip,row,plus}
}
function spill(row){
  const more=row.nextElementSibling,strip=row.parentElement
  more.hidden=row.scrollWidth<=strip.clientWidth-47 // the room without this number: the + and the edges take 47
  if(more.hidden)return
  const {left,right}=row.getBoundingClientRect(),end=tab=>tab.getBoundingClientRect().right>right+2
  const cut=[...row.children].filter(tab=>end(tab)||tab.getBoundingClientRect().left<left-2)
  const next=cut.find(tab=>tab.dataset.status==='needs')||cut.find(end)||cut[0]
  more.hidden=!next
  if(!next)return
  more.textContent=cut.length
  more.dataset.status=next.dataset.status||''
  more.title='가려진 탭 '+cut.length+'개 · 누르면 '+next.querySelector('.name').textContent
  more.setAttribute('aria-label',more.title)
  more.onclick=()=>next.querySelector('.select').click()
}
const spot=(e,axis)=>axis==='x'?e.clientX-desk.offsetLeft:e.clientY-desk.offsetTop
function handle(r,axis,pos,move){
  const bar=element('handle')
  place(bar,{...r,[axis]:pos,[axis==='x'?'w':'h']:6})
  bar.style.cursor=axis==='x'?'col-resize':'row-resize'
  bar.onpointerdown=e=>{e.preventDefault();track(move,()=>{})}
  return bar
}
function layout(all){
  let term=all
  if(visible){
    const {axis,first,ratio}=mode,dim=axis==='x'?'w':'h',span=all[dim]-6
    const margin=Math.min(axis==='x'?150:152,Math.floor(span/3))
    const clamp=x=>Math.max(margin,Math.min(span-margin,x))
    const cut=clamp(Math.round(span*(first==='term'?ratio:1-ratio)))
    const parts=[{...all,[dim]:cut},{...all,[axis]:cut+6,[dim]:span-cut}]
    if(first!=='term')parts.reverse()
    term=parts[0]
    planArea(parts[1])
    handle(all,axis,cut,e=>{
      const at=clamp(spot(e,axis))
      mode.ratio=(first==='term'?at:span-at)/span
      mode.big=mode.ratio>=.5?'term':'plan'
      draw()
    })
  }
  if(root)divide(root,term)
}
function divide(n,r){
  if(n.ids){
    const room=axis=>(r[axis==='x'?'w':'h']-6)/2>=LEAST[axis]
    boxes.push({g:n,room:{x:room('x'),y:room('y')},...r})
    return paneArea(n,r)
  }
  const {axis}=n,dim=axis==='x'?'w':'h',span=Math.max(1,r[dim]-6),least=Math.min(LEAST[axis],span/2)
  const fit=size=>Math.max(least,Math.min(span-least,size)),first=Math.round(fit(span*n.ratio))
  divide(n.a,{...r,[dim]:first})
  divide(n.b,{...r,[axis]:r[axis]+first+6,[dim]:span-first})
  handle(r,axis,r[axis]+first,e=>{
    n.ratio=fit(spot(e,axis)-r[axis])/span
    draw()
  }).ondblclick=()=>{n.ratio=.5;draw()}
}
function planArea(r){
  const {row,plus}=tabBar(r,'addPlan','다른 프로젝트의 설계도 추가')
  for(const p of plans.filter(p=>!p.closed)){
    const tab=element(p===plan?'tab active':'tab','div',row),btn=element('select','button',tab)
    const {name,root}=designs.get(p.root)?.data||{},first=p===plans[0]
    element('name','span',btn).textContent=first?'설계도':name||'새 설계도'
    if(first&&name)element('addr','span',btn).textContent=name+(p.apart?' · 터미널과 다른 폴더':'')
    btn.title=(first?'터미널의 현재 폴더를 따라갑니다':'고정된 설계도')+(root?' · '+root:'')
    btn.onclick=()=>{plan=p;if(first)p.missing='';draw()}
    if(first){
      const choose=element('folder','button',tab)
      choose.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z M3 10h18"/></svg>'
      choose.title='프로젝트 폴더 선택 · 터미널도 이동';choose.setAttribute('aria-label',choose.title)
      choose.onclick=()=>{plan=p;pick(p)}
    }
    const end=element('end','button',tab)
    end.textContent='×';end.title='설계도 탭 닫기';end.setAttribute('aria-label',end.title)
    end.onclick=()=>{
      // The first tab returns with the 설계도 button or the next project.
      if(first)p.closed=true
      else plans.splice(plans.indexOf(p),1)
      const left=plans.filter(p=>!p.closed)
      if(plan===p)plan=left.at(-1)||plans[0]
      if(!left.length)return toggle()
      draw()
      sessions.get(focus)?.term.focus()
    }
  }
  plus.onclick=()=>{plan={};plans.push(plan);draw();pick(plan)}
  spill(row)
  row.querySelector('.active').scrollIntoView({block:'nearest',inline:'nearest'})
  const d=designs.get(plan.root),body={...r,y:r.y+34,h:Math.max(0,r.h-34)}
  if(d?.data.pipeline&&!plan.missing){
    if(!d.el){
      d.el=element('panel plan','iframe')
      d.el.title='설계도 · '+d.data.name
      d.el.setAttribute('sandbox','allow-scripts allow-modals allow-forms')
      d.el.src='../prototypes/neon/index.html#workspace'
    }
    map=d.el
    map.hidden=false
    return place(map,body)
  }
  const empty=element('panel')
  empty.id='noPlan'
  place(empty,body)
  const first=plan===plans[0]
  element('','p',empty).textContent=plan.missing?plan.missing+' 폴더에는 아직 설계도가 없습니다.':
    d?d.data.error||'아직 확정된 설계도가 없습니다. (.dev/pipeline.json)':
    first?'이 폴더에는 아직 설계도가 없습니다.':'설계도를 볼 프로젝트를 선택하세요.'
  if(first&&!d){
    const make=element('make','button',empty)
    make.textContent='설계도 만들기';make.title='있던 파일은 그대로 두고 설계도와 개발 지침만 넣습니다.'
    make.onclick=()=>launch(true,sessions.get(focus)?.cwd||space.dir)
  }
  const choose=element('','button',empty),p=plan
  choose.textContent='다른 프로젝트 폴더 선택';choose.onclick=()=>pick(p)
}
function paneArea(n,r){
  const {strip,row,plus}=tabBar(r,'add','새 터미널')
  strip.dataset.active=n.active
  for(const id of n.ids){
    const tab=element(id===n.active?'tab active':'tab','div',row)
    tab.dataset.tab=id
    const btn=element('select','button',tab)
    const name='Terminal '+id
    element('face','span',btn)
    element('name','span',btn).textContent=name
    element('addr','span',btn).textContent='n'+id
    element('status','span',btn)
    btn.onclick=()=>select(id)
    btn.onpointerdown=e=>dragTab(e,id,n)
    const end=element('end','button',tab)
    end.textContent='×'
    end.title=name+' 닫기'
    end.setAttribute('aria-label',end.title)
    end.onclick=()=>closePane(id)
    paintStatus(id)
  }
  plus.disabled=sessions.size>=12
  plus.onclick=()=>add(n)
  spill(row)
  row.querySelector('.active').scrollIntoView({block:'nearest',inline:'nearest'})
  const s=sessions.get(n.active)
  place(s.el,{...r,y:r.y+34,h:Math.max(0,r.h-34)})
  if(r.h>70&&r.w>80)s.fit.fit()
}
function track(move,done){
  document.body.classList.add('drag')
  function stop(e){
    document.body.classList.remove('drag')
    window.removeEventListener('pointermove',move)
    window.removeEventListener('pointerup',stop)
    window.removeEventListener('pointercancel',stop)
    window.removeEventListener('blur',stop)
    done(e.type==='pointerup')
  }
  window.addEventListener('pointermove',move)
  window.addEventListener('pointerup',stop)
  window.addEventListener('pointercancel',stop)
  window.addEventListener('blur',stop)
}
function dragTab(start,id,source){
  if(start.button!==0)return
  let hint,target,edge
  track(e=>{
    if(!hint&&Math.hypot(e.clientX-start.clientX,e.clientY-start.clientY)<6)return
    if(!hint){hint=element('');hint.id='feedback';hint.append(document.createElement('span'))}
    const x=spot(e,'x'),y=spot(e,'y')
    target=boxes.find(b=>x>=b.x&&x<b.x+b.w&&y>=b.y&&y<b.y+b.h)
    hint.hidden=true
    if(!target||target.g===source&&source.ids.length===1){target=null;return}
    // The nearest edge with room for a new pane; the middle and the tab strip join the tabs.
    const u=(x-target.x)/target.w,v=(y-target.y)/target.h
    edge=y-target.y<34?null:[['x',false,u,'왼쪽'],['x',true,1-u,'오른쪽'],['y',false,v,'위'],['y',true,1-v,'아래']]
      .filter(([axis,,far])=>far<.26&&target.room[axis]).sort((a,b)=>a[2]-b[2])[0]
    if(!edge&&target.g===source){target=null;return}
    const rect={...target}
    if(edge){
      const [axis,after]=edge,dim=axis==='x'?'w':'h'
      rect[dim]/=2
      if(after)rect[axis]+=rect[dim]
    }
    place(hint,rect);hint.hidden=false
    hint.firstChild.textContent=edge?edge[3]:'탭으로 합치기'
  },ok=>{
    hint?.remove()
    if(!ok||!target)return
    detach(id)
    if(edge)splitPane(target.g,id,edge[0],edge[1])
    else{target.g.ids.push(id);select(id)}
  })
}
const refreshMail=initHistory(()=>sessions.get(focus)?.term.focus())
const launch=initLauncher(host,dir=>{
  openSpace(dir)
  if(root)select(focus) // already open
  else add()
})
function landing(){
  enter(blank())
  $('folder').textContent=$('folder').title=''
  draw()
  launch(false)
}
$('project').onclick=()=>launch(true)
function cycle(step){
  if(!sessions.size||document.querySelector('dialog[open]'))return
  const ids=leaves(root).flatMap(g=>g.ids)
  select(ids[(ids.indexOf(focus)+step+ids.length)%ids.length])
}
host.cycle(cycle)
host.reveal(id=>{if(sessions.has(id))select(id)})
document.addEventListener('keydown',e=>{
  if(e.ctrlKey&&e.key==='Tab'){
    e.preventDefault()
    e.stopImmediatePropagation()
    cycle(e.shiftKey?-1:1)
  }
},true)
for(const dialog of document.querySelectorAll('dialog')){
  dialog.addEventListener('click',e=>{
    const r=dialog.getBoundingClientRect()
    if(dialog.id!=='launcher'&&!requestPending&&e.target===dialog&&(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom))
      dialog.close('cancel')
  })
}
window.addEventListener('blur',()=>{menu.open=false;$('paneMenu').hidePopover()})
document.addEventListener('keydown',e=>{if(e.key==='Escape')menu.open=false})
// Typing goes on in the terminal once the settings close, unless something else took the focus.
menu.addEventListener('toggle',()=>{
  const at=document.activeElement
  if(!menu.open&&!document.querySelector('dialog[open]')&&(at===document.body||menu.contains(at)))sessions.get(focus)?.term.focus()
})
// Refresh the selected design even while the agent has not returned to its shell.
let reading=false
setInterval(async()=>{
  if(reading||document.hidden||!sessions.size)return
  // When an agent creates the first file, the shell may not return to its prompt.
  if(!visible&&!opened.has(plans[0].root)&&sessions.get(focus)?.agent){
    reading=true
    try{await follow()}finally{reading=false}
    return
  }
  if(!visible||!plan.root||plan.missing)return
  reading=true
  const current=plan,dir=current.root
  try{
    const data=await host.plan(dir)
    if(current===plan&&dir===current.root&&data?.root===dir&&store(data))draw()
  }finally{reading=false}
},1200)
host.messages().then(data=>{
  town=data.town!==false
  setTheme(data.theme==='light'?'light':'dark')
  if(data.turns)paintTurns(data.turns)
  if(typeof data.compactPct==='number')$('compactPct').value=String(data.compactPct)
})
host.project(false).then(data=>{
  problem=data.coreError
  next=data.last // before any new tab, so it gets no address the kept history uses
  window.onresize=draw
  if(data.landing)return landing()
  const kept=data.terminals||[]
  for(const n of kept){
    openSpace(data.dirs[n]||data.root)
    create(data.cwds[n]||space.dir,n)
    if(root)root.ids.push(n)
    else{root=pane(n);focus=n}
  }
  if(kept.length)return select(kept.includes(data.activeTab)?data.activeTab:kept[0])
  openSpace(data.root)
  add()
})
