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
  // other: a project is already open, so this can be dismissed. dir: add a blueprint to that folder.
  function show(other,dir){
    if(dialog.open)return
    adding=other
    reset()
    by('cancelProject').hidden=!other
    if(other)dialog.showModal()
    else dialog.show()
    if(!dir)return
    by('projectPlace').value=dir
    form.querySelector('[data-project=convert]').click()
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
  const explain=()=>by('levelHint').textContent=by('level').querySelector('[value='+by('defaultLevel').value+']').ariaLabel.split(' · ')[1]
  by('defaultLevel').onchange=explain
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
    explain()
    by('finishProject').textContent=create?'생성하고 열기':'추가하고 열기'
    by('projectHelp').textContent=(create?'':'있던 파일과 설정은 지우지 않습니다. ')+
      '연 다음 터미널에 claude, codex, agy(Gemini) 중 하나를 입력하고 만들 것을 말하면 됩니다.'+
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
