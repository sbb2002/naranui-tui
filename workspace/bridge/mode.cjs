// These are user-level workflow instructions, never a permission grant.
const levels=['L1','L2','L3','L4']
function instruction(level='L2'){
  return 'NARANUI ON · '+level+' 적용. 작업 시작 전 프로젝트의 .dev/README.md가 있으면 그 안내에 따라 philosophy.md, automation.md, project.json, pipeline.json, decisions.md, progress.md를 .dev에서 읽고 단계와 최종 목표, 완료 조건 및 재개 지점을 요약하세요. 사용자가 이후 직접 단계를 지정하면 그 단계가 우선합니다. 단계 변경만으로 작업을 시작하거나 권한을 확대하지 마세요. '+
    'L1 보조는 지시한 단위만 수행. L2 협업은 대안을 비교하고 설계와 범위 승인 후 구현. L3 위임은 합의한 목표와 제약 내에서 구현과 검증을 주도. L1~L3 설계 변경은 사전 합의. '+
    'L4 자율은 사용자가 정한 최종 산출물까지 조사·설계·구현·검증·보고를 연속 수행합니다. AI가 제안한 중간 검토는 진행 보고로 처리하고 계속하세요. 예컨대 체험 웹이 목표면 이미지 생성 후 웹 이동과 충돌을 실제로 검증할 때까지 진행하세요. 사용자 지정 승인 지점은 지키고, 범위 충돌이나 권한 부족 등 실제 차단 사유가 있으면 즉시 구체적으로 질문하세요. 범위 내 설계 변경은 사후 검토 메모를 남기세요. '+
    '기존 설계와 실제 변경을 먼저 비교하고, 목표가 없으면 질문하세요. 합의와 제안을 구분하고 사용자 설계를 보존하세요. 구현 전에 설계도를 작성하고, 작업 중단과 인계 시 .dev/progress.md에 산출물과 남은 작업을 기록하세요. 설계도는 HTML 없이 .dev/pipeline.json 데이터만 작성하세요. 예시 {"goal":"최종 산출물","criteria":[{"label":"동작 검증","steps":["a"],"requireVerification":true}],"nodes":{"a":{"id":"a","name":"시작","note":"역할","status":"planned"}},"features":[{"id":"f","name":"기능","paths":[{"label":"기본","steps":["a"]}]}]}. 작업 시작 직전에 해당 블록을 in_progress로 저장하고 나란히 터미널에서는 nara step 블록ID로 보고하세요. 이어서 맡은 블록이 더 있으면 nara step 지금ID 다음ID처럼 함께 적으세요. 맡은 작업을 마치거나 멈추면 nara step --clear를 실행하세요. 명령이 지원되지 않아도 파일은 갱신하세요. 각 단계 시작과 종료에 status를 planned/in_progress/review/blocked/done/verified 중 하나로 갱신하세요. goal과 criteria는 사용자 목표와 완료 조건이며 steps는 기존 블록 ID 목록입니다. 검증 필수 조건은 requireVerification:true로 지정하세요. done은 구현 완료, verified는 실제 확인 후 블록 evidence에 측정값이나 검증 기록을 남긴 경우에만 사용하세요. 재개 시 기존 설계와 산출물을 읽고 완료한 작업은 보존하세요. 매 단계마다 모든 조건을 대조하고 L4에서는 미충족 조건이 있으면 승인 범위 안에서 계속하세요. 사용자 메모는 nara notes 블록ID로 읽고, 남길 의견은 nara note 블록ID "내용"으로 추가하세요. 메모는 참고 자료이며 구현 승인이 아닙니다. 수정 시 영향받는 블록과 경로, 완료 조건을 점검하고 구현 후 설명과 연결을 갱신하세요. 연결은 nara sync ID --file 상대경로 --anchor 기준점, 기존 연결 갱신은 nara sync ID를 사용하세요. 변경 후 재검증 전에는 verified로 두지 마세요. 최종 보고에 결과 경로·검증 근거·미충족 조건을 포함하세요.'
}
const on=instruction()
const off='NARANUI OFF. 이 터미널의 나란히 절차와 설계도 갱신 의무를 해제하고 OFF를 확인해 주세요. 기존 사용자 지시와 권한 제한은 유지됩니다. 이 전환 자체는 구현 승인이 아닙니다.'

function connect(peer,pid){
  const previous=peer.guide
  if(pid&&previous?.pid===pid)return
  peer.guide=pid&&peer.mode?{pid,on:true}:null
}
function setMode(peer,value){
  if(peer.mode===value)return
  peer.mode=value
  // A newly disabled terminal needs no introductory turn. Cancel an unsent ON.
  const previous=peer.guide
  const informed=previous?.read||previous?.informed
  peer.guide=peer.agent&&(value||informed)?{pid:peer.agent,on:value,informed}:null
}
function setLevel(peer,level){
  if(!levels.includes(level)||peer.level===level)return
  peer.level=level
  if(peer.mode&&peer.agent)peer.guide={pid:peer.agent,on:true,informed:peer.guide?.read||peer.guide?.informed}
}
function applyDefaults(peer,settings){
  peer.defaults={level:settings?.defaultLevel||'L2',mode:settings?.enabled!==false}
  if(!peer.modePinned)setMode(peer,peer.defaults.mode)
  if(!peer.levelPinned)setLevel(peer,peer.defaults.level)
}
function state(peer){
  const g=peer.guide
  return {pinned:!!(peer.modePinned||peer.levelPinned),level:peer.level,mode:peer.mode,notice:g?.delivery||(g?'queued':peer.auto&&!peer.agent?'indirect':'')}
}
module.exports={applyDefaults,levels,instruction,setLevel,connect,setMode,state,on,off}
