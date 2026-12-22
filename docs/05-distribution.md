# NARANUI Windows x64 패키지

## 실행

압축을 풀고 `NARANUI.exe`를 실행한다. Herdr Core가 들어 있으므로 별도로 설치하지 않는다. 이미 설치한 Herdr가 있어도 서로 영향을 주지 않는다.

- Windows 10 1803 이상, x64
- Python 3와 Node.js가 PATH에 있어야 에이전트 자동 식별과 `nara` 메시지를 쓸 수 있다. 없어도 터미널은 동작한다.
- NARANUI.exe는 서명되지 않아 Windows가 경고할 수 있다.

## 업데이트와 삭제

유지한 터미널이 있으면 이 폴더의 herdr-core.exe가 계속 실행되어 파일을 바꿀 수 없다. 해당 프로젝트를 다시 열고 창을 닫을 때 **모두 종료**를 선택한 뒤 폴더를 교체하거나 삭제한다. 설정과 세션 자료는 `%APPDATA%\naranui`에 있다.

## 라이선스

NARANUI 자체의 라이선스는 아직 정하지 않았다. 정하기 전에는 외부에 배포하지 않는다. 포함된 제3자 소프트웨어는 THIRD-PARTY-NOTICES.md에 정리했다. 재배포할 때 이 파일과 원문을 함께 제공한다.

## 만들기

저장소에서 `npm ci` 후 실행한다.

```powershell
python scripts/package.py build
```

고정된 버전의 Herdr Core를 공식 배포 주소에서 받아 압축 파일과 내부 파일의 SHA-256을 확인한다. 하나라도 다르면 중단한다. 결과는 dist 폴더에 생기며 같은 입력에서 같은 zip이 나온다. 패키지 안의 SHA256SUMS로 각 파일을 확인할 수 있다. 버전을 올릴 때는 `scripts/package.py`의 버전과 해시, 고지 문서, 호환 시험을 함께 갱신한다.
