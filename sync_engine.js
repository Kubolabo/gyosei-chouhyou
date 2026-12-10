// 行政書士 統合帳票・案件管理システム 共通イベントログ同期エンジン
// PC版 (.exe) ＆ スマホ版 (PWA) 完全共通仕様
// 保存形式: 端末ごとの追記型 JSONL (gyosei_dev_<deviceId>.jsonl)
// 1行 = 1操作イベント。複数端末が同時オフライン編集しても競合・上書き消失が発生しない。

(function (global) {
  "use strict";

  const TRIAL_MAX_CASES = 10;
  const PRODUCT_NOTE_URL = "https://note.com/kubolabo/n/n2c975ceaaa85";
  const UNLOCK_PREFIX = "GYS";
  const UNLOCK_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
  const UNLOCK_SALT_A = "GYOSEI-CHOUHYOU-PRO-2026#KUBOLABO!8b4e2d";
  const UNLOCK_SALT_B = "SMART-GYOSEI-UNLOCK-V1@5c9a1f7e";

  const DEFAULT_SAMPLE_CASE_SIGNATURES = {
    "sample_case_1": { caseNumber: "26100501", subject: "在留資格変更許可申請（技術・人文知識・国際業務）" },
    "sample_case_2": { caseNumber: "26101201", subject: "株式会社設立・電子定款作成サポート" },
    "sample_case_3": { caseNumber: "26101801", subject: "遺産分割協議書作成および相続人戸籍収集業務" },
    "sample_case_4": { caseNumber: "26102301", subject: "建設業許可申請（一般・新規）" },
    "sample_case_5": { caseNumber: "26102801", subject: "普通自動車移転登録・車庫証明・出張封印一式" }
  };

  const DEFAULT_SAMPLE_CUST_SIGNATURES = {
    "sample_cust_1": { name: "株式会社サンプル貿易" },
    "sample_cust_2": { name: "グエン ヴァン アン" },
    "sample_cust_3": { name: "山田 太郎" },
    "sample_cust_4": { name: "みなと建設株式会社" },
    "sample_cust_5": { name: "鈴木 一郎" }
  };

  // ==================== 1. 初期事務所マスタ（汎用サンプル） ====================
  const DEFAULT_OFFICE_MASTER = {
    officeName: "行政書士サンプル法務事務所",
    repTitle: "代表",
    repName: "行政 太郎",
    zip: "100-0001",
    address: "東京都千代田区千代田1丁目1-1 サンプルビル3階",
    tel: "03-0000-0000",
    fax: "03-0000-0001",
    email: "info@sample-gyosei.example.com",
    invoiceNo: "T1234567890123",
    association: "東京都行政書士会会員",
    subOfficeName: "サンプル不動産・相続コンサルティング",
    subRepTitle: "宅地建物取引士 / 行政書士",
    subEmail: "",
    banks: [
      "○○銀行 本店営業部 / 普通 1234567 / 口座名義：行政太郎（ギョウセイ タロウ）",
      "△△信用金庫 中央支店 / 普通 7654321 / 口座名義：行政書士サンプル法務事務所",
      ""
    ],
    stampCol1: "行政書士",
    stampCol2: "行政太郎",
    stampCol3: "之印",
    customStampDataUrl: ""
  };

  // ==================== 2. 初期見積・請求テンプレート（7種） ====================
  const DEFAULT_TEMPLATES = [
    {
      id: "tpl_shako",
      label: "車庫証明申請",
      subject: "自動車保管場所証明申請",
      submissionTo: "警察署",
      rewards: [
        { name: "車庫証明書類作成・申請代行", amount: 8000 },
        { name: "所在図・配置図作成", amount: 3000 }
      ],
      expenses: [
        { name: "保管場所証明申請手数料（証紙代）", amount: 2200 },
        { name: "郵送・交通費", amount: 1000 }
      ],
      note: ""
    },
    {
      id: "tpl_auto_transfer",
      label: "自動車移転・変更一式",
      subject: "普通自動車変更・移転登録一式",
      submissionTo: "運輸支局",
      rewards: [
        { name: "車庫証明書類作成・申請代行", amount: 8000 },
        { name: "所在図・配置図作成", amount: 3000 },
        { name: "普通自動車移転・変更登録申請", amount: 8000 },
        { name: "出張封印", amount: 15000 }
      ],
      expenses: [
        { name: "申請印紙・証紙代", amount: 2700 },
        { name: "ナンバープレート代", amount: 1990 }
      ],
      note: ""
    },
    {
      id: "tpl_visa_renew",
      label: "在留資格（変更・更新）",
      subject: "在留資格変更・更新許可申請",
      submissionTo: "出入国在留管理局",
      rewards: [
        { name: "在留資格申請書類作成・申請取次（着手金）", amount: 40000 },
        { name: "成功報酬", amount: 45000 }
      ],
      expenses: [
        { name: "許可手数料（収入印紙代）", amount: 6000 },
        { name: "納税証明書・登記事項証明書等取得費", amount: 1000 }
      ],
      note: ""
    },
    {
      id: "tpl_shien",
      label: "登録支援機関登録",
      subject: "登録支援機関 登録申請",
      submissionTo: "出入国在留管理局",
      rewards: [
        { name: "登録支援機関 登録申請書類作成・申請代行", amount: 100000 }
      ],
      expenses: [
        { name: "新規登録手数料（収入印紙代）", amount: 28400 }
      ],
      note: ""
    },
    {
      id: "tpl_souzoku",
      label: "遺産分割・相続手続",
      subject: "遺産分割協議書作成および相続人調査サポート",
      submissionTo: "",
      rewards: [
        { name: "相続人調査・相続関係説明図作成", amount: 30000 },
        { name: "遺産分割協議書作成", amount: 80000 },
        { name: "戸籍・不動産関連書類収集代行", amount: 15000 }
      ],
      expenses: [
        { name: "戸籍・除籍謄本・住民票等取得実費", amount: 4500 }
      ],
      note: "不動産の相続登記を伴う場合は、別途司法書士費用および登録免許税が必要になります。"
    },
    {
      id: "tpl_corp",
      label: "会社設立・法人変更",
      subject: "株式会社設立手続きサポート",
      submissionTo: "公証役場・法務局",
      rewards: [
        { name: "電子定款作成・認証手続き代理", amount: 40000 },
        { name: "設立関係議事録・株主名簿作成", amount: 20000 },
        { name: "司法書士登記報酬", amount: 50000 }
      ],
      expenses: [
        { name: "定款認証手数料・謄本代", amount: 32000 },
        { name: "設立登録免許税", amount: 150000 }
      ],
      note: "電子定款作成のため、定款印紙代（4万円）は不要です。"
    },
    {
      id: "tpl_kensetsu",
      label: "建設業許可申請",
      subject: "建設業許可申請（新規・一般）",
      submissionTo: "都道府県庁",
      rewards: [
        { name: "建設業許可申請書類作成・代理申請一式", amount: 120000 }
      ],
      expenses: [
        { name: "建設業許可申請手数料（県証紙代）", amount: 90000 },
        { name: "身分証明書・登記・納税証明書等取得実費", amount: 3500 }
      ],
      note: ""
    }
  ];

  // ==================== 3. 初期6大業務プリセット（必要書類・ご案内状・委任状用） ====================
  const DEFAULT_DOC_PRESETS = [
    {
      id: "inheritance",
      name: "① 相続・遺言（戸籍収集・法定相続情報一覧図）",
      shortName: "相続・戸籍収集サポート",
      icon: "fa-scale-balanced",
      subjectTitle: "相続手続きに関する必要書類のご案内と委任状ご返送のお願い",
      greetingText:
        "謹啓　時下ますますご清祥のこととお慶び申し上げます。平素は格別のご高配を賜り、厚く御礼申し上げます。\nさて、ご依頼いただきました相続手続き（戸籍謄本等の収集・法定相続情報一覧図の作成および遺産分割サポート）を進めるにあたり、下記の通り必要書類のご案内と委任状をお送りいたします。\nご多忙中恐れ入りますが、「お客様にご準備いただく書類」をご確認のうえ、同封の委任状にご署名・ご押印いただき、ご返送くださいますようお願い申し上げます。",
      targetLabel: "被相続人（故人様）および対象手続きの表示",
      defaultTargetText: "【被相続人】\n氏　　名：\n生年月日：昭和　　年　　月　　日\n死亡年月日：令和　　年　　月　　日\n最後の本籍・住所：",
      sealType: "実印",
      includeIncidentalClause: true,
      documents: [
        { id: "d1", name: "委任状（同封の用紙）", location: "同封書類", copies: 1, assignee: "client", required: true, note: "ご署名の上、実印をご押印ください" },
        { id: "d2", name: "被相続人（故人様）の最後の本籍地・ご住所がわかる資料", location: "ご自宅保管（運転免許証・過去の戸籍や住民票等）", copies: 1, assignee: "client", required: true, note: "お手元にある場合のみ写しをご同封ください" },
        { id: "d3", name: "相続人様の印鑑登録証明書", location: "お住まいの市区町村役場・コンビニ交付", copies: 1, assignee: "client", required: true, note: "発行後3ヶ月以内のもの" },
        { id: "d4", name: "本人確認書類の写し（運転免許証・マイナンバーカード表面等）", location: "ご自宅（コピー）", copies: 1, assignee: "client", required: true, note: "現住所の記載がある面をコピーしてください" },
        { id: "d5", name: "固定資産税納税通知書・課税明細書の写し（不動産がある場合）", location: "ご自宅保管", copies: 1, assignee: "client", required: true, note: "最新年度のもの" },
        { id: "d6", name: "被相続人の出生から死亡までの連続した戸籍・除籍・改製原戸籍謄本一式", location: "各本籍地の市区町村役場", copies: 1, assignee: "office", required: true, note: "当事務所にて職権または委任状により一括収集いたします" },
        { id: "d7", name: "被相続人の住民票の除票（または戸籍の附票）および相続人全員の現在戸籍・住民票", location: "各市区町村役場", copies: 1, assignee: "office", required: true, note: "当事務所にて取得代行いたします" },
        { id: "d8", name: "法定相続情報一覧図の作成・法務局への保管及び交付の申出", location: "管轄法務局（当事務所作成）", copies: 1, assignee: "office", required: true, note: "金融機関・登記手続き等で使える公的証明図面を取得します" }
      ],
      poaItems: [
        "被相続人および相続人に関する戸籍謄抄本、除籍謄抄本、改製原戸籍謄抄本、戸籍の附票の写し等の交付請求および受領に関する一切の件",
        "住民票の写し、住民票の除票の写し、不在住証明書、不在籍証明書等の交付請求および受領に関する一切の件",
        "固定資産評価証明書、公課証明書、名寄帳の写し、課税台帳記載事項証明書の交付請求および受領に関する一切の件",
        "法務局における「法定相続情報一覧図」の保管及び交付の申出、ならびに写しの受領に関する一切の件"
      ]
    },
    {
      id: "auto",
      name: "② 自動車登録・車庫証明（普通車・軽自動車 OSS/e-Gov対応）",
      shortName: "自動車登録・車庫証明",
      icon: "fa-car",
      subjectTitle: "自動車登録・車庫証明申請に関する必要書類のご案内",
      greetingText:
        "拝啓　貴社ますますご清栄のこととお慶び申し上げます。平素は格別のご高配を賜り、厚く御礼申し上げます。\nさて、ご依頼いただきました自動車手続き（車庫証明申請・自動車登録／軽自動車検査協会届出・電子申請）につきまして、必要書類の一覧と委任状をお送りいたします。\nお手数をおかけいたしますが、下記チェックリストをご確認のうえ、必要書類を当事務所までご郵送またはお引き渡しくださいますようお願い申し上げます。",
      targetLabel: "対象車両・保管場所の表示",
      defaultTargetText: "【車　　名】\n【車台番号】\n【登録番号 / 車両番号】\n【使用の本拠 / 保管場所の位置】",
      sealType: "認印",
      includeIncidentalClause: true,
      documents: [
        { id: "a1", name: "委任状（自動車登録・車庫証明用）", location: "同封書類", copies: 1, assignee: "client", required: true, note: "普通車の移転・抹消登録等で実印が必要な場合は実印を押印" },
        { id: "a2", name: "自動車検査証（車検証）の写し（または自動車検査証記録事項）", location: "対象車両内保管", copies: 1, assignee: "client", required: true, note: "電子車検証の場合は「自動車検査証記録事項」も併せてご用意ください" },
        { id: "a3", name: "自賠責保険証明書（自動車損害賠償責任保険証明書）", location: "対象車両内保管", copies: 1, assignee: "client", required: false, note: "車検・新規登録等を伴う場合にご用意ください" },
        { id: "a4", name: "印鑑登録証明書 または 住民票の写し", location: "市区町村役場・コンビニ交付", copies: 1, assignee: "client", required: true, note: "発行後3ヶ月以内（マイナンバー記載なし）" },
        { id: "a5", name: "保管場所使用承諾証明書 または 保管場所使用権原疎明書面（自認書）", location: "駐車場管理会社・大家様 / ご本人", copies: 1, assignee: "office", required: true, note: "賃貸駐車場の場合は管理会社手配も当事務所で代行可能です" },
        { id: "a6", name: "自動車保管場所証明申請書・軽自動車保管場所届出", location: "当事務所にて作成・申請", copies: 1, assignee: "office", required: true, note: "管轄警察署へ提出または電子申請いたします" },
        { id: "a7", name: "保管場所の所在図・配置図", location: "当事務所にて現地調査・作図", copies: 1, assignee: "office", required: true, note: "駐車枠の寸法・前面道路幅員を現地計測し作成します" }
      ],
      poaItems: [
        "管轄警察署長に対する自動車保管場所証明の申請、届出（軽自動車の保管場所届出・電子申請を含む）、訂正ならびに証明書等の受領に関する一切の件",
        "普通自動車・軽自動車の新規登録、移転登録、変更登録、抹消登録、番号変更等の申請および自動車検査証・登録事項等通知書・ナンバープレート等の受領に関する一切の件",
        "自動車税（環境性能割・種別割）および軽自動車税の申告に関する一切の件"
      ]
    },
    {
      id: "visa",
      name: "③ 在留資格・特定技能（認定・変更・更新・定期届出）",
      shortName: "在留資格・特定技能申請",
      icon: "fa-earth-asia",
      subjectTitle: "出入国在留管理局への在留資格申請・届出に関する必要書類のご案内",
      greetingText:
        "拝啓　時下ますますご清祥のこととお慶び申し上げます。平素は格別のご高配を賜り、厚く御礼申し上げます。\nさて、ご依頼いただきました出入国在留管理局への在留資格手続き（特定技能・就労ビザ・身分系ビザ・定期届出等）につきまして、ご準備いただきたい書類の一覧をご案内いたします。\n公的証明書には有効期限（発行後3ヶ月以内）がございますので、ご確認のうえご手配くださいますようお願い申し上げます。",
      targetLabel: "申請人（外国人ご本人）および申請・届出内容の表示",
      defaultTargetText: "【申請人氏名（アルファベット）】\n【国籍・地域】　　　　　　　　　【生年月日】西暦　　　　年　　月　　日\n【在留カード番号】\n【申請・届出内容】在留資格（　　　　　　　　）の認定・変更・更新許可申請 ／ 定期届出",
      sealType: "認印",
      includeIncidentalClause: true,
      documents: [
        { id: "v1", name: "委任状・申請取次依頼書（同封の用紙）", location: "同封書類", copies: 1, assignee: "client", required: true, note: "申請人ご本人または受入機関代表者様のご署名・ご押印" },
        { id: "v2", name: "在留カード（両面）およびパスポート（身分事項ページ）の写し", location: "申請人ご本人所持", copies: 1, assignee: "client", required: true, note: "鮮明なカラーコピーまたはスキャンデータをご送付ください" },
        { id: "v3", name: "証明写真（縦4cm×横3cm）または顔写真データ", location: "写真館・証明写真機", copies: 1, assignee: "client", required: true, note: "撮影後3ヶ月以内、無帽・無背景で鮮明なもの" },
        { id: "v4", name: "雇用契約書・雇用条件書の写し", location: "受入企業様", copies: 1, assignee: "client", required: true, note: "特定技能の場合は母国語併記版も当事務所で作成支援いたします" },
        { id: "v5", name: "受入企業の直近決算書写し・給与所得の源泉徴収票等の法定調書合計表写し", location: "受入企業様保管", copies: 1, assignee: "client", required: true, note: "税務署の受付印（e-Tax受信通知）があるもの" },
        { id: "v6", name: "住民税の課税（または非課税）証明書 および 納税証明書", location: "お住まいの市区町村役場", copies: 1, assignee: "client", required: true, note: "1年間の総所得と納税状況（未納がないこと）が記載されたもの" },
        { id: "v7", name: "在留資格申請書一式・申請理由書・支援計画書・定期届出書", location: "当事務所にて作成・入管オンライン申請", copies: 1, assignee: "office", required: true, note: "申請取次行政書士として作成・出入国在留管理局へ提出いたします" }
      ],
      poaItems: [
        "出入国在留管理局に対する在留資格認定証明書交付申請、在留資格変更許可申請、在留期間更新許可申請等の申請取次およびオンライン申請手続きに関する一切の件",
        "特定技能所属機関および登録支援機関に関する各種届出書（定期届出・随時届出）の作成および提出に関する一切の件",
        "申請に必要な住民票の写し、住民税課税証明書、納税証明書、登記事項証明書等の公的証明書の交付請求および受領に関する一切の件",
        "審査官からの追加資料提出通知への対応、理由書等の作成提出、ならびに結果通知・在留カード等の受領に関する一切の件"
      ]
    },
    {
      id: "kobutsu",
      name: "④ 古物商許可申請（個人・法人）",
      shortName: "古物商許可申請",
      icon: "fa-briefcase",
      subjectTitle: "古物商許可申請に関する必要書類のご案内とご署名のお願い",
      greetingText:
        "拝啓　時下ますますご清祥のこととお慶び申し上げます。平素は格別のご高配を賜り、厚く御礼申し上げます。\nさて、ご依頼いただきました管轄警察署への「古物商許可申請」につきまして、必要書類の一覧と委任状・略歴書のご案内をお送りいたします。\n本籍地役所での身分証明書など、当事務所にて代理取得が可能な書類もございますので、下記一覧をご確認のうえご返送くださいますようお願い申し上げます。",
      targetLabel: "申請者・主たる営業所の表示",
      defaultTargetText: "【申請区分】□ 個人許可申請　　□ 法人許可申請\n【営業所の名称】\n【営業所の所在地】\n【主として取り扱おうとする古物の区分】",
      sealType: "認印",
      includeIncidentalClause: true,
      documents: [
        { id: "k1", name: "委任状（警察署提出用および公的書類取得用）", location: "同封書類", copies: 2, assignee: "client", required: true, note: "同封の委任状にご署名・ご押印ください" },
        { id: "k2", name: "略歴書（過去5年間の職歴・住所歴）および 誓約書", location: "同封書類", copies: 1, assignee: "client", required: true, note: "申請者（法人の場合は役員全員）および営業所管理者全員分" },
        { id: "k3", name: "URLの使用権限を疎明する資料（ネット販売・EC出品を行う場合）", location: "プロバイダ・ドメイン管理会社等", copies: 1, assignee: "client", required: false, note: "WHOIS情報のプリントアウト、ドメイン割当通知書等" },
        { id: "k4", name: "定款の写し・営業所の賃貸借契約書の写し（該当する場合）", location: "貴社・ご自宅保管", copies: 1, assignee: "client", required: false, note: "法人の場合は定款の目的に「古物営業」の記載が必要です" },
        { id: "k5", name: "住民票の写し（本籍記載あり・マイナンバー記載なし）", location: "お住まいの市区町村役場", copies: 1, assignee: "office", required: true, note: "当事務所にて委任状に基づき代理取得可能です" },
        { id: "k6", name: "本籍地市区町村発行の「身分証明書」および法務局の「登記事項証明書」", location: "本籍地役場・法務局", copies: 1, assignee: "office", required: true, note: "当事務所にて一括取得いたします" },
        { id: "k7", name: "古物商許可申請書一式", location: "当事務所にて作成", copies: 2, assignee: "office", required: true, note: "管轄警察署（生活安全課）へ提出・補正対応いたします" }
      ],
      poaItems: [
        "管轄公安委員会（経由警察署長）に対する古物商許可申請書類の作成、提出、補正ならびに許可証の受領に関する一切の件",
        "本籍地の市区町村長に対する「身分証明書」および戸籍謄抄本等の交付請求・受領に関する一切の件",
        "住民票の写し（本籍記載あり）および法務局に対する登記事項証明書の交付請求・受領に関する一切の件"
      ]
    },
    {
      id: "realestate",
      name: "⑤ 不動産調査・農地法許可・開発許認可サポート",
      shortName: "不動産・農地・役所調査",
      icon: "fa-house",
      subjectTitle: "不動産関連調査・許認可手続きに関する必要書類のご案内",
      greetingText:
        "謹啓　時下ますますご清祥のこととお慶び申し上げます。平素は格別のご高配を賜り、厚く御礼申し上げます。\nさて、ご相談いただきました不動産に関する法令制限・役所調査および関連許認可手続きを進めるにあたり、必要書類のご案内と役所調査用の委任状をお送りいたします。\n正確かつ迅速な調査および書類作成を行うため、お手元の資料をご確認のうえ、同封の委任状にご署名・ご押印をお願い申し上げます。",
      targetLabel: "対象不動産の表示",
      defaultTargetText: "【不動産の所在】\n【土地】地番：　　　　　　　　地目：　　　　地積：　　　　㎡\n【建物】家屋番号：　　　　　　構造・種類：\n【備考・マンション名称等】",
      sealType: "実印",
      includeIncidentalClause: true,
      documents: [
        { id: "r1", name: "委任状（不動産役所調査・公的証明書取得用）", location: "同封書類", copies: 1, assignee: "client", required: true, note: "所有者様のご署名・ご押印をお願いいたします" },
        { id: "r2", name: "登記済権利証 または 登記識別情報通知（ご確認用）", location: "ご自宅保管", copies: 1, assignee: "client", required: true, note: "まずは紛失がないかのご確認のみで結構です" },
        { id: "r3", name: "固定資産税・都市計画税 納税通知書（課税明細書）の写し", location: "ご自宅保管（毎年4〜5月頃送付）", copies: 1, assignee: "client", required: true, note: "最新年度のもの" },
        { id: "r4", name: "建築確認済証・検査済証・測量図・境界確認書（お持ちの場合）", location: "ご自宅保管", copies: 1, assignee: "client", required: false, note: "購入時・建築時の図面等があればご用意ください" },
        { id: "r5", name: "不動産登記事項証明書（全部事項証明書）・公図・地積測量図・建物図面", location: "法務局", copies: 1, assignee: "office", required: true, note: "当事務所にてオンライン取得いたします" },
        { id: "r6", name: "都市計画法・建築基準法・農地法上の制限調査、インフラ・道路種別調査", location: "市区町村役場・農業委員会・水道局・建築指導課等", copies: 1, assignee: "office", required: true, note: "委任状に基づき当事務所にて調査・図面取得いたします" }
      ],
      poaItems: [
        "所有不動産に関する固定資産評価証明書、公課証明書、名寄帳、固定資産課税台帳の閲覧および交付請求・受領に関する一切の件",
        "建築計画概要書、建築確認台帳記載事項証明書、道路位置指定図、道路種別等の調査・閲覧および写しの交付請求・受領に関する一切の件",
        "上下水道台帳、埋設管図、農地台帳、都市計画・法令上の制限等に関する行政庁での調査・照会・図面取得に関する一切の件"
      ]
    },
    {
      id: "license",
      name: "⑥ 建設業・飲食店・民泊・運送・法人設立等 各種許認可",
      shortName: "建設業・営業許認可・法人",
      icon: "fa-building",
      subjectTitle: "各種許認可申請・届出手続きに関する必要書類のご案内と委任状ご返送のお願い",
      greetingText:
        "拝啓　貴社ますますご清栄のこととお慶び申し上げます。平素は格別のご高配を賜り、厚く御礼申し上げます。\nさて、ご依頼いただきました許認可申請・法人手続きを進めるにあたり、必要書類の一覧と委任状をお送りいたします。\n予定スケジュールに合わせて順次書類作成を進めてまいりますので、下記書類のご準備および委任状のご返送をお願い申し上げます。",
      targetLabel: "申請施設・営業所および申請許認可の表示",
      defaultTargetText: "【申請する許認可・届出の名称】\n【商号・営業所・施設の名称】\n【営業所・施設の所在地】\n【申請・営業開始予定時期】令和　　年　　月　　日頃",
      sealType: "認印",
      includeIncidentalClause: true,
      documents: [
        { id: "l1", name: "委任状（行政庁提出用および証明書取得用）", location: "同封書類", copies: 2, assignee: "client", required: true, note: "法人の場合は代表取締役印（丸印）、個人の場合は認印（または実印）" },
        { id: "l2", name: "営業所・店舗・施設の平面図および賃貸借契約書の写し", location: "施工業者様・不動産管理会社", copies: 1, assignee: "client", required: true, note: "使用権限確認のため契約書写しをご用意ください" },
        { id: "l3", name: "国家資格者証・講習会修了証・実務経験確認資料（工事請負契約書・請求書等）の写し", location: "申請者様保管", copies: 1, assignee: "client", required: true, note: "窓口提示用に原本または鮮明な写しをご用意ください" },
        { id: "l4", name: "定款の写し・直近の決算報告書・確定申告書写し", location: "貴社保管", copies: 1, assignee: "client", required: false, note: "事業目的・財産的基礎要件の確認に使用いたします" },
        { id: "l5", name: "登記事項証明書・住民票・身分証明書・納税証明書等の公的証明一式", location: "法務局・市区町村役場・税務署・都県税事務所等", copies: 1, assignee: "office", required: true, note: "委任状に基づき当事務所にて一括取得いたします" },
        { id: "l6", name: "許認可申請書・事業計画書・図面一式の作成および管轄行政庁との事前協議・提出代行", location: "当事務所にて作成・同行", copies: 1, assignee: "office", required: true, note: "行政庁窓口との事前協議から現地調査立会まで一貫代行いたします" }
      ],
      poaItems: [
        "管轄行政庁（都道府県知事、市区町村長、警察署、保健所、消防署、運輸支局等）に対する許認可申請・届出の事前協議・書類提出・補正に関する一切の件",
        "申請に必要な住民票の写し、身分証明書、登記されていないことの証明書、登記事項証明書、納税証明書、評価証明書等の交付請求および受領に関する一切の件",
        "現地立入検査の立会い、ならびに許可証（指令書・通知書等）の受領に関する一切の件"
      ]
    }
  ];

  // ==================== 4. 体験版初期ダミー顧客5名 ＆ ダミー案件5件 ====================
  const DEFAULT_SAMPLE_CUSTOMERS = [
    {
      internalId: "sample_cust_1",
      custId: 1,
      name: "株式会社サンプル貿易",
      title: "御中",
      contact: "佐藤 健一",
      zip: "100-0005",
      address: "東京都千代田区丸の内1丁目10-1",
      tel: "03-0000-1111",
      email: "info@sample-trade.example.com",
      isSample: true
    },
    {
      internalId: "sample_cust_2",
      custId: 2,
      name: "グエン ヴァン アン",
      title: "様",
      contact: "グエン ヴァン アン",
      zip: "160-0022",
      address: "東京都新宿区新宿2丁目3-4",
      tel: "090-0000-2222",
      email: "nguyen@example.com",
      isSample: true
    },
    {
      internalId: "sample_cust_3",
      custId: 3,
      name: "山田 太郎",
      title: "様",
      contact: "山田 太郎",
      zip: "150-0002",
      address: "東京都渋谷区渋谷1丁目5-8",
      tel: "080-0000-3333",
      email: "yamada.taro@example.com",
      isSample: true
    },
    {
      internalId: "sample_cust_4",
      custId: 4,
      name: "みなと建設株式会社",
      title: "御中",
      contact: "高橋 誠",
      zip: "105-0011",
      address: "東京都港区芝公園4丁目2-15",
      tel: "03-0000-4444",
      email: "contact@minato-const.example.com",
      isSample: true
    },
    {
      internalId: "sample_cust_5",
      custId: 5,
      name: "鈴木 一郎",
      title: "様",
      contact: "鈴木 一郎",
      zip: "140-0001",
      address: "東京都品川区北品川1丁目12-3",
      tel: "090-0000-5555",
      email: "suzuki@example.com",
      isSample: true
    }
  ];

  const DEFAULT_SAMPLE_CASES = [
    {
      internalId: "sample_case_1",
      caseNumber: "26100501",
      status: "完了",
      acceptDate: "2026-10-05",
      completeDate: "2026-10-20",
      custId: 2,
      subject: "在留資格変更許可申請（技術・人文知識・国際業務）",
      submissionTo: "出入国在留管理局",
      shokumuFrom: "",
      shokumuTo: "",
      shokumuMemo: "",
      rewards: [
        { name: "在留資格変更許可申請書類作成・取次（着手金）", amount: 40000 },
        { name: "成功報酬", amount: 45000 }
      ],
      expenses: [
        { name: "在留資格変更許可手数料（収入印紙）", amount: 6000 },
        { name: "住民票・納税証明書取得実費", amount: 900 }
      ],
      estimateDate: "2026-10-05",
      invoiceDate: "2026-10-20",
      dueDate: "2026-10-31",
      depositAmount: 44000,
      depositDate: "2026/10/06",
      receiptDate: "2026-10-25",
      bankAccount: DEFAULT_OFFICE_MASTER.banks[0],
      note: "着手金（税込44,000円）は10月6日に受領済みです。",
      docConfig: null,
      completionReport: null,
      isSample: true
    },
    {
      internalId: "sample_case_2",
      caseNumber: "26101201",
      status: "完了",
      acceptDate: "2026-10-12",
      completeDate: "2026-10-24",
      custId: 1,
      subject: "株式会社設立・電子定款作成サポート",
      submissionTo: "公証役場・法務局",
      shokumuFrom: "",
      shokumuTo: "",
      shokumuMemo: "",
      rewards: [
        { name: "電子定款作成・認証代理手続き", amount: 40000 },
        { name: "設立関係議事録・株主名簿作成", amount: 20000 },
        { name: "司法書士設立登記報酬", amount: 50000 }
      ],
      expenses: [
        { name: "公証人定款認証手数料・謄本代", amount: 32000 },
        { name: "設立登記 登録免許税（印紙代）", amount: 150000 }
      ],
      estimateDate: "2026-10-12",
      invoiceDate: "2026-10-24",
      dueDate: "2026-10-31",
      depositAmount: 0,
      depositDate: "",
      receiptDate: "2026-10-24",
      bankAccount: DEFAULT_OFFICE_MASTER.banks[0],
      note: "電子定款作成のため、定款印紙代（40,000円）は不要となっております。",
      docConfig: null,
      completionReport: null,
      isSample: true
    },
    {
      internalId: "sample_case_3",
      caseNumber: "26101801",
      status: "申請中",
      acceptDate: "2026-10-18",
      completeDate: "",
      custId: 3,
      subject: "遺産分割協議書作成および相続人戸籍収集業務",
      submissionTo: "法務局（法定相続情報）",
      shokumuFrom: "0012501",
      shokumuTo: "0012504",
      shokumuMemo: "渋谷区長ほか（被相続人出生〜死亡戸籍・相続人戸籍一式）",
      rewards: [
        { name: "相続人調査・相続関係説明図作成", amount: 30000 },
        { name: "遺産分割協議書作成", amount: 80000 },
        { name: "戸籍・不動産関連書類収集代行", amount: 15000 }
      ],
      expenses: [
        { name: "戸籍・除籍謄本・住民票除票取得費", amount: 4850 },
        { name: "小為替手数料・郵送費（レターパック等）", amount: 1800 }
      ],
      estimateDate: "2026-10-18",
      invoiceDate: "",
      dueDate: "",
      depositAmount: 0,
      depositDate: "",
      receiptDate: "",
      bankAccount: DEFAULT_OFFICE_MASTER.banks[0],
      note: "不動産の相続登記手続については、提携司法書士にて別途お見積りいたします。",
      docConfig: null,
      completionReport: null,
      isSample: true
    },
    {
      internalId: "sample_case_4",
      caseNumber: "26102301",
      status: "入金待ち",
      acceptDate: "2026-10-23",
      completeDate: "",
      custId: 4,
      subject: "建設業許可申請（一般・新規）",
      submissionTo: "都道府県庁",
      shokumuFrom: "0012505",
      shokumuTo: "0012506",
      shokumuMemo: "港区長（役員の身分証明書・住民票）",
      rewards: [
        { name: "建設業許可申請書類作成・代理申請一式", amount: 120000 }
      ],
      expenses: [
        { name: "建設業許可申請手数料（収入証紙）", amount: 90000 },
        { name: "身分証明書・登記・納税証明書取得実費", amount: 3200 }
      ],
      estimateDate: "2026-10-23",
      invoiceDate: "2026-10-25",
      dueDate: "2026-11-05",
      depositAmount: 0,
      depositDate: "",
      receiptDate: "",
      bankAccount: DEFAULT_OFFICE_MASTER.banks[0],
      note: "",
      docConfig: null,
      completionReport: null,
      isSample: true
    },
    {
      internalId: "sample_case_5",
      caseNumber: "26102801",
      status: "相談・見積中",
      acceptDate: "2026-10-28",
      completeDate: "",
      custId: 5,
      subject: "普通自動車移転登録・車庫証明・出張封印一式",
      submissionTo: "管轄警察署・運輸支局",
      shokumuFrom: "",
      shokumuTo: "",
      shokumuMemo: "",
      rewards: [
        { name: "自動車保管場所証明申請代行", amount: 8000 },
        { name: "所在図・配置図作成", amount: 3000 },
        { name: "普通自動車移転登録申請代行", amount: 8000 },
        { name: "出張封印手数料", amount: 15000 }
      ],
      expenses: [
        { name: "車庫証明申請証紙・移転登録印紙代", amount: 2700 },
        { name: "ナンバープレート代", amount: 1990 },
        { name: "郵送・交通費", amount: 1500 }
      ],
      estimateDate: "2026-10-28",
      invoiceDate: "",
      dueDate: "",
      depositAmount: 0,
      depositDate: "",
      receiptDate: "",
      bankAccount: DEFAULT_OFFICE_MASTER.banks[1],
      note: "",
      docConfig: null,
      completionReport: null,
      isSample: true
    }
  ];

  // ==================== オフライン アンロックコード検証 ====================
  function fnv1a32(str, seed) {
    let h = (seed >>> 0) || 0x811c9dc5;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h >>> 0;
  }

  function computeUnlockChecksum(serial8) {
    const h1 = fnv1a32(UNLOCK_SALT_A + ":" + serial8, 0x811c9dc5);
    const h2 = fnv1a32(serial8 + ":" + UNLOCK_SALT_B, 0x9e3779b9);
    const mixed = (h1 ^ ((h2 << 7) | (h2 >>> 25))) >>> 0;
    let out = "";
    for (let i = 0; i < 4; i++) {
      const idx = (mixed >>> (i * 5)) & 31;
      out += UNLOCK_ALPHABET.charAt(idx);
    }
    return out;
  }

  function normalizeUnlockCode(rawCode) {
    const cleaned = String(rawCode || "")
      .trim()
      .toUpperCase()
      .replace(/[\s\-ー－_]+/g, "");
    const re = new RegExp("^" + UNLOCK_PREFIX + "[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{12}$");
    if (!re.test(cleaned)) {
      return "";
    }
    const body = cleaned.slice(UNLOCK_PREFIX.length);
    return `${UNLOCK_PREFIX}-${body.slice(0, 4)}-${body.slice(4, 8)}-${body.slice(8, 12)}`;
  }

  function verifyUnlockCode(rawCode) {
    const normalized = normalizeUnlockCode(rawCode);
    if (!normalized) {
      return { valid: false, normalized: "" };
    }
    const parts = normalized.split("-");
    const serial8 = parts[1] + parts[2];
    const givenChecksum = parts[3];
    const expected = computeUnlockChecksum(serial8);
    return { valid: givenChecksum === expected, normalized: normalized };
  }

  // ==================== サンプル判定 & ライセンス状態 ====================
  function isSampleCase(c) {
    if (!c) return false;
    if (c.isSample === true) return true;
    const sig = DEFAULT_SAMPLE_CASE_SIGNATURES[c.internalId];
    if (sig && c.caseNumber === sig.caseNumber && c.subject === sig.subject) {
      return true;
    }
    return false;
  }

  function isSampleCustomer(cust) {
    if (!cust) return false;
    if (cust.isSample === true) return true;
    const sig = DEFAULT_SAMPLE_CUST_SIGNATURES[cust.internalId];
    if (sig && cust.name === sig.name) {
      return true;
    }
    return false;
  }

  function getLicenseStatus(state) {
    const st = state || {};
    const lic = st.license || {};
    const unlocked = Boolean(lic.unlocked);
    const cases = Array.isArray(st.cases) ? st.cases : [];
    const grandfathered = !unlocked && cases.length > TRIAL_MAX_CASES;
    const isTrial = !unlocked && !grandfathered;
    const usedCount = cases.length;
    const remainingCount = isTrial ? Math.max(0, TRIAL_MAX_CASES - usedCount) : Infinity;
    const sampleCount = cases.filter(c => isSampleCase(c)).length;

    return {
      unlocked: unlocked,
      grandfathered: grandfathered,
      isTrial: isTrial,
      maxCases: TRIAL_MAX_CASES,
      usedCount: usedCount,
      remainingCount: remainingCount,
      canAddNew: !isTrial || usedCount < TRIAL_MAX_CASES,
      sampleCount: sampleCount,
      unlockedAt: lic.unlockedAt || "",
      unlockedCode: lic.code || ""
    };
  }

  // ==================== 状態・ユーティリティ ====================
  function deepClone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function createEmptyState() {
    return {
      license: {
        unlocked: false,
        code: "",
        unlockedAt: ""
      },
      officeMaster: deepClone(DEFAULT_OFFICE_MASTER),
      templates: deepClone(DEFAULT_TEMPLATES),
      docPresets: deepClone(DEFAULT_DOC_PRESETS),
      customers: [],
      cases: [],
      _eventCount: 0,
      _deviceIds: []
    };
  }

  function createDefaultSampleSnapshot() {
    const base = createEmptyState();
    base.customers = deepClone(DEFAULT_SAMPLE_CUSTOMERS);
    base.cases = deepClone(DEFAULT_SAMPLE_CASES).sort((a, b) =>
      String(b.caseNumber).localeCompare(String(a.caseNumber))
    );
    return base;
  }

  function normalizeLoadedData(parsed) {
    const p = parsed || {};
    const om = Object.assign({}, deepClone(DEFAULT_OFFICE_MASTER), p.officeMaster || {});
    const lic = (p.license && p.license.unlocked && verifyUnlockCode(p.license.code).valid)
      ? {
          unlocked: true,
          code: verifyUnlockCode(p.license.code).normalized,
          unlockedAt: p.license.unlockedAt || ""
        }
      : { unlocked: false, code: "", unlockedAt: "" };

    return {
      license: lic,
      officeMaster: om,
      templates: Array.isArray(p.templates) && p.templates.length > 0 ? deepClone(p.templates) : deepClone(DEFAULT_TEMPLATES),
      docPresets: Array.isArray(p.docPresets) && p.docPresets.length > 0 ? deepClone(p.docPresets) : deepClone(DEFAULT_DOC_PRESETS),
      customers: Array.isArray(p.customers) ? deepClone(p.customers) : [],
      cases: Array.isArray(p.cases) ? deepClone(p.cases) : []
    };
  }

  function formatNowLocal(dateObj) {
    const d = dateObj || new Date();
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const dd = String(d.getDate()).padStart(2, "0");
    const hh = String(d.getHours()).padStart(2, "0");
    const min = String(d.getMinutes()).padStart(2, "0");
    return `${yyyy}-${mm}-${dd} ${hh}:${min}`;
  }

  function generateEventId(deviceId) {
    const rand = Math.random().toString(36).slice(2, 10);
    return "evt_" + Date.now().toString(36) + "_" + (deviceId || "dev").replace(/[^a-zA-Z0-9]/g, "").slice(0, 8) + "_" + rand;
  }

  function generateEntityId(prefix, deviceId) {
    const dev = (deviceId || "dev").replace(/[^a-zA-Z0-9]/g, "").slice(0, 8);
    const rand = Math.random().toString(36).slice(2, 7);
    return `${prefix}_${dev}_${Date.now().toString(36)}_${rand}`;
  }

  function parseJsonl(jsonlText) {
    const events = [];
    if (!jsonlText) return events;
    const lines = String(jsonlText).split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line) continue;
      try {
        const obj = JSON.parse(line);
        if (obj && obj.eventId && obj.type) {
          events.push(obj);
        }
      } catch (e) {
        // 破損行は無視して他イベントを保全
      }
    }
    return events;
  }

  function serializeJsonl(events) {
    return (events || []).map(ev => JSON.stringify(ev)).join("\n") + ((events && events.length) ? "\n" : "");
  }

  function makeEvent(deviceId, type, entityId, payload, reason) {
    const now = new Date();
    return {
      eventId: generateEventId(deviceId),
      ts: now.toISOString(),
      tsLocal: formatNowLocal(now),
      deviceId: deviceId || "dev",
      type: type,
      entityId: entityId || "",
      payload: payload || {},
      reason: reason || ""
    };
  }

  // ==================== イベント決定論的リプレイ ====================
  function replayEvents(allEvents) {
    const state = createEmptyState();
    if (!Array.isArray(allEvents) || allEvents.length === 0) {
      return state;
    }

    // eventId で重複排除
    const evMap = new Map();
    const deviceSet = new Set();
    for (let i = 0; i < allEvents.length; i++) {
      const ev = allEvents[i];
      if (!ev || !ev.eventId || !ev.type) continue;
      if (!evMap.has(ev.eventId)) {
        evMap.set(ev.eventId, ev);
        if (ev.deviceId) deviceSet.add(ev.deviceId);
      }
    }

    // タイムスタンプ昇順 -> eventId 昇順で安定ソート
    const sorted = Array.from(evMap.values()).sort((a, b) => {
      const ta = String(a.ts || "");
      const tb = String(b.ts || "");
      if (ta < tb) return -1;
      if (ta > tb) return 1;
      return String(a.eventId).localeCompare(String(b.eventId));
    });

    const caseMap = new Map();
    const customerMap = new Map();
    const templateMap = new Map();
    const docPresetMap = new Map();

    // 初期テンプレートと初期プリセットをMapに投入
    state.templates.forEach(t => templateMap.set(t.id, t));
    state.docPresets.forEach(p => docPresetMap.set(p.id, p));

    let shouldPurgeSamples = false;

    for (let i = 0; i < sorted.length; i++) {
      const ev = sorted[i];
      const p = ev.payload || {};
      const tsLocal = ev.tsLocal || formatNowLocal(new Date(ev.ts || Date.now()));

      switch (ev.type) {
        case "SNAPSHOT_IMPORT": {
          // 他端末の初回サンプル初期化が既存データやアンロック状態を上書きしないよう保護
          if (ev.reason === "initial_sample" && (caseMap.size > 0 || customerMap.size > 0 || state.license.unlocked)) {
            break;
          }
          const snap = normalizeLoadedData(p);
          state.officeMaster = snap.officeMaster;
          if (snap.license && snap.license.unlocked) {
            state.license = snap.license;
          }

          templateMap.clear();
          snap.templates.forEach(t => { if (t && t.id) templateMap.set(t.id, t); });

          docPresetMap.clear();
          snap.docPresets.forEach(dp => { if (dp && dp.id) docPresetMap.set(dp.id, dp); });

          customerMap.clear();
          snap.customers.forEach(cust => {
            if (cust && cust.internalId) customerMap.set(cust.internalId, cust);
          });

          caseMap.clear();
          snap.cases.forEach(c => {
            if (c && c.internalId) caseMap.set(c.internalId, c);
          });
          break;
        }

        case "CASE_UPSERT": {
          const c = deepClone(p);
          const id = c.internalId || ev.entityId;
          if (id) {
            c.internalId = id;
            const prev = caseMap.get(id);
            caseMap.set(id, prev ? Object.assign({}, prev, c) : c);
          }
          break;
        }

        case "CASE_DELETE": {
          const id = ev.entityId || p.internalId;
          if (id) caseMap.delete(id);
          break;
        }

        case "CUSTOMER_UPSERT": {
          const cust = deepClone(p);
          const id = cust.internalId || ev.entityId;
          if (id) {
            cust.internalId = id;
            const prev = customerMap.get(id);
            customerMap.set(id, prev ? Object.assign({}, prev, cust) : cust);
          }
          break;
        }

        case "CUSTOMER_DELETE": {
          const id = ev.entityId || p.internalId;
          if (id) customerMap.delete(id);
          break;
        }

        case "TEMPLATE_UPSERT": {
          const tpl = deepClone(p);
          const id = tpl.id || ev.entityId;
          if (id) {
            tpl.id = id;
            templateMap.set(id, tpl);
          }
          break;
        }

        case "TEMPLATE_DELETE": {
          const id = ev.entityId || p.id;
          if (id) templateMap.delete(id);
          break;
        }

        case "DOC_PRESET_UPSERT": {
          const dp = deepClone(p);
          const id = dp.id || ev.entityId;
          if (id) {
            dp.id = id;
            docPresetMap.set(id, dp);
          }
          break;
        }

        case "DOC_PRESET_DELETE": {
          const id = ev.entityId || p.id;
          if (id) docPresetMap.delete(id);
          break;
        }

        case "DOC_PRESETS_RESET": {
          docPresetMap.clear();
          deepClone(DEFAULT_DOC_PRESETS).forEach(dp => docPresetMap.set(dp.id, dp));
          break;
        }

        case "OFFICE_MASTER_UPDATE": {
          state.officeMaster = Object.assign({}, state.officeMaster, deepClone(p));
          break;
        }

        case "LICENSE_UNLOCK": {
          const check = verifyUnlockCode(p.code);
          if (check.valid) {
            state.license = {
              unlocked: true,
              code: check.normalized,
              unlockedAt: p.unlockedAt || tsLocal
            };
            if (p.removeSamples !== false) {
              shouldPurgeSamples = true;
            }
          }
          break;
        }
      }
    }

    // アンロック済（サンプル削除指示あり）の場合は、同期順序にかかわらず残存サンプルを安全除去
    if (state.license.unlocked && shouldPurgeSamples) {
      Array.from(caseMap.entries()).forEach(([id, c]) => {
        if (isSampleCase(c)) {
          caseMap.delete(id);
        }
      });
      // ユーザー作成案件から参照されている顧客IDは残す
      const usedCustIds = new Set();
      caseMap.forEach(c => usedCustIds.add(Number(c.custId)));
      Array.from(customerMap.entries()).forEach(([id, cust]) => {
        if (isSampleCustomer(cust) && !usedCustIds.has(Number(cust.custId))) {
          customerMap.delete(id);
        }
      });
    }

    state.templates = Array.from(templateMap.values());
    state.docPresets = Array.from(docPresetMap.values());
    state.customers = Array.from(customerMap.values()).sort((a, b) => (Number(a.custId) || 0) - (Number(b.custId) || 0));
    state.cases = Array.from(caseMap.values()).sort((a, b) => String(b.caseNumber || "").localeCompare(String(a.caseNumber || "")));
    state._eventCount = sorted.length;
    state._deviceIds = Array.from(deviceSet);
    return state;
  }

  global.GyoseiSyncEngine = {
    TRIAL_MAX_CASES: TRIAL_MAX_CASES,
    PRODUCT_NOTE_URL: PRODUCT_NOTE_URL,
    UNLOCK_PREFIX: UNLOCK_PREFIX,
    DEFAULT_OFFICE_MASTER: DEFAULT_OFFICE_MASTER,
    DEFAULT_TEMPLATES: DEFAULT_TEMPLATES,
    DEFAULT_DOC_PRESETS: DEFAULT_DOC_PRESETS,
    DEFAULT_SAMPLE_CUSTOMERS: DEFAULT_SAMPLE_CUSTOMERS,
    DEFAULT_SAMPLE_CASES: DEFAULT_SAMPLE_CASES,
    createEmptyState: createEmptyState,
    createDefaultSampleSnapshot: createDefaultSampleSnapshot,
    normalizeLoadedData: normalizeLoadedData,
    parseJsonl: parseJsonl,
    serializeJsonl: serializeJsonl,
    replayEvents: replayEvents,
    makeEvent: makeEvent,
    generateEntityId: generateEntityId,
    formatNowLocal: formatNowLocal,
    normalizeUnlockCode: normalizeUnlockCode,
    computeUnlockChecksum: computeUnlockChecksum,
    verifyUnlockCode: verifyUnlockCode,
    isSampleCase: isSampleCase,
    isSampleCustomer: isSampleCustomer,
    getLicenseStatus: getLicenseStatus
  };
})(typeof window !== "undefined" ? window : globalThis);
