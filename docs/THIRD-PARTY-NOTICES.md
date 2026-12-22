# 제3자 소프트웨어 고지

패키지에 포함된 소프트웨어와 원문 위치다. 경로는 패키지 최상위 폴더 기준이다.

| 구성 요소 | 버전 | 라이선스 | 원문 |
|---|---|---|---|
| Herdr Core | 0.1.23 | Apache-2.0 | `resources/app/vendor/herdr-core/LICENSE` |
| Herdr Core에 포함된 소프트웨어 | | 개별 라이선스 | `resources/app/vendor/herdr-core/THIRD-PARTY-NOTICES/herdr-core.txt` |
| Microsoft ConPTY | Herdr Core 0.1.23에 포함 | MIT | `resources/app/vendor/herdr-core/THIRD-PARTY-NOTICES/`의 ConPTY LICENSE와 NOTICE |
| Electron | 45.8.2 | MIT | `LICENSE.electron.txt` |
| Chromium, Node.js 등 Electron 구성 요소 | | 개별 라이선스 | `LICENSES.chromium.html` |
| @lydell/node-pty | 1.2.0-beta.19 | MIT | `resources/app/node_modules/@lydell/node-pty/LICENSE` |
| @xterm/xterm, @xterm/addon-fit | 6.0.0, 0.11.0 | MIT | 각 패키지 폴더의 LICENSE |

Herdr Core는 <https://releases.herdr.dev/core/0.1.23/>의 공식 Windows x64 배포물을 수정 없이 포함한다. 소스는 <https://github.com/herdrdev/herdr-core/tree/v0.1.23>에 있다. 해당 소스와 배포물에는 별도의 최상위 NOTICE 파일이 없다. `herdr-core.exe --licenses`는 위 herdr-core.txt와 같은 내용을 출력한다.
