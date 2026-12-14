// api/log.js
// 診断の匿名回答を、Google Apps Script経由でスプレッドシートに1行ためる中継。
// Vercelの環境変数が2つ必要：SHEET_WEBHOOK_URL（Apps ScriptのウェブアプリURL）／SHEET_SECRET（合言葉）
// ここに書いた項目だけを送る。名前・メール・IPアドレス・自由記述は受け取っても捨てる。

const SOURCE = { device:'端末', utm_source:'utm_source', utm_medium:'utm_medium', utm_campaign:'utm_campaign', utm_content:'utm_content', referrer:'リファラー' };

// 知識・スキル診断のジャンル（知識スキル診断_問題案.md の見出しと同じ名前にする）
const GENRES = ['生理学', '解剖学', 'バイオメカニクス', '栄養学', 'スポーツ心理学', 'トレーニング理論', '健康管理・施策', '生活習慣病', '税金・保険', '法律・コンプライアンス'];

// 左がブラウザから届く名前、右がスプレッドシートの見出し
const FIELDS = {
  'trainer-career': {
    type:'タイプ', style:'関わり方', role:'役割', top:'強み', core:'伸びしろ',
    concern:'悩み', stage:'立場', ideal:'理想', work:'今の仕事', life:'プライベート', effortMindset:'取り組みの意識', effortVolume:'努力の量',
    age:'年齢層', income:'年収', achievement:'実績', qualification:'資格・学位', deadline:'未来像の期限',
    c_mvv:'領域_MVV', c_jiatama:'領域_地頭', c_competency:'領域_対人・対自己・対課題', c_expertise:'領域_専門力', c_belief:'領域_MVVの源泉', c_adaptation:'領域_心の土台',
    a_assert:'軸_主張', a_express:'軸_感情表現', a_lead:'軸_リーダー', a_system:'軸_仕組み',
    verbal:'言語力', numeric:'数的処理力', logical:'論理的思考力', creative:'創造的思考力', affinity:'親和力', collaboration:'協働力', leadership:'統率力',
    emotion_control:'感情制御力', self_esteem:'自信創出力', persistence:'行動持続力', toughness:'ストレス耐性', problem_finding:'課題発見力',
    planning:'計画立案力', execution:'実践力', reflection:'振り返り力', hypothesis:'仮説検証力', knowledge_expert:'専門知識', knowledge_service:'サービス知識',
    knowledge_liberal:'リベラルアーツ', skill_expert:'専門技術', skill_service:'サービス技術', skill_business:'ビジネス技術', mission_sense:'ミッション',
    vision_clarity:'ビジョン', value_clarity:'バリュー', experience:'原体験', fiction:'フィクションの影響', era:'時代の影響', instinct:'生物的資質',
    personality:'個性', self_esteem_env:'自己肯定感', self_efficacy:'自己効力感', self_importance:'自己重要感', curiosity_knowledge:'知識欲',
    growth_feeling:'成長感', crisis_sense:'危機感',
    t1:'タイプ問1', t2:'タイプ問2', t3:'タイプ問3', t4:'タイプ問4', t5:'タイプ問5', t6:'タイプ問6', t7:'タイプ問7', t8:'タイプ問8', t9:'タイプ問9', t10:'タイプ問10',
    ...SOURCE
  },
  'first-job': {
    type:'タイプ', route:'ルート', lean:'大手・中小の寄り',
    s_sport:'点_スポーツ', s_fit:'点_フィットネス', s_field:'点_現場', s_back:'点_裏方', s_trainer:'点_トレーナー', s_inst:'点_インストラクター',
    s_phys:'点_フィジカル', s_med:'点_メディカル', s_nut:'点_栄養', s_mental:'点_メンタル',
    s_calm:'点_ヨガ系', s_music:'点_音楽系', s_fight:'点_格闘系', s_water:'点_水中系', s_kidsenior:'点_子ども・シニア',
    school:'学校', q1:'支えたい人', q2:'うれしい瞬間', q3:'働き方のイメージ', q4:'支え方', q5:'1日の過ごし方', q6:'ワクワクするほう', q7:'大勢の前',
    q8:'力になりたい悩み', q9:'好きな授業', q10:'資格の状況', q11:'見たい変化', i8:'好きな動き', i9:'教えたい相手', values:'大事にしたい条件',
    c_pay:'条件_給料', c_holiday:'条件_休み', c_relation:'条件_人間関係', c_growth:'条件_成長環境', c_area:'条件_地域', c_stable:'条件_安定',
    c_work:'条件_仕事内容の割合', c_future:'条件_将来の選択肢', c_style:'条件_働き方', c_sales:'条件_営業・ノルマ',
    ...SOURCE
  },
  'knowledge': {
    level:'レベル', genre:'ジャンル', attempt:'何回目', total:'問題数', right:'正解数', rate:'正解率',
    ...Object.fromEntries(GENRES.map((g) => ['r_' + g, '正解率_' + g])),
    missed:'まちがえた問題',
    ...SOURCE
  }
};

function clean(v) {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v !== 'string') return '';
  const s = v.slice(0, 300);
  return /^[=+\-@\t\r]/.test(s) ? "'" + s : s; // 先頭が「=」などの文字を、表計算の式として動かさない
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).end();

  // 診断ページ以外のサイトからの送信を断る
  let origin = '';
  try { origin = new URL(req.headers.origin).host; } catch (e) { /* 下で断る */ }
  if (!origin || origin !== req.headers.host) return res.status(403).end();

  try {
    const { SHEET_WEBHOOK_URL, SHEET_SECRET } = process.env;
    if (!SHEET_WEBHOOK_URL || !SHEET_SECRET) return res.status(503).end();

    const { diagnosis, data } = req.body || {};
    if (!Object.hasOwn(FIELDS, String(diagnosis)) || !data || typeof data !== 'object') return res.status(400).end();
    const fields = FIELDS[diagnosis];

    const r = await fetch(SHEET_WEBHOOK_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        secret: SHEET_SECRET,
        diagnosis,
        headers: Object.values(fields),
        row: Object.keys(fields).map((k) => clean(data[k]))
      }),
      signal: AbortSignal.timeout(8000)
    });
    // Apps Scriptは失敗しても200を返すので、本文の「ok」で見分ける
    if (!r.ok || (await r.text()).trim() !== 'ok') throw new Error('sheet rejected (status ' + r.status + ')');
    return res.status(204).end();
  } catch (err) {
    console.error('log.js error:', err.name, err.message);
    return res.status(502).end();
  }
}
