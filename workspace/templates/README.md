# 나란히 프로젝트 안내

## 시작과 재개

1. project.json에서 제약과 기본 단계를 확인하고 automation.md와 philosophy.md를 읽는다. 터미널별 설정과 사용자가 직접 지정한 범위를 확인한다.
2. decisions.md와 progress.md를 읽고 pipeline.json 및 실제 파일을 대조한다. 진행 중인 다른 작업자의 변경을 보존한다. 목표가 없으면 먼저 묻는다.
3. 요구사항이 정리되면 **구현 전에** pipeline.json에 최종 산출물(goal), 완료 조건(criteria), 기능별 경로(features)와 블록(nodes)을 작성한다. 최초의 요구사항 확인 블록을 실제 설계로 구체화한다. 구현 시작 시점은 자동화 단계와 승인 범위를 따른다.
4. 블록을 시작할 때 in_progress로 표시하고 종료 또는 중단 즉시 상태와 note를 갱신한다. 설계 변경과 이유는 decisions.md에, 종료·중단·인수인계 때는 작업 내역과 다음 행동을 progress.md에 추가한다. 버전별 기록은 versions/ 아래에 둔다.

## 실시간 작업 표시

블록을 시작하기 직전에 해당 status를 in_progress로 저장한다. 나란히 터미널에서는 실제 ID로 `nara step search`처럼 즉시 보고한다. 이어서 맡은 블록이 있으면 `nara step search result`처럼 뒤에 적는다. 단계 변경 시 새 ID를 보고하고 완료·중단 시 파일 상태를 갱신한 뒤 `nara step --clear`를 실행한다. 명령이 없는 이전 터미널에서도 파일 갱신은 유지한다.

## 블록 메모

사용자가 설계도에 남긴 메모는 .dev/notes.json에 저장된다. `nara notes search`로 읽고 `nara note search "확인한 내용"`으로 의견을 추가한다. 메모는 참고 자료이며 구현 승인이 아니다. 파일을 직접 고치지 않는다.

## 설계도 형식

UTF-8 JSON으로 작성하고 공통 뷰어를 사용한다. 아래 예시는 새 설계의 최소 단위다. 기존 프로젝트의 항목을 일괄 교체하지 않는다.

```json
{
  "$schema": "./pipeline.schema.json",
  "goal": "검색 화면에서 자료 찾기",
  "criteria": [{"label":"검색 결과 확인","steps":["search"],"requireVerification":true}],
  "nodes": {"search":{"id":"search","name":"자료 검색","note":"검색어를 받아 일치하는 자료를 돌려준다","status":"planned"}},
  "features": [{"id":"find","name":"검색","paths":[{"label":"기본","steps":["search"]}]}]
}
```

- nodes의 키와 id는 일치해야 한다. steps에는 존재하는 블록 ID를 실행 순서대로 넣는다. 실패·재시도 경로는 paths에 추가한다. 코드 위치를 제공할 때만 file, anchor, start, end, digest를 모두 기록한다. digest는 소문자 SHA-256이다.
- planned 예정, in_progress 구현 중, review 검토 대기, blocked 차단, done 구현 완료, verified 검증 보고. review와 blocked에는 필요한 결정과 차단 이유를 적는다.
- 상황별 경로에는 선택 항목 `"role":"fallback"`과 갈라지는 조건 `"when":"저사양일 때"`를, 완료 조건에는 해당 기능의 id를 `"feature":"find"`처럼 적을 수 있다. 생략하면 앱이 블록 순서로 추정한다.
- 조건의 모든 블록이 done 또는 근거가 있는 verified이면 충족된다. requireVerification이 true이면 모두 verified여야 한다. verified의 evidence 문자열에는 실행 방법과 실제 결과, 기록 위치를 남긴다. 측정하지 않은 값은 미확인으로 남긴다.
- 편집기에서 pipeline.schema.json을 연결한다. 앱도 내장 스키마와 블록 참조를 검사한다. 오류가 나면 표시된 필드부터 수정한다.
- 최종 보고 전 모든 조건을 대조한다. 미충족 항목과 검증 한계, 결과물 경로와 사용법을 보고한다. 중간 이미지나 데모를 최종 목표와 혼동하지 않는다.

## 구현 이후의 수정

기존 블록 ID를 유지한다. 요청을 받으면 대상 블록과 연결된 경로, 완료 조건을 확인하고 현재 자동화 단계의 승인 범위에 따라 수정한다. 시작할 때 `nara step ID`로 알리고(맡은 블록이 여럿이면 `nara step 지금ID 다음ID`) 종료할 때 `nara step --clear`를 실행한다. 구현이 바뀌면 설명과 흐름을 함께 갱신하고 변경 이유와 확인 결과를 .dev/progress.md에 남긴다.

- 나란히 ON 상태에서 프로젝트 안에서 실행한다. 예를 들어 `nara sync walk --file web/walk.js --anchor "~function createWalker" --note "방향키로 산책 속도를 바꾼다"`로 연결한다. walk는 실제 블록 ID로 바꾼다.
- 기준점을 생략하면 파일 전체를 비교한다. Python은 함수 이름이나 클래스.메서드를 사용할 수 있다. ~문자열은 유일하게 일치하는 줄과 앞 2줄, 뒤 3줄만 검사한다. 넓은 범위가 필요하면 파일 전체를 선택한다. 프로젝트 내 2 MB 이하의 지원 소스 파일만 연결한다.
- 다음 수정 때는 변경 내용을 검토하고 `nara sync walk`로 연결 위치와 해시를 갱신한다. 연결 대상이나 코드가 달라지면 이전 evidence가 지워지고 verified는 done이 된다. 검증 후 새 근거를 기록한다. 명령을 사용할 수 없으면 직접 설명과 상태를 갱신하고 미연결 항목을 보고한다.
