import { useLayoutEffect, useRef, useState } from 'react'
import { cvPositions } from '../../src/shared/model.ts'
import { ArrowRight, BookOpen, ChevronDown, ChevronRight, ExternalLink, X } from 'lucide-react'
import {
  exampleSentence,
  nextResumeStep,
  pages,
  resumeSteps,
  useAtlas,
  type IntakeKind,
  type Page,
} from './context.ts'

type Guide = {
  title: string
  tip: string
  action?: { label: string; run: () => void }
  welcome?: boolean
  demo?: boolean
}

const pageTips = {
  claims: '按任職尋找英文原句，打開後可修訂、查看依據或加入目前的 CV。',
  education: '選擇院校可修訂名稱、資格、日期和成績。在「我的 CV」的「任職與學歷」可決定今次列出哪些學歷。',
  versions:
    '按名稱、日期或編號（例如 #2）搜尋，打開版本查看當時保存的內容。「以此建立新稿」會先用最新資料重新組稿，待你核對後再套用。',
  timeline: '按任職查看職銜、月份和相關項目。升職時按「新增任職」，沿用原來的僱主，再填寫新職銜和月份。',
  projects: '需要把多項成果歸到同一份工作計劃時，按「新增項目」。一般職責可直接記在任職下。',
  skills:
    '按技能名稱查看哪些工作用過它。想在履歷顯示技能，要在相關原句選取直接使用的技能，再選用該句。已有求職方向時，只會顯示該方向清單內的相關技能。',
  evidence: '按「新增佐證」，選擇對應原句，寫清楚資料來源和限制。新佐證仍待核實，請自行查證後才引用數字。',
  builder:
    '在「全部原句」加減成果，按「任職與學歷」決定列出哪些經歷。箭嘴只移動同組原句或整個項目。手機可切換「選句」和「預覽」。',
  portfolio:
    '從工作項目的原句建立私人草稿。移除僱主和客戶等識別資料，逐項核對並批准後才可匯出。Atlas 不會自動發佈。',
  settings: '在「編輯個人檔」更改姓名、時區和語言。這裡也可匯入和備份。過往的成稿在主選單「版本紀錄」。',
  quality:
    '先看未通過的項目，按提示核對來源和原句。「未檢查」表示資料尚不足，例如未有可用原句時無法檢查預設履歷。',
}
const captureTips: Record<IntakeKind, string> = {
  job: '填寫實際職銜和起訖月份。仍在這裏工作就勾選「仍在職」。在「第一句履歷素材」寫一句英文，可一併儲存任職和原句。',
  project:
    '選擇參與這項工作的任職。填寫項目名稱和可披露的標題，把內部背景留在私人筆記。履歷只使用你選取的原句。',
  claim: '先選任職。若這句描述日常職責，「原句歸屬」可留在任職層面。用英文寫一件自己做過、可以查證的事。',
  skill: '先在技能清單查找相近的名稱。填寫技能名稱和分類，再在相關履歷原句勾選這項技能。',
  education: '填寫院校及取得的資歷。不確定的月份可留空。請使用你想在英文履歷上顯示的寫法。',
  evidence: '選擇對應原句。在「支持的範圍及限制」交代依據，例如活動簽到表能證明出席人數，卻無法證明滿意度。',
  position: '填寫你想申請的職位，至少預選一句。這個方向可供日後重用。英文簡介可先留空。',
  website: '選擇有可用原句的項目，填寫匿名摘要和正文，再勾選依據。儲存後到「網站案例」核對內容與披露權限。',
}

export function WorkspaceGuide({ page, kind }: { page: Page; kind: IntakeKind }) {
  const { data, capture, builder } = useAtlas()
  const demo = data.location === 'demo'
  const title = pages[page].name
  if (page === 'capture') return <GuideButton title={title} tip={captureTips[kind]} demo={demo} />
  if ((page === 'overview' || page === 'builder') && !cvPositions(data).length) {
    const step = nextResumeStep(data)
    const { title: record, tip } = resumeSteps[step]
    return (
      <GuideButton
        title={title + ' · 下一步'}
        tip={tip}
        demo={demo}
        action={{ label: '新增' + record, run: () => capture(step) }}
      />
    )
  }
  if (page === 'overview')
    return (
      <GuideButton
        title={demo ? '在示範工作區練習' : '從首頁開始'}
        demo={demo}
        tip={
          demo
            ? '打開「我的 CV」，換一個求職方向，看看同一段經歷如何寫成不同履歷。'
            : '按一個求職方向查看相應履歷。想加入新經歷，可在選單的「新增紀錄」選擇任職或履歷原句。'
        }
        action={{ label: '開啟我的 CV', run: () => builder() }}
      />
    )
  return <GuideButton title={title} tip={pageTips[page]} demo={demo} />
}

export function WelcomeGuide({ importing, start }: { importing: boolean; start: () => void }) {
  return (
    <GuideButton
      welcome
      title={importing ? '從檔案匯入' : '第一次使用'}
      tip={
        importing
          ? '只接受 Atlas JSON v1。選擇檔案後先核對預覽，勾選確認再匯入。手上只有一般履歷文件，可改選「建立工作區」逐段輸入。'
          : '先填寫履歷上使用的姓名，確認時區，按「建立並開始」。只想先看看成品，可以用虛構資料試編。'
      }
      action={importing ? undefined : { label: '填寫個人檔', run: start }}
    />
  )
}

function GuideButton(props: Guide) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        type="button"
        className={props.welcome ? 'guide-intro' : 'guide-trigger'}
        aria-haspopup="dialog"
        aria-label="使用說明"
        aria-describedby={props.welcome ? 'guide-subtitle' : undefined}
        onClick={(event) => {
          // Safari does not always focus a clicked button before opening a dialog.
          event.currentTarget.focus({ preventScroll: true })
          setOpen(true)
        }}
      >
        <BookOpen size={props.welcome ? 21 : 17} />
        <span>
          使用說明{props.welcome && <small id="guide-subtitle">跟着例子，完成第一份英文履歷</small>}
        </span>
        {props.welcome && <ChevronRight size={18} />}
      </button>
      {open && <GuideDialog {...props} close={() => setOpen(false)} />}
    </>
  )
}

function GuideDialog({ title, tip, demo, welcome, action, close }: Guide & { close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [questions, showQuestions] = useState(false)
  useLayoutEffect(() => {
    const element = dialog.current!
    element.showModal()
    return () => element.close()
  }, [])
  // The native close event is queued. Clear our state immediately so a
  // keyboard user can reopen the guide without waiting for that event.
  function dismiss() {
    dialog.current?.close()
    close()
  }
  return (
    <dialog
      className="inspector usage-guide"
      ref={dialog}
      aria-labelledby="guide-title"
      onCancel={dismiss}
      onClick={(event) => {
        if (event.target === dialog.current) dismiss()
      }}
      onKeyDown={(event) => {
        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') event.preventDefault()
        event.stopPropagation()
      }}
    >
      <div className="inspector-shell">
        <div className="inspector-header">
          <BookOpen size={20} />
          <h2 id="guide-title">使用說明</h2>
          <button type="button" className="icon close-panel" aria-label="關閉使用說明" onClick={dismiss}>
            <X size={20} />
          </button>
        </div>
        <div className="guide-content" tabIndex={0} role="region" aria-label="說明內容">
          <section className="guide-hint">
            <h3>{title}</h3>
            <p>{tip}</p>
            {demo && <p>請只使用虛構資料。示範內容在服務結束後清除。</p>}
            {(action || welcome) && (
              <div className="guide-actions">
                {action && (
                  <button
                    type="button"
                    className="btn primary"
                    onClick={() => {
                      dismiss()
                      action.run()
                      if (!welcome) {
                        requestAnimationFrame(() =>
                          document
                            .querySelector<HTMLElement>('main .heading h1')
                            ?.focus({ preventScroll: true }),
                        )
                      }
                    }}
                  >
                    {action.label}
                    <ArrowRight size={15} />
                  </button>
                )}
                {welcome && <DemoLink />}
              </div>
            )}
          </section>
          <div role="group" aria-label="說明主題" className="mode-choice">
            <button type="button" aria-pressed={!questions} onClick={() => showQuestions(false)}>
              第一份履歷
            </button>
            <button type="button" aria-pressed={questions} onClick={() => showQuestions(true)}>
              常見問題
            </button>
          </div>
          {questions ? <Questions demo={demo} welcome={welcome} /> : <FirstResume demo={demo} />}
        </div>
      </div>
    </dialog>
  )
}

function DemoLink() {
  return (
    <a href="/?demo#builder" target="_blank" rel="noopener noreferrer">
      另開分頁試編示範履歷
      <ExternalLink size={14} />
    </a>
  )
}

function FirstResume({ demo }: { demo?: boolean }) {
  return (
    <ol className="guide-steps" aria-label="製作第一份履歷的步驟">
      <li>
        <h3>記下做過的工作</h3>
        <p>在「新增紀錄」選「任職」，填寫僱主、實際職銜和起訖月份。如果目前仍在這裏工作，勾選「仍在職」。</p>
        <p className="guide-example">
          例如自 2023 年 6 月起，在 <span lang="en">North Pier Library</span> 任職{' '}
          <span lang="en">Outreach Coordinator</span>。
        </p>
      </li>
      <li>
        <h3>寫一句可以放上履歷的英文</h3>
        <p>在同一頁的「第一句履歷素材」寫下具體貢獻。假設你負責為區內家庭統籌週末閱讀小組，可以這樣寫。</p>
        <blockquote lang="en">{exampleSentence}</blockquote>
        <p>這句英文就是「履歷原句」，成稿會沿用原文。按「預覽變更」，核對後勾選確認，再按「儲存紀錄」。</p>
        <p className="guide-example">已有任職？在「新增紀錄」選「履歷原句」即可補寫。</p>
      </li>
      <li>
        <h3>預覽並選取內容</h3>
        <p>
          按「預覽履歷」直接看第一份
          CV。到「全部原句」選擇成果，到「任職與學歷」調整顯示的經歷。求職方向可稍後才建立。
        </p>
      </li>
      <li>
        <h3>保存版本和交付履歷</h3>
        <p>先核對英文預覽。用「列印 / PDF」另存 PDF，或在「匯出」下載英文履歷。需要聯絡資料時另加。</p>
        <p>
          {demo
            ? '「暫存示範版本」只保留到服務結束。'
            : '要保留這次申請的文字和選句，按「保存版本」，可加上申請名稱。日後到「版本紀錄」重看。'}
        </p>
      </li>
    </ol>
  )
}

function Questions({ demo, welcome }: Pick<Guide, 'demo' | 'welcome'>) {
  const questions = [
    [
      '需要先填完所有資料嗎？',
      '有一段任職和一句可用的英文原句就可以預覽。工作項目、技能、學歷和佐證可以後補。僱主代號、原句前綴和方向代號可留空，由系統產生。',
    ],
    [
      '如何更正僱主、學歷、姓名或原句？',
      '在「工作經歷」點選職位或學歷，可修改僱主、職銜或院校等。姓名在「工作區設定」修改。也可搜尋並編輯原句。連結量度值的原句須另行核實。先預覽修訂並確認，再儲存。',
    ],
    [
      '為甚麼找不到原句，或簡介消失了？',
      '在「我的 CV」切換到「全部原句」，清除搜尋條件。按原句旁的資訊圖示查看來源和限制。有爭議或缺少任職歸屬的原句可能無法選用。移除支持簡介的原句時，簡介也會省略。',
    ],
    [
      '如何只列職銜及日期？',
      '選句會自動帶出相關任職。若只希望交代任期，先移除該任職的原句，再於「任職與學歷」勾選「只列職銜及日期」。舊方向的補充句仍可從「全部原句」加入。',
    ],
    [
      '怎樣為另一份申請保留不同選句？',
      '在「我的 CV」調整選句後按「保存版本」。求職方向可重用預選句。要保留任職及學歷的選擇，請保存版本。重新整理或關閉分頁會失去未儲存的表單和選句。',
    ],
    [
      '怎樣交付 PDF？',
      '按「列印 / PDF」，在列印視窗選擇儲存為 PDF，關閉頁首及頁尾，檢查頁數。需要聯絡資料時請在最終交付檔另加。保存版本只記錄成稿與選句，請另存實際送出的 PDF。',
    ],
    [
      '能直接匯入 Word 或 PDF 嗎？',
      '只接受 Atlas JSON v1。可在歡迎頁的「從檔案匯入」或「資料管理」下載範例，在來源端完成轉換。選檔核對後才匯入。相同紀錄會略過，同一代號的內容不同時整批停止。',
    ],
    [
      '如何備份？私人 JSON 有甚麼用途？',
      '在私人工作區的「資料管理」按「建立本機備份」，可保留已保存的履歷版本。Mac 選單列的 Atlas 可將備份還原至新資料夾。「匯出私人 JSON」供轉移紀錄，含私人筆記，不含歷史版本。兩者都未加密，請妥善保管。',
    ],
    [
      '網站案例會自動公開嗎？',
      '草稿保持私人。到「工作區設定」的「網站案例」逐項核對匿名內容並批准後才可匯出，仍需自行發佈。撤回批准無法收回已下載的副本。',
    ],
  ]
  return (
    <div className="guide-questions">
      {!demo && !welcome && (
        <details>
          <summary>
            怎樣試用又不改動私人資料？
            <ChevronDown size={17} />
          </summary>
          <p>示範工作區與私人資料分開。請只輸入虛構資料，示範內容會在服務結束後清除。</p>
          <DemoLink />
        </details>
      )}
      {questions.map(([question, answer]) => (
        <details key={question}>
          <summary>
            {question}
            <ChevronDown size={17} />
          </summary>
          <p>{answer}</p>
        </details>
      ))}
    </div>
  )
}
