# 開發、驗收與查詢

[使用指南](../README.md) · [資料規格](standard.md) · [測試](#testing) · [SQLite](#sqlite)

## 倉庫分工

Career Atlas 可以在沒有任何私人經歷庫的環境完成安裝、示範、建置和驗收。將程式和每位使用者的私人庫放在互相獨立的目錄，各自保存 Git 歷史。個人網站只需讀取 `site --bundle` 成功傳出的批准資料。

| 工作 | 程式入口 | 設計原則 |
| --- | --- | --- |
| 建立及選庫 | [paths](../src/paths.ts) · [setup](../src/core/setup.ts) | 優先使用 `CAREER_VAULT`，其次是本機選擇。核對實際路徑及 ID。找不到選定資料時停止操作 |
| 格式及讀取 | [format](../src/core/format.ts) · [layout](../src/core/layout.ts) · [schema](../src/core/schema.ts) · [reader](../src/core/reader.ts) | 先驗版本和欄位，再依用途讀取檔案。程式與測試不可依賴個人目錄 |
| 事實及歸屬 | [library](../src/core/library.ts) · [validation](../src/core/validation.ts) · [checks](../src/core/checks.ts) | 職位、項目、技能、原句、證據、選材及審批互相核對 |
| 新增與修改 | [intake](../src/core/intake.ts) · [writing](../src/core/writing.ts) | 僅接收指定欄位。程式推導目標路徑，先在記憶體驗證，再以預覽摘要及目前檔案核對。新檔不可覆蓋，更新用同目錄暫存檔替換 |
| 版本 | [history](../src/core/history.ts) | Git 讀取限所選庫。保留早期 `vault/` 子目錄及根目錄兩種歷史路徑的兼容性。選材鎖定設定檔及來源目錄 00 至 07 |
| 履歷及網站 | [selection](../src/core/selection.ts) · [compose](../src/shared/compose.ts) · [disclosure](../src/core/disclosure.ts) | CLI 和介面共用取材函式。顯示名稱、內部原名、匿名展示文字分開處理。網站重新獨立核對 Git 及授權 |
| 私人工作區 | [snapshot](../src/core/snapshot.ts) · [http](../src/http.ts) · [dashboard](../dashboard/src/main.tsx) | 本機服務只提供建置資源及指定操作。限制主機、來源和請求類型。只傳送介面所需欄位 |
| 指令及示範 | [cli](../src/cli.ts) · [示範庫](../examples/library.ts) | 結構化輸出寫到 stdout，診斷訊息寫到 stderr。測試及示範只使用虛構資料 |

每次儲存只改一份來源檔，索引可獨立重建。若索引是手動修改過的版本，表單會保留它並提示核對。請避免在寫入期間同時使用多個編輯器改同一份來源。程式不提供多人協作鎖、遠端登入或備份服務。

## 資料界線

- `work` 只供任職時間線使用。`browse` 供查找和私人預覽。`dashboard` 另加經整理的本機檢查和查閱資料。
- `application` 排除聯絡檔、網站及歷史選材。`site` 排除個人檔和歷史選材。`report` 只將指定的經歷、證據與方向欄位寫入 SQLite。
- `all` 用於完整資料檢查、重建索引及命令列項目草稿。歷史選材依原提交核對，聯絡檔只在完整讀取時解析。
- 改動欄位時，同時考慮每個出口是否需要該欄位。按[規格](standard.md)增補測試，確認無關的欄位不會出現在瀏覽器、匯出檔、錯誤訊息和資料庫。

<a id="testing"></a>
## 測試及驗收

在程式根目錄執行。首次安裝使用 `nvm use`、`npm ci` 和 `npx playwright install chromium webkit`。日常使用只需前兩項，瀏覽器引擎供開發測試。

| 指令 | 檢查 |
| --- | --- |
| `npm run verify` | 程式整體驗收。依次執行型別、ESLint、Prettier、Vitest、建置，以及 Chromium 和 WebKit 測試 |
| `npm test`、`npm run test:ui` | 格式、真實 Git 操作、SQLite、CLI、讀寫和選材測試。後者提供單項重跑介面 |
| `npm run test:e2e`、`npm run test:e2e:ui` | 完整操作、窄屏、列印、匯出及本機服務。後者提供逐步檢視 |
| `npm run format` | 自動整理程式及設定。Markdown、鎖檔及本機產物不會重排 |
| `npm run check` | **另行檢查選定的私人庫**。包括歷史選材、網站審批、索引、Markdown 連結及存在的範本套件 |

Vitest UI 預設只在本機 51204 提供，按 `q` 離開。Playwright 在本機啟動臨時測試服務，無須預先執行 `npm start`。如 45397 已被使用，可執行 `ATLAS_TEST_PORT=45398 npm run test:e2e`。

[畫面測試](../test/e2e/layout.spec.ts)以虛構履歷核對 A4 頁數、排版尺寸、隱藏內容及網絡請求。macOS 另有兩張像素基準圖。改版時先核對差異，再按需要執行 `npm run test:e2e -- --grep 虛構履歷 --update-snapshots`。切勿提交私人庫的截圖、報告或追蹤檔。

[空白庫測試](../test/e2e/onboarding.spec.ts)從建立第一份任職到匯出、重開和拒絕過期請求。[文件測試](../test/standard.test.ts)直接讀取格式指南的四份檔案。每次更新格式時，連同最小範例及舊版本兼容性一起驗收。

<a id="sqlite"></a>
## SQLite 私人查詢

在程式目錄按需執行 `npm run sqlite`。預設重建**選定經歷庫內**的 `local-only/queries/career.sqlite`。也可指定現有私人目錄中的絕對路徑，例如 `npm run sqlite -- /absolute/path/to/private/analysis.sqlite`。程式目錄禁止寫入查詢檔。這個功能使用 Node 內建的 `node:sqlite`，指定的 Node.js 22 版本會顯示實驗功能提示。

先關閉其他查詢工具。[匯出程式](../src/storage/sqlite.ts)檢查舊檔類型，在暫存目錄建立新檔，通過完整性及外鍵檢查後才替換。快照含原句和內部代號，限私人分析。唯讀權限沒有加密作用。若原始紀錄改動，請重新產生快照。

安裝 `sqlite3` 後，可在**經歷庫根目錄**執行以下指令。也可用本機 SQLite 瀏覽器查閱。

```sh
sqlite3 -readonly -header -column local-only/queries/career.sqlite
```

```sql
-- 哪些技能已在項目實作，仍未有履歷原句支持？
SELECT name, direct_projects, context_projects
FROM skill_matrix
WHERE direct_projects > 0 AND supporting_claims = 0
ORDER BY direct_projects DESC, name;

-- 哪些原句仍待確認或暫停使用？
SELECT claim_id, project, review_status, evidence_status, evidence_review_status, blocked_reason
FROM claim_catalogue
WHERE blocked_reason IS NOT NULL OR review_status <> 'user-confirmed'
   OR evidence_review_status LIKE '%needs-confirmation%';

-- 各方向有哪些首選原句？
SELECT direction, priority, claim_id, role, project, sentence
FROM position_material
WHERE tier = 'primary'
ORDER BY direction, priority;
```

[資料表和視圖](../src/storage/report.sql)分開計算項目實作、背景、職位與學業技能。`tier` 分為 `primary`、`extra`、`alternative`。`evidence_status` 為空代表沒有直接關聯的成果紀錄。資料庫內僱主、職位和學業項目的數字編號只適用於該次快照，不可代替來源 ID。
