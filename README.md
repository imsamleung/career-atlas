
# Career Atlas

在本機整理工作經歷，按職缺挑選可追溯的原句，產生英文 CV、résumé 及已批准的匿名網站案例。介面使用繁體中文，職業、技能分類、求職方向、來源和時區由你設定。

Career Atlas runs locally. Bring your own experience, without a required employer, profession or job target. The dashboard is in Traditional Chinese. The [English format guide](docs/standard.md) includes a working example for a community coordinator.

| 想做的事 | 入口 |
| --- | --- |
| 先試用，毋須私人資料 | `npm run demo` · [虛構圖書館經歷](examples/library.ts) |
| 建立自己的經歷庫 | [首次使用](#start) · [Career Vault v1](docs/standard.md) |
| 查閱、寫履歷、準備網站 | [工作流程](#workflow) · [輸出及披露規則](docs/standard.md#outputs) |
| 測試程式、查詢 SQLite | [開發及查詢指南](docs/development.md) |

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

**已有 v1 經歷庫**則執行以下指令。`use` 會記住本機路徑及經歷庫 ID。切換後如有運行中的服務，請停止並重新啟動。

```sh
npm run use -- ../my-records
npm run check
npm start
```

Open [the private workspace](http://127.0.0.1:4317/). Select **新增紀錄 → 任職** to add a job and a sentence, then **求職方向** to create a target. In **履歷編輯器**, pick the target and export your résumé. See the [worked example](docs/standard.md#example) to use a text editor and CLI instead.

每份經歷庫有獨立目錄，可放在另一個私人 Git 倉庫。程式倉庫只保存程式、測試、規格和虛構資料。本機選擇在 Git 忽略的 `.local/active.json`。工具不會自動搜尋鄰近目錄。若要一次性切換，使用絕對路徑設定 `CAREER_VAULT`，例如 `CAREER_VAULT="$HOME/my-records" npm run check`。設定期間會停用 `init` 和 `use`，避免選錯資料。

<a id="workflow"></a>
## 從經歷到成稿

1. **記下事實。** 先搜尋僱主、項目及技能，升職沿用僱主，分期沿用項目代號。可以直接記一段任職和原句。項目、學歷、成果及網站案例按需要建立。
2. **核對來源。** 表單先展示變更及目標檔案，確認後才寫入經歷庫。原句指回職位或項目。待核實的證據不會自動升級為已核實。可用 Markdown 編輯器修訂原檔、補上佐證、維護語言及審批資料。
3. **按職缺選句。** 首選用於兩個版本，完整 CV 另加增補及其他任職。備選留作替換。編輯器會列明互斥、佐證問題、缺少簡介依據等。可下載 Markdown、JSON 或列印成 PDF。重新整理或關閉分頁前請保存需要的選材。
4. **分開處理發布。** 履歷含真實僱主，限求職用途。網站案例需另行匿名、送審及批准。`site --bundle` 只會輸出通過核對的展示文字。工具沒有上傳或發布步驟。

用 `⌘ K` 或 `Ctrl K` 找出某句曾在哪份工作使用，點擊技能可查直接經驗、背景接觸及學業例子。`INDEX.md` 可供離線閱讀。所有修訂回到來源 Markdown。SQLite、索引及匯出文件均由來源生成。

## 常用指令

| 指令 | 用途 |
| --- | --- |
| `npm run -s career -- help` | 列出完整用法 |
| `npm run -s career -- where` | 核對選定的 ID、路徑及時區 |
| `npm run index`、`npm run check` | 手動改檔後重建索引，完整核對資料、選材、版本及連結 |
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
