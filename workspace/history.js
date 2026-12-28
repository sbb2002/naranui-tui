// Which agent a name stands for, and its face. The tabs use both, too.
function agentKind(name){
  if(/codex|gpt|gpchan|지피/i.test(name))return 'gpt'
  if(/claude|클로드/i.test(name))return 'claude'
  if(/gemini|antigravity|gemchan|젬|^agy$|^neon$/i.test(name))return 'gemini'
  return 'other'
}
const agentFace=kind=>faces[kind]?'<img src="'+faces[kind]+'" alt="">':
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 5h18v14H3Z M7 9l3 3-3 3 M13 15h4"/></svg>'
// The dialog owns its shortcuts and search state. Only the layout preference persists.
function initHistory(restoreFocus){
  const $=id=>document.getElementById(id)
  const box=$('mailbox'),log=$('history'),search=$('mailSearch'),query=$('mailQuery'),results=$('mailResults')
  const paths={
  bubble:'M4 4h16v12H9l-5 4Z M8 9h8 M8 12h5',
  stream:'M4 5h2v2H4z M10 6h10 M4 11h2v2H4z M10 12h10 M4 17h2v2H4z M10 18h10',
  close:'M6 6l12 12M18 6 6 18',up:'M6 15l6-6 6 6',down:'M6 9l6 6 6-6',
  history:'M3 11a9 9 0 1 1 3 7.7 M3 5v6h6 M12 7v5l3 2',
  search:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0 M15 15l6 6',
  arrow:'M3 12h17m-6-5 6 5-6 5',
  check:'M2 12l5 5L17 7M10 16l2 2L22 8',
  wait:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l3 2',
  me:'M16 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0M4 21a8 7 0 1 1 16 0',
  }
  const icon=k=>'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+paths[k]+'"/></svg>'

  for(const [id,key] of Object.entries({mailIcon:'history',mailFind:'search',mailClose:'close',
    findClose:'close',mailPrev:'up',mailNext:'down'}))$(id).innerHTML=icon(key)
  let rows=[],hits=[],selected='',request=0,first=true
  const expanded=new Set()
  const key=m=>m.src+'/'+m.seq
  const state=m=>m.delivery==='draft'?'draft':m.delivery==='cancelled'||m.delivery==='expired'?'cancelled':m.delivery==='submitted'||m.read?'sent':'waiting'
  const reasons={
    manual_done:'완료 상태 직접 지정 중',no_direct_agent:'직접 실행한 에이전트를 찾지 못함',needs:'권한 확인 중',permission:'권한 확인 중',
    running:'작업 중',working:'작업 중',error:'에이전트 오류',menu:'선택 메뉴가 열려 있음',
    input_not_empty_or_unknown:'빈 입력창을 확인하지 못함',draft_not_excluded:'작성 중인 초안 확인 필요',
    editing:'입력 중',checking:'전송 준비 확인 중',check_recipient_input:'상대 입력창에서 확인 필요',
    enter_not_accepted:'Enter 제출이 반영되지 않음',cancelled:'사용자가 취소함',
    quota_exhausted:'상대 한도 소진으로 자동 발송 보류',timeout_expired:'대기 시간 초과로 자동 발송 만료'
  }
  // Two agents can share a name. The address tells them apart and can be searched.
  const who=(name,id)=>id==='human'||name===id?name:name+' · '+id
  const theme=m=>m.src==='human'?'me':agentKind(m.agent||m.sender)
  function node(parent,tag,cls,text){
    const el=document.createElement(tag)
    el.className=cls
    if(text!==undefined)el.textContent=text
    parent.append(el)
    return el
  }
  function setView(style){
    const bubble=style!=='stream'
    box.classList.toggle('bubble',bubble)
    box.classList.toggle('stream',!bubble)
    const btn=$('mailView')
    btn.innerHTML=icon(bubble?'stream':'bubble')
    btn.title=bubble?'타임라인으로 전환':'말풍선으로 전환'
    btn.setAttribute('aria-label',btn.title)
  }
  setView('bubble')
  $('mailView').onclick=()=>{
    const anchor=[...log.querySelectorAll('article')].find(a=>a.getBoundingClientRect().bottom>log.getBoundingClientRect().top)
    const bottom=log.scrollHeight-log.scrollTop-log.clientHeight<5
    const style=box.classList.contains('bubble')?'stream':'bubble'
    setView(style)
    host.messages('view',style)
    if(bottom)log.scrollTop=log.scrollHeight
    else if(anchor)log.scrollTop=anchor.offsetTop
  }

  function visibleRows(){
    const filter=$('mailFilter').value
    return rows.filter(m=>filter==='all'||filter===state(m))
  }
  function render(){
    const bottom=first||log.scrollHeight-log.scrollTop-log.clientHeight<5
    const oldTop=log.scrollTop
    const visible=visibleRows()
    const live=new Set(rows.map(key))
    for(const id of expanded)if(!live.has(id))expanded.delete(id)
    $('mailCount').textContent=visible.length
    log.replaceChildren()
    if(!visible.length)node(log,'div','empty',rows.length?'이 상태의 메시지가 없습니다.':'아직 주고받은 메시지가 없습니다.')
    let day=''
    for(const m of visible){
      const date=new Date(m.at)
      const label=date.toDateString()===new Date().toDateString()?'오늘':date.toLocaleDateString('ko-KR')
      if(day!==label){day=label;node(log,'div','date',day)}
      const item=node(log,'article',theme(m))
      item.dataset.key=key(m)
      node(item,'div','avatar').innerHTML=m.src==='human'?icon('me'):agentFace(theme(m))
      const content=node(item,'div','content'),meta=node(content,'div','meta')
      node(meta,'b','sender',who(m.sender,m.src))
      node(meta,'span','arrow').innerHTML=icon('arrow')
      node(meta,'span','recipient',who(m.recipient,m.dst))
      const message=node(content,'div','message')
      const text=node(message,'button','text',m.display)
      const stage=state(m)
      const stamp=node(content,'span','stamp '+stage)
      stamp.innerHTML=icon(stage==='sent'?'check':'wait')
      stamp.title=stage==='draft'?'입력 확인 필요':stage==='cancelled'?(m.delivery==='expired'?'자동 발송 만료':'취소됨'):stage==='waiting'?'대기 중':m.delivery==='submitted'?'터미널 전송':'수신함 조회됨'
      if(m.reason)stamp.title+=' · '+(reasons[m.reason]||m.reason)
      if(stage!=='sent')stamp.append(stage==='draft'?'확인 필요':stage==='cancelled'?(m.delivery==='expired'?'만료됨':'취소됨'):'대기 중')
      node(stamp,'time','',date.toTimeString().slice(0,5))
      if(stage==='waiting'||stage==='cancelled'||stage==='draft'){
        const actions=node(content,'span','msgActions')
        if(stage==='waiting'){
          const cancelBtn=node(actions,'button','','취소')
          cancelBtn.type='button'
          cancelBtn.onclick=()=>refresh('cancel',m.src,m.seq)
        }else{
          const resendBtn=node(actions,'button','','다시 보내기')
          resendBtn.type='button'
          resendBtn.onclick=()=>refresh('resend',m.src,m.seq)
        }
      }
      const detail=node(content,'div','raw')
      node(detail,'div','route',m.src+' → '+m.dst+' · '+m.mode+' · '+stamp.title)
      node(detail,'pre','',m.wire)
      function showRaw(){
        detail.hidden=!expanded.has(key(m))
        text.setAttribute('aria-expanded',!detail.hidden)
        text.title=detail.hidden?'전송 원문 보기':'원문 접기'
      }
      showRaw()
      text.onclick=()=>{
        if(!window.getSelection().isCollapsed)return
        if(detail.hidden)expanded.add(key(m));else expanded.delete(key(m))
        showRaw()
        if(!detail.hidden)detail.scrollIntoView({block:'nearest'})
      }
    }
    updateSearch(!results.hidden)
    log.scrollTop=bottom?log.scrollHeight:oldTop
    first=false
  }

  function highlight(el,pattern){
    const value=el.textContent
    el.replaceChildren()
    let last=0
    if(pattern)for(const match of value.matchAll(pattern)){
      el.append(value.slice(last,match.index))
      node(el,'mark','',match[0])
      last=match.index+match[0].length
    }
    el.append(value.slice(last))
    return last>0
  }
  function updateSearch(show){
    const q=query.value.trim()
    const pattern=q?new RegExp(RegExp.escape(q),'giu'):null
    results.replaceChildren()
    if(show)results.scrollTop=0
    hits=[]
    for(const item of log.querySelectorAll('article')){
      const fields=[...item.querySelectorAll('.sender,.recipient,.text')]
      const matched=fields.map(el=>highlight(el,pattern))
      item.classList.toggle('current',item.dataset.key===selected&&matched.includes(true))
      if(!matched.includes(true))continue
      const i=hits.push(item)-1
      const btn=node(results,'button','result')
      const label=node(btn,'span','',fields[0].textContent+' → '+fields[1].textContent)
      const body=fields[2].textContent
      const at=Math.max(0,body.search(pattern)-12)
      const snippet=node(btn,'span','',(at?'…':'')+body.slice(at,at+q.length+65))
      highlight(label,pattern);highlight(snippet,pattern)
      btn.onclick=()=>jump(i)
    }
    if(q&&!hits.length)node(results,'div','noMatch','일치하는 대화가 없습니다.')
    results.hidden=!show||!q
    count()
  }
  function count(){
    const cur=hits.findIndex(item=>item.dataset.key===selected)
    $('matchCount').textContent=query.value.trim()?(cur<0?hits.length+'건':(cur+1)+' / '+hits.length):''
    $('mailPrev').disabled=$('mailNext').disabled=!hits.length
  }

  function jump(i){
    if(!hits.length)return
    const item=hits[(i+hits.length)%hits.length]
    selected=item.dataset.key
    results.hidden=true
    for(const hit of hits)hit.classList.toggle('current',hit===item)
    const mark=item.querySelector('mark')
    const target=mark.getBoundingClientRect().top-log.getBoundingClientRect().top+log.scrollTop
    log.scrollTop=target-Math.max(70,log.clientHeight*.42)
    query.focus({preventScroll:true})
    count()
  }
  function move(step){
    const i=hits.findIndex(item=>item.dataset.key===selected)
    jump(i<0?(step>0?0:-1):i+step)
  }
  function find(open){
    search.hidden=!open
    $('mailFind').setAttribute('aria-expanded',open)
    if(open){
      query.focus();query.select();updateSearch(true)
    }else{
      selected='';query.value='';updateSearch(false)
      if(box.open)$('mailFind').focus()
    }
  }
  query.oninput=()=>{selected='';updateSearch(true)}
  query.onclick=()=>{results.hidden=!query.value.trim()}
  query.onkeydown=e=>{
    if(e.isComposing)return
    if(['Enter','ArrowDown','ArrowUp'].includes(e.key)){
      e.preventDefault()
      move(e.key==='ArrowUp'||e.shiftKey?-1:1)
    }
  }
  $('mailPrev').onclick=()=>move(-1)
  $('mailNext').onclick=()=>move(1)
  $('findClose').onclick=()=>find(false)
  $('mailFind').onclick=()=>find(search.hidden)
  $('mailFilter').onchange=()=>{first=true;selected='';render();if(!search.hidden)updateSearch(true)}
  box.addEventListener('pointerdown',e=>{if(!search.contains(e.target))results.hidden=true})
  document.addEventListener('keydown',e=>{
    if(!box.open||e.isComposing)return
    if(e.ctrlKey&&!e.shiftKey&&!e.altKey&&!e.metaKey&&e.code==='KeyF'){
      e.preventDefault();e.stopPropagation();find(true)
    }else if(e.key==='Escape'&&!search.hidden){
      e.preventDefault();e.stopPropagation();find(false)
    }
  },true)

  async function refresh(op,value,extra){
    const token=++request
    try{
      const data=await host.messages(op,value,extra)
      if(token!==request||!box.open)return
      $('protocol').checked=data.enabled
      if(data.turns&&typeof paintTurns==='function')paintTurns(data.turns)
      if(first)setView(data.view)
      $('modeHint').textContent=data.enabled?'주소와 순번을 붙여 전달':'일반 문장 그대로 전달'
      if(first||JSON.stringify(rows)!==JSON.stringify(data.history)){
        rows=data.history
        render()
      }
      $('notice').textContent=''
    }catch(e){
      $('notice').textContent=e.message
      if(op==='toggle')$('protocol').checked=!value
    }
  }
  $('mailTurnReset').onclick=()=>refresh('turnReset')
  $('mailTurnExtend').onclick=()=>refresh('turnExtend',3)
  box.onclose=()=>{
    rows=[];first=true;expanded.clear();log.replaceChildren();find(false)
    $('mailFilter').value='all'
    restoreFocus()
  }
  $('mailClose').onclick=()=>box.close()
  $('mail').onclick=()=>{box.showModal();refresh()}
  $('protocol').onchange=()=>refresh('toggle',$('protocol').checked)
  return refresh
}
