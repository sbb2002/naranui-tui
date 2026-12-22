# v0.1.5 · 작업 명세와 검증 명세

범위는 Claude와 Codex가 합의하고 사용자가 승인했다. 구현 Haiku 5.5 · 명세와 검수 Claude · 교차검증 Codex.

## 작업 명세

### W1 자동 제출 보호 · broker.cjs, main.cjs, workspace.js
- 문제: `flush()`는 붙여넣고 350ms 뒤 state와 revision만 확인한다. 그 사이 선택 메뉴가 떠도 둘 다 변하지 않아 Enter가 메뉴에 들어간다.
- `inspectPrompt()`의 에이전트 분기에서 `choice`가 참이면 `host.shell('menu',id)`를 보낸다.
- main은 `menu`를 받으면 `peer.ready=false`, `peer.menus++`. `menus`는 `register()`에서 0으로 시작한다.
- `flush()`는 붙여넣기 전에 `menus`를 기억하고 Enter 직전에 값이 다르면 제출하지 않는다. 전송 기록은 `draft`(입력 확인 필요)로 남는다.
- `ready=0`은 취소 조건으로 쓰지 않는다. 정상 붙여넣기에서도 발생한다.

### W2 창 닫기 확인 · main.cjs
- `win.on('close')`에서 state 또는 override가 running/needs인 peer를 센다. 없으면 그대로 닫는다.
- 있으면 `preventDefault()` 후 `dialog.showMessageBox(win, …)`을 한 번만 연다. 버튼은 `['취소','종료']`, 기본값과 Esc는 취소. 열려 있는 동안 다시 닫아도 중복으로 띄우지 않는다.
- 종료(응답 1)일 때만 실제로 닫는다. 취소하면 셸을 유지하고 다음 닫기에서 다시 묻는다.

### W3 상태 점 구분 · workspace.css
- Running은 속이 빈 링, Done은 채운 점. 색과 점멸, 동작 줄이기 규칙은 유지한다.

### W4 Needs you · Error 알림 · workspace.js, preload.cjs, main.cjs
- 유효 상태(`override||status`)가 needs/error로 바뀌고 1초 뒤에도 같으며, 그때 창에 포커스가 없거나(`document.hasFocus()`) 해당 터미널이 숨겨져 있으면 `host.shell('alert',id,상태,이름)`을 보낸다.
- 전환 하나에 최대 한 번. 1초 안에 상태가 바뀌면 취소한다. 닫은 탭은 알리지 않는다.
- main은 Electron `Notification`을 띄운다. 제목 `이름 · 확인 필요` 또는 `이름 · 오류`, 본문 `프로젝트 폴더 이름 · n번호`. 비정상 종료한 셸도 알릴 수 있어야 한다. 탭마다 알림은 하나만 유지하고 이전 것은 닫는다.
- 클릭하면 창을 복원하고 포커스한 뒤 `reveal` 이벤트로 해당 탭을 선택한다. 이미 닫힌 탭이면 창만 앞으로 가져온다.

### 제외
Done 알림, 상태 요약 목록, 전용 이동 단축키, 터미널 확대, 실행 메뉴, 배치 복원, 검색. 새 패키지, 테스트 전용 우회 코드.

## 검증 명세

| ID | 기준 | 방법 |
|---|---|---|
| V1 | 붙여넣기 직후 메뉴가 뜨면 Enter가 가지 않고 기록이 draft | tests/submit.cjs · 수정 전 실패 확인 |
| V2 | 정상 메시지는 계속 자동 제출 | tests/delivery.cjs |
| V3 | 실행 중 닫기 → 확인 한 번, 연속 닫기에도 중복 없음, 취소하면 셸 유지, 종료하면 앱 종료 | tests/close.cjs |
| V4 | 대기 중 닫기 → 묻지 않고 종료 | tests/close.cjs |
| V5 | Running은 투명한 링, Done은 채운 점 | tests/tabs.cjs |
| V6 | 숨은 탭 needs/error 알림 한 번, 보고 있는 탭과 1초 미만 전환과 Done은 알림 없음, 클릭하면 탭 이동 | tests/alerts.cjs |
| V7 | 기존 동작 유지 | bridge, workspace, Python 테스트 |
| V8 | Windows에서 실제 알림이 표시됨 | Notification의 show/failed 이벤트 실측 |
| V9 | 독립 코드 검토 | Codex 교차검증 |

남는 한계: 화면 문구로 메뉴를 판정하므로 알려지지 않은 문구의 메뉴와 확인 직후 수 ms 안에 뜬 메뉴는 막지 못한다.
