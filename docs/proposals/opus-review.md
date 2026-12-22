# Opus 독립 검토 · docs와 examples/gpchan.json

검토 대상: `docs/01-philosophy.md`, `docs/02-design.md`, `docs/03-walkthrough.md`, `examples/gpchan.json`
대조 기준: 로컬 `gpchan-records` 작업 트리. `HEAD = origin/main = a10ec05cd5928e41df360ebec3b91c86bee17d3f`이고 추적 파일 변경은 없다(`git status --untracked-files=no` 결과 없음).
방법: 소스를 읽기 전용으로 대조했다. 대상 프로그램은 실행하지 않았고, 비밀 파일도 열지 않았다. 아래 내용은 모두 정적 분석이다.

## 0. 문제없음으로 확인한 항목

- 03-walkthrough의 GitHub 링크 줄 번호 9곳은 모두 a10ec05와 일치한다. 대상은 `app.js#L163`, `webstudio.py#L149-L171`, `#L76`, `#L55`, `rental.py#L181-L193`, `#L60`, `local_gpu.py#L18-L24`, `song_input.py#L56`, `compose.py#L32`, `sing.py#L65`다.
- 저장소 주소 `sbb2002/gpchan-records`는 origin과 같다.
- gpchan.json의 14개 노드 앵커는 모두 실재하고 유일하다. 물결표 문자열인 `gpu.lock`, `generate_music(`, `function choose(t){`, `$('#create').onsubmit=`도 각각 한 곳에서만 나온다.
- 다음 설명들은 코드와 정확히 일치한다.
  - `select`의 "재개는 실행 ID 접두사 우선": `use_local`에서 `resume.startswith("gpu-")`
  - `store`의 "원격과 대조한 것은 아니다"
  - `library`의 "감상용 사본 폴더를 읽지 않는다"

## 1. 오해를 부르는 경로 (수정 권장)

### 1-1. Mermaid의 `I 감상용 사본 저장 → J 보관함에서 재생` (중요)
`webstudio.library()`가 읽는 것은 `runs/*/results/song`과 `verified.json`뿐이다. `songs/` 사본은 읽지 않는다. 지금 도식은 사본이 있어야 재생할 수 있는 것처럼 읽힌다. gpchan.json의 `library` 설명과도 맞지 않는다.

**수정안**
```mermaid
    G --> J["보관함에서 재생 (runs/ + verified.json)"]
    H --> J
    G -.-> I["감상용 사본 저장 (songs/)"]
    H -.-> I
```

### 1-2. F-001에 작사·편곡 단계가 없다
F-001의 두 경로는 `select`에서 바로 `synth`로 넘어간다. 실제로는 그 사이에 `lyrics` 단계가 반드시 들어간다.
- 로컬: `local_gpu.generate`가 `write_song.py --studio-request`를 실행하고, 이것이 `song_input.direct`와 `compose.arrange`를 호출한다. 에이전트 입력이면 `compose.py --agent`를 실행한다.
- 대여: `rental.py` tasks[1]이 원격에서 같은 스크립트를 실행한다.

03 표의 "작사·편곡" 행에는 이 단계가 있는데 지도에는 없어서 서로 어긋난다.

**수정안**: 노드 하나를 추가하고, 두 경로 모두 `select` 다음에 넣는다(대여 경로는 `select`, `compose`, `synth`, … 순서).
```json
"compose":["작사·편곡","write_song.py","~direct(request,ask)","웹 요청은 가사를 준비하고 마디별 코드와 가이드를 만든다. 에이전트 입력은 compose.py --agent가 가사를 그대로 쓰고 편곡만 한다."]
```

### 1-3. `collect`가 웹에서만 쓰이는 것처럼 보인다
`collect`는 `records.verify(export=True)`에서도 호출된다(`records.py:12`, `:45`). CLI에서 generate, resume, fetch를 해도 감상용 사본이 만들어진다. 지금 F-001은 웹 진입점만 있어서 CLI 사용자가 사본이 생기는 경로를 찾을 수 없다.

**수정안**: F-001에 CLI 경로를 추가한다. `verify` 노드도 새로 만든다.
```json
{"label":"CLI","steps":["launch","lock","dispatch","select","compose","synth","verify","collect"]}
"verify":["CLI 검증","records.py","verify","로컬 파일을 verified.json과 다시 대조하고, 에이전트 가사가 plan.json과 같은지 확인한 뒤 사본을 만든다."]
```

### 1-4. F-002 브라우저 경로의 거절 위치
`accept`의 409는 같은 webstudio 프로세스 안의 `state["busy"]`만 확인한다. 브라우저와 CLI가 동시에 실행하면 409가 아니라 `gpu.lock`에서 걸린다. 브라우저 쪽에서는 `SystemExit("GPU busy…")` 문구가 로그에만 남고, 화면에는 일반 오류인 "작업이 중단됐어요"가 표시된다(`webstudio.work`의 except). 반면 CLI는 `launch`가 마지막 4줄을 RuntimeError로 올리므로 "GPU busy" 문구가 그대로 보인다.

**수정안**: F-002의 `lock` 설명 끝에 한 문장을 덧붙인다. "웹에서는 이 거절이 일반 실패 메시지로 표시되고, CLI에서는 'GPU busy' 문구가 보인다." 03의 "첫 실험에서 얻은 관찰"에도 "사용자가 보는 실패 문구가 다르다"는 사례로 넣을 수 있다.

참고로 잠금 실패 문구가 "another rental job"인데, 로컬 CUDA 작업에도 같은 잠금을 쓴다. 이것은 원본 코드 쪽의 표현 문제라서 NARANUI는 그 사실만 기록하면 된다.

## 2. 근거 주장 점검

### 2-1. `store`와 `receive`가 같은 확인 문구를 쓴다 (F-003 핵심)
두 함수 모두 `SHA256 verified: N files`를 출력한다. webstudio는 이 줄을 보면 출처와 관계없이 "로컬 저장 확인 완료"로 표시한다(`webstudio.py` work). 그런데 근거의 강도는 다르다.
- `receive`: 원격 `sha256sum`과 내려받은 파일을 대조한다.
- `store_manifest`: 로컬 파일의 해시를 자기 자신으로부터 기록할 뿐이다.

F-003 질문의 답이 바로 이 차이다. 노드 설명에 "화면과 로그 문구는 동일하다"를 넣으면 UI에서 근거 등급을 구분해야 하는 이유를 실제 사례로 보여 줄 수 있다.

### 2-2. `records.py verify`의 의미
`verify`는 `verified.json`과 현재 로컬 파일을 다시 비교한다. 로컬 실행에서는 manifest도 같은 파일로 만들었으므로, 저장 이후에 파일이 손상되거나 바뀌지 않았는지만 확인할 수 있다. 생성이 올바르게 됐다는 증거는 아니다. 03의 "미확인 사실 처리" 합격 조건에 이 구분을 예시로 넣을 것을 권한다.

### 2-3. `synth`의 "대여 환경의 실제 파일과 일치하는지는 별도 확인 필요"
방향은 맞지만 확인할 수단이 이미 있다. `rental.package`는 매 실행마다 로컬 `FILES`(sing.py 포함)를 `runs/<tag>/source-*.tar.gz`로 묶어 올리고, 이 묶음은 지우지 않는다. 다만 묶음과 원격에서 풀린 파일의 해시는 `verified.json`에 기록되지 않는다.

**수정안**: "원격 실행 코드는 runs/실행ID/source-*.tar.gz로 보존된다. 해시 기록은 없으므로, 원격에서 풀린 파일과의 일치는 미검증이다."

### 2-4. 기준 리비전과 실행 기록의 대응 (주의)
`a10ec05` 이전에 만든 `runs/` 결과물은 그 당시 작업 트리의 코드로 만들어졌다. 이번 세션 초반에는 작업 트리에 `local_gpu.py`가 없었다. 따라서 실행 기록을 근거로 인용할 때는 해당 run의 `source-*.tar.gz`를 기준으로 삼아야 한다. baseline 커밋과 같다고 가정하면 안 된다. 02-design의 "기준 커밋과 현재 변경 차이" 항목에 "실행 기록마다 실제 소스 스냅샷이 따로 있다"를 추가할 것을 권한다.

## 3. 사소한 사항

- `dispatch` 설명에 예외가 빠져 있다. `--fetch`는 `use_local`을 거치지 않고 항상 SSH 경로로 간다. 로컬 `gpu-` 실행의 fetch는 `records.py`가 rental을 부르지 않고 `verify`로 처리한다(`records.py:93-94`). 설명 끝에 "fetch는 예외"라고 한 줄 넣으면 된다.
- Mermaid의 `B`에는 409 분기만 있다. 403(로컬 Origin 검사)과 400(입력 검증)도 `do_POST`에서 먼저 처리된다. 성공 경로 중심이라고 이미 밝혔으니, 노드 이름을 "요청 검증(400/403)과 서버 상태 확인"으로 바꾸는 정도면 충분하다.
- README의 "Python 3.10 이상"은 NARANUI 자체에는 맞다. 하지만 gpchan-records는 `hashlib.file_digest`를 쓰므로 3.11 이상이 필요하다. 둘을 같은 폴더에 둔다는 안내 옆에 "대상 프로젝트 실행에는 3.11+"를 적으면 혼동을 막을 수 있다.
