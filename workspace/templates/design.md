# 설계도 작성과 연결

pipeline.json을 쓰거나 고칠 때 읽는다.

## 형식

UTF-8 JSON으로 작성하고 공통 뷰어를 사용한다. HTML은 만들지 않는다. 아래 예시는 새 설계의 최소 단위다. 기존 프로젝트의 항목을 일괄 교체하지 않는다.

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
- planned 예정, in_progress 작업 중, review 검토 대기, blocked 중단, done 완료, verified 검증 완료. review와 blocked에는 필요한 결정과 차단 이유를 적는다.
- 경로가 갈라지면 어떤 조건에서 그 길로 가는지 경로마다 `"when":"검색 결과가 없을 때"`처럼 적는다. 사용자가 분기를 누르면 이 문장이 보인다. 앱은 steps를 비교해 갈라지는 곳에 분기를, 다시 만나는 곳에 합류선을 그리므로 갈라지기 전과 합류한 뒤의 단계도 같은 블록 ID로 모두 적는다. 앞 단계로 돌아가는 재시도는 `["check","input","check"]`처럼 되짚어 적는다.
- `"role":"fallback"`은 앞의 방법이 실패했을 때 대신 쓰는 경로에만 붙인다. 기기나 입력에 따라 나뉘는 길은 폴백이 아니다. 함께 쓰는 블록이 없는 흐름은 다른 기능으로 나눈다.
- 완료 조건에는 해당 기능의 id를 `"feature":"find"`처럼 적을 수 있다. 생략하면 앱이 블록 순서로 추정한다.
- 조건의 모든 블록이 done 또는 근거가 있는 verified이면 충족된다. requireVerification이 true이면 모두 verified여야 한다. verified의 evidence 문자열에는 실행 방법과 실제 결과, 기록 위치를 남긴다. 측정하지 않은 값은 미확인으로 남긴다.
- 편집기에서 pipeline.schema.json을 연결한다. 앱도 내장 스키마와 블록 참조를 검사한다. 오류가 나면 표시된 필드부터 수정한다.

## 코드 연결과 구현 이후의 수정

기존 블록 ID를 유지한다. 요청을 받으면 대상 블록과 연결된 경로, 완료 조건을 확인하고 현재 자동화 단계의 승인 범위에 따라 수정한다. 구현이 바뀌면 설명과 흐름을 함께 갱신하고 변경 이유와 확인 결과를 .dev/progress.md에 남긴다.

- 나란히 ON 상태에서 프로젝트 안에서 실행한다. 예를 들어 `nara sync walk --file web/walk.js --anchor "~function createWalker" --note "방향키로 산책 속도를 바꾼다"`로 연결한다. walk는 실제 블록 ID로 바꾼다.
- 기준점을 생략하면 파일 전체를 비교한다. Python은 함수 이름이나 클래스.메서드를 사용할 수 있다. ~문자열은 유일하게 일치하는 줄과 앞 2줄, 뒤 3줄만 검사한다. 넓은 범위가 필요하면 파일 전체를 선택한다. 프로젝트 내 2 MB 이하의 지원 소스 파일만 연결한다.
- 다음 수정 때는 변경 내용을 검토하고 `nara sync walk`로 연결 위치와 해시를 갱신한다. 연결 대상이나 코드가 달라지면 이전 evidence가 지워지고 verified는 done이 된다. 검증 후 새 근거를 기록한다. 명령을 사용할 수 없으면 직접 설명과 상태를 갱신하고 미연결 항목을 보고한다.
