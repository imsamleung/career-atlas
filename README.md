# Career Atlas

在本機整理工作經歷，按職缺挑選可追溯的原句，產生英文 CV、résumé 及已批准的匿名網站案例。介面使用繁體中文，職業、技能分類、求職方向、來源和時區由你設定。

Career Atlas runs locally. Bring your own experience, without a required employer, profession or job target. The dashboard is in Traditional Chinese. The [English format guide](docs/standard.md) includes a working example for a community coordinator.

| 想做的事 | 入口 |
| --- | --- |
| 先試用，毋須私人資料 | `npm run demo` · [虛構圖書館經歷](examples/library.ts) |
| 建立自己的經歷庫 | [首次使用](#start) · [Career Vault v1](docs/standard.md) |
| 查閱、寫履歷、準備網站 | [工作流程](#workflow) · [輸出及披露規則](docs/standard.md#outputs) |
| 升級舊庫、排查提示、還原選材 | [維護與復原指南](docs/maintenance.md) |
| 測試程式、查詢 SQLite | [開發及查詢指南](docs/development.md) |
| 了解 Atlas 如何逐步獨立於 Career Vault | [獨立產品方案](docs/standalone.md)（提案，尚未實作） |

<a id="start"></a>
## 首次使用 · Quick start

在這個程式倉庫執行以下指令。使用 [.nvmrc](.nvmrc) 指定的 Node.js 版本和 npm。Git 用於版本鎖定、歷史代號核對和網站審批。安裝依賴後，日常操作可離線完成。

```sh
nvm use
npm ci
npm run demo
```

開啟 [示範工作區](http://127.0.0.1:4318/)，可新增及儲存測試資料。按 Ctrl+C 正常關閉時清除這份暫存庫。示範不會改變目前的正式選擇。不要在示範庫輸入真實私人資料。

**建立全新私人庫**時，替換顯示名稱和路徑。新目錄不能已經存在。可在姓名後加上時區，例如 `Europe/Paris`。省略時沿用建立當下的系統時區。

```sh
npm run init -- ../career-vault "Alex Taylor"
npm run -s career -- where
npm start
```

**已有 v1 經歷庫**，先備份私人庫及 Git 歷史，按[升級指引](docs/maintenance.md#upgrade)在副本執行檢查。舊有的 `measurement` 須經本人重核，再填寫 `verified_sentence` 才能沿用數字。程式不會自動修改舊文件或代你確認。`use` 會記住本機路徑及經歷庫 ID。切換後如有運行中的服務，請停止並重新啟動。

```sh
npm run use -- ../my-records
npm run check
npm start
```

Open [the private workspace](http://127.0.0.1:4317/). Select **新增紀錄 → 任職** to add a job and a sentence, then **求職方向** to create a target. In **履歷編輯器**, pick the target and export your résumé. See the [worked example](docs/standard.md#example) to use a text editor and CLI instead.

每份經歷庫有獨立目錄，可放在另一個私人 Git 倉庫。程式倉庫只保存程式、測試、規格和虛構資料。本機選擇在 Git 忽略的 `.local/active.json`。工具不會自動搜尋鄰近目錄。若要一次性切換，使用絕對路徑設定 `CAREER_VAULT`，例如 `CAREER_VAULT="$HOME/my-records" npm run check`。設定期間會停用 `init` 和 `use`，避免選錯資料。

<a id="workflow"></a>
## 從經歷到成稿

1. **記下事實**。先搜尋僱主、項目及技能。升職時選用原有僱主，自行決定是否結束前職及結束月份。兼任可保留原職位。原句及英文簡介限單行，私人分工、佐證和匿名案例正文可分段。英文名稱可用來建議檔名鍵，採用前可自行更改。
2. **核對來源**。先預覽目標檔案、任期及分工，再確認寫入。儲存第一句後可直接建立求職方向。佐證須另行核實，量度值、語言及網站批准資料可在來源 Markdown 修訂。
3. **按職缺選句**。總覽的「履歷原句」可查看全部素材。同名方向會附上鍵。首選用於兩個版本，完整 CV 另加增補及其他任職。備選留作替換。移除簡介依據後，簡介會自動省略。手機的選句及預覽頁都可展開「定稿前核對」。
4. **交付前覆核**。使用編輯器的「複製 Markdown」、「匯出」或「列印 / PDF」，每次都會重新核對本機來源。若來源已變，請按「重新載入並核對」。私人選材清單另需 Git 歷史。履歷包含真實僱主，請在定稿時另加聯絡資料。儲存 PDF 時選 A4 和預設邊距，按[列印核對步驟](docs/maintenance.md#print)檢查網址、標題及分頁。
5. **獨立審批網站**。案例必須匿名、送審、取得公開許可並提交批准版本。`site --bundle` 只輸出已通過核對的展示文字。網站文件有誤時先修復再匯出，其他履歷工作可繼續。工具不會上傳或發布。

**暫存範圍**。表單按紀錄類型保留，履歷選句按方向及長短版保留。兩者只存在目前分頁的記憶體。切換頁面或按工具列的「重新讀取資料」可保留輸入，重新預覽後才可儲存。預設選句更新時，未編輯的版本會跟隨新預設，已編輯的版本會要求你決定保留或重設。瀏覽器重新整理、關閉分頁或切換經歷庫會清除暫存，請先儲存或匯出。

用 `⌘ K` 或 `Ctrl K` 找出某句曾在哪份工作使用，點擊技能可查直接經驗、背景接觸及學業例子。`INDEX.md` 可供離線閱讀。所有修訂回到來源 Markdown。SQLite、索引及匯出文件均由來源生成。

## 常用指令

| 指令 | 用途 |
| --- | --- |
| `npm run -s career -- help` | 列出完整用法 |
| `npm run -s career -- where` | 核對選定的 ID、路徑及時區 |
| `npm run index`、`npm run check` | 手動改檔後重建索引，完整核對資料、選材、版本、公開批准及連結 |
| `npm run -s career -- find <keyword>` | 找任職、項目、技能或原句出處 |
| `npm run -s career -- timeline` | 按任職查項目 |
| `npm run -s career -- preview <target>` | 查看方向及原句清單 |
| `npm run -s career -- resume <target>`、`npm run -s career -- cv <target>` | 產生 Markdown，可另加 `--json` 或 `--manifest` |
| `npm run -s career -- site`、`npm run -s career -- site --bundle` | 私人審批清單、給網站的匿名 JSON |
| `npm run sqlite` | 重建經歷庫的 `local-only/queries/career.sqlite` |
| `npm run -s career -- schema` | 從驗證規則產生 v1 JSON Schema，無需選定資料 |
| `npm run verify` | 使用虛構資料驗收程式，詳見[測試指南](docs/development.md#testing) |

## 私隱及備份

服務只綁定 `127.0.0.1`，沒有帳戶登入。請在可信任的個人電腦使用，勿轉發連接埠。瀏覽器可看見私人工作內容及顯示名稱。聯絡檔、歷史清單和未批准的網站正文不會送入工作區。自動檢查無法判斷所有敏感名稱及陳述是否真確，外發前需由本人覆核。

工具不會代你 commit、推送或備份。定期備份整份私人庫和完整 Git 歷史，另行保留有需要的私人定稿。分享工具時只分享本程式倉庫，排除 `.local/`、下載檔和本機產物。
