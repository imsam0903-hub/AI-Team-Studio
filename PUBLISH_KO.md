# AI Team Studio GitHub 및 크롬 웹 스토어 공개 가이드

이 저장소는 AI Team Studio v1.4.0의 공개 소스와 GitHub Pages 문서를 관리합니다.

## 1. GitHub 소스 관리
- 공개 소스는 저장소 루트의 `extension/`, `docs/`, `README.md`, `LICENSE`, `THIRD_PARTY_NOTICES.md` 등으로 관리합니다.
- `.gitignore`는 ZIP을 기본 제외하되, 버전이 지정된 공개 ZIP 파일명은 예외 처리합니다.
- GitHub Actions가 `main` 브랜치의 소스를 기준으로 설치용 ZIP과 전체 공개 소스 ZIP을 생성합니다.
- 생성된 ZIP과 SHA-256 체크섬은 GitHub Release에 자동 첨부됩니다. ZIP을 로컬 저장소에 수동으로 커밋할 필요가 없습니다.

## 2. GitHub Pages 활성화
1. 저장소 상단 **Settings** -> **Pages**로 이동합니다.
2. **Build and deployment** -> **Source**에서 `Deploy from a branch`를 선택합니다.
3. **Branch**를 `main`, 폴더를 `/docs`로 선택한 뒤 **Save**를 누릅니다.
4. 다음 주소에서 공개 페이지를 확인합니다.
   - 홈페이지: https://imsam0903-hub.github.io/AI-Team-Studio/
   - 개인정보처리방침: https://imsam0903-hub.github.io/AI-Team-Studio/privacy.html

## 3. Chrome 웹 스토어 제출
- 홈페이지 URL: https://imsam0903-hub.github.io/AI-Team-Studio/
- 개인정보처리방침 URL: https://imsam0903-hub.github.io/AI-Team-Studio/privacy.html
- 웹 스토어 제출 파일: GitHub Release에 첨부되는 `AI-Team-Studio-v1.4.0-public.zip`
- 공개 소스 파일: GitHub Release에 첨부되는 `AI-Team-Studio-v1.4.0-open-source.zip`
- 두 ZIP의 확장 프로그램 파일은 저장소의 `extension/`을 기준으로 생성합니다.

## 4. 로컬 개인 설정 보호
개인 설정 파일은 저장소에 커밋하지 않습니다. 예시 파일인 `extension/config/personal.example.json`만 공개하며 실제 개인 설정은 사용자 PC에 보관합니다.
