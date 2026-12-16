# Privacy Policy — AI Cite Bridge

**Last updated:** 2026-12-17
**Applies to:** the Chrome extension "AI Cite Bridge – Citations to Zotero" (version 0.1.x)

## Summary

AI Cite Bridge runs in your browser. It reads the page you are looking at only when you click the extension icon, verifies citation metadata using the public Crossref and OpenAlex APIs, and exports the result to your clipboard or as a file. A Pro license key is activated and validated with the public Polar License API. We operate no servers, collect no analytics, show no ads, and never sell or share your data.

## 1. What the extension accesses

| Data | When | Where it goes |
|---|---|---|
| Source titles, URLs and link text on the active Perplexity, ChatGPT or Gemini tab | Only after you click the toolbar icon (Chrome `activeTab` permission) | Processed locally in the popup. Never sent to us. |
| DOI or title of a source you are verifying | Automatically when the popup lists sources | Sent as a query to the public bibliographic APIs `api.crossref.org` (Crossref) and `api.openalex.org` (OpenAlex) to look up metadata. |
| Pro license key you enter | When you press "Activate", "Deactivate", or open the popup with a stored Pro license | Sent over HTTPS to the public Polar License API (`api.polar.sh`) together with our public store identifiers and the installation label `AI Cite Bridge Chrome` so the purchase can be activated, re-validated, or released. The key and the returned instance id are stored in your browser's local extension storage (`chrome.storage.local`). Offline demo keys starting with `ACB1-` are checked locally only and are never sent. |
| Verification results (DOI, authors, year, journal, etc.) | Automatically | Cached for up to 30 days in your browser's local extension storage (`chrome.storage.local`) to avoid repeated API calls. |

The extension does **not** collect or transmit: your name, email address, account credentials, browsing history, location, keystrokes, page content, or any other personal information.

## 2. Permissions and why they are needed

- **activeTab** — to read the source links on the AI chat page you are viewing, only when you click the extension icon. No other tabs are accessed.
- **scripting** — to run the bundled source-extractor script in the active tab at that moment.
- **storage** — to keep your Pro license key and the local verification cache.
- **Network requests** — the extension contacts only `https://api.crossref.org` and `https://api.openalex.org` (HTTPS GET, JSON), and `https://api.polar.sh/v1/customer-portal/license-keys/*` (HTTPS POST, JSON; only your license key, our public store identifiers and the activation label/id). Crossref/OpenAlex requests contain a DOI or a paper title — no identifiers of you or your device are added by the extension.

## 3. Data sharing and third parties

We do not operate any server and receive no data from the extension. The only third parties that receive a query are:

- Crossref (https://www.crossref.org) — metadata API, subject to Crossref's terms and privacy policy.
- OpenAlex (https://openalex.org) — metadata API, operated by OurResearch, subject to OpenAlex's terms and privacy policy.
- Polar (https://polar.sh) — license activation/validation API and checkout. Polar Software, Inc. is the merchant of record for purchases, so it handles the payment, invoices and sales tax, subject to Polar's terms and privacy policy. Only the license key, activation label/id and, when you buy, the payment details you enter on Polar's checkout are handled there.

We do not sell, rent, or transfer data to advertisers, data brokers, or any other third party. No data is used or transferred for purposes unrelated to the extension's single purpose, and no data is used to determine creditworthiness or for lending purposes.

## 4. Data storage, retention and deletion

- Everything is stored locally in your Chrome profile (`chrome.storage.local`): the license record (`acb.license.v1`) and cached metadata entries (`acb.cache.*`, 30-day expiry).
- You can delete this data at any time by removing the extension, or by deactivating the license in the popup.
- Because we never receive your data, there is nothing for us to retain on a server.

## 5. Children's privacy

The extension is not directed at children under 13 and does not knowingly collect personal information from anyone.

## 6. Changes to this policy

Any change will be posted on this page with an updated "Last updated" date. Material changes will be noted in the extension's Chrome Web Store listing / release notes.

## 7. Contact

Questions about this policy: **contact@versoaside.com**

---

## 한국어 요약 (참고용)

- AI Cite Bridge는 **사용자가 툴바 아이콘을 누를 때만** 현재 탭(Perplexity · ChatGPT · Gemini)의 출처 링크를 읽습니다.
- 추출·정규화는 **브라우저 안에서 로컬 처리**되며, 검증을 위해 **DOI 또는 논문 제목만** 공개 API인 Crossref(`api.crossref.org`)와 OpenAlex(`api.openalex.org`)로 전송됩니다.
- Pro 라이선스 키는 활성화·재검증·비활성화 시 공개 Polar License API(`api.polar.sh`)로 전송되고(라이선스 키·스토어 식별자·활성화 라벨만), 키와 활성화 ID·검증 캐시(최대 30일)는 `chrome.storage.local`에만 저장됩니다. `ACB1-` 데모 키는 로컬에서만 검증됩니다.
- 운영 서버 없음, 분석 도구·광고 없음, 데이터 판매·공유 없음. 확장을 삭제하면 로컬 데이터가 함께 삭제됩니다.
