function initLauncher(host,start){
  const by=id=>document.getElementById(id)
  const dialog=by('launcher'),form=by('projectForm')
  let kind='',busy=false,adding=false
  function reset(){
    form.reset()
    kind=''
    by('choices').hidden=false
    by('projectOptions').hidden=true
    by('projectError').textContent=''
    by('launchTitle').textContent=adding?'프로젝트 추가':'프로젝트 시작'
  }
  // other: a project is already open, so this can be dismissed.
  function show(other){
    if(dialog.open)return
    adding=other
    reset()
    by('cancelProject').hidden=!other
    if(other)dialog.showModal()
    else dialog.show()
  }
  async function run(job){
    if(busy)return
    busy=form.inert=true
    by('projectError').textContent=''
    try{await job()}
    catch(e){by('projectError').textContent=e.message}
    finally{busy=form.inert=false}
  }
  async function finish(){
    const result=await host.setup(kind==='create'?'make':'finish',{
      place:by('projectPlace').value.trim(),name:by('projectName').value.trim(),enabled:by('enabled').checked,
      level:by('defaultLevel').value,goal:by('projectGoal').value,
      constraints:by('constraints').value,
      selected:Array.from(form.querySelectorAll('[name=agent]:checked'),x=>x.value)
    })
    if(result.error)throw Error(result.error)
    dialog.close()
    start(result.root)
  }
  // The folder a new project becomes, from the two fields that make it up.
  function preview(){
    const place=by('projectPlace').value.trim().replace(/[\\/]+$/,'')
    by('projectPath').textContent=kind==='create'?'만들 폴더 · '+place+'\\'+(by('projectName').value.trim()||'프로젝트 이름'):''
  }
  async function browse(action){
    const info=await host.setup(action,by('projectPlace').value.trim())
    if(info.error)throw Error(info.error)
    if(info.cancelled)return
    by('projectPlace').value=info.root
    if(action==='place')return preview()
    kind=action
    if(kind==='open')return finish()
    const create=kind==='create'
    by('choices').hidden=true
    by('projectOptions').hidden=false
    by('launchTitle').textContent=create?'새 프로젝트':'쓰던 폴더에 설계도 추가'
    by('nameRow').hidden=!create
    by('projectName').required=create
    by('placeName').textContent=create?'위치':'대상 폴더'
    by('projectPlace').readOnly=!create
    preview()
    by('goalRow').hidden=!!info.hasPlan
    by('constraintRow').hidden=!!info.current
    by('enabled').disabled=by('defaultLevel').disabled=!!info.current
    by('enabled').checked=info.current?.enabled??true
    by('defaultLevel').value=info.current?.defaultLevel||'L2'
    by('finishProject').textContent=create?'생성하고 열기':'추가하고 열기'
    by('projectHelp').textContent=(create?'목표가 정해지면 구현 전에 설계도 초안을 구체화하세요.':
      '기존 .dev 파일과 설정은 보존하며 선택한 지침의 나란히 영역만 추가 또는 갱신합니다.')+
      (info.warning?' 기존 설계도 확인 필요 · '+info.warning:'')
  }
  for(const btn of form.querySelectorAll('[data-project]'))btn.onclick=async()=>{
    await run(()=>browse(btn.dataset.project))
    if(kind==='create')by('projectName').focus()
  }
  by('projectName').oninput=by('projectPlace').oninput=preview
  by('browse').onclick=()=>run(()=>browse(kind==='create'?'place':kind))
  by('backProject').onclick=reset
  by('cancelProject').onclick=()=>dialog.close()
  dialog.oncancel=e=>{if(!adding||busy)e.preventDefault()}
  form.onsubmit=e=>{e.preventDefault();run(finish)}
  return show
}
