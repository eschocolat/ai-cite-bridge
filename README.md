# AI Cite Bridge — AI 리서치 인용 → Zotero / BibTeX / RIS (Chrome MV3)

Perplexity · ChatGPT · Gemini 답변의 **출처(인용) 목록을 통째로 추출**하고, **Crossref · OpenAlex로 DOI·메타데이터를 검증**해
**BibTeX(.bib) · RIS(.ris, Zotero/EndNote) · CSL-JSON(.json)** 으로 내보내는 Chrome Extension Manifest V3 MVP입니다.

`downloads/side-income-action-plan-2026-12-17.md` §3.2 「후보 1 — AI 리서치 인용 → Zotero / BibTeX / RIS」 구현체.

- 버전: **0.1.0**
- 확장 루트: `src/` (빌드 산출물: `dist/ai-cite-bridge/`, 스토어 업로드 ZIP: `dist/releases/ai-cite-bridge-v0.1.0.zip`)
- UI 언어: 영어 (글로벌 스토어 판매 기준) / 문서: 한국어
- 권한: `activeTab`, `storage`, `scripting` **3개만** (host_permissions·content_scripts·background 없음)

---

## 1. 한눈에 보는 기능

| 기능 | 구현 |
|---|---|
| 소스 추출 | `src/content/content.js` + `src/lib/site-adapters.js` — Perplexity/ChatGPT/Gemini 전용 셀렉터 **+** "Sources/Citations/References/출처" 제목 블록 탐지 **+** 답변 컨테이너 **+** 최후 폴백(body 외부 링크) 4단계 휴리스틱. DOM 클래스가 바뀌어도 동작하도록 특정 클래스명에 의존하지 않음 |
| 정규화·중복 제거 | `src/lib/extractor-core.js` — 추적 파라미터(`utm_*`, `fbclid`, `gclid`…) 제거, `www.` 제거, Google/Bing/DuckDuckGo/Facebook/Yahoo 리다이렉트 언래핑, URL·DOI 기준 중복 제거, 인용 번호 순 정렬 |
| DOI/서지 검증 | `src/lib/verify.js` — DOI 있으면 Crossref `works/{doi}` → (404/실패 시) OpenAlex `works/https://doi.org/{doi}`. DOI 없으면 제목으로 OpenAlex search → Crossref `query.bibliographic` 순 폴백. 제목 유사도 0.85↑ `Verified`, 0.62↑ `Likely match`, 그 외 `Web page` |
| 중복 병합 | 같은 DOI로 검증된 서로 다른 URL(예: `nature.com/...` + `doi.org/...`)을 검증 후 1건으로 병합 |
| 캐시 | 검증 결과 30일 캐시(`chrome.storage.local`, `acb.cache.*`) — 같은 논문 재조회 시 API 호출 0회 |
| 내보내기 | `src/lib/exporters.js` — BibTeX(특수문자 이스케이프, 인용키 `저자연도제목단어` + 중복 시 a/b, `@article/@inproceedings/@incollection/@book/@techreport/@phdthesis/@misc`), RIS(CRLF, `TY/TI/AU/PY/DA/JO/T2/VL/IS/SP/EP/PB/DO/UR/AB/Y2/ER`), CSL-JSON |
| Popup UI | `src/popup/` — 추출 목록·체크박스·검증 배지(✓ Verified / ≈ NN% match / Web page / Retry / Pro 잠금), 전체 선택, 형식 탭, Copy/Download, 무료 5건 제한 배너, Pro 라이선스 키 입력 패널, `Get Pro License ($19)` 체크아웃 링크, 토스트 |
| 무료/Pro | 무료: 스레드당 **5건**까지 선택·내보내기. Pro: **Polar 라이선스 키**를 공개 License API(`activate`/`validate`/`deactivate`)로 활성화·검증하며 활성화 라벨은 `AI Cite Bridge Chrome`, 활성화 ID를 키와 함께 저장. 오프라인 데모 키(`ACB1-XXXX-XXXX-XXXX-CCCC`)는 로컬 체크섬으로 계속 동작 |
| 테스트 | Node 내장 테스트 러너 76개 (파서·휴리스틱·포매터·검증·라이선스·매니페스트 + jsdom 팝업 통합 테스트) |

---

## 2. 디렉터리 구조

```
projects/ai-cite-bridge/
├── README.md                  ← 이 문서
├── STORE_LISTING.md           ← Chrome Web Store 등록 문구·권한 사유·제출 체크리스트
├── PRIVACY.md                 ← 개인정보처리방침(스토어에 URL로 제출)
├── package.json               ← npm scripts (test, package, icons, keygen), devDependency: jsdom
├── src/                       ← 확장 프로그램 루트 (그대로 "압축해제된 확장 프로그램 로드" 가능)
│   ├── manifest.json          ← MV3, 최소 권한
│   ├── lib/
│   │   ├── extractor-core.js  ← 순수 헬퍼(URL/DOI 정규화, 중복 제거) UMD
│   │   ├── site-adapters.js   ← Perplexity/ChatGPT/Gemini DOM 추출기 UMD
│   │   ├── verify.js          ← Crossref/OpenAlex 검증·유사도·캐시 키·중복 병합 UMD
│   │   ├── exporters.js       ← BibTeX / RIS / CSL-JSON 포매터 UMD
│   │   ├── config.js          ← 배포 설정 (체크아웃 URL `CHECKOUT_URL` 한 곳)
│   │   └── license.js         ← 무료 5건 제한 + Polar License API / 오프라인 데모 키 UMD
│   ├── content/content.js     ← activeTab 주입 엔트리(추출 결과를 반환)
│   ├── popup/popup.html|css|js
│   └── icons/icon{16,32,48,128}.png
├── test/
│   ├── fixtures/              ← Perplexity/ChatGPT/Gemini HTML + 실제 Crossref/OpenAlex 응답(트림)
│   ├── helpers.js
│   ├── extractor-core.test.js
│   ├── site-adapters.test.js
│   ├── exporters.test.js
│   ├── verify.test.js
│   ├── license.test.js
│   ├── manifest.test.js
│   └── popup.smoke.test.js    ← jsdom + chrome API mock 으로 팝업 전체 플로우 검증
├── scripts/
│   ├── package.py             ← dist/ 빌드 + 스토어 ZIP + sha256
│   ├── make-icons.py          ← 아이콘 세트 생성 (PIL)
│   └── generate-license-key.cjs ← Pro 키 생성/검증 CLI (판매자용)
├── store/screenshots/         ← 1280×800 스토어 스크린샷 2장
└── dist/                      ← 빌드 산출물 (package.py 실행 결과)
    ├── ai-cite-bridge/        ← 크롬 "압축해제된 확장 프로그램을 로드"용
    └── releases/ai-cite-bridge-v0.1.0.zip  ← Chrome Web Store 업로드용 ZIP
```

> 모듈은 전부 UMD 스타일(브라우저에선 `globalThis.AiCiteBridge.*`, Node 테스트에선 `require`)이라 **번들러·빌드 스텝 없이**
> `src/`를 그대로 크롬에 로드해도 되고 `node --test`로 같은 파일을 그대로 테스트합니다.

---

## 3. 크롬에서 바로 테스트하는 방법

### 3-1. 설치 (30초)

1. Chrome 주소창에 `chrome://extensions` 입력 → 오른쪽 위 **개발자 모드** 켜기
2. **압축해제된 확장 프로그램을 로드** 클릭 → 폴더 선택: `projects/ai-cite-bridge/dist/ai-cite-bridge`
   - (`dist/` 없이 바로 테스트하려면 `projects/ai-cite-bridge/src`를 선택해도 동일하게 동작합니다.)
3. 툴바의 퍼즐(확장 프로그램) 아이콘 → **AI Cite Bridge**를 핀 고정.

### 3-2. 사용

1. `perplexity.ai` (Search / Academic / Deep Research), `chatgpt.com` (Search / Deep Research), `gemini.google.com` 중 한 곳에서
   출처가 달린 답변을 연 상태에서 **AI Cite Bridge 아이콘 클릭**.
2. 팝업이 열리면 현재 탭에서 출처를 자동 추출하고(1–2초) 각 출처의 DOI/메타데이터를 Crossref·OpenAlex로 확인합니다.
   - ✓ **Verified** (초록): DOI 일치 또는 제목 85%↑ 일치
   - ≈ **NN% match** (주황): 제목 62–85% 유사 — 인용 전 확인 권장
   - **Web page** (회색): DOI·논문 매칭 없음 → 웹페이지(`@misc`/`ELEC`/`webpage`)로 내보냄
   - **Retry** (빨강): 네트워크 오류 → 배지 클릭으로 그 항목만 재시도
3. 체크박스로 내보낼 항목 선택(무료 플랜은 앞의 5건만 선택 가능, 6번째부터는 **Pro** 배지로 잠김).
4. 형식 탭에서 **BibTeX / RIS / CSL-JSON** 선택 → **Copy**(클립보드) 또는 **Download `.bib`/`.ris`/`.json`**.
5. Zotero 사용법:
   - RIS: Zotero → 파일(File) → 가져오기(Import…) → `.ris` 선택 (또는 창으로 드래그&드롭)
   - BibTeX: 같은 방법으로 `.bib` 가져오기 (Better BibTeX가 있으면 더 편함)
   - CSL-JSON: `.json` 가져오기 또는 Pandoc/Quarto 등에 그대로 사용

### 3-3. Pro 라이선스 키 체험

실제 판매 키는 **Polar**(스토어 `Versoaside`, 상품 `AI Cite Bridge Pro`, $19 일회성)에서 구매·발급됩니다. 팝업의 `Get Pro License ($19)` 버튼이 여는 체크아웃 링크와 스토어 식별자는 `src/lib/config.js`의 `CHECKOUT_URL`·`POLAR_ORGANIZATION_ID`·`POLAR_BENEFIT_ID`입니다.

- 실제 Polar 키(예: `ACBPRO-1C285B2D-6CE6-4BC7-B8BE-ADB6A7E304DA`): 팝업 오른쪽 위 **Free** 배지 → Pro 패널 → 키 붙여넣기 → **Activate** → `POST /v1/customer-portal/license-keys/activate`로 활성화(라벨 `AI Cite Bridge Chrome`, 활성화 3대까지)되고 잠겨 있던 출처가 모두 풀리며 `Pro ✓`로 바뀝니다. 팝업을 다시 열 때마다 `.../validate`로 재검증하고(네트워크 오류 시 저장된 Pro 상태 유지), **Deactivate**는 `.../deactivate`로 이 브라우저의 활성화를 반납한 뒤 로컬 기록을 지웁니다.
- 둘러보기용 오프라인 데모 키(개발·데모 전용, 네트워크 호출 없음):

```bash
node scripts/generate-license-key.cjs "demo-customer-001"   # 결정적 키 1개 출력
# 예: ACB1-Y3FC-3YS3-F72Y-YGCA
node scripts/generate-license-key.cjs --batch 5            # 무작위 키 5개
node scripts/generate-license-key.cjs --verify ACB1-...    # 형식/체크섬 검증
```

(키는 `chrome.storage.local`의 `acb.license.v1`에 저장되며, Deactivate로 되돌릴 수 있습니다.)

### 3-4. 코드를 수정한 뒤

```bash
python3 scripts/package.py     # dist/ai-cite-bridge 와 ZIP 재생성
```
→ `chrome://extensions`에서 확장 프로그램 카드의 **↻ 새로고침** → 팝업을 다시 연다.

---

## 4. 테스트 · 빌드

요구: **Node.js 20+** (개발 환경은 Node 22.12로 실행), Python 3.10+ (패키징·아이콘용), `npm install` 1회(jsdom).

```bash
cd projects/ai-cite-bridge
npm install            # devDependency: jsdom (테스트 전용, 패키지에는 포함되지 않음)
npm test               # = node --test test/*.test.js   → 76 tests
python3 scripts/package.py
```

이 저장소 샌드박스에는 Node가 기본 PATH에 없어서 `/workspace/.cache/node-v22.12.0-linux-x64/bin`에 내려받아 두었습니다:

```bash
export PATH=/workspace/.cache/node-v22.12.0-linux-x64/bin:$PATH
```

### 테스트 커버리지 (76개, 전부 통과)

| 파일 | 개수 | 검증 내용 |
|---|---|---|
| `extractor-core.test.js` | 11 | DOI/arXiv 추출, URL 정규화·리다이렉트 언래핑, 제외 규칙(같은 사이트·공유 링크·정적 자산·로그인), 제목 정리, URL/DOI 중복 제거 |
| `site-adapters.test.js` | 11 | Perplexity/ChatGPT/Gemini HTML 픽스처 추출(노이즈·사용자 프롬프트·내부 링크 제외), Gemini 그라운딩 리다이렉트 처리, 클래스명 없는 미래 마크업(heading/body 폴백), Google `/url` 언래핑, 100건 상한 |
| `exporters.test.js` | 11 | CSL-JSON 타입/저자/날짜, BibTeX 필드·인용키·중복키 a/b·특수문자 이스케이프·중괄호 균형, RIS CRLF·태그·페이지 분리·레코드 구분·`ER  - ` 종료, 파일명/MIME |
| `verify.test.js` | 14 | 제목 유사도, 저자명 분리, 실제 Crossref/OpenAlex 응답 파싱, DOI 히트, arXiv 제목 검색, Crossref 404→OpenAlex 폴백, probable/unverified/error, 캐시 TTL, 동시성 2 제한, DOI 중복 병합 |
| `license.test.js` | 15 | 키 생성·정규화·체크섬·변조 거부·async validator, 무료 5건 제한(불변성 포함), 저장 레코드 판정, **Polar License API mock**: activate(라벨 `AI Cite Bridge Chrome`·`organization_id`·활성화 ID 추출)·validate(키/활성화 ID/benefit)·deactivate(204), 활성화 한도·미존재·비활성·revoked·만료(상태/`expires_at`)·429·네트워크/잘못된 JSON 오류 매핑, 오프라인 `ACB1-` 키 무네트워크 유지 |
| `manifest.test.js` | 5 | MV3, 권한이 정확히 `activeTab/scripting/storage`뿐인지, `host_permissions`·`content_scripts`·`background`·`<all_urls>` 부재, 스토어 글자수 제한, 참조 파일·아이콘 크기(16/32/48/128), 인라인 스크립트 없음 |
| `popup.smoke.test.js` | 9 | jsdom에서 `popup.html` + 6개 스크립트 실행, chrome API·fetch mock: 추출→검증 배지→무료 5건 잠금, BibTeX/RIS/CSL-JSON 복사·다운로드·부분 선택, 잘못된 키/유효 키/비활성화/재오픈 유지, 미지원·빈 결과·주입 오류 상태, 오류 배지 재시도, **Polar 키 활성화→저장→Deactivate(/deactivate)**, 활성화 오류 메시지, 저장된 Polar 키의 재검증(서버 거절→Free, 오프라인→Pro 유지), `Get Pro License ($19)` 링크 |

### 패키징 결과 (`python3 scripts/package.py`)

- `dist/ai-cite-bridge/` — 런타임 15개 파일, 약 155 KB
- `dist/releases/ai-cite-bridge-v0.1.0.zip` — 약 55 KB(55,476 B), 테스트·node_modules·문서 제외, ZIP 루트에 `manifest.json`
- `dist/releases/ai-cite-bridge-v0.1.0.zip.sha256` — SHA-256 해시

---

## 5. 아키텍처 메모

### 5-1. 권한을 최소로 유지하는 방법

- `content_scripts` 선언과 `host_permissions` 없이 **`activeTab` + `scripting`** 만으로 동작합니다.
  사용자가 툴바 아이콘을 눌러 팝업을 여는 순간에만 현재 탭에 대해 임시 권한이 생기고,
  그때 `chrome.scripting.executeScript({ files: ['lib/extractor-core.js','lib/site-adapters.js','content/content.js'] })`로
  격리된 세계(isolated world)에 주입합니다.
- Crossref(`api.crossref.org`)와 OpenAlex(`api.openalex.org`)는 `Access-Control-Allow-Origin: *` 를 보내므로
  호스트 권한 없이 팝업의 `fetch`로 호출됩니다(2026-12-17 실측 확인).
- `tabs` 권한도 없습니다 — 활성 탭의 `id`만 쓰고 URL/제목은 페이지 안의 content script가 읽습니다.
- `background` 서비스 워커가 없습니다(팝업 열려 있는 동안에만 동작).

### 5-2. 추출 파이프라인 (`site-adapters.js`)

1. **헤딩 탐지**: `Sources / Citations / References / Bibliography / 출처 / 참고문헌` 같은 텍스트(≤40자)를 찾아
   그 부모·형제 블록의 외부 링크를 수집 (priority 3)
2. **소스 컨테이너**: 사이트별 `source`/`citation`/`cite`/`source-card`/`source-footnote` 류 셀렉터 (priority 3)
3. **답변 컨테이너**: Perplexity `prose`·`main`, ChatGPT `[data-message-author-role="assistant"]`·`article[data-testid^="conversation-turn"]`, Gemini `model-response`·`message-content` 등 (priority 2)
4. **폴백**: 1–3에서 아무것도 못 찾았을 때만 `body` 전체 외부 링크 (priority 1)

모든 후보는 (a) `nav`·`[role=navigation]`·사용자 발화(`data-message-author-role="user"`) 제외,
(b) `normalizeUrl` + `unwrapRedirectUrl`, (c) `isExcludedUrl`(같은 사이트·자사 도메인·Google 계정/검색·공유 intent·정적 자산·로그인 페이지),
(d) 제목 휴리스틱(인용 번호 `[1]`, 도메인 접미사/접두사 제거, `opens in a new tab` 제거, 제목 요소 우선, 없으면 `DOI 10.…`/`arXiv:…`/URL 슬러그),
(e) URL·DOI 기준 중복 제거(좋은 제목 유지, 첫 등장 순서 유지), (f) 인용 번호가 있으면 번호 순 정렬, (g) 최대 100건.

- Gemini가 쓰는 `vertexaisearch.cloud.google.com/grounding-api-redirect/...` 링크는 리다이렉트를 따라가지 않고
  **표시 도메인(예: `arxiv.org`)과 제목을 살려** 보관합니다. 이 경우 검증은 제목으로 이뤄지고, 검증 실패 시 URL은 내보내지 않습니다.

### 5-3. 검증 파이프라인 (`verify.js`)

```
DOI(URL·제목에서 발견) ──► Crossref /works/{doi} ──(404/실패)──► OpenAlex /works/https://doi.org/{doi}
        │ (DOI 없음 또는 미해결)
        └─► OpenAlex /works?search={title}&per-page=5 ──► Crossref /works?query.bibliographic={title}&rows=5
                    │
                    └─ 제목 유사도 = 0.5·Jaccard + 0.5·containment (불용어 제거 토큰)
                       ≥ 0.85 Verified · ≥ 0.62 probable · 미만 unverified · 네트워크 오류 error
```

- Crossref 실패가 404(DataCite DOI인 arXiv 등)일 때 OpenAlex DOI 조회로 폴백 — 실제 arXiv DOI `10.48550/arXiv.1706.03762`로 확인.
- OpenAlex/Crossref 응답은 CSL 유사 내부 메타데이터(`title, authors[{family,given}], year, month, day, journal, publisher, volume, issue, pages, doi, url, type, abstract`)로 정규화.
- OpenAlex엔 성/이름이 분리돼 있지 않아 `display_name`을 휴리스틱으로 나눕니다(입자 `van/de/…` 처리, 비라틴 문자·단일 토큰은 `literal`).
- 검증 후 `mergeVerifiedDuplicates`로 같은 DOI의 중복 출처(출판사 URL + doi.org URL 등)를 1건으로 병합합니다.
- 캐시 키: DOI 있으면 `doi:{doi}`, 없으면 `title:{정규화 제목의 해시}` (리다이렉트 URL은 키로 쓰지 않음). TTL 30일.

### 5-4. 내보내기 (`exporters.js`)

- **BibTeX**: `@article`(article-journal/review) · `@inproceedings`(paper-conference) · `@incollection`(chapter) · `@book` · `@techreport` · `@phdthesis` · `@misc`(webpage/dataset/article preprint). 인용키 `family+year+첫 유의어` (예: `lecun2015deep`, `vaswani2017attention`, 중복 시 `…a`, `…b`). `\ & % $ # _ { } ~ ^` 이스케이프, `url`/`doi`는 원문 유지, 페이지 `436--444`. 검증 안 된 웹페이지는 `year`(접근 연도)+`url`+`urldate`.
- **RIS**: 레코드 CRLF, 태그 2자 + `  - `, `ER  - ` 종료, 레코드 사이 빈 줄. 타입 `JOUR/CONF/CHAP/BOOK/RPRT/THES/DATA/ELEC/STAND`, 저자 `AU  - Family, Given`, `PY`+`DA`, `JO`(journals) 또는 `T2`(conference/chapter), `VL/IS/SP/EP`, `DO/UR/AB`, 웹페이지 `Y2`(접근일).
- **CSL-JSON**: Zotero·Pandoc이 읽는 표준 배열. 웹페이지는 `type: "webpage"` + `accessed`.

### 5-5. 무료 제한 · Pro 라이선스 (`license.js`, `config.js`)

- 무료: `applyFreeLimit(sources, false)` → 앞 5건만 선택/내보내기 가능, 나머지는 잠금.
- **Polar customer-portal License API 연동** (공개 API, 액세스 토큰 불필요, JSON POST):
  - `POST /v1/customer-portal/license-keys/activate` — `key` + `label: "AI Cite Bridge Chrome"` + `organization_id` → 반환된 활성화 `id`를 저장.
  - `POST /v1/customer-portal/license-keys/validate` — 팝업을 열 때 저장된 키 + `activation_id`(+`benefit_id`)로 재검증. 서버가 명시적으로 거절(미존재·비활성·revoked·만료·활성화 없음)하면 Free로 강등하고, 네트워크 오류·서버 장애 시엔 저장된 Pro 상태를 유지합니다.
  - `POST /v1/customer-portal/license-keys/deactivate` — Deactivate 시 이 브라우저의 활성화를 반납(204, 슬롯 회수). 네트워크 오류로 반납하지 못하면 로컬 Pro를 유지해 슬롯이 새는 것을 막습니다.
  - 저장 레코드(`chrome.storage.local` → `acb.license.v1`): `{ key, plan: 'pro', provider: 'polar', instanceId(활성화 ID), licenseStatus, activationLimit?, activationUsage?, activatedAt }`.
  - 오류 매핑: 활성화 한도 초과(403)·키 없음(404)·비활성/revoked/만료·429·네트워크/JSON 오류와, `organization_id`가 비어 있는 빌드(`unconfigured`)를 사용자 메시지(`failureMessage`)로 변환.
  - 활성화 한도는 Polar 베넥핏에서 **3대**(고객이 Customer Portal에서 직접 해제 가능)로 설정했습니다.
- **오프라인 데모 키**(개발·데모 전용): `ACB1-XXXX-XXXX-XXXX-CCCC`(알파벳 `A–Z`에서 I·L·O 제외 + `2–9`, 마지막 4자 체크섬). `ACB1` 접두사 키는 네트워크 없이 로컬 체크섬으로만 판정하며, 그 외 `ACBPRO-…` / UUID 형식 키만 Polar API로 보냅니다.
- 체크아웃 링크: `src/lib/config.js`의 `CHECKOUT_URL` 상수. 팝업의 `Get Pro License ($19)` 링크(제한 배너 + Pro 패널)가 이 값을 읽습니다. 현재 값은 Polar 체크아웃 링크 `https://buy.polar.sh/polar_cl_QDmzDfGouN3X3ey1k7Te8wwT8xz9i23ncchPK22Q3nn`입니다.

---

## 6. 개인정보 · 데이터 흐름

- 페이지 내용·출처 목록은 **브라우저 밖으로 나가지 않습니다** (로컬 처리).
- 외부 요청은 검증을 위해 **DOI 또는 논문 제목**만 `api.crossref.org` / `api.openalex.org`로, Pro 키 활성화·재검증·비활성화 시 **라이선스 키 + 스토어 식별자 + 활성화 라벨/ID**만 `api.polar.sh`(Polar License API)로 전송됩니다.
- 팝업이 닫히면 추출 결과는 사라지고, `chrome.storage.local`에는 ① 검증 캐시(`acb.cache.*`, 30일) ② Pro 키(`acb.license.v1`)만 남습니다.
- 추적·텔레메트리·광고 없음. 자세한 내용은 `PRIVACY.md`.

---

## 7. 알려진 한계와 스토어 제출 전 할 일

| 항목 | 상태 / 할 일 |
|---|---|
| 실계정 DOM 확인 | 픽스처(현재 마크업을 본떠 만든 HTML 3종) + 다층 휴리스틱으로 테스트했지만, **로그인된 Perplexity/ChatGPT/Gemini 실제 화면**에서 1회 확인이 필요합니다. 셀렉터가 크게 바뀌어도 헤딩·답변 컨테이너·body 폴백이 링크를 건지도록 설계했지만, 실제 화면에서 배지·제목 품질을 눈으로 봐 주세요. |
| Zotero 로컬 커넥터 자동 푸시 | 이번 MVP 범위 밖(파일 `.bib`/`.ris` 내보내기까지). 다음 단계로 `127.0.0.1:23119` 커넥터 또는 `zotero://` 연동 가능. |
| 결제 | Polar 연동 완료(조직 `Versoaside`, 상품 `AI Cite Bridge Pro` $19 일회성 + License Keys, 체크아웃 링크·`config.js` 반영). **남은 일**: 지훈님이 조직 claim 후 Polar 계정 심사(사업자·신분증·정산 계좌)를 마쳐야 실제 결제가 열립니다(그 전엔 test mode). 그 뒤 실제 구매 1건으로 Activate/Validate/Deactivate 실측 필요. |
| Gemini 그라운딩 리다이렉트 | 실제 대상 URL을 따라가지 않으므로, 제목으로 논문을 찾으면 검증·정상 URL로 대체되고 못 찾으면 URL 없이 웹페이지로 내보냅니다. |
| UI 언어 | 영어 단일. 필요 시 `chrome.i18n`(`_locales/ko`) 추가 가능. |
| 사이트 약관 | 각 서비스의 DOM을 읽는 클라이언트 확장으로, 사용자 브라우저에서 사용자가 누를 때만 동작. 스토어 심사 시 "Single purpose"와 권한 사유는 `STORE_LISTING.md` 참고. |
| 스토어 계정·개인정보 URL | Chrome Web Store 개발자 등록($5, 1회)과 `PRIVACY.md` 호스팅 URL(예: GitHub Pages)은 지훈님 계정 작업이 필요합니다. |

---

## 8. 다음 2주 제안 (스토어 출시 순서)

1. 실계정에서 Perplexity/ChatGPT/Gemini 추출 품질 확인 → 셀렉터/제목 미세조정 (1일)
2. `PRIVACY.md` 호스팅 + `STORE_LISTING.md` 붙여넣기 → **Unlisted**로 먼저 제출·심사 통과 (심사 1~3일)
3. Polar 조직 claim + 계정 심사 완료 → 실제 구매 1건으로 키 발급·Activate/Validate/Deactivate 확인
4. 스토어 공개 + 롱테일 SEO("export perplexity citations to zotero", "chatgpt citations to bibtex" 등)
5. 다음 후보: NotebookLM 출처 추가, Zotero 자동 푸시, 스레드 요약문+참고문헌 배치 내보내기
