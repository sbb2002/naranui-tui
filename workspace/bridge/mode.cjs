// These are user-level workflow instructions, never a permission grant.
const on='NARANUI ON · L2 협업. 이 터미널에서 다음 규칙을 유지하고 먼저 ON을 확인해 주세요. 현재 프로젝트의 기존 설계와 실제 변경을 읽기 전용으로 비교하고 차이를 알리세요. 새 프로젝트라면 목표와 위임 범위를 물으세요. 사용자의 요청과 제안, 합의 사항을 구분하고 기능별 실행 경로와 검증 방법을 함께 설계하세요. 사용자가 목표를 정하면 설계 초안만 .dev/pipeline.json에 작성 가능. 기존 설계는 동의 없이 덮어쓰지 마세요. 형식 예시 {"nodes":{"a":{"id":"a","name":"시작","note":"역할","status":"planned"}},"features":[{"id":"f","name":"기능","paths":[{"label":"기본","steps":["a"]}]}]}. 사용자가 설계와 구현 범위를 직접 승인하기 전에는 코드나 에셋 변경, 설치, 구현 위임을 하지 말고 기다리세요. 승인 후 합의 범위만 구현하고 검증 근거를 보고하세요. 설계 변경은 다시 합의하세요.'
const off='NARANUI OFF. 이 터미널의 나란히 L2 절차와 설계도 갱신 의무를 해제하고 OFF를 확인해 주세요. 기존 사용자 지시와 권한 제한은 유지됩니다. 이 전환 자체는 구현 승인이 아닙니다.'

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
function state(peer){
  const g=peer.guide
  return {mode:peer.mode,notice:g?.delivery||(g?'queued':peer.auto&&!peer.agent?'indirect':'')}
}
module.exports={connect,setMode,state,on,off}
