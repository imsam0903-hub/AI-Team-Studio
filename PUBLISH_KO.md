# AI Team Studio v1.4.0 공개 및 배포 안내

이 저장소는 AI Team Studio v1.4.0의 전체 공개 소스와 Chrome 확장 프로그램 파일을 관리합니다.

## 배포 파일
- 설치용 패키지: `AI-Team-Studio-v1.4.0-install.zip`
- 전체 공개 소스: `AI-Team-Studio-v1.4.0-source.zip`
- 확장 프로그램 폴더: `extension/`
- 홈페이지: https://imsam0903-hub.github.io/AI-Team-Studio/
- 개인정보처리방침: https://imsam0903-hub.github.io/AI-Team-Studio/privacy.html

## GitHub Release
`v1.4.0` 태그를 푸시하면 GitHub Actions가 설치용 ZIP, 공개 소스 ZIP 및 SHA-256 체크섬을 Release에 첨부합니다. 기존 태그와 이전 Release는 유지합니다.

## Chrome 웹 스토어 제출
Release의 `AI-Team-Studio-v1.4.0-install.zip`을 Chrome 웹 스토어 개발자 대시보드에 제출합니다. 공개 소스 ZIP은 소스 공개 및 검토용이며 설치용 ZIP과 구분합니다.

## 개발자 모드 테스트
Chrome의 `chrome://extensions`에서 개발자 모드를 켜고 `extension/` 폴더를 압축해제된 확장 프로그램으로 불러옵니다.
