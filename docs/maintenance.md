# 經歷庫維護與復原

[使用指南](../README.md) · [資料規格](standard.md) · [開發與測試](development.md) · [升級](#upgrade) · [量度值](#measurements) · [還原選材](#restore) · [網站審批](#website)

本指南供管理自己經歷庫的人使用。所有 `npm` 指令在 **Career Atlas 程式目錄** 執行。下文的 `VAULT` 是私人經歷庫的絕對路徑。請先核對位置，避免在程式目錄建立私人紀錄。

<a id="upgrade"></a>
## 先在副本驗證升級

1. 在舊版本匯出需要保留的定稿，儲存未完成的表單，關閉服務及其他正在寫入的工具。另行備份整份經歷庫，包括隱藏檔案、Git 完整歷史、未提交及被忽略的必要資料。若是 Git 工作樹或舊式 `vault/` 子目錄，還要保存所屬倉庫和物件庫。單獨複製 Markdown 無法保留審批歷史。
2. 在私人位置建立測試副本。更新程式後執行 `nvm use`、`npm ci`。資料格式仍為 Career Vault v1，保留原有 UUID 和版本號。以下指令只在該次執行使用副本，日常選庫不變。

```sh
VAULT="/absolute/path/to/private-copy"
CAREER_VAULT="$VAULT" npm run -s career -- where
CAREER_VAULT="$VAULT" npm run check
```

3. 按檢查訊息逐項處理。先核對原始紀錄，再處理衍生檔。若只有索引過期，先把手寫內容移到來源檔，才執行 `CAREER_VAULT="$VAULT" npm run index`。重建會取代 `INDEX.md`。需要 SQLite 時再執行 `CAREER_VAULT="$VAULT" npm run sqlite`。
4. 重跑完整檢查，在副本用 `CAREER_VAULT="$VAULT" npm start` 試選常用方向、核對長短版及網站狀態。確認結果後才把本人核准的修訂套用到正式庫。不要覆蓋唯一備份。停止測試服務，再以 `npm run -s career -- where` 確認正式位置。需要切換才執行 `npm run use -- /absolute/path/to/vault`。

`npm run verify` 測試程式及虛構資料。`npm run check` 才會讀取指定經歷庫，涵蓋聯絡檔、歷史清單、網站審批、索引、連結及範本。工作區「資料檢查」只核對其可讀範圍。

## 常見提示與處理

| 遇到的情況 | 先核對 | 處理方法 |
| --- | --- | --- |
| 複製、列印或匯出暫停 | 是否有外部編輯、來源變更或爭議 | 按「重新載入並核對」。檢查變動後的原句、職位、簡介和警告。改用其他可用原句，或修正來源後重試。 |
| 預設選句已更新 | 方向鍵、長短版及被移除的代號 | 已編輯的版本可保留現有有效選句，或改用新預設。缺失代號不會自動重新加入。 |
| 內容尚未儲存 | 類型按鈕上的標記及「未儲存」提示 | 可切換類型查資料，返回後重新預覽。確認儲存或明確清除才結束草稿。瀏覽器重新整理、關閉分頁或換庫會清除記憶體中的暫存。 |
| 輸入換行或大括號後不能預覽 | 欄位旁的提示 | 履歷原句和簡介限單行。量度值標記須在來源檔連同證據設定。分工、佐證及案例正文可用純文字分段。刪除標題、表格、程式碼圍欄及 Markdown 連結。 |
| 任期空檔或沒有重疊 | 所屬僱主、主職位、其他職位、實際參與日期及核心階段 | 連續升職可銜接，兼任可重疊。確認每句歸屬與任期。離職後才上線的日期應放在上線欄位。避免以虛構日期填補空檔。 |
| 僱主與本人同名 | 是否確實以本人姓名自僱 | 只在事實相符時選「自僱」。受保護的別名、其他僱主及客戶仍不可出現在匿名文字。 |
| `answer_ids` 被拒絕 | `00-governance/decisions.md` 的分段 | 未決事項留在 `gaps`。取得答案後保留錨點，把項目移到「已處理」或 `Resolved`，再更新相關紀錄。 |
| 找不到技能實作 | 原句技能、項目直接技能及背景技能 | 明確標示本人使用的技能，核對職位或項目依據。只有職位標籤不會自動套用至所有項目。修訂後重建索引及常用報表。 |
| 已儲存但索引未更新 | 來源檔是否已存在、`INDEX.md` 有沒有手改、網站是否暫停讀取 | 先核對原始檔，避免重複提交。同時處理網站或索引問題，再執行 `npm run index` 和 `npm run check`。 |

<a id="measurements"></a>
## 舊量度值及證據

**先核對資料，再確認文字。** 工具會檢查欄位、歸屬、引用及文字是否一致，無法替本人判斷數據是否真確。請勿批量補上確認欄位。

1. 用 `npm run -s career -- find WA1` 找回原句、任職及證據路徑。以實際代號取代 `WA1`。檢查原句只含一個 `{{measurement}}`。
2. 比對原始紀錄的期間、樣本、分母、排除項目、成果歸屬及單位。`evidence_ref` 可指向已登記的獨立來源。若使用 Git 審閱報告，另填 `git_review: 報告ID#段落錨點`，實際 ID 和錨點用小寫英數及連字號。該段須連到正確的主體檔案，報告須已確認且沒有未決事項。本人陳述 `owner` 不能單獨作獨立證據。
3. 如原句為 `Raised participation by {{measurement}}.`，確認數值確為 `18%` 後，按[完整例子](standard.md#evidence)在 `measurement` 下加入 `verified_sentence: "Raised participation by 18%."`，並更新實際核實日期。標點和空格亦須吻合。改動數字或句意時重新評估依據。
4. 缺乏佐證時，先暫停使用該句。撤回核實要同步清空 `verified_on`。若有爭議，記錄未決事項並設為 `disputed`。可保留舊證據供核對，輸出會停用有問題的句子。若要長期改用定性描述，另行記錄有依據的原句及其來源，保留歷史。

舊紀錄若缺少核實句子仍可讀取。受影響的量度值不會代入履歷。其他合規選材可繼續使用，但完整檢查會指出待處理項目。結構損壞、歸屬錯誤或無效引用仍會阻止相關資料集載入。

<a id="restore"></a>
## 鎖定與還原私人選材

```sh
git -C "$VAULT" status --short --untracked-files=all
git -C "$VAULT" check-ignore -v -- 06-evidence/wa-attendance.md
CAREER_VAULT="$VAULT" npm run -s career -- resume outreach HA1 --manifest
```

上述路徑和代號僅供示例。`check-ignore` 沒有命中規則時可能沒有輸出並以狀態 1 結束。即使 `git status` 沒有顯示變更，也要確保需要的來源已納入私人版本。先檢視忽略原因、檔案內容和倉庫可見範圍，切勿為了通過檢查強制加入聯絡資料、私密原件或下載檔。工具不會自行執行 Git 寫入。

清單輸出成功後，按建議檔名保存於 `08-cv/`，另作私人提交。已提交版本的方向、日期、格式、來源及排序不可改寫。變更選材時另建版本。代號衝突應查明舊紀錄的歸屬，新項目另選代號。保留完整歷史，工具只能檢查本機可用的提交。

**還原演練**。在新的私人目錄建立獨立副本。先記下清單中的 `source_revision`、`position_id`、`format` 及有序 `bullet_ids`。以下以獨立經歷庫為例，替換實際值，目的目錄須尚未存在。

```sh
COPY="/absolute/path/to/new-private-restore"
REV="replace-with-source-revision"
git clone --no-local --no-checkout "$VAULT" "$COPY"
git -C "$COPY" switch --detach "$REV"
CAREER_VAULT="$COPY" npm run -s career -- resume outreach HA1
```

若舊提交把經歷庫放在 `vault/`，從其所屬倉庫複製，並把 `CAREER_VAULT` 指向該提交下實際的經歷庫根目錄。方向鍵去掉 `position-` 前綴。依清單順序給出全部原句 ID，長版用 `cv`。對照原句、職位、日期、摘要和警告。舊資料如未通過現行規則，保留原始提交，在副本釐清差異，別把新版產物當作當年定稿。要保存當時排版，請另存實際交付的檔案。

<a id="website"></a>
## 網站批准、撤回及換行差異

1. 在私人稿檢查整段正文、網址代稱、標題、摘要及所有別稱。自動檢查包含跨行名稱，仍須人工檢查間接識別資訊。確認項目及其原句，再提交來源。
2. 設定 `source_revision`，把 `visibility` 改成 `public-review`，核對展示文字後提交送審稿。
3. **取得明確許可後**，按[公開流程](standard.md#outputs)填寫批准日期、送審提交及公開狀態。檢視差異、重建索引並提交批准稿，再執行 `npm run check`。未提交的批准不可匯出。
4. 若提示版本不符，分別核對 `source_revision` 的項目、`reviewed_revision` 的送審稿及 `HEAD` 的批准稿。可用 `git -C "$VAULT" ls-files --eol -- 09-website/example.md` 確認換行。先另存任何未提交編輯。只有純換行差異時，使用編輯器將工作檔儲存成與提交一致的換行，再重讀核對。涉及內容變更則重新送審。
5. 撤回時把案例設回 `private`，清空 `reviewed_on` 和 `reviewed_revision`，重建索引並保存紀錄。重新匯出完整集合，確認該案例已消失。網站端只可在 `site --bundle` **成功**後替換整個集合，包括成功回傳的空集合。失敗時保留上一個有效輸出，切勿把錯誤當作空集合。如需立即撤下已發佈資料，另在實際網站處理。

案例格式有誤時，工作區會暫停整份網站清單並顯示檔案位置。修復後按「重新檢查」。私人履歷仍按其獨立來源核對。不要將經歷庫、選材清單、SQLite、履歷 JSON 或任何審批歷史交給公開網站。
