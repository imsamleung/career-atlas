# 開發、驗收與查詢

[使用指南](../README.md) · [維護與復原](maintenance.md) · [資料規格](standard.md) · [測試](#testing) · [效能](#performance) · [SQLite](#sqlite)

## 倉庫分工

Career Atlas 可以在沒有任何私人經歷庫的環境完成安裝、示範、建置和驗收。將程式和每位使用者的私人庫放在互相獨立的目錄，各自保存 Git 歷史。個人網站只需讀取 `site --bundle` 成功傳出的批准資料。

| 工作 | 程式入口 | 設計原則 |
| --- | --- | --- |
| 建立及選庫 | [paths](../src/paths.ts) · [setup](../src/core/setup.ts) | 優先使用 `CAREER_VAULT`，其次是本機選擇。核對實際路徑及 ID。找不到選定資料時停止操作 |
| 格式及讀取 | [format](../src/core/format.ts) · [layout](../src/core/layout.ts) · [schema](../src/core/schema.ts) · [reader](../src/core/reader.ts) | 先驗版本和欄位，再依用途讀取檔案。程式與測試不可依賴個人目錄 |
| 事實及歸屬 | [library](../src/core/library.ts) · [validation](../src/core/validation.ts) · [checks](../src/core/checks.ts) | 職位、項目、技能、原句、證據、選材及審批互相核對 |
| 新增與修改 | [intake](../src/core/intake.ts) · [writing](../src/core/writing.ts) | 僅接收指定欄位。程式推導目標路徑，先在記憶體驗證，再以預覽摘要及目前檔案核對。新檔不可覆蓋，更新用同目錄暫存檔替換 |
| 版本 | [history](../src/core/history.ts) | Git 讀取限所選庫。支援早期 `vault/` 子目錄及根目錄。鎖定前核對工作目錄、實際輸入檔清單、Git 內容及選句。歷史表格共用現行解析器，保留舊式條列原句 |
| 履歷及網站 | [selection](../src/core/selection.ts) · [compose](../src/shared/compose.ts) · [disclosure](../src/core/disclosure.ts) | CLI 和介面共用取材函式。顯示名稱、內部原名、匿名展示文字分開處理。網站重新獨立核對 Git 及授權 |
| 私人工作區 | [snapshot](../src/core/snapshot.ts) · [http](../src/http.ts) · [dashboard](../dashboard/src/main.tsx) | 本機服務只提供建置資源及指定操作。限制主機、來源和請求類型。只傳送介面所需欄位 |
| 草稿及交付 | [choices](../dashboard/src/choices.ts) · [Builder](../dashboard/src/Builder.tsx) · [Capture](../dashboard/src/Capture.tsx) | 分頁內保留輸入及選句。重讀時核對舊預設、可用代號及經歷庫識別。預覽確認不跨頁沿用 |
| 指令及示範 | [cli](../src/cli.ts) · [示範庫](../examples/library.ts) | 結構化輸出寫到 stdout，診斷訊息寫到 stderr。測試及示範只使用虛構資料 |

每次儲存只改一份來源檔，索引可獨立重建。若索引是手動修改過的版本，表單會保留它並提示核對。請避免在寫入期間同時使用多個編輯器改同一份來源。程式不提供多人協作鎖、遠端登入或備份服務。

## 資料界線

- `work` 只供任職時間線使用。`browse` 供查找和私人預覽。`dashboard` 另加經整理的本機檢查和查閱資料。
- `application` 排除聯絡檔、網站及歷史選材。`site` 排除個人檔和歷史選材。`report` 只將指定的經歷、證據與方向欄位寫入 SQLite。
- `all` 用於完整資料檢查、重建索引及命令列項目草稿。歷史選材依原提交核對，聯絡檔只在完整讀取時解析。
- 改動欄位時，同時考慮每個出口是否需要該欄位。按[規格](standard.md)增補測試，確認無關的欄位不會出現在瀏覽器、匯出檔、錯誤訊息和資料庫。

### 本機請求及狀態

| 操作 | 讀取範圍 | 失敗時的行為 |
| --- | --- | --- |
| `GET /api/data` | `dashboard`，先核對求職資料，再讀取整組網站紀錄及本機檢查 | 網站紀錄解析或驗證失敗時回傳 `siteIssue` 並隱藏整組案例。個別已批准案例的版本過期則保留項目並停用其匯出 |
| `POST /api/records/preview`、`/api/records/save` | `dashboard`，重新推導目標、驗證候選內容、比較 `stamp`。儲存時另需 `confirmed` 和匹配的 `digest` | 來源有變或原句歸屬改變時停止寫入。網站損壞時停用網站表單，其他紀錄可儲存，保留原索引。修復後另行重建 |
| `POST /api/export` | `application`。比較 `stamp` 後重新組稿。選材清單另核對 Git | 來源過期時停止交付。下載和複製核對伺服器輸出，列印前核對 JSON。切換方向、長短版、修改選句、重讀或離開頁面會取消尚未完成的交付 |
| `GET /api/site/<slug>`、CLI `site --bundle` | `site`。重讀展示欄位、原始項目、送審內容及已提交批准稿 | 未通過的案例不會發出。整組匯出遇到任何未通過的公開案例便停止，呼叫端須檢查退出狀態 |

`Library.sourceStamp` 使用經歷庫設定、求職紀錄及來源和決策清單的解析結果。`dashboard` 和 `application` 必須得出同一值。網站、聯絡檔、歷史清單、衍生索引及 Git 狀態不參與這項比較。若新增會影響履歷的輸入，必須同步更新讀取範圍、指紋及 Git 鎖定清單。`digest` 另涵蓋經歷庫 ID、目標路徑、原始檔及候選文字。兩者只用於比對變更，沒有登入或授權作用。

`vaultTag` 僅供顯示。工作區以完整 ID 衍生的 `vaultKey` 區分分頁內的草稿。切換庫時清除表單及選材，勿把私人內容寫入網址、瀏覽器儲存空間或遙測。出現版本衝突時顯示保留或重設選項。被刪除的 ID 不能送往匯出端。確認狀態屬於當次預覽，失效後必須重新預覽。

數據證據分兩層核對。`validateEvidence` 及 `validateReview` 處理欄位、來源及段落歸屬。`resolveMeasurements` 只替換本人覆核過的完整句子。`blocked` 和 `evidenceLevel` 供介面、輸出、索引及查詢共用。狀態改動要同步測試未受影響的方向、當前選句及整庫檢查。手動調整現有 YAML 時參考[證據例子](standard.md#evidence)。

<a id="testing"></a>
## 測試及驗收

在程式根目錄執行。首次安裝使用 `nvm use`、`npm ci` 和 `npx playwright install chromium webkit`。日常使用只需前兩項，瀏覽器引擎供開發測試。

| 指令 | 檢查 |
| --- | --- |
| `npm run verify` | 程式整體驗收。依次執行型別、ESLint、Prettier、Vitest、建置，以及 Chromium 和 WebKit 測試 |
| `npm test`、`npm run test:ui` | 格式、真實 Git 操作、SQLite、CLI、讀寫和選材測試。後者提供單項重跑介面 |
| `npm run test:e2e`、`npm run test:e2e:ui` | 完整操作、窄屏、列印、匯出及本機服務。後者提供逐步檢視 |
| `npm run benchmark` | 可選的本機效能比較，使用三個臨時 Git 經歷庫 |
| `npm run format` | 自動整理程式及設定。Markdown、鎖檔及本機產物不會重排 |
| `npm run check` | **另行檢查選定的私人庫**。包括歷史選材、網站審批、索引、Markdown 連結及存在的範本套件 |

Vitest UI 預設只在本機 51204 提供，按 `q` 離開。Playwright 在本機啟動臨時測試服務，無須預先執行 `npm start`。如 45397 已被使用，可執行 `ATLAS_TEST_PORT=45398 npm run test:e2e`。

[畫面測試](../test/e2e/layout.spec.ts)以虛構履歷核對 A4 頁數、排版尺寸、隱藏內容及網絡請求。macOS 另有兩張像素基準圖。改版時先核對差異，再按需要執行 `npm run test:e2e -- --grep 虛構履歷 --update-snapshots`。切勿提交私人庫的截圖、報告或追蹤檔。

Chromium 會在同一分頁為各方向的兩種履歷分別開關自動頁首頁尾，略過 PDF 建立及修改時間後比較兩份輸出。若升級瀏覽器後出現差異，先讀取兩份 PDF 的文字及文件屬性，再逐頁核對版面。PDF 文字可能經過壓縮，直接搜尋檔案位元組會漏掉網址。

[空白庫測試](../test/e2e/onboarding.spec.ts)從建立第一份任職到匯出、重開和拒絕過期請求。[文件測試](../test/standard.test.ts)直接讀取格式指南的四份檔案。每次更新格式時，連同最小範例及舊版本兼容性一起驗收。

### 改動時優先重跑的案例

| 風險 | 回歸測試與重點 |
| --- | --- |
| 私隱、批准、版本還原（CA-01、04、12、15） | [歷史](../test/history.test.ts)、[搬遷](../test/migration.test.ts)、[跨檔核對](../test/integrity.test.ts)。涵蓋跨行名稱、未提交批准、撤回、忽略檔案、退役代號及乾淨副本還原 |
| 量度值、日期、技能（CA-03、05、11、16） | [資料核對](../test/integrity.test.ts)、[寫入](../test/intake.test.ts)、[SQLite](../test/sqlite.test.ts)。把改句、爭議、任期空檔和背景經驗列為反例 |
| 交付、重讀、暫存、同名方向（CA-02、06、08、09、10、14） | [選材狀態](../test/choices.test.ts)、[操作保護](../test/e2e/safeguards.spec.ts)。以臨時庫模擬實際檔案變更，攔截剪貼簿和列印以免影響使用者裝置 |
| 鍵盤及文字對比（CA-07、13） | [自動掃描](../test/e2e/accessibility.spec.ts)只在虛構頁面載入開發依賴 axe-core。另直接計算單字元計數及矩陣符號與底色的對比，逐鍵核對 320 像素下的矩陣和對話框返回焦點 |

發佈前用 320、390、768、850 像素及桌面尺寸檢查長標題、留白、放大文字、選單與錯誤提示。核對剪貼簿權限被拒、讀屏軟件的焦點及提示。自動測試不能證明所有裝置或輔助技術均可用。

### Chrome 實機複驗

- **矩陣焦點（CH-01）**。在示範庫的「技能矩陣」把焦點移到 Angular 的 LO 背景格，將 Chrome 由 100% 放大至 400%。捲動外層頁面，再以 Shift+Tab 回到 RS 欄。四邊焦點框和欄名都應可見。Enter 開啟 Lantern Returns，Escape 回到同一欄。保留焦點重複縮放。根頁面的捲動留白和工具列共用高度，矩陣另按實際首欄及表頭修正內部捲動。
- **原生列印（CH-02）**。依[交付步驟](maintenance.md#print)各存一份短版及多頁長版。長版可在「全部原句」多選素材。核對文件標題、檔名、每頁的上下留白、最後一句和 JSON 順序，確認沒有本機網址或編輯器名稱。再試取消，確認工作區標題復原。使用支援分頁複製內距的瀏覽器時，列印樣式將垂直留白放在每頁的正文內，避免瀏覽器在頁邊加入文字。其餘瀏覽器沿用標準頁邊距。
- **字型與可讀性**。畫面保留 Inter。列印優先使用系統字型，避免部分 Chromium 版本將可變字型輸出為帶有字形邊界警告的 Type 3 字型。列印另會停用連字，請從 PDF 複製 `fluent` 核對首兩個字母，確認文字可搜尋，跨頁原句沒有遺漏、重複或裁切。

<a id="performance"></a>
## 效能比較

在相同裝置、Node.js 和 Git 版本執行 `npm run benchmark`。[測量程式](../test/benchmark.ts)只建立虛構資料，使用本機隨機連接埠。固定 46 個項目、229 句素材及 6 個方向，分別加入 0、4、12 份已批准案例。每個操作先暖機一次，再記錄 7 次工作區讀取、7 次相同 JSON 履歷匯出、5 次新增技能預覽的端到端中位毫秒數。結果不含建置時間。測試不會將個別機器的時限當作通過門檻。

若網站案例增多令一般履歷下載持續變慢，先檢查 `/api/export` 是否意外重建整個工作區。網站版本檢查可在一次讀取中共用不可變的 Git 物件，`git cat-file --batch` 以位元組長度處理跨行及多語文字。個別版本找不到時回到逐項核對，不能把預載成功當作發佈許可。保留即時工作檔檢查，避免跨請求重用舊批准結果。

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
   OR evidence_status LIKE '%pending-review%' OR evidence_status LIKE '%needs-confirmation%'
   OR evidence_review_status LIKE '%needs-confirmation%';

-- 各方向有哪些首選原句？
SELECT direction, priority, claim_id, role, project, sentence
FROM position_material
WHERE tier = 'primary'
ORDER BY direction, priority;
```

[資料表和視圖](../src/storage/report.sql)分開計算項目實作、背景、職位與學業技能。`tier` 分為 `primary`、`extra`、`alternative`。`evidence_status` 為空代表沒有直接關聯的成果紀錄。資料庫內僱主、職位和學業項目的數字編號只適用於該次快照，不可代替來源 ID。

項目實作技能取自項目直接技能及其原句已驗證的技能標記，按鍵去重。單有職位技能並不代表每個項目都曾實作。待重核的量度值不會代入查詢檔，查閱 `blocked_reason` 可找出停用原因。
