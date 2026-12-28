# 開發、測試與封裝

本專案的可交付物包括本機工作區、瀏覽器介面、命令列、macOS 啟動器、交換規格和虛構範例。程式可從乾淨原始碼副本建置。測試毋須任何人的私人資料、相鄰專案或 Git 歷史。

## 環境與驗證

```sh
nvm install
nvm use
npm ci
npx playwright install chromium webkit
npm run verify
npm run benchmark
```

- [.nvmrc](../.nvmrc) 固定 Node.js 22.24.0。這是本次驗證及封裝版本。原始碼使用 Node 直接執行可移除型別的 TypeScript，`node:sqlite` 在此版本會向 stderr 發出實驗性提示。必須另跑 TypeScript 檢查。
- `npm start` 先建置介面再啟動本機服務。需要獨立的示範環境時使用 `npm run demo`。`npm run serve` 只使用已建置檔案。`PORT` 可指定 1024 至 65535 的本機連接埠。桌面啟動器由作業系統分派埠。
- `npm run verify` 依次執行 `typecheck`、`lint`、`format:check`、Vitest 和建置後的 Playwright。`npm run test:ui` 和 `npm run test:e2e:ui` 只限本機開發。Playwright 預設使用 `127.0.0.1:45397`，如有衝突請設定 `ATLAS_TEST_PORT`。不重用既有伺服器。
- Playwright 的桌面專案為 Chromium 1440 × 980，手機專案為 WebKit 390 × 844。部分測試另設窄視窗。HTTP 合約測試只在桌面專案執行一次。視覺基準只在 macOS 比對。更新基準前先核對差異，保留虛構內容。測試預設不保留瀏覽紀錄、影片或追蹤檔。
- 基準測試在暫存目錄建立 SQLite 主庫及回送服務，用相同虛構資料量比較不同批准數目。讀取與履歷匯出各暖機後量度七次，新增預覽五次，報告中位數。請記錄平台、版本及樣本量。

## 程式分工

| 位置 | 責任 |
| --- | --- |
| [schema.ts](../src/core/schema.ts)、[transfer.ts](../src/shared/transfer.ts) | 唯一外部格式的型別、嚴格欄位、預設值、大小上限及 JSON 重複鍵檢查 |
| [library.ts](../src/core/library.ts)、[validation.ts](../src/core/validation.ts) | 以完整資料建立關聯，驗證穩定代號、來源、歸屬、任期、選材、資格、量度值和草稿 |
| [exchange.ts](../src/core/exchange.ts) | 比較目標和輸入，建立新增、相同、衝突和警告清單。只在沒有衝突時產生整批候選資料 |
| [intake.ts](../src/core/intake.ts)、[edit.ts](../src/core/edit.ts)、[review.ts](../src/core/review.ts) | 新增、修訂、處理待辦與證據狀態。候選資料先通過相同的完整驗證 |
| [service.ts](../src/service.ts) | 共用操作，建立預覽、核對確認、保存版本、限制公開批准。供 CLI 和 HTTP 調用 |
| [workspace.ts](../src/storage/workspace.ts)、[editions.ts](../src/storage/editions.ts)、[backup.ts](../src/storage/backup.ts) | 主庫、交易、識別、版本、備份與復原 |
| [sqlite.ts](../src/storage/sqlite.ts)、[report.sql](../src/storage/report.sql) | 獨立的私人分析報表。以欄位白名單產生，可隨時重建 |
| [selection.ts](../src/core/selection.ts)、[compose.ts](../src/shared/compose.ts) | 由已驗證的關聯產生選材資料。瀏覽器和 CLI 共用組稿邏輯和 Markdown 輸出 |
| [snapshot.ts](../src/core/snapshot.ts)、[disclosure.ts](../src/core/disclosure.ts) | 私人前端讀取欄位、常見披露風險篩查、案例審批依據及可輸出的展示欄位 |
| [cli.ts](../src/cli.ts)、[http.ts](../src/http.ts)、[server.ts](../src/server.ts) | 命令列、受限的本機操作和程序生命週期。瀏覽器無權選擇磁碟位置 |
| [main.tsx](../dashboard/src/main.tsx)、[Workspace.tsx](../dashboard/src/Workspace.tsx) | 首次使用、示範、切頁、讀取、資料管理、匯入預覽和備份 |
| [UsageGuide.tsx](../dashboard/src/UsageGuide.tsx)、[context.ts](../dashboard/src/context.ts) | 首次使用教學、頁面和紀錄類型提示、常見問題。與首頁共用下一步判斷，與求職方向表單共用原句可用條件 |
| [Capture.tsx](../dashboard/src/Capture.tsx)、[Editing.tsx](../dashboard/src/Editing.tsx) | 新增與預覽、欄位修訂及放棄變更確認 |
| [Builder.tsx](../dashboard/src/Builder.tsx)、[Chooser.tsx](../dashboard/src/Chooser.tsx)、[choices.ts](../dashboard/src/choices.ts) | 依方向保存分頁內選材、分組排序、履歷範圍、交付及核對 |
| [Versions.tsx](../dashboard/src/Versions.tsx)、[Paper.tsx](../dashboard/src/Paper.tsx)、[canonical.ts](../src/shared/canonical.ts) | 查閱及沿用既有版本、共用英文成稿。比較資料時忽略物件鍵次序，保留陣列次序 |
| [main.swift](../scripts/macos/main.swift) | 選單列、工作區選擇、還原入口、內置 CLI 及本機服務啟停 |

新增頁面、紀錄類型、選句規則或變更介面文字時，請同步核對網頁「使用說明」、[首次使用範例](../examples/first.atlas.json)和[桌面指南](../scripts/macos/Guide.txt)。[操作測試](../test/e2e/guide.spec.ts)涵蓋各頁、另開示範、返回焦點、選句及窄螢幕。[首次使用測試](../test/e2e/onboarding.spec.ts)會分別試行一併儲存和稍後補寫原句。

### 編輯、組稿及版本的約束

- `cvPositions` 在尚未建立方向時，從已有原句提供 `temporary` 選項，優先使用任期齊全且可用的任職。臨時鍵 `my-cv` 不寫入 `positions`。沒有可選原句時，檢查會回傳 `ok: null`。已保存方向一律以 `primary` 初始化，`extra` 和 `alternatives` 仍可手動加入。
- 網頁輸出一律帶 `format: "cv"` 和 `scope: { includeJobs: string[], omitSchools: string[] }`。已選原句自動帶出任職，`includeJobs` 追加僅顯示標題和任期的任職。未略去的學歷照常核對證據及獎項。無效或重複的代號會拒絕。省略 `scope` 時保留 2.0 命令列的 `resume` 與 `cv` 規則。外部來源仍只接受 Atlas JSON v1。
- `reconcile` 只讓未改動的分頁選材自動跟隨新預設。若已有自訂選材，遇到首個具名方向、預設改動或失效引用時，須保留仍可用的選材，提示確認後才可交付。工作區切換需先確認捨棄未保存內容，切勿移植到另一份工作區。
- 任職按履歷順序顯示，同一任職內可移動整個項目，同一項目內可移動原句。調序、移除和關閉選單要保留合理的鍵盤焦點。`compose` 同時約束預覽、儲存及匯出。修訂對話框開啟時不能交付舊內容，包括直接列印。未保存表單與選材保留在分頁記憶體，瀏覽器離頁提示不能代替保存。
- 保留的成稿是 `SavedEdition` v1，申請名稱使用現有 `title` 欄位。`fromEdition` 以原句代號及能唯一配對的任職和學歷重建選材，按最新資料組稿。原方向缺失或內容不同時要先提示，確認才替換分頁選材。無法可靠配對時仍可查看舊稿。不要將私人識別或覆核狀態加進 `Packet`。
- [組稿及修訂測試](../test/cv.test.ts)、[分頁選材測試](../test/choices.test.ts) 和 [網頁流程](../test/e2e/cv.spec.ts) 覆蓋這些界線。變動共用模組時需同步核對 [macOS 封裝清單](../scripts/package-mac.ts)，封裝測試須從專案外的乾淨目錄執行。

### 交換規格和私人資料

只接受[標準文件](standard.md)。檔案、標準輸入和介面使用相同輸入結構。不把外部產品的目錄規則、資料庫驅動或轉換邏輯放進核心。請在來源端維護轉換程式，使用兩份[範例](../examples/first.atlas.json)及[追加資料](../examples/extend.atlas.json)驗證映射。

修改欄位時先更新 `exchangeSchema` 和語意檢查，再重新產生可分發規格。

```sh
node src/cli.ts schema > schema/atlas-v1.schema.json
npm run -s career -- validate examples/first.atlas.json
npm run -s career -- validate examples/extend.atlas.json --against examples/first.atlas.json
npm run -s career -- validate examples/demo.atlas.json
```

[test/standard.test.ts](../test/standard.test.ts) 核對產生檔與執行中規格相同，再透過另一套嚴格的 Ajv 2020 驗證器與格式檢查驗證範例和錯誤樣本。跨紀錄引用、時區、日期先後、欄位組合和文字篩查仍由 Atlas 檢查。若加入集合，亦要檢查代號命名空間、SQLite 外鍵、主庫版本、讀取投影、匯入摘要、組稿、匿名輸出和復原。

### 交給外部來源的規格包

只需分發 `docs/standard.md`、`schema/atlas-v1.schema.json` 和 `examples` 下的 `first.atlas.json`、`extend.atlas.json`、`demo.atlas.json`。保留相對目錄，便可離線查閱範例。不要附上工作區、副本、其他來源資料或執行環境。完成驗證後，可在專案根目錄建立規格包。請使用新輸出位置。

```sh
OUT="$(mktemp -d)"
mkdir -p "$OUT/Atlas-JSON-v1/docs" "$OUT/Atlas-JSON-v1/schema" "$OUT/Atlas-JSON-v1/examples"
cp docs/standard.md "$OUT/Atlas-JSON-v1/docs/"
cp schema/atlas-v1.schema.json "$OUT/Atlas-JSON-v1/schema/"
cp examples/first.atlas.json examples/extend.atlas.json examples/demo.atlas.json "$OUT/Atlas-JSON-v1/examples/"
(cd "$OUT" && zip -q -r Atlas-JSON-v1.zip Atlas-JSON-v1)
echo "$OUT/Atlas-JSON-v1.zip"
```

### 交易與重試

1. `Workspace.read()` 在一致的交易內重建 `Library`，產生包含工作區 ID、修訂號、正規化資料和批准的 `stamp`。保存履歷副本不改動這些來源。
2. 建立預覽時核對 `stamp`。合併摘要 `digest` 綁定該次的目的地及正規化輸入，修訂摘要綁定候選資料。物件鍵排序，保留陣列次序。預覽不會改動紀錄。
3. 確認時使用 `BEGIN IMMEDIATE`。在鎖內重查目標、重算候選與摘要，只寫入有變更的紀錄，撤回受影響的批准。整批成功才提交。重複匯入相同資料不推進修訂號。
4. 失敗會回滾。遇到過期、鎖定或中斷，先讀回實際結果再決定是否重新預覽。不要自動沿用舊確認或盲目再存一份履歷版本。

`workspace.sqlite` 使用 `application_id = 0x43415432`、`user_version = 1`，另有 `workspace.id` 供識別核對。每個集合各用一張 STRICT 表，按紀錄保存 JSON，檢查代號一致，對固定關係設外鍵。載入時再核對跨類別及多值關係。私人報表使用 `application_id = 1128354892`。報表工具拒絕替換其他類型的檔案。

`VACUUM INTO` 在私有暫存位置建立一致副本。再次讀取時核對 SQLite 結構、外鍵、職涯資料和歷史版本內容。復原時在全新暫存庫的一個交易內重建資料與版本，核對結果後才放到新的工作區。新目的地不會承接原有公開批准。完整程序見[維護手冊](maintenance.md)。

### 資料出口

- `Snapshot` 供本人操作。名稱、履歷原句、工作記錄與部分私人筆記只可留在本機。新資料欄位要逐個決定是否加入。
- `Packet` 是履歷成稿。由 `compose` 檢查任期、來源、互斥組、技能與簡介依據，排除內部 ID 及私人備註。交付前服務端重新組稿，前端核對文字或排版資料與當時預覽一致。
- `SavedEdition` 是私人歷史。保存 ID、當時的有序選句、來源摘要、方向、版本、時間及完整成稿。下載是獨立操作。沒有 PDF 位元組，也不可重新匯入為現有資料。
- 網站案例僅提供 `slug`、`title`、`description`、`featured`、`body`。審批綁定匿名內容、職位、引用原句、項目、僱主和有關證明。資料變更時重新計算，匯出前再核對有效性。核准不會觸發網絡發佈。
- 工作區 JSON 保留來源和私人欄位。資料最小化及人手核對仍然必要。摘要只能檢查內容是否相同，無法證明提交者身份或證據真確性。

## 內部 HTTP 介面

只綁定 `127.0.0.1`，使用所屬埠的 Host 和 Origin。API 要求 `X-Career-Client: dashboard`。若有 Fetch Metadata，必須是同源。寫入另需相符 Origin 和 `application/json`。靜態資源只有建置頁面和指定類型的資產。回應禁用快取。通道沒有獨立登入，同機程式仍屬信任邊界。外部工具應使用[文件和 CLI](standard.md)。

以下路徑以 `/api/` 開始。從私人頁面開啟 `/?demo` 時改走 `/api/demo/`，共用該次服務的虛構記憶體工作區。純示範服務不會開啟任何私人主庫。

| 操作 | 請求 |
| --- | --- |
| `GET data` | 未初始化時回傳 `setup` 和 `stamp`，其餘情況回傳私人畫面資料 |
| `POST workspace` | `stamp, name, zone` |
| `GET exchange/schema`、`GET exchange/example` | 下載格式或首批範例 |
| `POST exchange/preview`、`POST exchange/merge` | `stamp, document`。合併另需 `digest` 和 `confirmed: true` |
| `POST exchange/export`、`POST backup` | `stamp, confirmed: true` |
| `POST records/preview`、`POST edit/preview` | `stamp, entry` |
| `POST records/save`、`POST edit/save` | `stamp, entry, digest, confirmed: true` |
| `POST export` | `stamp, key, format, ids, output` 及上述 `scope`。`output` 可用 `markdown`、`json`、`version`，僅 `version` 可選傳 `label`（單行，最多 100 字元） |
| `POST versions/open` | `stamp, id` 取得當時保存的私人版本 |
| `POST cases/review`、`POST cases/approval` | `stamp, id`。批准另需核對所得 `digest` 及 `confirmed: true`，撤回時摘要為 `null` |
| `GET site/<id>` | 重新核對批准後匯出單一案例 |

## macOS 封裝與版本更新

```sh
npm run verify
npm run package:mac
```

封裝需要 macOS、可用的 Xcode 命令列工具、Swift 編譯器、對應 SDK、`sips`、`iconutil`、`codesign`、`ditto` 和附帶 LICENSE 的指定 Node 發行版。編譯目標為 macOS 13，同架構封裝。執行過的平台以[驗收紀錄](acceptance.md)為準。

[封裝程式](../scripts/package-mac.ts) 在 `releases/` 的新目錄內建立 App 和 ZIP。只複製明確清單內的執行檔、服務模組、建置資產、格式、虛構資料、所需相依套件、授權及指南。新增執行期模組時必須同步核對此清單。桌面版透過內置執行環境啟動服務，監看父程序輸入管道，桌面程序結束時服務也會停止。

[封裝測試](../scripts/verify-mac.ts) 使用全新位置及 `--check-launch` 驗證真正的子程序、內置 CLI、離線驗證、兩批匯入、關閉與重開、保存版本和備份復原。此模式不會修改桌面偏好或自動開啟瀏覽器。封裝程式會把 ZIP 解壓至系統暫存位置，重新核對簽署、讀取使用指南，再運行啟動測試。請使用專案以外的暫存位置，避免上層的 `node_modules` 掩蓋缺漏。資源檔名使用 ASCII，中文指南內容以 UTF-8 儲存在 `Guide.txt`。

- `package.json`、鎖定檔和 [version.ts](../src/version.ts) 的發布版本應一致。更改資料結構前保留可讀的舊版備份，明確更新主庫版本並以獨立副本測試升級和失敗復原。當前版本拒絕未知結構。
- 交換格式與主庫分開版本管理。破壞既有交換語意的改動須有新版本、範例和來源端說明。
- 此建置只作 ad hoc 簽署。正式向公眾分發仍需相應的簽署、公證與乾淨機器驗收。請勿把本機的簽署檢查當成公開發行認證。
