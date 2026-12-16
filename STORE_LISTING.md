# Chrome Web Store 등록 패키지 — AI Cite Bridge

2026-12-17 기준 Chrome Web Store 개발자 대시보드 입력값입니다. **영어 블록은 그대로 복사·붙여넣기**, 아래 한국어 메모는 제출 전 확인용입니다.

| 항목 | 값 |
|---|---|
| 확장 이름 (≤45자) | `AI Cite Bridge – Citations to Zotero` (36자) |
| 짧은 설명 (≤132자) | `Turn Perplexity, ChatGPT & Gemini sources into verified citations. Export BibTeX, RIS or CSL-JSON to Zotero in one click.` (121자) |
| 카테고리 | **Productivity** (보조 분류: Education) |
| 언어 | English |
| 가격 | 무료 (Pro 기능은 확장 내 라이선스 키) |
| 업로드 ZIP | `dist/releases/ai-cite-bridge-v0.1.0.zip` |
| 스크린샷 (1280×800) | `store/screenshots/store-01-free-bibtex.png`, `store/screenshots/store-02-pro-ris.png` |
| 아이콘 128×128 | `src/icons/icon128.png` (ZIP에 포함) |
| 개인정보처리방침 URL | `https://versoaside.com/privacy` (호스팅 예정 자리표시자 — 별도 공개 후 실제 라이브 URL로 교체) |
| 지원 이메일 | `contact@versoaside.com` — 스토어 대시보드의 연락처로 반드시 입력해야 합니다 |

---

## 1. Store listing (영어 — 그대로 붙여넣기)

### Name (36 / 45)
```
AI Cite Bridge – Citations to Zotero
```

### Short description (121 / 132)
```
Turn Perplexity, ChatGPT & Gemini sources into verified citations. Export BibTeX, RIS or CSL-JSON to Zotero in one click.
```

### Detailed description
```
AI Cite Bridge turns the source list of a Perplexity, ChatGPT or Gemini answer into a clean, verified reference list — ready for Zotero, BibTeX, RIS and CSL-JSON.

WHY
Perplexity Academic, ChatGPT Search / Deep Research and Gemini's grounded answers end with a list of sources that is only URLs and titles. To cite them in a paper, report or Zotero library you have to look up authors, year, journal and DOI one by one. AI Cite Bridge does that in one click.

WHAT IT DOES
• Extracts every source from the current Perplexity, ChatGPT or Gemini thread (inline citations, source cards and "Sources" lists).
• Looks up each item in Crossref and OpenAlex: DOI, authors, year, journal, volume, issue and pages.
• Shows a clear badge for every source: ✓ Verified (DOI or exact title match), ≈ NN% match (similar title — check before citing), Web page (no paper found), or Retry on a network error.
• Removes duplicate links, strips tracking parameters, unwraps Google/Bing/DuckDuckGo redirects and merges two URLs that resolved to the same DOI.
• Exports the selected sources as BibTeX (.bib), RIS (.ris — Zotero/EndNote standard) or CSL-JSON (.json), to the clipboard or as a file download.
• Keeps a 30-day local cache so looking at the same paper again costs zero requests.

HOW TO USE
1. Open a thread with sources on perplexity.ai, chatgpt.com or gemini.google.com.
2. Click the AI Cite Bridge icon in the toolbar.
3. Untick anything you don't need, pick BibTeX, RIS or CSL-JSON, then Copy or Download.
4. In Zotero choose File → Import (or drag the .ris / .bib file into the Zotero window).

PRIVACY FIRST
• Reads the active tab only when you click the extension (activeTab permission). No content scripts, no browsing history, no background tracking.
• Runs locally in your browser. Only the DOI or title of a selected source is sent to the public Crossref (api.crossref.org) and OpenAlex (api.openalex.org) APIs to verify metadata, and a Pro license key you enter is sent to the public Polar License API (api.polar.sh) to activate or validate your purchase. Page content is never uploaded to our servers — we don't have any.
• No analytics, no ads, no data sale.

FREE & PRO
• Free: up to 5 sources per thread, all export formats, BibTeX/RIS/CSL-JSON.
• Pro: unlimited sources per thread and unlimited exports (one-time $19 license key from Polar; enter the key in the popup).

NOTES
• Supported sites: Perplexity (perplexity.ai), ChatGPT (chatgpt.com), Gemini (gemini.google.com). Other sites show a friendly "unsupported site" hint.
• AI Cite Bridge is an independent extension and is not affiliated with Perplexity, OpenAI, Google or Zotero.
```

### Category
```
Productivity
```
(선택) 보조 태그/검색어: `Citation`, `Zotero`, `BibTeX`, `RIS`, `Perplexity`, `ChatGPT`, `Gemini`, `Reference manager`, `Academic research`

---

## 2. Privacy practices (대시보드 → Privacy 탭)

### Single purpose statement
```
AI Cite Bridge has one purpose: extract the citation/source list from the AI chat page currently open in the active tab (Perplexity, ChatGPT or Gemini), verify each source's bibliographic metadata via the public Crossref and OpenAlex APIs, and let the user export the selected citations as BibTeX, RIS or CSL-JSON (copy or download).
```

### Permission justifications

| Permission | Justification (copy-paste) |
|---|---|
| `activeTab` | Needed to read the source links on the AI chat page the user is currently viewing, only after the user clicks the extension's toolbar icon. No other tabs or sites are accessed. |
| `scripting` | Used to inject the bundled extractor script into the active tab when the user opens the popup, so source links can be collected in the page's isolated script world. |
| `storage` | Saves the Pro license key and a 30-day local cache of verification results (DOI, metadata) in chrome.storage.local so the extension doesn't re-query the same paper. Nothing is stored remotely. |

### Are you using remote code? 
```
No — all executable code is bundled in the extension package. The extension only calls the public JSON APIs api.crossref.org, api.openalex.org and api.polar.sh (License API), which return data, not code.
```

### Data usage disclosures (check all that apply)
- [x] **Website content** — "Source titles, URLs and link text on the active Perplexity/ChatGPT/Gemini tab are read locally when the user clicks the extension. Only the DOI or title of a source is sent to Crossref/OpenAlex for verification."
- [ ] Personally identifiable information — No
- [ ] Health information — No
- [ ] Financial and payment information — No (payment is handled by Polar's checkout; the extension only sends the license key to the Polar License API to activate/validate Pro)
- [ ] Authentication information — No
- [ ] Personal communications — No
- [ ] Location — No
- [ ] Web history — No
- [ ] User activity — No

Certify all three Limited Use statements:
- [x] Data is not sold to third parties
- [x] Data is not used or transferred for purposes unrelated to the single purpose
- [x] Data is not used or transferred to determine creditworthiness or for lending purposes

### Privacy policy URL
```
https://versoaside.com/privacy
```
(호스팅 예정 자리표시자 — 별도 공개 URL에 올린 뒤 실제 주소로 교체. 소스: `PRIVACY.md` / `docs/privacy.html`)

---

## 3. 제출 전 체크리스트 (지훈님용)

- [ ] Chrome Web Store 개발자 계정 등록 (일회성 $5) 및 연락처 이메일 인증
- [ ] 확장 로컬 테스트: `chrome://extensions` → 개발자 모드 → **압축해제된 확장 프로그램을 로드** → `dist/ai-cite-bridge`
- [ ] **실계정 확인**: perplexity.ai(Search/Academic/Deep Research) · chatgpt.com(Search/Deep Research) · gemini.google.com 에서 출처 목록이 잘 추출되는지 1회 확인. (문제가 생기면 `README.md` §7 참고)
- [ ] `PRIVACY.md` 공개 URL 게시 → 위 Privacy 탭에 URL 입력 (`https://versoaside.com/privacy` 등)
- [ ] 지원 이메일을 확장 개발자 대시보드 연락처에 입력
- [ ] 스크린샷 2장(`store/screenshots/*.png`, 1280×800) 업로드 — 첫 장을 대표로 지정
- [ ] ZIP(`dist/releases/ai-cite-bridge-v0.1.0.zip`) 업로드 → 심사 오류 0건 확인
- [ ] **Visibility: Unlisted로 먼저 제출** → 승인 후 공개 전환(또는 바로 공개)
- [ ] 유료 판매 전: Polar `Versoaside` 조직 claim + 계정 심사(사업자·신분증·정산 계좌) → 실제 구매 1건으로 키 발급·Activate/Validate/Deactivate 실측 (상품·체크아웃 링크는 이미 생성됨: `AI Cite Bridge Pro` $19 일회성)
- [ ] (선택) 스토어 등록 후 롱테일 키워드: "export perplexity citations to zotero", "chatgpt citations to bibtex", "gemini to zotero", "ai citations exporter"

---

## 4. 승인 거절을 줄이는 포인트

1. **권한 최소화** — 요청 권한은 `activeTab`, `scripting`, `storage` 3개뿐이고 `host_permissions`·`content_scripts`가 없습니다. 심사자는 "설치 시 사이트 접근 경고 없음"을 확인할 수 있습니다.
2. **단일 목적이 한 문장** — "AI 채팅 페이지의 출처 목록 → 검증 → BibTeX/RIS/CSL-JSON 내보내기".
3. **원격 코드 없음** — 번들 코드만 실행, 외부는 JSON API 호출뿐.
4. **개인정보 최소** — 페이지 내용은 로컬 처리, DOI/제목만 Crossref/OpenAlex로, Pro 키만 Polar License API로 전송. `PRIVACY.md`에 그대로 기재.
5. **설명과 UI 일치** — 스크린샷 2장은 실제 팝업 화면(무료 5건 제한 + Pro 활성화)을 그대로 렌더링한 것입니다.
6. **상표 고지** — "not affiliated with Perplexity, OpenAI, Google or Zotero" 문구를 상세 설명에 포함했습니다.
