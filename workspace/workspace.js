const $=id=>document.getElementById(id)
const desk=$('desk'), menu=document.querySelector('details')
const sessions=new Map(), GUI='guiFrame'
let next=0, root, visible=false, focus=1, boxes=[]
const group=(...ids)=>({ids,active:ids[0]})
const split=(axis,a,b,ratio=.5)=>({axis,a,b,ratio})
const leaves=n=>n.ids?[n]:[...leaves(n.a),...leaves(n.b)]
const find=id=>leaves(root).find(g=>g.ids.includes(id))
const has=n=>n.ids?n.active!==GUI||visible:has(n.a)||has(n.b)
function remove(n,id){
  if(n.ids){
    n.ids=n.ids.filter(x=>x!==id)
    if(n.active===id)n.active=n.ids[0]
    return n.ids.length?n:null
  }
  n.a=remove(n.a,id); n.b=remove(n.b,id)
  return !n.a?n.b:!n.b?n.a:n
}
function replace(n,old,value){
  if(n===old)return value
  if(!n.ids){n.a=replace(n.a,old,value);n.b=replace(n.b,old,value)}
  return n
}
const labels={idle:'Idle',running:'Running',needs:'Needs you',done:'Done',error:'Error',ended:'종료됨',starting:'Starting'}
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
    if(!document.hasFocus()||session.el.hidden)host.shell('alert',id,status,session.name||'Terminal '+id)
  },1000)
}
function paintStatus(id){
  const session=sessions.get(id)
  const status=session.override||session.status
  watch(id,session,status)
  const tab=desk.querySelector('[data-tab="'+id+'"]')
  if(!tab)return
  tab.dataset.status=status
  const btn=tab.querySelector('button')
  const name=session.name||'Terminal '+id
  const label=btn.querySelector('.name')
  label.textContent=name
  label.dataset.count=session.unread||0
  tab.toggleAttribute('data-unread',!!session.unread)
  btn.title=name+' · n'+id+' · '+labels[status]+(session.override?' (직접 설정)':'')+' · 끌어서 이동'
  btn.setAttribute('aria-label',btn.title)
  tab.querySelector('.end').title=name+' 닫기'
  btn.querySelector('.status').textContent=labels[status]
}
function status(id,value){
  const s=sessions.get(id)
  if(!s||s.ended||value===s.status)return
  s.status=value
  host.shell('state',id,value)
  paintStatus(id)
}
host.peer(info=>{
  const id=Number(info.id.slice(1))
  const s=sessions.get(id)
  if(!s||s.ended)return
  const changed=s.agent!==info.agent||(s.auto||'')!==(info.auto||'')
  if(info.offline){s.ready=false;clearTimeout(s.settle);s.settle=null}
  const was=s.reported||''
  s.reported=info.reported||''
  Object.assign(s,{name:info.name,auto:info.auto,agent:info.agent,override:info.override,unread:info.unread})
  if(changed){
    clearTimeout(s.settle);s.settle=null
    s.dirty=!!info.auto&&!!s.dirty;s.ready=false;s.launch=''
    if(info.auto||s.status!=='error')status(id,'idle')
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
const blocked=/(?:api error|insufficient credits|quota exceeded|invalid api key|rate limit exceeded|login (?:required|failed)|authentication (?:required|failed)|not logged in|please (?:log|sign) in|(?:mandatory update|update required|must update|upgrade required)|로그인(?:이)? (?:필요|실패)|필수 업데이트|업데이트가 필요)/i
const approval=/(?:\[\s*y(?:es)?\s*\/\s*n(?:o)?\s*\]|\(\s*y(?:es)?\s*\/\s*n(?:o)?\s*\)|\[Y\].*\[N\]|press enter to (?:continue|confirm)|would you like to (?:proceed|run)|승인하시겠습니까|계속하시겠습니까|허용하시겠습니까)/i
const rowText=(b,i)=>b.getLine(i)?.translateToString(true).trim()||''
// Placeholders are dim or grey; typed text is not.
function blankPrompt(b,s){
  const row=b.baseY+b.cursorY,line=b.getLine(row)
  if(b.cursorX>2||!/^[›❯>](?:\s|$)/.test(rowText(b,row)))return false
  // NO_COLOR removes Claude's dim attribute. Never trust the text of a user edit.
  if(s?.auto==='Claude'&&!s.dirty&&b.cursorX===2&&
     /^❯\u00a0Try "[^"]+"\s*$/.test(line.translateToString(true))&&
     [row-1,row+1].every(i=>/^─{3,}\s*$/.test(b.getLine(i)?.translateToString(true)||'')))return true
  for(let x=2;x<line.length;x++){
    const cell=line.getCell(x)
    if(!cell||!cell.getChars().trim())continue
    if(cell.isDim()||(cell.isFgPalette()&&cell.getFgColor()===8))continue
    return false
  }
  return true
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
    if(reports[s.reported]){
      clearTimeout(s.settle);s.settle=null
      if(s.ready){s.ready=false;host.shell('ready',id,0)}
      if(s.gate!==gates[s.reported]){s.gate=gates[s.reported];host.shell('gate',id,s.gate)}
      return status(id,reports[s.reported])
    }
    const lines=[]
    for(let i=Math.max(b.baseY,row-6);i<=Math.min(b.baseY+s.term.rows-1,row+4);i++){
      lines.push(b.getLine(i)?.translateToString(true).trim()||'')
    }
    const screen=lines.join('\n')
    const empty=blankPrompt(b,s)
    const error=lines.some(t=>blocked.test(t.replace(/^[⎿✗!⚠\s]+/,''))&&!/^[›❯>]/.test(t))
    const needs=lines.some(t=>/^(?:would you like to (?:proceed|run)|do you want to (?:proceed|allow|trust)|[❯›>]?\s*1[.)]\s*yes,? (?:proceed|allow)|allow this|requesting permission|권한 요청)/i.test(t))
    const busy=/esc to (?:interrupt|cancel|stop)|esc (?:interrupt|cancel)|ctrl\+c to interrupt/i.test(screen)
    const choice=/enter (?:to )?select|esc dismiss|enter to confirm|↑↓ choose/i.test(screen)
    const gate=needs?'permission':error?'error':busy?'working':choice?'menu':!empty?'input_not_empty_or_unknown':'checking'
    if(s.gate!==gate){s.gate=gate;host.shell('gate',id,gate)}
    if(choice)host.shell('menu',id)
    if(empty&&!choice&&!busy&&!needs&&!error&&(s.ready||s.settle))return
    clearTimeout(s.settle)
    s.settle=null
    if(s.ready){s.ready=false;host.shell('ready',id,0)}
    if(error)return status(id,'error')
    if(needs)return status(id,'needs')
    if(busy){s.started=0;return status(id,'running')}
    if(empty&&!choice){
      const settle=()=>{
        s.settle=null
        if(s.ended||!s.auto)return
        const b=s.term.buffer.active
        if(!blankPrompt(b,s))return
        // A multi-line draft can leave blank rows, so a dirty prompt needs a full-width border below it (untrimmed: drafts are indented).
        if(s.dirty&&!/^─{3,}\s*$/.test(b.getLine(b.baseY+b.cursorY+1)?.translateToString(true)||'')){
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
function create(kept){
  const id=kept||++next
  next=Math.max(next,id)
  const term=new Terminal({fontFamily:'Consolas, "Malgun Gothic", monospace',fontSize:14,lineHeight:1.13,
    cursorBlink:true,scrollback:5000,theme:{background:'#13161e',foreground:'#e1e7f2',cursor:'#75eacf',selectionBackground:'#374763'}})
  const fit=new FitAddon.FitAddon()
  term.loadAddon(fit)
  const el=document.createElement('div')
  el.className='panel';el.dataset.session=id
  desk.append(el)
  term.open(el)
  // A restored terminal may hold a draft from before, so its prompt is checked as strictly as an edited one.
  sessions.set(id,{term,el,fit,status:'starting',dirty:!!kept,repaint:!!kept})
  term.onWriteParsed(()=>inspectPrompt(id))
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
    if(e.type!=='keydown'||!e.ctrlKey)return true
    if(e.code==='KeyC'&&term.hasSelection()){navigator.clipboard.writeText(term.getSelection());term.clearSelection();return false}
    if(e.code==='KeyV'&&e.shiftKey){navigator.clipboard.readText().then(text=>term.paste(text));return false}
    return true
  })
  el.onpointerdown=()=>{acknowledge(id);mark(id)}
  host.shell('open',id)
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
  if(ended){s.override='';status(id,ended==='error'?'error':'ended');paintStatus(id);s.ended=true;s.term.write('\r\n[세션 종료]')}
})
function mark(id){
  if(id!==GUI)focus=id
  for(const strip of desk.querySelectorAll('.strip'))strip.classList.toggle('focus',strip.dataset.active===String(id))
}
function acknowledge(id){
  const s=sessions.get(id)
  if(s?.status==='done')status(id,'idle')
  if(s?.override==='done')host.shell('ack',id)
}
function select(id){
  acknowledge(id)
  find(id).active=id
  if(id!==GUI)focus=id
  draw()
  sessions.get(id)?.term.focus()
}
let project
window.addEventListener('message',e=>{
  if(e.data==='pipeline-ready'&&e.source===$(GUI)?.contentWindow)
    e.source.postMessage({pipeline:project.pipeline},'*')
})
function toggle(){
  if(!project)return
  visible=!visible
  if(visible&&!$(GUI)){
    if(project.pipeline){
      const frame=element('panel','iframe')
      frame.id=GUI;frame.title='설계도'
      frame.setAttribute('sandbox','allow-scripts allow-modals allow-forms')
      frame.src='../prototypes/neon/index.html#workspace'
    }else{
      const empty=element('panel empty')
      empty.id=GUI
      empty.textContent='아직 확정된 파이프라인이 없습니다.'
      if(project.error)empty.title=project.error
    }
  }
  draw()
  if(!visible)sessions.get(focus)?.term.focus()
}
host.toggle(toggle)
$('gui').onclick=toggle
function add(target){
  if(sessions.size>=12)return
  const id=create()
  if(target)target.ids.push(id)
  else root=split('x',group(id),root,.49)
  select(id)
}
function preset(mode){
  if(mode!=='tabs')while(sessions.size<3)create()
  else while(sessions.size<2)create()
  const [a,b,...rest]=sessions.keys()
  const stack=mode==='above'?'x':'y'
  const terms=mode==='tabs'?group(a,b,...rest):split(stack,group(a),split(stack,group(b),group(...rest)),1/3)
  root=mode==='above'?split('y',group(GUI),terms,.64):split('x',terms,group(GUI),.49)
  if(!find(focus))focus=a
  find(focus).active=focus
  menu.open=false
  if(!visible)toggle()
  else draw()
  sessions.get(focus).term.focus()
}
for(const btn of document.querySelectorAll('[data-mode]'))btn.onclick=()=>preset(btn.dataset.mode)
document.addEventListener('pointerdown',e=>{if(!menu.contains(e.target))menu.open=false})
function closePane(id){
  if(id===GUI)return toggle()
  const s=sessions.get(id)
  if(!s)return
  if(s.ended)return disposeTab(id)
  const dialog=$('confirmClose')
  $('closeTitle').textContent=(s.name||'Terminal '+id)+' · n'+id+' 닫기'
  dialog.returnValue=''
  dialog.onclose=()=>{
    if(dialog.returnValue==='close')disposeTab(id)
    else sessions.get(focus)?.term.focus()
  }
  dialog.showModal()
}
function disposeTab(id){
  const s=sessions.get(id)
  const g=find(id)
  const index=g.ids.indexOf(id)
  if(g.active===id)g.active=g.ids[index+1]??g.ids[index-1]
  clearTimeout(s.alert)
  host.shell('close',id)
  s.term.dispose();s.el.remove();sessions.delete(id)
  root=remove(root,id)
  if(!sessions.size){focus=null;draw();return}
  select(id!==focus?focus:g.active??leaves(root).find(n=>n.active!==GUI).active)
}
function place(el,{x,y,w,h}){
  Object.assign(el.style,{left:x+'px',top:y+'px',width:w+'px',height:h+'px'})
}
function element(cls,tag='div',parent=desk){
  const el=document.createElement(tag);el.className=cls;parent.append(el);return el
}
function draw(){
  boxes=[]
  desk.querySelectorAll('.strip,.handle').forEach(e=>e.remove())
  $('gui').setAttribute('aria-pressed',visible)
  const shown=new Set(leaves(root).filter(has).map(g=>g.active))
  for(const [id,s] of sessions)s.el.hidden=!shown.has(id)
  if($(GUI))$(GUI).hidden=!visible
  if(has(root))layout(root,{x:0,y:0,w:desk.clientWidth,h:desk.clientHeight})
  mark(focus)
  $('empty')?.remove()
  if(!sessions.size){
    const empty=element('','button')
    empty.id='empty';empty.textContent='＋ 새 터미널 열기';empty.onclick=()=>add()
  }
}
function layout(n,r){
  if(n.ids){
    boxes.push({g:n,...r})
    const strip=element('strip')
    strip.dataset.active=n.active
    place(strip,{...r,h:34})
    for(const id of n.ids){
      const tab=element(id===n.active?'tab active':'tab','div',strip)
      tab.dataset.tab=id
      const btn=element('select','button',tab)
      const name=id===GUI?'설계도':'Terminal '+id
      element('name','span',btn).textContent=name
      if(id!==GUI)element('status','span',btn)
      btn.onclick=()=>select(id)
      btn.onpointerdown=e=>dragTab(e,id,n)
      const end=element('end','button',tab)
      end.textContent=id===GUI?'−':'×'
      end.title=name+(id===GUI?' 접기':' 닫기')
      end.setAttribute('aria-label',end.title)
      end.onclick=()=>closePane(id)
      if(id!==GUI)paintStatus(id)
    }
    if(n.active!==GUI){
      const plus=element('add','button',strip)
      plus.textContent='+';plus.title='새 터미널'
      plus.disabled=sessions.size>=12
      plus.onclick=()=>add(n)
    }
    const active=strip.querySelector('.active')
    strip.scrollLeft=Math.max(0,active.offsetLeft+active.offsetWidth+35-strip.clientWidth)
    const s=sessions.get(n.active)
    place(s?s.el:$(GUI),{...r,y:r.y+34,h:Math.max(0,r.h-34)})
    if(s&&r.h>70&&r.w>80)s.fit.fit()
    return
  }
  if(!has(n.a)||!has(n.b))return layout(has(n.a)?n.a:n.b,r)
  const horizontal=n.axis==='x', dim=horizontal?'w':'h', pos=n.axis
  const span=Math.max(0,r[dim]-6)
  const min=Math.min(horizontal?180:102,span/2)
  const first=Math.round(Math.max(min,Math.min(span-min,span*n.ratio)))
  layout(n.a,{...r,[dim]:first})
  layout(n.b,{...r,[pos]:r[pos]+first+6,[dim]:span-first})
  const bar=element('handle')
  place(bar,{...r,[pos]:r[pos]+first,[dim]:6})
  bar.style.cursor=horizontal?'col-resize':'row-resize'
  bar.onpointerdown=e=>{
    e.preventDefault()
    const start=horizontal?e.clientX:e.clientY
    track(ev=>{
      n.ratio=Math.max(min,Math.min(span-min,first+(horizontal?ev.clientX:ev.clientY)-start))/(span||1)
      draw()
    },()=>{})
  }
  bar.ondblclick=()=>{n.ratio=.5;draw()}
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
    const x=e.clientX,y=e.clientY-desk.offsetTop
    target=boxes.find(b=>x>=b.x&&x<b.x+b.w&&y>=b.y&&y<b.y+b.h)
    hint.hidden=true
    if(!target||target.g===source&&source.ids.length===1){target=null;return}
    const u=(x-target.x)/target.w,v=(y-target.y)/target.h
    const distances=[u,1-u,v,1-v]
    const nearest=Math.min(...distances)
    const merge=id!==GUI&&target.g.active!==GUI&&(nearest>.26||y-target.y<34)
    edge=merge?4:distances.indexOf(nearest)
    const rect={...target}
    if(edge<4){
      const dim=edge<2?'w':'h',pos=edge<2?'x':'y'
      rect[dim]/=2
      if(edge%2)rect[pos]+=rect[dim]
    }
    place(hint,rect);hint.hidden=false
    hint.firstChild.textContent=['왼쪽','오른쪽','위','아래','탭으로 합치기'][edge]
  },ok=>{
    hint?.remove()
    if(!ok||!target)return
    root=remove(root,id)
    if(edge===4)target.g.ids.push(id)
    else{
      const fresh=group(id)
      const pair=edge%2?[target.g,fresh]:[fresh,target.g]
      root=replace(root,target.g,split(edge<2?'x':'y',...pair))
    }
    select(id)
  })
}
const refreshMail=initHistory(()=>sessions.get(focus)?.term.focus())
$('project').onclick=()=>host.project(true)
function cycle(step){
  if(!root||!sessions.size||document.querySelector('dialog[open]'))return
  const ids=leaves(root).flatMap(g=>g.ids).filter(id=>id!==GUI)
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
    if(e.target===dialog&&(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom))
      dialog.close('cancel')
  })
}
window.addEventListener('blur',()=>menu.open=false)
document.addEventListener('keydown',e=>{if(e.key==='Escape')menu.open=false})
host.project(false).then(data=>{
  project=data
  $('folder').textContent=data.name
  $('folder').title=data.root
  if(data.coreError){
    $('folder').textContent+=' · 기본 터미널'
    $('folder').title+='\nHerdr Core를 사용할 수 없어 세션을 유지하지 않습니다. '+data.coreError
  }
  const ids=data.terminals?.length?data.terminals.map(n=>create(n)):[create()]
  focus=ids[0]
  root=split('x',group(...ids),group(GUI),.49)
  select(focus)
  if(data.pipeline)toggle()
  window.onresize=draw
})
