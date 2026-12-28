# Career Atlas

**把工作經歷整理成有依據的英文履歷，並保留每次申請用過的版本。** Career Atlas 2.0.1 在個人電腦上運行，工作區由 Atlas 自己管理。可從空白個人檔開始，也可先試用虛構資料。日常使用毋須 Git、網絡帳戶或其他產品。

## 開始使用

**第一次打開？** 在歡迎頁按「使用說明」，選「另開分頁試編示範履歷」先看看成品。示範只供練習，請勿輸入私人資料。準備好後，回到原分頁按「填寫個人檔」。已有工作區時，可從頁頂隨時開啟「使用說明」，查看目前頁面的提示、第一份履歷的四個步驟和常見問題。按 Esc 或右上角的關閉按鈕即可回到原畫面。

### macOS App

解壓適合這部 Mac 的本機建置，開啟 **Career Atlas.app**。選單列會出現 **Atlas**，並用預設瀏覽器開啟本機頁面。第一次可選「建立工作區」、「從檔案匯入」或「試用示範」。關閉分頁只會離開畫面，請用選單列的「結束 Career Atlas」停止服務。

App 內置執行環境。本機建置使用 ad hoc 簽署，未經 Apple 公證。請只使用可信的建置。開發及封裝步驟見[開發指南](docs/development.md)。

### 從原始碼啟動

在專案目錄使用 [.nvmrc](.nvmrc) 指定的 Node.js 22.24.0。已安裝相同版本時可略過前兩行。

```sh
nvm install
nvm use
npm ci
npm start
```

開啟終端機顯示的網址，預設為 `http://127.0.0.1:4317/`。按 Ctrl+C 結束。若只想試用，改用 `npm run demo` 開啟 `http://127.0.0.1:4318/`，資料只存在該次服務的記憶體中。請勿在示範輸入私人資料。

## 第一份履歷

填寫履歷顯示名稱和時區，按「建立並開始」。以下是[虛構範例](examples/first.atlas.json)，請換成自己的經歷。

1. **記下做過的工作。** 在「新增紀錄」選「任職」，填寫僱主、實際職銜及起訖月份。例如在 North Pier Library 擔任 Outreach Coordinator，2023 年 6 月入職，勾選「仍在職」。
2. **寫一句英文成果。** 在同一頁的「第一句履歷素材」填寫 `Coordinated weekend reading groups for local families.`。履歷原句會直接出現在成稿。按「預覽變更」，核對後勾選確認，再按「儲存紀錄」。已有任職可直接到「新增紀錄」選「履歷原句」，毋須先建立項目。
3. **選擇想申請的職位。** 按「建立求職方向」，或在「新增紀錄」選「求職方向」。方向名稱可填 Community Outreach。至少選一句作「首選」，再次預覽、確認並儲存。
4. **預覽和輸出履歷。** 按「預覽履歷」調整選句及次序。精簡履歷列出已選任職，完整 CV 保留全部任職和預設的增補句。按「列印 / PDF」輸出，核對頁數並關閉瀏覽器頁首及頁尾。需要聯絡資料時，在最終交付檔另加。

「匯出」可下載 Markdown 或排版 JSON。選「保存私人版本」會保留當時的成稿及選句，可在「資料管理」重看及下載。

分頁內未保存的選句和表單草稿會在重新整理或離開後消失。保存的版本不會隨日後修訂改變。若要保留當時的版面和頁碼，請另存實際交付的 PDF。

## 從其他產品加入資料

唯一資料交換格式為 **Atlas JSON v1**。Career Vault 或其他來源須先在來源端完成轉換。Atlas 不掃描相鄰目錄、不解析外部產品的原生檔案，也不回寫或同步外部資料。

- [給轉換程式作者的介面規格](docs/standard.md) · [JSON Schema](schema/atlas-v1.schema.json)
- [首批資料](examples/first.atlas.json) · [追加資料](examples/extend.atlas.json) · [完整示範](examples/demo.atlas.json)

在全新測試工作區匯入首批範例，核對後會新增 5 項。再從「資料管理」加入第二份檔案，會新增 2 項。重送第二份時，兩項都會標為相同。**同一類別、同一代號但內容不同時，整批停止。** 請先在來源端移除重送或修正映射。更正現有紀錄請在 Atlas 內預覽修訂。

只想驗證來源檔案時可直接執行以下命令，兩者都不會開啟私人工作區。

```sh
npm run -s career -- validate examples/first.atlas.json
npm run -s career -- validate examples/extend.atlas.json --against examples/first.atlas.json
```

macOS App 也內置相同 CLI，可供外部工具直接呼叫。下例假設 App 位於「應用程式」，使用其他路徑時請相應替換。

```sh
ATLAS="/Applications/Career Atlas.app/Contents/MacOS/CareerAtlas"
"$ATLAS" --cli where
"$ATLAS" --cli schema
"$ATLAS" --cli example | "$ATLAS" --cli validate -
```

## 資料和備份

工作區預設在 macOS 的 `~/Library/Application Support/Career Atlas`。桌面版可從選單列顯示目前資料夾。CLI 用 `npm run -s career -- where` 查詢路徑。如需指定工作區，請用程式目錄外的專用絕對路徑設定 `ATLAS_HOME`。App 內置的 `--cli` 沿用桌面版上次選擇的工作區。從原始碼運行的 Node CLI 不讀取桌面偏好，若使用自訂位置，兩邊請先用 `where` 核對。

| 目的 | 操作 | 保留內容 |
| --- | --- | --- |
| 轉交資料至另一個 Atlas 工作區 | 資料管理 → 匯出私人 JSON | 目前紀錄、私人筆記和佐證。新工作區需另行批准網站案例 |
| 保留可復原副本 | 資料管理 → 建立本機備份 | 完整 SQLite 快照，含已保存履歷版本。還原到新目錄並重設公開批准 |
| 查看過往申請 | 資料管理 → 已保存的履歷版本 | 成稿、選句、當時的來源識別和程式版本 |
| 發佈前核對匿名案例 | 網站案例 → 核對匿名內容 | 只有已在此工作區批准及仍然有效的展示欄位可匯出。Atlas 不會代為上載 |

**工作區、報表、備份和私人匯出均未加密。** 只在受信任的單人電腦使用。請定期把已核對的備份另存至安全的獨立位置。切勿把資料放在程式目錄、版本控制或公開分享目錄。出現無法開啟的情況時先保留原件，按[維護及復原手冊](docs/maintenance.md)處理。

## 進一步閱讀

- [產品決策與資料邊界](docs/standalone.md)
- [Atlas JSON v1 介面規格](docs/standard.md)
- [維護、CLI、備份與復原](docs/maintenance.md)
- [開發、測試與封裝](docs/development.md)
- [2.0 驗收紀錄與限制](docs/acceptance.md)
