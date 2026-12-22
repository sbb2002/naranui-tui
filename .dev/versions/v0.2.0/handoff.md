# v0.2.0 인계 기록 · 2026-12-22

14시까지 Claude(t26)가 총괄한다. 설계, 측정, 전체 검증 범위는 [summary.md](summary.md)를 본다.

## 패키지

- dist/NARANUI-0.2.0-win-x64.zip
- SHA-256 `402f10e412b3181e608f722766e387cbacca43a08870de127ab458741d607956`
- 패키지의 앱 파일은 현재 소스와 모두 일치한다. 코드를 바꾸면 다시 만들고 이 값을 갱신한다.
- Codex가 이전에 확인한 해시 `06bffd1a…`는 아래 수정 전 패키지다.

## Codex 검토 이후 변경

| 지적 | 처리 |
|---|---|
| 연결 단절 중 종료 | core.cjs `Session.kill`이 재연결 후 종료를 확인할 때까지 기다린다. main.cjs `leave`는 닫는 중인 탭도 함께 기다리고 8초 안에 확인하지 못하면 취소 또는 그대로 닫기를 묻는다. |
| 붙여넣기와 Enter 사이의 변화 | 차단, 작업 중, 오류 보고와 채널 연결, 해제, 교체 때 `peer.revision`을 올린다. 이후 상태가 되돌아와도 draft로 남긴다. |
| started 오인 | Enter 후 10초 안의 첫 상태 보고만 해당 메시지에 연결한다. |
| 재연결 중복 | `Session.turn`으로 마지막 시도만 세션을 소유한다. 늦게 열린 채널은 닫는다. |
| bridge.key 동시 생성 | 임시 파일을 완성한 뒤 링크로 게시하고 64자리 형식을 확인한다. |

Antigravity 권장에 따라 종료 요청의 중복 등록을 막고, 이미 닫은 탭은 재연결 후 새로 시작하지 않게 했다.

## 사용자 재보고와 수정 · 13시

agy에서 보낸 메시지가 쉬고 있는 Claude에 입력되지 않고 queued, checking으로 남았다.

- 재현한 원인. Done 탭을 클릭해 Idle이 되면 main만 수신 준비를 해제하고 화면은 준비됨으로 남았다. 양쪽이 서로 기다려 복구되지 않았다. v0.1.x에도 있던 문제다. 사용자 화면의 증상과 일치하지만 그 세션에서 같은 순서가 있었는지는 확인하지 못했다.
- main.cjs. Idle과 Done 사이의 변화는 준비 상태를 바꾸지 않는다.
- broker.cjs, workspace.js. 대기 메시지가 있는데 양쪽 판단이 다르면 화면이 다시 검사한다. 다른 원인으로 어긋나도 1초 안팎에 복구한다.
- workspace.js. 복원이나 재연결 화면을 그리는 동안 옛 프롬프트를 작업 완료로 보지 않는다. 묻지 않고 창이 닫힌 시험 실패가 부하 상태에서 한 번 있었다.
- 실제 Claude에 한 번 전송해 전달, started true, 답장, Done까지 확인했다.

## 회신 누락과 수정 · 13시 20분

agy의 요청은 Claude에 제출됐지만 Claude가 자기 화면에만 답하고 회신하지 않았다.

- 원인. 수신 메시지에 회신 방법이 없었다. Claude Code가 쓰는 Git Bash에서는 `nara` 명령도 찾지 못했다.
- broker.cjs. 요청에는 `nara reply 발신자` 안내를 붙인다. `nara reply`로 보낸 회신에는 붙이지 않아 반복 응답을 막는다. 이전 대화로 회신 여부를 추측하던 첫 구현은 Antigravity 지적에 따라 명령으로 구분했다.
- workspace/bridge/nara. Git Bash용 실행 파일이다.
- 실제 agy와 Claude 사이에서 회신을 두 번 확인했다. 한 번은 agy가 `nara wait`로 받았고 한 번은 대기 없이 입력창에 자동 제출됐다. 추가 반복 응답은 없었다.
- 회신은 받은 에이전트가 안내를 따라야 이루어진다. Codex 수신은 확인하지 못했다.

## 주소 표시 · 커밋 0a079de 이후

사용자 요청으로 탭과 전송 기록에 n주소를 항상 표시한다. 같은 이름의 에이전트를 구분하고 전송 기록에서 주소로 검색할 수 있다. 수정 파일은 workspace.js, workspace.css, history.js다. 이 변경은 아직 커밋하지 않았다.

## 검증

- 새 시험 `ending while disconnected`, `a change between paste and Enter`는 수정 전 코드에서 실패하고 현재 통과한다.
- 현재 코드에서 Core 전용 시험 11개, 두 백엔드의 close, delivery, tabs와 Core의 typing, submit, alerts, history, Python 테스트를 통과했다. native의 typing, submit, alerts도 통과했다.
- 최종 코드 회귀 14개 중 13개가 통과했다. Core의 tabs는 다른 시험과 함께 돌린 두 번의 회귀에서 첫 프롬프트를 7초 안에 받지 못해 실패했다. 따로 돌린 4회와 native와 동시에 돌린 4회는 모두 통과했다. 원인은 v0.2.1에서 확인했다. 같은 데이터 폴더를 쓰는 앱이 둘 이상이면 localStorage 잠금을 약 6초 기다린다.
- Antigravity가 전체 변경과 `nara reply`까지의 수정분을 승인했다. 남은 지적은 없다.

## 남은 일

- Codex의 최종 확인. 위 표의 변경만 보면 된다.
- 사용자 확인. 물리 키보드 한글 IME, PC 재부팅.
- tests/workspace.cjs의 숨은 창 렌더러 충돌. v0.1.6부터 재현되며 원인은 찾지 못했다.
- 프로젝트 라이선스 결정. 외부 배포는 별도 요청 전까지 하지 않는다.
- 사용자가 실제 agy와 Claude의 회신을 확인했고 v0.1.7부터 v0.2.0까지 커밋했다.
