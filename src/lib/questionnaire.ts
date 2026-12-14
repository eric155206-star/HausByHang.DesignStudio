/**
 * 需求問卷（第 2 版，2026-12-14）：客人進站先填問卷，最後一步才留聯絡方式預約丈量。
 *
 * 這份檔案是題目的唯一來源：前台問卷、伺服器驗證、送出後的摘要、通知信、後台顯示與後台「問卷設定」都讀這裡。
 * - 題目本身（題型、必填、條件、出現順序）寫死在程式，要改請找工程。
 * - 選項的文字、排序、顯示與否、設計師備註、丈量留意清單，負責人可以在後台改；
 *   改過的選項存在資料表 questionnaire_options，用 applyOptionRows() 蓋過這裡的預設值。
 * - 選項的 value 是存進答案的值，建立後不改；畫面上顯示的是 label。
 */

export type Branch = "home" | "biz";

export type Option = {
  value: string;
  label: string;
  /** 設計師備註：客人選了這個選項，題目下方會出現這句話 */
  note?: string;
  /** 丈量留意清單：選了這個選項，送出後的摘要與通知信會列出這一項 */
  watch?: string;
  /** 卡片題的示意色塊（CIS 色票的 Tailwind class），沒有照片時顯示 */
  swatch?: string;
  /** 卡片題的示意照片：project-images bucket 裡的路徑，後台上傳 */
  image?: string;
  sort?: number;
  visible?: boolean;
  /** 其他題目的條件靠這個選項判斷，後台不能隱藏 */
  locked?: boolean;
  /** 後台新增的選項（程式裡沒有預設值） */
  custom?: boolean;
};

export type Answers = Record<string, unknown>;

type Base = {
  key: string;
  label: string;
  hint?: string;
  required?: boolean;
  /** 小標籤，例如「老屋」 */
  tag?: string;
  /** 回傳 false 時這題不出現、不驗證、不存 */
  when?: (a: Answers) => boolean;
};

export type OptionQuestion = Base &
  (
    | {
        type: "single";
        options: Option[];
        /** chips：橫排小膠囊；list：一行一個；grid：兩欄 */
        layout?: "chips" | "list" | "grid";
        /** 選到 value 為「其他」時顯示的填寫欄提示 */
        otherInput?: string;
      }
    | {
        type: "multi";
        options: Option[];
        max?: number;
        /** 選了這個值就清掉其他選項（例如「目前沒有」） */
        exclusive?: string;
        otherInput?: string;
        /** 每個選了的選項再填數量（例如毛孩） */
        counts?: boolean;
      }
    | { type: "cards"; options: Option[]; max: number }
    | { type: "scale"; options: Option[]; minLabel: string; maxLabel: string }
    | { type: "counter"; options: Option[]; min: Record<string, number>; initial: Record<string, number> }
  );

export type Question =
  | OptionQuestion
  | (Base & { type: "number"; placeholder?: string; unit: string; max: number })
  | (Base & { type: "textarea"; placeholder?: string; max: number })
  | (Base & { type: "photos"; kind: PhotoKind; max: number });

export type PhotoKind = "site" | "ref";
export type Section = { key: string; title: string; intro: string; questions: Question[] };

export const OTHER = "其他";
export const otherKey = (key: string) => `${key}:other`;
export const countKey = (key: string) => `${key}:count`;
export const MAX_SITE_PHOTOS = 10;
export const MAX_REF_PHOTOS = 5;
export const INQUIRY_UPLOADS_BUCKET = "inquiry-uploads";
export const BUDGETS = ["150–250 萬", "250–350 萬", "350–450 萬", "450 萬以上"];
export const REGIONS = ["台北市", "新北市", "桃園市"];

const opts = (...labels: string[]): Option[] => labels.map((l) => ({ value: l, label: l }));
const o = (value: string, extra: Partial<Omit<Option, "value">> = {}): Option => ({ value, label: value, ...extra });
const level = (n: number, extra: Omit<Option, "value" | "label"> = {}): Option => ({ value: String(n), label: String(n), ...extra });

const has = (a: Answers, key: string, value: string) => a[key] === value;
const isOld = (a: Answers) => has(a, "home.cond", "老屋");
const bizType = (a: Answers) => String(a["biz.type"] ?? "");

const LEVELS = [1, 2, 3, 4, 5];

/* ───────── 住家 ───────── */

const home: Section[] = [
  {
    key: "home.house",
    title: "這個家",
    intro: "每間房子的狀況都不一樣。先告訴我們它的樣子和讓你擔心的地方，丈量時我們會先去看那些位置。",
    questions: [
      {
        key: "home.cond",
        label: "房屋現況",
        type: "single",
        required: true,
        options: [o("老屋", { locked: true }), ...opts("新成屋", "毛胚屋", "預售屋")],
      },
      { key: "home.htype", label: "房屋類型", type: "single", options: opts("公寓", "華廈", "電梯大樓", "透天厝") },
      { key: "home.region", label: "地區", type: "single", required: true, options: opts(...REGIONS) },
      { key: "home.area", label: "室內坪數", type: "number", unit: "坪", placeholder: "例如 28", max: 2000 },
      {
        key: "home.moveIn",
        label: "希望什麼時候可以入住？",
        type: "single",
        required: true,
        options: [
          o("半年內", {
            note: "設計流程至少需要 1–2 個月，再加上施工期，半年內入住會比較緊。我們會優先安排丈量，並先確認哪些工項可以同步進行。",
            watch: "時程較緊，優先安排丈量",
          }),
          ...opts("半年到一年", "一年以上", "還在評估"),
        ],
      },
      {
        key: "home.stay",
        label: "預計在這裡住多久？",
        type: "single",
        required: true,
        options: [
          o("5 年內", { note: "住的時間不長，我們會把預算集中在好維護、之後好轉手的項目，少做太個人化的訂製。" }),
          o("5–10 年"),
          o("10–20 年", { note: "打算長住，我們會建議預算優先放在管線、防水、隔音這些之後很難重做的地方。" }),
          o("20 年以上", {
            note: "打算長住，我們會建議預算優先放在管線、防水、隔音這些之後很難重做的地方，也會預留日後無障礙的彈性。",
            watch: "長住規劃，預留無障礙彈性",
          }),
        ],
      },
      {
        key: "home.age",
        label: "屋齡大約多久？",
        type: "single",
        tag: "老屋",
        when: isOld,
        options: opts("20–30 年", "30–40 年", "40 年以上", "不確定"),
      },
      {
        key: "home.leaks",
        label: "哪些地方有漏水或壁癌？",
        hint: "可以複選",
        type: "multi",
        tag: "老屋",
        when: isOld,
        exclusive: "目前沒有",
        options: [
          o("浴室", { note: "浴室漏水多半跟防水層或排水管有關，丈量時我們會優先檢查。", watch: "浴室防水與排水管" }),
          o("廚房", { note: "廚房漏水多半出在給排水管，我們會評估是否一起更新。", watch: "廚房給排水管" }),
          o("窗邊", { note: "窗邊滲水常見於窗框填縫老化，我們會一起評估是否換窗。", watch: "窗框滲水，評估是否換窗" }),
          o("外牆", { note: "外牆滲水會造成室內壁癌，需要先處理外牆或做內側防水。", watch: "外牆滲水與壁癌" }),
          o("天花板", { note: "天花板漏水可能來自樓上，丈量時我們會先判斷來源。", watch: "天花板漏水來源" }),
          o("目前沒有"),
        ],
      },
      {
        key: "home.pipes",
        label: "水電管線更新過嗎？",
        type: "single",
        tag: "老屋",
        when: isOld,
        options: [
          o("沒有", {
            note: "屋齡較高又沒更新過的管線，我們通常會建議趁這次一起換。丈量時會先看配電盤與管材。",
            watch: "配電盤與管材，評估管線更新",
          }),
          o("部分"),
          o("全部"),
          o("不清楚", {
            note: "沒關係，很多屋主都不確定。丈量時我們會看配電盤與管材，再告訴你建議。",
            watch: "配電盤與管材，評估管線更新",
          }),
        ],
      },
      {
        key: "home.layout",
        label: "格局想調整到什麼程度？",
        type: "single",
        layout: "list",
        tag: "老屋",
        when: isOld,
        options: opts("大致維持，重點翻新", "局部調整，例如打開廚房", "全部重新規劃"),
      },
      { key: "photos.site", label: "現況照片或平面圖", hint: "拍幾張現況，丈量前我們就能先做功課。最多 10 張，可以略過", type: "photos", kind: "site", max: MAX_SITE_PHOTOS },
    ],
  },
  {
    key: "home.people",
    title: "住在這裡的人",
    intro: "家是為人設計的。同住的人和毛孩，會決定動線寬度、收納尺寸和材質。",
    questions: [
      {
        key: "home.members",
        label: "同住成員",
        type: "counter",
        options: [
          o("adults", { label: "大人" }),
          o("kids", { label: "小孩" }),
          o("elders", { label: "長輩", note: "家中有長輩，我們會留意地面高低差、扶手位置和夜間照明。", watch: "地面高低差、扶手與夜間照明" }),
        ].map((x) => ({ ...x, locked: true })),
        min: { adults: 1, kids: 0, elders: 0 },
        initial: { adults: 2, kids: 0, elders: 0 },
      },
      {
        key: "home.pets",
        label: "有毛孩嗎？",
        hint: "可以複選，選了再填數量",
        type: "multi",
        exclusive: "沒有",
        counts: true,
        otherInput: "是什麼毛孩？例如 兔子、陸龜",
        options: [
          o("沒有"),
          o("貓", { note: "有貓的家，我們會規劃跳台動線，選耐抓、好清潔的材質。", watch: "貓跳台動線與耐抓材質" }),
          o("狗", { note: "有狗的家，地板止滑和玄關的清潔區會列入考量。", watch: "地板止滑與玄關清潔區" }),
          o(OTHER, { note: "其他毛孩的習性差很多，丈量時跟我們聊聊牠，再一起規劃牠的空間。" }),
        ],
      },
      {
        key: "home.doing",
        label: "在家最常做的事",
        hint: "可以複選",
        type: "multi",
        otherInput: "例如 烘焙、園藝、打電動",
        options: opts("追劇", "閱讀", "下廚", "健身", "在家工作", "玩音樂", "收藏", "陪小孩玩", OTHER),
      },
    ],
  },
  {
    key: "home.life",
    title: "一天的生活",
    intro: "我們想知道你平常怎麼過一天，不是理想中的那一天。",
    questions: [
      { key: "home.room", label: "平常在家最常待在哪裡？", type: "single", options: opts("客廳", "餐廳", "臥室", "書房", OTHER) },
      {
        key: "home.cook",
        label: "多常下廚？",
        type: "single",
        options: [
          o("每天", { note: "常下廚的家，廚房檯面長度、電器櫃和排風會是我們的重點。", watch: "廚房檯面長度、電器櫃與排風" }),
          o("每週 3 天以上", { note: "常下廚的家，廚房檯面長度、電器櫃和排風會是我們的重點。", watch: "廚房檯面長度、電器櫃與排風" }),
          ...opts("每週 1 天", "很少"),
        ],
      },
      { key: "home.guest", label: "常有客人來家裡嗎？", type: "single", options: opts("每週都有", "每月 1–2 次", "很少", "最好都不要") },
      {
        key: "home.store",
        label: "收納習慣比較接近哪一種？",
        type: "single",
        layout: "list",
        options: [
          o("眼不見為淨，都收進櫃子", { note: "那我們會多規劃大容量的門片收納，讓檯面保持清爽。" }),
          o("喜歡展示，看得到才會用", { note: "我們會留一些開放層板和展示櫃，讓收藏成為空間的一部分。" }),
          o("我會好好收拾"),
        ],
      },
    ],
  },
  {
    key: "home.feel",
    title: "你的感受",
    intro: "同一個空間，每個人覺得舒服的程度不一樣。這一段沒有標準答案。",
    questions: [
      {
        key: "home.sound",
        label: "對聲音的敏感程度",
        type: "scale",
        minLabel: "在路邊也睡得著",
        maxLabel: "東西掉在地上就會醒",
        options: LEVELS.map((n) =>
          n >= 4
            ? level(n, { note: "臥室我們會優先考慮氣密窗、隔音牆，以及遠離公共區的配置。", watch: "臥室隔音與窗戶氣密" })
            : level(n),
        ),
      },
      {
        key: "home.light",
        label: "對光線的敏感程度",
        type: "scale",
        minLabel: "開著燈也能睡",
        maxLabel: "一點光就睡不著",
        options: LEVELS.map((n) =>
          n >= 4 ? level(n, { note: "我們會建議遮光窗簾盒，臥室以間接照明為主。", watch: "臥室遮光與間接照明" }) : level(n),
        ),
      },
      {
        key: "home.vent",
        label: "現在住的地方，通風感覺如何？",
        type: "single",
        options: [
          o("很通風"),
          o("有點悶", { note: "我們會檢視室內的對流路徑，評估開窗位置、門片通風或加裝全熱交換器。", watch: "室內對流與換氣" }),
          o("很悶，常要開冷氣", { note: "我們會檢視室內的對流路徑，評估開窗位置、門片通風或加裝全熱交換器。", watch: "室內對流與換氣" }),
          o("潮濕、有霉味", {
            note: "潮濕通常跟通風和防水都有關。丈量時我們會一起看牆面與窗邊，評估除濕和換氣的做法。",
            watch: "潮濕來源、除濕與換氣",
          }),
        ],
      },
      {
        key: "home.heat",
        label: "對悶熱的敏感程度",
        type: "scale",
        minLabel: "吹自然風就很舒服",
        maxLabel: "一悶就坐立難安",
        options: LEVELS.map((n) => (n >= 4 ? level(n, { note: "我們會一起評估空調配置、窗戶隔熱與遮陽。" }) : level(n))),
      },
      {
        key: "home.color",
        label: "對於顏色運用的接受度",
        type: "cards",
        max: 1,
        required: true,
        options: [
          o("期待多顏色的搭配", {
            swatch:
              "bg-[linear-gradient(90deg,var(--color-taupe)_0_25%,var(--color-ink-2)_25%_50%,var(--color-warm-gray)_50%_75%,var(--color-ink-4)_75%)]",
            note: "多色搭配要抓好比例和主從。我們會先定一個主色，其他顏色用在傢俱、軟件或局部牆面。",
          }),
          o("有主題色調", {
            swatch: "bg-[linear-gradient(90deg,var(--color-surface)_0_60%,var(--color-taupe)_60%)]",
            note: "提案時我們會用你喜歡的主題色，安排在一面牆、一組櫃體或一個區域。",
          }),
          o("越簡單越好", { swatch: "bg-white border border-warm-gray" }),
        ],
      },
    ],
  },
  {
    key: "home.wish",
    title: "對新家的期待",
    intro: "最後，說說你想要的。寫不出來也沒關係，丈量那天我們再一起聊。",
    questions: [
      {
        key: "home.problems",
        label: "現在生活上最困擾的事",
        hint: "可以複選",
        type: "multi",
        otherInput: "還有什麼困擾？",
        options: opts("收納不夠", "採光不好", "動線卡卡", "漏水壁癌", "隔音差", "太熱或太潮濕", "管線老舊", OTHER),
      },
      {
        key: "home.wishes",
        label: "新家一定要有的",
        hint: "可以複選",
        type: "multi",
        otherInput: "還想要什麼？",
        options: opts("中島", "更衣室", "書房", "儲藏室", "吧台", "洗衣晾衣間", "貓道", OTHER),
      },
      { key: "home.budget", label: "裝修預算（不含傢俱家電）", type: "single", layout: "grid", required: true, options: opts(...BUDGETS) },
      { key: "home.more", label: "還有什麼想告訴我們的？", type: "textarea", placeholder: "例如 想保留阿公留下來的檜木櫃", max: 2000 },
      { key: "photos.ref", label: "喜歡的參考圖", hint: "最多 5 張，可以略過", type: "photos", kind: "ref", max: MAX_REF_PHOTOS },
    ],
  },
];

/* ───────── 商業空間 ───────── */

const goals = (type: string, key: string, labels: string[]): Question => ({
  key,
  label: "最希望空間幫你做到",
  hint: "最多選 3 個",
  type: "multi",
  max: 3,
  when: (a) => bizType(a) === type,
  options: opts(...labels),
});

const biz: Section[] = [
  {
    key: "biz.space",
    title: "這個空間",
    intro: "商業空間的設計，從法規、租約和開幕時間開始。先把這些條件告訴我們，我們才能排出做得到的時程。",
    questions: [
      {
        key: "biz.type",
        label: "營業類型",
        hint: "後面的題目會依營業類型調整。目前不承接百貨專櫃。",
        type: "single",
        required: true,
        otherInput: "是什麼行業？例如 美髮沙龍、工作室、診所",
        options: [
          o("餐廳", {
            locked: true,
            note: "餐飲空間我們會先確認排煙路徑、截油槽與用電容量，這三件事會決定廚房能放在哪裡。",
            watch: "排煙路徑、截油槽與用電容量",
          }),
          o("零售", {
            locked: true,
            note: "零售空間我們會先看客人從門口走進來的動線，決定商品陳列和收銀的位置。",
            watch: "入口動線、陳列與收銀位置",
          }),
          o("辦公空間", {
            locked: true,
            note: "辦公空間我們會先確認人數和未來 2–3 年的成長，預留座位與會議室的彈性。",
            watch: "人數成長與座位、會議室的彈性",
          }),
          o(OTHER, { locked: true }),
        ],
      },
      {
        key: "biz.cond",
        label: "空間現況",
        type: "single",
        required: true,
        options: [o("老屋", { watch: "既有管線與用電是否需要更新" }), ...opts("新成屋", "毛胚屋", "前一家店留下的")],
      },
      { key: "biz.region", label: "地區", type: "single", required: true, options: opts(...REGIONS) },
      { key: "biz.area", label: "坪數", type: "number", unit: "坪", placeholder: "例如 35", max: 2000 },
      {
        key: "biz.openDate",
        label: "預計開幕時間",
        type: "single",
        required: true,
        options: [
          o("半年內", {
            note: "設計流程至少需要 1–2 個月，再加上送審與施工，半年內開幕會比較緊。我們會優先安排丈量，並先確認哪些工項可以同步進行。",
            watch: "時程較緊，優先安排丈量",
          }),
          ...opts("半年到一年", "一年以上", "還在找點"),
        ],
      },
      {
        key: "biz.lease",
        label: "租約還有多久？",
        type: "single",
        options: [
          o("3 年以內", {
            note: "租期較短，我們會建議多用活動式傢俱與可以帶走的設備，讓投資回收得了。",
            watch: "活動式傢俱與可帶走設備的比例",
          }),
          ...opts("3–5 年", "5 年以上", "自有物業"),
        ],
      },
      {
        key: "biz.rules",
        label: "大樓、商場或房東有裝修規範嗎？",
        type: "single",
        options: [o("有", { watch: "大樓或房東的裝修規範" }), ...opts("沒有", "不清楚")],
      },
      { key: "photos.site", label: "現況照片或平面圖", hint: "現場照片、平面圖或裝修規範。最多 10 張，可以略過", type: "photos", kind: "site", max: MAX_SITE_PHOTOS },
    ],
  },
  {
    key: "biz.ops",
    title: "營運方式",
    intro: "好用的商業空間，是照著每天怎麼營業來配置的。客人怎麼走、員工怎麼做事，決定了每一區該放在哪。",
    questions: [
      { key: "biz.hours", label: "營業時段", type: "single", when: (a) => bizType(a) !== "辦公空間", options: opts("白天", "晚上", "全天") },
      { key: "biz.seats", label: "希望的座位數", type: "single", when: (a) => bizType(a) === "餐廳", options: opts("20 位以內", "20–40 位", "40 位以上") },
      { key: "biz.staff", label: "現場員工人數", type: "single", when: (a) => bizType(a) !== "辦公空間", options: opts("1–3 人", "4–10 人", "10 人以上") },
      { key: "biz.officeSize", label: "辦公人數", type: "single", when: (a) => bizType(a) === "辦公空間", options: opts("10 人以內", "11–30 人", "30 人以上") },
    ],
  },
  {
    key: "biz.brand",
    title: "品牌與氛圍",
    intro: "客人走進門的前三秒，就決定了對品牌的印象。告訴我們你想讓他們感覺到什麼。",
    questions: [
      {
        key: "biz.ci",
        label: "品牌識別目前的狀態",
        type: "single",
        layout: "list",
        options: opts("已經有 LOGO 與品牌色", "有 LOGO，還沒有完整規範", "還沒有，也想一起規劃"),
      },
      {
        key: "biz.style",
        label: "想給客人的第一印象",
        hint: "選 1–2 個",
        type: "cards",
        max: 2,
        options: [
          o("溫暖親切", { swatch: "bg-taupe" }),
          o("精緻專業", { swatch: "bg-black" }),
          o("低調質感", { swatch: "bg-ink-2" }),
          o("明亮輕鬆", { swatch: "bg-surface border border-warm-gray" }),
        ],
      },
      { key: "photos.ref", label: "LOGO 或喜歡的參考店家照片", hint: "最多 5 張，可以略過", type: "photos", kind: "ref", max: MAX_REF_PHOTOS },
    ],
  },
  {
    key: "biz.goal",
    title: "目標與預算",
    intro: "裝修是投資。告訴我們你最希望這個空間幫你做到什麼，我們會把預算花在最有感的地方。",
    questions: [
      goals("餐廳", "biz.goals.restaurant", ["提高翻桌率", "值得拍照分享", "吸引路過的人", "員工好做事", "建立品牌形象"]),
      goals("零售", "biz.goals.retail", ["吸引路過的人", "好好展示商品", "提高客單價", "值得拍照分享", "建立品牌形象"]),
      goals("辦公空間", "biz.goals.office", ["提升工作效率", "留住人才", "接待客戶有面子", "彈性因應人數變化", "建立品牌形象"]),
      goals(OTHER, "biz.goals.other", ["吸引路過的人", "值得拍照分享", "員工好做事", "建立品牌形象"]),
      { key: "biz.budget", label: "裝修預算（不含設備與生財器具）", type: "single", layout: "grid", required: true, options: opts(...BUDGETS) },
      { key: "biz.more", label: "還有什麼想告訴我們的？", type: "textarea", placeholder: "例如 原本的吧台設備想沿用", max: 2000 },
    ],
  },
];

/* ───────── 最後一步：預約丈量（住家、商空共用） ───────── */

export const contactQuestions: OptionQuestion[] = [
  {
    key: "contact.age",
    label: "你的年齡",
    hint: "讓我們更了解來詢問的屋主，不會公開",
    type: "single",
    options: opts("30 歲以下", "30–39 歲", "40–49 歲", "50–59 歲", "60 歲以上"),
  },
  { key: "contact.times", label: "方便聯絡的時段", hint: "可以複選", type: "multi", options: opts("平日白天", "平日晚上", "週末") },
  { key: "contact.source", label: "怎麼認識沆設計的？", type: "single", options: opts("Instagram", "Facebook", "Google 搜尋", "朋友介紹", OTHER) },
];

export const defaultSections: Record<Branch, Section[]> = { home, biz };
export const branchLabel: Record<Branch, string> = { home: "住宅", biz: "商業空間" };

/* ───────── 選項覆寫（後台改過的選項） ───────── */

export type OptionRow = {
  question_key: string;
  value: string;
  label: string;
  note: string | null;
  watch: string | null;
  sort: number;
  visible: boolean;
  image_path?: string | null;
};

/** 題目代碼 → 題目（含最後一步），後台與驗證用 */
export function allOptionQuestions(): { branch: Branch | "contact"; section: string; q: OptionQuestion }[] {
  const out: { branch: Branch | "contact"; section: string; q: OptionQuestion }[] = [];
  for (const b of ["home", "biz"] as Branch[]) {
    for (const s of defaultSections[b]) {
      for (const q of s.questions) if (isOptionQuestion(q)) out.push({ branch: b, section: s.title, q });
    }
  }
  for (const q of contactQuestions) out.push({ branch: "contact", section: "預約丈量", q });
  return out;
}

export function isOptionQuestion(q: Question): q is OptionQuestion {
  return "options" in q;
}

/** 可以在後台新增選項的題型（量表、成員人數不行） */
export function canAddOptions(q: OptionQuestion) {
  return q.type === "single" || q.type === "multi" || q.type === "cards";
}

function mergeOptions(q: OptionQuestion, rows: OptionRow[]): Option[] {
  const mine = rows.filter((r) => r.question_key === q.key);
  const merged: Option[] = q.options.map((opt, i) => {
    const r = mine.find((x) => x.value === opt.value);
    const base = { ...opt, sort: (i + 1) * 10, visible: true };
    if (!r) return base;
    return {
      ...base,
      label: r.label || opt.label,
      note: r.note ?? undefined,
      watch: r.watch ?? undefined,
      sort: r.sort,
      visible: opt.locked ? true : r.visible,
      image: r.image_path ?? undefined,
    };
  });
  if (canAddOptions(q)) {
    for (const r of mine) {
      if (q.options.some((opt) => opt.value === r.value)) continue;
      merged.push({
        value: r.value,
        label: r.label,
        note: r.note ?? undefined,
        watch: r.watch ?? undefined,
        sort: r.sort,
        visible: r.visible,
        image: r.image_path ?? undefined,
        custom: true,
      });
    }
  }
  // 「其他」固定排在最後，選了才會出現的填寫欄才不會卡在中間
  return merged.sort((a, b) => (a.value === OTHER ? 1 : 0) - (b.value === OTHER ? 1 : 0) || (a.sort ?? 0) - (b.sort ?? 0));
}

function applyToQuestion<T extends Question>(q: T, rows: OptionRow[]): T {
  return isOptionQuestion(q) ? ({ ...q, options: mergeOptions(q, rows) } as T) : q;
}

export function applyOptionRows(rows: OptionRow[]) {
  return {
    sections: {
      home: home.map((s) => ({ ...s, questions: s.questions.map((q) => applyToQuestion(q, rows)) })),
      biz: biz.map((s) => ({ ...s, questions: s.questions.map((q) => applyToQuestion(q, rows)) })),
    } as Record<Branch, Section[]>,
    contact: contactQuestions.map((q) => applyToQuestion(q, rows)),
  };
}

export type QuestionnaireConfig = ReturnType<typeof applyOptionRows> & { texts: QuestionnaireTexts };

/* ───────── 送出後頁面的文字 ───────── */

export type QuestionnaireTexts = Record<TextKey, string>;
export type TextKey = "done.timeline" | "done.prep.home" | "done.prep.biz";

export const textFields: { key: TextKey; label: string; hint: string; rows: number }[] = [
  {
    key: "done.timeline",
    label: "接下來會發生的事",
    hint: "一行一個步驟，用「｜」分開時間和內容，例如：今天｜你會收到問卷摘要",
    rows: 5,
  },
  { key: "done.prep.home", label: "丈量前可以先準備（住宅）", hint: "", rows: 3 },
  { key: "done.prep.biz", label: "丈量前可以先準備（商業空間）", hint: "", rows: 3 },
];

export const defaultTexts: QuestionnaireTexts = {
  "done.timeline": [
    "今天｜有留 Email 的話，你會收到這份問卷的摘要",
    "2 個工作天內｜設計師用電話或 LINE 聯繫你，約丈量時間",
    "丈量當天｜約 1.5 小時，到現場看空間、聊需求",
    "丈量之後｜空間提案",
  ].join("\n"),
  "done.prep.home": "權狀或平面圖、管委會的裝修規定、想保留的傢俱尺寸。同住家人盡量一起在場。",
  "done.prep.biz": "平面圖、租約中的裝修條款、大樓或房東的裝修規範、品牌 LOGO 檔案、要沿用的設備清單。",
};

export function parseTimeline(text: string): { when: string; what: string }[] {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [when, ...rest] = line.split(/[｜|]/);
      return rest.length ? { when: when.trim(), what: rest.join("｜").trim() } : { when: "", what: when.trim() };
    });
}

/* ───────── 答案的讀取、驗證與整理 ───────── */

export const visibleOptions = (q: OptionQuestion) => q.options.filter((x) => x.visible !== false);
export const isShown = (q: Question, a: Answers) => !q.when || q.when(a);

const asString = (v: unknown) => (typeof v === "string" ? v : "");
const asList = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
const asCounts = (v: unknown) =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : ({} as Record<string, unknown>);

export function counterValue(q: Extract<OptionQuestion, { type: "counter" }>, a: Answers) {
  const raw = asCounts(a[q.key]);
  return Object.fromEntries(
    q.options.map((opt) => {
      const n = Number(raw[opt.value]);
      return [opt.value, Number.isInteger(n) ? n : (q.initial[opt.value] ?? 0)];
    }),
  ) as Record<string, number>;
}

/** 目前選到的選項（單選、複選、卡片、量表都回傳陣列；成員人數回傳人數大於 0 的項目） */
export function selectedOptions(q: OptionQuestion, a: Answers): Option[] {
  if (q.type === "counter") {
    const c = counterValue(q, a);
    return q.options.filter((opt) => c[opt.value] > 0);
  }
  const v = a[q.key];
  const picked = q.type === "single" || q.type === "scale" ? [asString(typeof v === "number" ? String(v) : v)] : asList(v);
  return q.options.filter((opt) => picked.includes(opt.value));
}

/** 這一題目前要顯示的設計師備註（重複的只出現一次） */
export function notesFor(q: Question, a: Answers): string[] {
  if (!isOptionQuestion(q) || !isShown(q, a)) return [];
  return [...new Set(selectedOptions(q, a).flatMap((opt) => (opt.note ? [opt.note] : [])))];
}

/** 整份問卷的丈量留意清單 */
export function watchList(sections: Section[], a: Answers): string[] {
  const out: string[] = [];
  for (const s of sections) {
    for (const q of s.questions) {
      if (!isOptionQuestion(q) || !isShown(q, a)) continue;
      for (const opt of selectedOptions(q, a)) if (opt.watch && !out.includes(opt.watch)) out.push(opt.watch);
    }
  }
  return out;
}

/** 一題答案轉成人看得懂的文字；沒回答回傳 null */
export function answerText(q: Question, a: Answers): string | null {
  if (q.type === "photos" || !isShown(q, a)) return null;
  if (q.type === "number") {
    const v = asString(a[q.key]);
    return v ? `${v} ${q.unit}` : null;
  }
  if (q.type === "textarea") return asString(a[q.key]) || null;
  if (q.type === "counter") {
    const c = counterValue(q, a);
    const parts = q.options.filter((opt) => c[opt.value] > 0).map((opt) => `${opt.label} ${c[opt.value]}`);
    return parts.join("、") || null;
  }
  const picked = selectedOptions(q, a);
  if (!picked.length) {
    // 選項之後被改名或移除，仍顯示當時存的值
    const raw = q.type === "single" || q.type === "scale" ? [asString(String(a[q.key] ?? ""))].filter(Boolean) : asList(a[q.key]);
    return raw.length ? raw.join("、") : null;
  }
  if (q.type === "scale") return `${picked[0].label} / 5（1 ${q.minLabel}，5 ${q.maxLabel}）`;
  const counts = q.type === "multi" && q.counts ? asCounts(a[countKey(q.key)]) : null;
  const other = asString(a[otherKey(q.key)]);
  return picked
    .map((opt) => {
      let t = opt.value === OTHER && other ? `${opt.label}：${other}` : opt.label;
      if (counts && opt.value !== (q.type === "multi" ? q.exclusive : "")) t += ` ${Number(counts[opt.value]) || 1}`;
      return t;
    })
    .join("、");
}

/** 依段落整理所有答案，給通知信與後台顯示 */
export function answerGroups(sections: Section[], a: Answers) {
  return sections
    .map((s) => ({
      title: s.title,
      rows: s.questions.flatMap((q): [string, string][] => {
        const t = answerText(q, a);
        return t ? [[q.label, t]] : [];
      }),
    }))
    .filter((g) => g.rows.length);
}

export type SectionErrors = Record<string, string>;

const isFilled = (q: Question, a: Answers) => {
  if (q.type === "counter" || q.type === "photos") return true;
  const v = a[q.key];
  if (q.type === "multi" || q.type === "cards") return asList(v).length > 0;
  if (q.type === "scale") return v !== undefined && v !== null && v !== "";
  return asString(v).trim().length > 0;
};

/**
 * 檢查一段的答案並整理成要存的樣子：不出現的題目不存、選項不存在就擋下。
 * 瀏覽器換頁時檢查一段，伺服器送出時整份再檢查一次（真正把關的是伺服器）。
 */
export function checkSection(section: Section, a: Answers): { errors: SectionErrors; clean: Answers } {
  const errors: SectionErrors = {};
  const clean: Answers = {};
  for (const q of section.questions) {
    if (q.type === "photos" || !isShown(q, a)) continue;
    const v = a[q.key];
    if (!isFilled(q, a)) {
      if (q.required) errors[q.key] = q.type === "number" || q.type === "textarea" ? "請填寫這一題" : "請選擇一個選項";
      continue;
    }
    if (q.type === "number") {
      const s = asString(v).trim();
      const n = Number(s);
      if (!Number.isFinite(n) || n <= 0 || n > q.max) errors[q.key] = `請填 1–${q.max} 的數字`;
      else clean[q.key] = String(n);
      continue;
    }
    if (q.type === "textarea") {
      const s = asString(v).trim();
      if (s.length > q.max) errors[q.key] = `最多 ${q.max} 個字`;
      else clean[q.key] = s;
      continue;
    }
    const allowed = new Set(visibleOptions(q).map((x) => x.value));
    if (q.type === "counter") {
      const c = counterValue(q, a);
      const ok = q.options.every((opt) => c[opt.value] >= (q.min[opt.value] ?? 0) && c[opt.value] <= 20);
      if (!ok) errors[q.key] = "人數不正確";
      else clean[q.key] = c;
      continue;
    }
    if (q.type === "single" || q.type === "scale") {
      const s = String(v);
      if (!allowed.has(s)) {
        errors[q.key] = "請選擇一個選項";
        continue;
      }
      clean[q.key] = q.type === "scale" ? Number(s) : s;
    } else {
      const list = [...new Set(asList(v))];
      const max = q.max;
      if (list.some((x) => !allowed.has(x))) {
        errors[q.key] = "選項不正確";
        continue;
      }
      if (max && list.length > max) {
        errors[q.key] = `最多選 ${max} 個`;
        continue;
      }
      clean[q.key] = list;
      if (q.type === "multi" && q.counts) {
        const raw = asCounts(a[countKey(q.key)]);
        const counts: Record<string, number> = {};
        for (const x of list) {
          if (x === q.exclusive) continue;
          const n = Number(raw[x] ?? 1);
          counts[x] = Number.isInteger(n) && n >= 1 && n <= 50 ? n : 1;
        }
        clean[countKey(q.key)] = counts;
      }
    }
    const pickedOther = q.type === "single" ? v === OTHER : asList(v).includes(OTHER);
    if ("otherInput" in q && q.otherInput && pickedOther) {
      const other = asString(a[otherKey(q.key)]).trim();
      if (other.length > 100) errors[otherKey(q.key)] = "最多 100 個字";
      else if (other) clean[otherKey(q.key)] = other;
    }
  }
  return { errors, clean };
}

export function checkAll(sections: Section[], a: Answers) {
  const errors: SectionErrors = {};
  const clean: Answers = {};
  for (const s of sections) {
    const r = checkSection(s, a);
    Object.assign(errors, r.errors);
    Object.assign(clean, r.clean);
  }
  return { errors, clean };
}

/** 送出後頁面的「我們目前理解的你家」 */
export function summaryRows(branch: Branch, sections: Section[], a: Answers): { k: string; v: string }[] {
  const find = (key: string) => sections.flatMap((s) => s.questions).find((q) => q.key === key);
  const text = (key: string) => {
    const q = find(key);
    return q ? answerText(q, a) : null;
  };
  const join = (...parts: (string | null)[]) => parts.filter(Boolean).join("・");
  if (branch === "home") {
    const pets = text("home.pets");
    return [
      { k: "房子", v: join(text("home.cond"), text("home.htype"), text("home.region"), text("home.area"), text("home.age") && `屋齡 ${text("home.age")}`) },
      { k: "時程", v: join(text("home.moveIn") && `${text("home.moveIn")}入住`, text("home.stay") && `預計住 ${text("home.stay")}`) },
      { k: "同住", v: join(text("home.members"), pets && pets !== "沒有" ? pets : null) },
      { k: "生活", v: join(text("home.room") && `最常待在${text("home.room")}`, text("home.cook") && `下廚頻率 ${text("home.cook")}`) },
      { k: "顏色", v: text("home.color") ?? "" },
      { k: "想解決", v: text("home.problems") ?? "" },
      { k: "預算", v: text("home.budget") ?? "" },
    ].map((r) => ({ ...r, v: r.v || "丈量時再聊" }));
  }
  const t = bizType(a);
  const goalKey = { 餐廳: "biz.goals.restaurant", 零售: "biz.goals.retail", 辦公空間: "biz.goals.office" }[t] ?? "biz.goals.other";
  return [
    { k: "業種", v: join(text("biz.type"), text("biz.cond"), text("biz.region"), text("biz.area")) },
    { k: "開幕", v: text("biz.openDate") ?? "" },
    {
      k: "營運",
      v: join(
        text("biz.hours") && `${text("biz.hours")}營業`,
        text("biz.seats") && `座位 ${text("biz.seats")}`,
        text("biz.staff") && `員工 ${text("biz.staff")}`,
        text("biz.officeSize") && `辦公 ${text("biz.officeSize")}`,
      ),
    },
    { k: "印象", v: text("biz.style") ?? "" },
    { k: "目標", v: text(goalKey) ?? "" },
    { k: "預算", v: text("biz.budget") ?? "" },
  ].map((r) => ({ ...r, v: r.v || "丈量時再聊" }));
}
