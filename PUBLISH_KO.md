# AI Team Studio GitHub 및 크롬 웹 스토어 공개 가이드

이 패키지에는 최신 확장 프로그램(`v1.2.0`) 파일이 `extension/` 폴더에 포함되어 있으며, GitHub Pages용 `docs/`(홈페이지 및 개인정보처리방침)와 오픈소스 필수 문서가 함께 구성되어 있습니다.

## 1. GitHub 저장소 업로드
1. `AI-Team-Studio-v1.2.0-open-source.zip` 압축을 풉니다.
2. 폴더 안에 `docs`, `extension`, `.gitignore`, `LICENSE`, `README.md`, `THIRD_PARTY_NOTICES.md`, `PUBLISH_KO.md`가 모두 있는지 확인합니다.
3. GitHub 저장소(`https://github.com/imsam0903-hub/AI-Team-Studio`)로 이동합니다.
   - 기존에 잘못 올라간 `AI-Team-Sutduio-public-upd...` 파일이 있다면 삭제해 정리하는 것을 권장합니다.
4. `Add file` -> `Upload files`를 클릭합니다.
5. 압축을 푼 폴더 내부의 모든 파일/폴더를 `Ctrl+A`로 전체 선택한 뒤 업로드 화면에 드래그합니다.
6. **Commit changes**를 클릭합니다.

## 2. GitHub Pages 활성화 (홈페이지 & 개인정보처리방침)
1. 저장소 상단 **Settings** -> 왼쪽 메뉴 **Pages**로 이동합니다.
2. **Build and deployment** -> **Source**에서 `Deploy from a branch`를 선택합니다.
3. **Branch**를 `main`, 폴더를 `/docs`로 선택한 뒤 **Save**를 누릅니다.
4. 1~2분 후 아래 URL이 활성화됩니다:
   - 홈페이지: `https://imsam0903-hub.github.io/AI-Team-Studio/`
   - 개인정보처리방침: `https://imsam0903-hub.github.io/AI-Team-Studio/privacy.html`

## 3. 크롬 웹 스토어 등록 및 패키지 기준
- **홈페이지 URL**: `https://imsam0903-hub.github.io/AI-Team-Studio/`
- **개인정보처리방침 URL**: `https://imsam0903-hub.github.io/AI-Team-Studio/privacy.html`
- **스토어 업로드용 ZIP**: `extension/` 내부 파일만 압축한 `AI-Team-Studio-v1.2.0-public.zip`을 사용합니다.
- **권한 동기화 기준**: 일반 배포본(`AI-Team-Studio-v1.2.0-public.zip`)과 공개소스(`AI-Team-Studio-v1.2.0-open-source.zip`)는 불필요한 권한(`activeTab`, `scripting`)을 제거한 최소 권한 `manifest.json`을 동일하게 사용합니다.
