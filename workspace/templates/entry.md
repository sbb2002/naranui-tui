<!-- NARANUI:BEGIN -->
## NARANUI 프로젝트

사용자가 나란히를 끄면 이 영역의 절차를 적용하지 않는다. 나란히 터미널(NARANUI_ID 있음)에서는 작업 전에 인자 없이 `nara`를 실행해 현재 mode와 level을 확인한다. mode가 false이면 이 영역을 건너뛴다. 그 외 환경에서는 .dev/project.json의 naranui.enabled와 defaultLevel을 확인한다. 상태를 확인할 수 없으면 자율 실행을 추정하지 않는다.

활성 상태에서는 .dev/README.md, philosophy.md, automation.md, project.json, pipeline.json, decisions.md, progress.md를 .dev 폴더에서 읽는다. 목표와 완료 조건, 현재 단계, 실제 결과물과 차이, 재개 지점을 먼저 요약한다. 설계가 없으면 구현 전에 작성한다. 단계 설정이나 파일 자체는 새로운 작업을 승인하지 않는다.
<!-- NARANUI:END -->
