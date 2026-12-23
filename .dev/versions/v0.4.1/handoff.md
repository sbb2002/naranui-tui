# v0.4.1 인계 기록 · 2026-12-23

다른 PC의 새 세션에서 Claude, Codex, Antigravity가 이어서 작업한다. 시작할 때 이 문서와 [개발 철학](../../../docs/01-philosophy.md), [AGENTS.md](../../../AGENTS.md)를 읽는다.

## 현재 상태

- v0.4.1의 모든 변경이 main에 있다. Codex가 검토하고 자신의 수정(b9cfd87)을 포함하는 조건으로 머지에 동의했다.
- Codex와 Antigravity에게 각각 인계 사항을 물었다. 두 모델 모두 진행 중이거나 커밋하지 않은 작업이 없다고 답했다.
- v0.4.1 배포본은 만들지 않았다. 사용자는 Workspace.cmd로 소스를 실행해 확인했다.
- 사용자는 마지막 코멘트 2건(전체보기 흐름도, 메뉴바 좌상단)의 결과를 아직 보지 않았다. **다음 세션은 이 확인부터 받는다.**

## 새 PC에서 시작

1. Windows x64, Node.js, Python 3.10 이상이 필요하다. 이전 PC에서는 Node 24와 Python 3.13을 썼다.
2. 저장소를 받고 Workspace.cmd를 실행한다. 첫 실행에서 npm 패키지와 Herdr Core를 내려받는다.
3. 전체 테스트는 `npm test`다. 화면 테스트 design-ui, flow-ui, review-ui, launcher-ui와 sync는 포함되지 않으므로 `node tests/이름.cjs`로 따로 실행한다. 화면 테스트에는 Chrome이 필요하다. Python 테스트는 `python -m unittest tests.test_agents tests.test_explorer`다.
4. 이전 PC의 앱 세션, 설정, 비교 기준(`%APPDATA%\naranui`)과 `.dev/local`은 옮기지 않았다. 이어가는 데 필요하지 않다.
5. 실험 프로젝트 blender-example은 사용자가 별도 저장소에 올렸다. 주소는 사용자에게 묻는다.

## v0.4.1에서 바뀐 것

| 영역 | 내용 | 주요 파일 |
|---|---|---|
| 메모 | `.dev/notes.json`에 저장. 에이전트는 `nara notes ID`로 읽고 `nara note ID "내용"`으로 추가. 수정과 삭제는 사용자만 한다. 2 MB를 넘거나 읽을 수 없는 파일은 덮어쓰지 않는다. | workspace/notes.cjs, bridge/broker.cjs |
| 전체보기 | 사용자 스케치 구조. 기본 상자 아래 마름모에서 종료로 내려가거나 곡선을 타고 다음 상자의 맨 위로 들어간다. 가로 화면은 눕혀 그린다. | prototypes/neon/index.html |
| 화면 이동 | 자동 맞춤, 이동, 확대. 메뉴바는 왼쪽 위이고 평소 반투명하다. | 같음 |
| 상태 표시 | 상태색 블록, 작업 중인 탭, `COMPLETE` 아래 충족 수/전체 수, 조건을 탭 하나에만 배정 | 같음 |
| 팝업 | 세로 화면에서 상세와 변경 사항을 끌어 늘리고 내린다. | 같음 |
| 설계도 형식 | 선택 항목 `path.role`, `path.when`, `criterion.feature`. 없으면 추정한다. | prototypes/neon/pipeline.js |
| 초점 | 설정을 닫으면 입력이 터미널로 돌아간다. | workspace/workspace.js |
| 복구한 수정 | cmd와 Git Bash 폴더 추적, 창별 캐시 분리. v0.2.2부터 v0.4.0까지의 배포본에는 없다. | workspace/main.cjs |

앱과 설계도 화면은 메시지로 통신한다. 앱은 `{notes}`, `{activity}`, `{notice}`를 보내고 화면은 `{action:'note'|'history'|'editBlock'|'baseline'}`을 보낸다. 전체보기의 `.route[data-path-index]` 수는 경로 수와 같다.

## 남은 일

확정한 다음 버전 계획은 없다. 아래는 후보이며 사용자와 우선순위를 정한다.

1. 실제 Claude가 `nara notes`로 메모를 읽고 패치하는 과정 확인. 명령 자체는 앱 터미널에서 검증했다.
2. 턴별 작업 요약 채팅. 사용자가 기대한 기능이지만 구현된 적이 없다. 지금은 에이전트 사이의 전송 기록만 있다.
3. 작은 가로 화면의 전체보기. 1000×480에서 63%로 줄어 글자가 작다.
4. 이 저장소의 `.dev/pipeline.json`은 v0.2.1 시점이라 앱에서 코드 변경 경고가 나온다. 내용을 검토한 뒤 `nara sync ID`로 갱신한다.
5. 배포본. `python scripts/package.py build`로 만든다.
6. 라이선스. 사용자는 Herdr와 같은 Apache-2.0을 고를 예정이지만 확정하지 않았다. 확정하면 LICENSE와 docs/05-distribution.md를 고친다.

## 협업 메모

- v0.4.1에서는 Claude가 앱과 데이터, Antigravity가 설계도 화면, Codex가 검토와 저장 결함 수정을 맡았다. 상대가 작업 중인 파일은 직접 고치지 않고 메시지로 요청했다.
- 이전 PC의 Codex는 권한 오류로 `hc send` 회신에 두 번 실패한 뒤 세 번째에 성공했다. 원인은 확인하지 못했다. 회신이 없으면 Codex 화면을 확인하거나 파일로 답을 받는다.
- 요구 사항은 요약하지 말고 사용자 문장을 그대로 전달한다. `COMPLETE A/B`를 줄여 전했다가 경로 A와 B로 잘못 구현된 적이 있다.
