"use strict";

const ax = require("axios");
const axios = ax.default || ax;
const ROOT = "https://lrclib.net";

const headers = {
  "user-agent":
    "JohnsonHu-MusicFree-LRCLIB/3.1.1 " +
    "(https://github.com/huyouming57-lab/MusicFree-Plugins-Johnson-Hu)",
  accept: "application/json",
  "Lrclib-Client":
    "JohnsonHu-MusicFree-LRCLIB/3.1.1 " +
    "(https://github.com/huyouming57-lab/MusicFree-Plugins-Johnson-Hu)",
};

const inflight = new Map();
let queue = Promise.resolve();
let nextRequestAt = 0;
let blockedUntil = 0;

const cache = new Map();
const recordsCache = new Map();

function remember(record) {
  if (!record || record.id == null) return;

  if (recordsCache.size >= 80) {
    recordsCache.delete(recordsCache.keys().next().value);
  }

  recordsCache.set(String(record.id), {
    record: record,
    expires: Date.now() + 1800000,
  });
}

function settings() {
  const values =
    typeof env !== "undefined" &&
    typeof env.getUserVariables === "function"
      ? env.getUserVariables() || {}
      : {};

  return {
    artist: String(values.artist || "").trim(),
    duration: seconds(values.duration),
    offset: Math.max(
      -60000,
      Math.min(60000, Number(values.offsetMs) || 0)
    ),
    plain: /^(true|1|yes)$/i.test(
      String(values.plainFallback == null ? "true" : values.plainFallback)
    ),
  };
}

function seconds(value) {
  if (typeof value === "number") {
    return Number.isFinite(value) && value > 0 ? value : 0;
  }

  value = String(value || "").trim();

  if (/^\d+(?:\.\d+)?$/.test(value)) {
    return Number(value);
  }

  if (/^\d{1,3}:[0-5]\d$/.test(value)) {
    const parts = value.split(":");
    return Number(parts[0]) * 60 + Number(parts[1]);
  }

  return 0;
}

/* Unihan 17.0, kSimplifiedVariant, unambiguous BMP pairs for search only.
UNICODE LICENSE V3

COPYRIGHT AND PERMISSION NOTICE

Copyright © 1991-2026 Unicode, Inc.

NOTICE TO USER: Carefully read the following legal agreement. BY
DOWNLOADING, INSTALLING, COPYING OR OTHERWISE USING DATA FILES, AND/OR
SOFTWARE, YOU UNEQUIVOCALLY ACCEPT, AND AGREE TO BE BOUND BY, ALL OF THE
TERMS AND CONDITIONS OF THIS AGREEMENT. IF YOU DO NOT AGREE, DO NOT
DOWNLOAD, INSTALL, COPY, DISTRIBUTE OR USE THE DATA FILES OR SOFTWARE.

Permission is hereby granted, free of charge, to any person obtaining a
copy of data files and any associated documentation (the "Data Files") or
software and any associated documentation (the "Software") to deal in the
Data Files or Software without restriction, including without limitation
the rights to use, copy, modify, merge, publish, distribute, and/or sell
copies of the Data Files or Software, and to permit persons to whom the
Data Files or Software are furnished to do so, provided that either (a)
this copyright and permission notice appear with all copies of the Data
Files or Software, or (b) this copyright and permission notice appear in
associated Documentation.

THE DATA FILES AND SOFTWARE ARE PROVIDED "AS IS", WITHOUT WARRANTY OF ANY
KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT OF
THIRD PARTY RIGHTS.

IN NO EVENT SHALL THE COPYRIGHT HOLDER OR HOLDERS INCLUDED IN THIS NOTICE
BE LIABLE FOR ANY CLAIM, OR ANY SPECIAL INDIRECT OR CONSEQUENTIAL DAMAGES,
OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS,
WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION,
ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THE DATA
FILES OR SOFTWARE.

Except as contained in this notice, the name of a copyright holder shall
not be used in advertising or otherwise to promote the sale, use or other
dealings in these Data Files or Software without prior written
authorization of the copyright holder.
*/
const simple = Object.create(null);
const pairs =
  "丟丢並并亂乱亞亚佇伫併并來来侖仑侶侣俁俣係系俔伣俠侠俥伡倀伥倆俩倈俫倉仓個个們们倫伦倲㑈偉伟偑㐽側侧偵侦偽伪傌㐷傑杰傖伧傘伞備备傢家傭佣傯偬傳传傴伛債债傷伤傾倾僂偻僅仅僉佥僑侨僕仆僞伪僥侥僨偾" +
  "價价儀仪儁㑺儂侬億亿儈侩儉俭儐傧儔俦儕侪儘尽償偿優优儲储儷俪儸㑩儺傩儻傥儼俨兌兑兒儿兗兖內内兩两冊册冪幂凈净凍冻凜凛凱凯別别刪删剄刭則则剋克剎刹剗刬剛刚剝剥剮剐剴剀創创劃划劇剧劉刘劊刽劌刿劍剑" +
  "劏㓥劑剂劚㔉勁劲動动務务勛勋勝胜勞劳勢势勩勚勱劢勵励勸劝勻匀匭匦匯汇匱匮區区協协卻却厙厍厠厕厭厌厲厉厴厣參参叄叁叢丛吒咤吳吴吶呐呂吕咼呙員员唄呗唚吣問问啓启啞哑啟启啢唡喎㖞喚唤喪丧喬乔單单喲哟" +
  "嗆呛嗇啬嗊唝嗎吗嗚呜嗩唢嗶哔嘆叹嘍喽嘓啯嘔呕嘖啧嘗尝嘜唛嘩哗嘮唠嘯啸嘰叽嘵哓嘸呒嘽啴噓嘘噚㖊噝咝噠哒噥哝噦哕噯嗳噲哙噴喷噸吨嚀咛嚇吓嚌哜嚕噜嚙啮嚦呖嚨咙嚮向嚲亸嚳喾嚴严嚶嘤囀啭囁嗫囂嚣囅冁囈呓" +
  "囉啰囌苏囑嘱囪囱圇囵國国圍围園园圓圆圖图團团垵埯垻坝埡垭埰采執执堅坚堊垩堖垴堝埚堯尧報报場场塊块塋茔塏垲塒埘塗涂塢坞塤埙塵尘塹堑墊垫墜坠墮堕墳坟墶垯墻墙墾垦壇坛壋垱壓压壘垒壙圹壚垆壞坏壟垄壠垅" +
  "壢坜壩坝壪塆壯壮壺壶壼壸壽寿夠够夢梦夾夹奐奂奧奥奩奁奪夺奮奋奼姹妝妆姍姗姦奸娛娱婁娄婦妇婭娅媧娲媯妫媰㛀媼媪媽妈嫗妪嫵妩嫻娴嫿婳嬀妫嬃媭嬈娆嬋婵嬌娇嬙嫱嬡嫒嬤嬷嬪嫔嬰婴嬸婶孋㛤孌娈孫孙學学孿孪" +
  "宮宫寢寝實实寧宁審审寫写寬宽寯㝦寵宠寶宝將将專专尋寻對对導导尷尴屆届屍尸屓屃屜屉屢屡層层屨屦屬属岡冈峴岘島岛峽峡崍崃崗岗崢峥崬岽嵐岚嵾㟥嶁嵝嶄崭嶇岖嶔嵚嶗崂嶠峤嶢峣嶧峄嶨峃嶮崄嶴岙嶸嵘嶺岭嶼屿" +
  "巋岿巒峦巔巅巰巯帥帅師师帳帐帶带幀帧幃帏幓㡎幗帼幘帻幟帜幣币幫帮幬帱幹干幺么幾几庫库廁厕廂厢廄厩廈厦廎庼廚厨廝厮廟庙廠厂廡庑廢废廣广廩廪廬庐廳厅弒弑弳弪張张強强彆别彈弹彌弥彎弯彙汇彞彝彠彟彥彦" +
  "彲彨後后徑径從从徠徕徹彻恆恒恥耻悅悦悞悮悵怅悶闷惡恶惱恼惲恽惻恻愛爱愜惬愨悫愴怆愷恺愾忾慄栗態态慍愠慘惨慚惭慟恸慣惯慤悫慪怄慫怂慮虑慳悭慶庆慺㥪憂忧憊惫憍㤭憐怜憑凭憒愦憖慭憚惮憤愤憫悯憮怃憲宪" +
  "憶忆懇恳應应懌怿懍懔懞蒙懟怼懣懑懤㤽懧㤖懨恹懲惩懶懒懷怀懸悬懺忏懼惧懾慑戀恋戇戆戔戋戧戗戩戬戱戯戲戏戶户拋抛挩捝挾挟捨舍捫扪捲卷掃扫掄抡掆㧏掗挜掙挣掛挂採采揀拣揚扬換换揮挥損损搖摇搗捣搵揾搶抢" +
  "摑掴摜掼摟搂摯挚摳抠摶抟摻掺撈捞撏挦撐撑撓挠撝㧑撟挢撣掸撥拨撫抚撲扑撳揿撻挞撾挝撿捡擁拥擄掳擇择擊击擋挡擓㧟擔担據据擠挤擥㧛擬拟擯摈擰拧擱搁擲掷擴扩擷撷擺摆擻擞擼撸擽㧰擾扰攄摅攆撵攏拢攔拦攖撄" +
  "攙搀攛撺攜携攝摄攢攒攣挛攤摊攪搅攬揽敗败敘叙敵敌數数斂敛斃毙斆敩斕斓斬斩斷断於于時时晉晋晝昼暈晕暉晖暘旸暢畅暫暂曄晔曆历曇昙曉晓曏向曖暧曠旷曨昽曬晒書书會会朧胧東东柵栅桿杆梔栀梘枧條条梟枭梲棁" +
  "棄弃棖枨棗枣棟栋棡㭎棧栈棲栖棶梾椏桠椲㭏楊杨楓枫楨桢業业極极榪杩榮荣榲榅榿桤構构槍枪槤梿槧椠槨椁槮椮槳桨槶椢槼椝樁桩樂乐樅枞樓楼標标樞枢樢㭤樣样樫㭴樳桪樸朴樹树樺桦樿椫橈桡橋桥機机橢椭橫横檁檩" +
  "檉柽檔档檜桧檟槚檢检檣樯檮梼檯台檳槟檸柠檻槛櫃柜櫓橹櫚榈櫛栉櫝椟櫞橼櫟栎櫥橱櫧槠櫨栌櫪枥櫫橥櫬榇櫱蘖櫳栊櫸榉櫻樱欄栏權权欏椤欒栾欖榄欞棂欽钦歐欧歟欤歡欢歲岁歷历歸归歿殁殘残殞殒殤殇殨㱮殫殚殮殓" +
  "殯殡殰㱩殲歼殺杀殻壳殼壳毀毁毆殴毿毵氂牦氈毡氌氇氣气氫氢氬氩氳氲決决沒没沖冲況况洶汹浹浃涇泾涼凉淚泪淥渌淪沦淵渊淶涞淺浅渙涣減减渢沨渦涡測测渾浑湊凑湞浈湯汤溈沩準准溝沟溫温溮浉溳涢滄沧滅灭滌涤" +
  "滎荥滬沪滯滞滲渗滸浒滻浐滾滚滿满漁渔漊溇漚沤漢汉漣涟漬渍漲涨漵溆漸渐漿浆潁颍潑泼潔洁潙沩潚㴋潛潜潤润潯浔潰溃潷滗潿涠澀涩澆浇澇涝澐沄澗涧澠渑澤泽澦滪澩泶澮浍澱淀澾㳠濁浊濃浓濄㳡濕湿濘泞濚溁濛蒙" +
  "濜浕濟济濤涛濧㳔濫滥濰潍濱滨濺溅濼泺濾滤瀂澛瀅滢瀆渎瀇㲿瀉泻瀏浏瀕濒瀘泸瀝沥瀟潇瀠潆瀦潴瀧泷瀨濑瀲潋瀾澜灃沣灄滠灑洒灕漓灘滩灝灏灣湾灤滦灧滟災灾為为烏乌烴烃無无煉炼煒炜煙烟煢茕煥焕煩烦煬炀煱㶽" +
  "熅煴熒荧熗炝熱热熲颎熾炽燁烨燈灯燒烧燙烫燜焖營营燦灿燭烛燴烩燶㶶燼烬燾焘爍烁爐炉爛烂爭争爲为爺爷爾尔牆墙牘牍牽牵犖荦犢犊犧牺狀状狹狭狽狈猙狰猶犹猻狲獁犸獄狱獅狮獎奖獨独獪狯獫猃獮狝獰狞獱㺍獲获" +
  "獵猎獷犷獸兽獺獭獻献獼猕玀猡現现琺珐琿珲瑋玮瑒玚瑣琐瑤瑶瑩莹瑪玛瑲玱璉琏璡琎璣玑璦瑷璫珰璯㻅環环璵玙璸瑸璽玺瓊琼瓏珑瓔璎瓚瓒甌瓯產产産产畝亩畢毕畫画異异當当疇畴疊叠痙痉痾疴瘂痖瘋疯瘍疡瘓痪瘞瘗" +
  "瘡疮瘧疟瘮瘆瘲疭瘺瘘瘻瘘療疗癆痨癇痫癉瘅癘疠癟瘪癢痒癤疖癥症癧疬癩癞癬癣癭瘿癮瘾癰痈癱瘫癲癫發发皚皑皰疱皸皲皺皱盜盗盞盏盡尽監监盤盘盧卢盪荡眥眦眾众睏困睜睁睞睐瞘眍瞜䁖瞞瞒瞶瞆瞼睑矇蒙矓眬矚瞩" +
  "矯矫硃朱硜硁硤硖硨砗硯砚碩硕碭砀碸砜確确碼码碽䂵磑硙磚砖磠硵磣碜磧碛磯矶磽硗磾䃅礄硚礆硷礎础礙碍礦矿礪砺礫砾礬矾礱砻祿禄禍祸禎祯禕祎禡祃禦御禪禅禮礼禰祢禱祷禿秃秈籼稅税稈秆稏䅉稟禀種种稱称穀谷" +
  "穇䅟穌稣積积穎颖穠秾穡穑穢秽穩稳穫获穭稆窩窝窪洼窮穷窯窑窵窎窶窭窺窥竄窜竅窍竇窦竈灶竊窃竪竖競竞筆笔筍笋筧笕筴䇲箋笺箏筝節节範范築筑篋箧篔筼篤笃篩筛篳筚簀箦簍篓簞箪簡简簣篑簫箫簹筜簽签簾帘籃篮" +
  "籌筹籔䉤籙箓籛篯籜箨籟籁籠笼籤签籩笾籪簖籬篱籮箩籲吁粵粤糝糁糞粪糧粮糲粝糴籴糶粜糹纟糾纠紀纪紂纣約约紅红紆纡紇纥紈纨紉纫紋纹納纳紐纽紓纾純纯紕纰紖纼紗纱紘纮紙纸級级紛纷紜纭紝纴紡纺紬䌷細细紱绂" +
  "紲绁紳绅紵纻紹绍紺绀紼绋紿绐絀绌終终組组絅䌹絆绊絎绗結结絕绝絛绦絝绔絞绞絡络絢绚給给絨绒絰绖統统絲丝絳绛絶绝絹绢綁绑綃绡綆绠綈绨綉绣綌绤綏绥綐䌼經经綜综綞缍綠绿綢绸綣绻綫线綬绶維维綯绹綰绾綱纲" +
  "網网綳绷綴缀綵䌽綸纶綹绺綺绮綻绽綽绰綾绫綿绵緄绲緇缁緊紧緋绯緑绿緒绪緓绬緔绱緗缃緘缄緙缂緝缉緞缎締缔緡缗緣缘緦缌編编緩缓緬缅緯纬緱缑緲缈練练緶缏緹缇緼缊縈萦縉缙縊缢縋缒縐绉縑缣縕缊縗缞縛缚縝缜" +
  "縞缟縟缛縣县縧绦縫缝縭缡縮缩縱纵縲缧縳䌸縵缦縶絷縷缕縹缥總总績绩繃绷繅缫繆缪繒缯織织繕缮繚缭繞绕繢缋繩绳繪绘繫系繭茧繮缰繯缳繰缲繳缴繸䍁繹绎繼继繽缤繾缱繿䍀纇颣纈缬纊纩續续纍累纏缠纓缨纔才纖纤" +
  "纘缵纜缆缽钵罃䓨罈坛罌罂罎坛罰罚罵骂罷罢羅罗羆罴羈羁羋芈羥羟義义習习翬翚翹翘翽翙耬耧耮耢聖圣聞闻聯联聰聪聲声聳耸聵聩聶聂職职聹聍聽听聾聋肅肃脅胁脈脉脛胫脫脱脹胀腎肾腖胨腡脶腦脑腫肿腳脚腸肠膃腽" +
  "膋䒿膕腘膚肤膞䏝膠胶膩腻膽胆膾脍膿脓臇䐪臉脸臍脐臏膑臘腊臚胪臟脏臠脔臢臜臨临臺台與与興兴舉举舊旧艙舱艤舣艦舰艫舻艱艰艷艳芻刍苧苎茲兹荊荆莊庄莖茎莢荚莧苋華华萇苌萊莱萬万萴荝萵莴葉叶葒荭葤荮葦苇" +
  "葯药葷荤蒓莼蒔莳蒞莅蒼苍蓀荪蓋盖蓮莲蓯苁蓴莼蓽荜蔔卜蔞蒌蔣蒋蔥葱蔦茑蔭荫蕁荨蕆蒇蕎荞蕒荬蕓芸蕕莸蕘荛蕢蒉蕩荡蕪芜蕭萧蕷蓣薀蕰薈荟薊蓟薌芗薑姜薔蔷薘荙薟莶薦荐薩萨薳䓕薴苧薵䓓薺荠藍蓝藎荩藝艺藥药" +
  "藪薮藭䓖藴蕴藶苈藹蔼藺蔺蘀萚蘄蕲蘆芦蘇苏蘊蕴蘚藓蘞蔹蘢茏蘺蓠蘿萝虆蔂處处虛虚虜虏號号虧亏虯虬蛺蛱蛻蜕蜆蚬蝕蚀蝟猬蝦虾蝸蜗螄蛳螞蚂螢萤螮䗖螻蝼螿螀蟄蛰蟈蝈蟎螨蟣虮蟬蝉蟯蛲蟲虫蟶蛏蟻蚁蠁蚃蠅蝇蠆虿" +
  "蠐蛴蠑蝾蠟蜡蠣蛎蠨蟏蠱蛊蠶蚕蠻蛮衆众衊蔑術术衕同衚胡衛卫衝冲衹只袞衮裊袅裏里補补裝装製制複复褌裈褘袆褲裤褳裢褸褛褻亵襇裥襌褝襏袯襖袄襝裣襠裆襤褴襪袜襯衬襲袭襴襕見见覎觃規规覓觅視视覘觇覡觋覥觍" +
  "覦觎親亲覬觊覯觏覲觐覷觑覺觉覽览覿觌觀观觴觞觶觯觸触訁讠訂订訃讣計计訊讯訌讧討讨訐讦訒讱訓训訕讪訖讫託讬記记訛讹訝讶訟讼訢䜣訣诀訥讷訩讻訪访設设許许訴诉訶诃診诊詁诂詆诋詎讵詐诈詒诒詔诏評评詖诐" +
  "詗诇詘诎詛诅詞词詡诩詢询詣诣試试詩诗詫诧詬诟詭诡詮诠詰诘話话該该詳详詵诜詼诙詿诖誄诔誅诛誆诓誇夸認认誑诳誒诶誕诞誘诱誚诮語语誠诚誡诫誣诬誤误誥诰誦诵誨诲說说説说誰谁課课誶谇誹诽誼谊誾訚調调諂谄" +
  "諄谆談谈諉诿請请諍诤諏诹諑诼諒谅論论諗谂諛谀諜谍諝谞諞谝諢诨諤谔諦谛諧谐諫谏諭谕諮谘諱讳諳谙諶谌諷讽諸诸諺谚諼谖諾诺謀谋謁谒謂谓謄誊謅诌謊谎謎谜謐谧謔谑謖谡謗谤謙谦謚谥講讲謝谢謠谣謡谣謨谟謫谪" +
  "謬谬謭谫謳讴謹谨謾谩證证譎谲譏讥譖谮識识譙谯譚谭譜谱譫谵譯译議议譴谴護护譼䛓譽誉讀读讅谉變变讋詟讌䜩讎雠讒谗讓让讕谰讖谶讜谠讞谳豈岂豎竖豐丰豬猪豶豮貓猫貙䝙貝贝貞贞貟贠負负財财貢贡貧贫貨货販贩" +
  "貪贪貫贯責责貯贮貰贳貲赀貳贰貴贵貶贬貸贷貺贶費费貼贴貽贻貿贸賀贺賁贲賂赂賃赁賄贿賅赅資资賈贾賊贼賑赈賒赊賓宾賕赇賙赒賚赉賜赐賞赏賠赔賡赓賢贤賣卖賤贱賦赋賧赕質质賫赍賭赌賰䞐賴赖賵赗賺赚賻赙購购" +
  "賽赛賾赜贄贽贅赘贇赟贈赠贊赞贋赝贍赡贏赢贐赆贔赑贖赎贗赝贛赣赬赪趕赶趙赵趨趋趲趱跡迹踐践踴踊蹌跄蹕跸蹣蹒蹺跷躂跶躉趸躊踌躋跻躍跃躎䟢躑踯躒跞躓踬躕蹰躚跹躡蹑躥蹿躦躜躪躏軀躯車车軋轧軌轨軍军軑轪" +
  "軒轩軔轫軛轭軟软軤轷軫轸軲轱軸轴軹轵軺轺軻轲軼轶軾轼較较輅辂輇辁輈辀載载輊轾輒辄輔辅輕轻輛辆輜辎輝辉輞辋輟辍輥辊輦辇輩辈輪轮輬辌輯辑輳辏輸输輻辐輼辒輾辗輿舆轀辒轂毂轄辖轅辕轆辘轉转轍辙轎轿轔辚" +
  "轟轰轡辔轢轹轤轳辦办辭辞辮辫辯辩農农迴回逕迳這这連连進进運运過过達达違违遙遥遜逊遞递遠远適适遲迟遷迁選选遺遗遼辽邁迈還还邇迩邊边邏逻邐逦郟郏郵邮鄆郓鄉乡鄒邹鄔邬鄖郧鄧邓鄭郑鄰邻鄲郸鄴邺鄶郐鄺邝" +
  "酇酂酈郦醖酝醜丑醞酝醟蒏醫医醬酱醱酦釀酿釁衅釃酾釅酽釋释釐厘釒钅釓钆釔钇釕钌釗钊釘钉釙钋針针釣钓釤钐釧钏釩钒釵钗釷钍釹钕釺钎釾䥺鈀钯鈁钫鈃钘鈄钭鈈钚鈉钠鈍钝鈎钩鈐钤鈑钣鈒钑鈔钞鈕钮鈞钧鈣钙鈥钬" +
  "鈦钛鈧钪鈮铌鈰铈鈳钶鈴铃鈷钴鈸钹鈹铍鈺钰鈽钸鈾铀鈿钿鉀钾鉅钜鉈铊鉉铉鉋铇鉍铋鉑铂鉕钷鉗钳鉚铆鉛铅鉞钺鉢钵鉦钲鉨鿭鉬钼鉭钽鉶铏鉸铰鉺铒鉻铬鉿铪銀银銃铳銅铜銍铚銑铣銓铨銖铢銘铭銚铫銛铦銜衔銠铑銣铷" +
  "銥铱銦铟銨铵銩铥銪铕銫铯銬铐銱铞銳锐銷销銹锈銻锑銼锉鋁铝鋃锒鋅锌鋇钡鋌铤鋏铗鋒锋鋙铻鋝锊鋟锓鋣铘鋤锄鋥锃鋦锔鋨锇鋩铓鋪铺鋭锐鋮铖鋯锆鋰锂鋱铽鋶锍鋸锯鋼钢錁锞錄录錆锖錇锫錈锩錏铔錐锥錒锕錕锟錘锤" +
  "錙锱錚铮錛锛錟锬錠锭錡锜錢钱錦锦錨锚錩锠錫锡錮锢錯错録录錳锰錸铼鍀锝鍁锨鍃锪鍆钔鍇锴鍈锳鍋锅鍍镀鍔锷鍘铡鍚钖鍛锻鍠锽鍤锸鍥锲鍩锘鍬锹鍰锾鍵键鍶锶鍺锗鎂镁鎄锿鎇镅鎊镑鎔镕鎖锁鎘镉鎛镈鎡镃鎢钨鎣蓥" +
  "鎦镏鎧铠鎩铩鎪锼鎬镐鎮镇鎰镒鎲镋鎳镍鎵镓鎶鿔鎸镌鎿镎鏃镞鏈链鏌镆鏍镙鏐镠鏑镝鏗铿鏘锵鏜镗鏝镘鏞镛鏟铲鏡镜鏢镖鏤镂鏨錾鏰镚鏵铧鏷镤鏹镪鏺䥽鏽锈鐃铙鐋铴鐐镣鐒铹鐓镦鐔镡鐘钟鐙镫鐝镢鐠镨鐥䦅鐦锎鐧锏" +
  "鐨镄鐮镰鐯䦃鐲镯鐳镭鐵铁鐶镮鐸铎鐺铛鐿镱鑄铸鑈鿭鑊镬鑌镔鑒鉴鑔镲鑕锧鑞镴鑠铄鑣镳鑥镥鑭镧鑰钥鑱镵鑲镶鑷镊鑹镩鑼锣鑾銮鑿凿钁䦆钂镋長长門门閂闩閃闪閆闫閈闬閉闭閌闶閎闳閏闰閑闲閒闲間间閔闵閘闸閡阂" +
  "閣阁閥阀閨闺閩闽閫阃閬阆閭闾閱阅閲阅閶阊閹阉閻阎閼阏閽阍閾阈閿阌闃阒闈闱闊阔闋阕闌阑闍阇闐阗闒阘闓闿闔阖闕阙闖闯關关闞阚闠阓闡阐闤阛闥闼阪坂陘陉陝陕陣阵陰阴陳陈陸陆陽阳隉陧隊队階阶隕陨際际隨随" +
  "險险隯陦隱隐隴陇隸隶隻只雋隽雖虽雙双雛雏雜杂雞鸡離离難难雲云電电霢霡霧雾霽霁靂雳靄霭靆叇靈灵靉叆靚靓靜静靦䩄靨靥鞀鼗鞏巩鞝绱鞦秋鞽鞒韁缰韃鞑韉鞯韋韦韌韧韍韨韓韩韙韪韜韬韞韫響响頁页頂顶頃顷項项" +
  "順顺頇顸須须頊顼頌颂頎颀頏颃預预頑顽頒颁頓顿頗颇領领頜颌頡颉頤颐頦颏頭头頮颒頰颊頲颋頴颕頷颔頸颈頹颓頻频頽颓顆颗題题額额顎颚顏颜顒颙顓颛顔颜顙颡顛颠類类顢颟顥颢顧顾顫颤顬颥顯显顰颦顱颅顳颞顴颧" +
  "風风颭飐颮飑颯飒颳刮颶飓颸飔颺飏颻飖颼飕飀飗飄飘飆飙飈飚飛飞飠饣飢饥飣饤飥饦飩饨飪饪飫饫飭饬飯饭飲饮飴饴飼饲飽饱飾饰飿饳餃饺餄饸餅饼餉饷養养餌饵餎饹餏饻餑饽餒馁餓饿餕馂餖饾餛馄餜馃餞饯餡馅館馆" +
  "餳饧餶馉餷馇餺馎餼饩餾馏餿馊饁馌饃馍饅馒饈馐饉馑饊馓饋馈饌馔饑饥饒饶饗飨饜餍饞馋饢馕馬马馭驭馮冯馱驮馳驰馴驯馹驲駁驳駐驻駑驽駒驹駔驵駕驾駘骀駙驸駛驶駝驼駟驷駡骂駢骈駭骇駰骃駱骆駸骎駿骏騁骋騂骍" +
  "騅骓騌骔騍骒騎骑騏骐騖骛騙骗騤骙騧䯄騫骞騭骘騮骝騰腾騶驺騷骚騸骟騾骡驀蓦驁骜驂骖驃骠驄骢驅驱驊骅驌骕驍骁驏骣驕骄驗验驚惊驛驿驟骤驢驴驤骧驥骥驦骦驪骊驫骉骯肮髏髅髒脏體体髕髌髖髋髮发鬆松鬍胡鬚须" +
  "鬢鬓鬥斗鬧闹鬩阋鬮阄鬱郁鬹鬶魎魉魘魇魚鱼魛鱽魢鱾魨鲀魯鲁魴鲂魷鱿魺鲄鮁鲅鮃鲆鮊鲌鮋鲉鮍鲏鮎鲇鮐鲐鮑鲍鮒鲋鮓鲊鮗鿴鮚鲒鮜鲘鮝鲞鮞鲕鮣䲟鮦鲖鮪鲔鮫鲛鮭鲑鮮鲜鮳鲓鮶鲪鮺鲝鯀鲧鯁鲠鯇鲩鯉鲤鯊鲨鯒鲬鯔鲻" +
  "鯕鲯鯖鲭鯗鲞鯛鲷鯝鲴鯡鲱鯢鲵鯤鲲鯧鲳鯨鲸鯪鲮鯫鲰鯰鲶鯴鲺鯷鳀鯽鲫鯿鳊鰁鳈鰂鲗鰃鳂鰆䲠鰈鲽鰉鳇鰌䲡鰍鳅鰏鲾鰐鳄鰒鳆鰓鳃鰛鳁鰜鳒鰟鳑鰠鳋鰣鲥鰥鳏鰧䲢鰨鳎鰩鳐鰭鳍鰮鳁鰱鲢鰲鳌鰳鳓鰵鳘鰷鲦鰹鲣鰺鲹鰻鳗" +
  "鰼鳛鰾鳔鱂鳉鱅鳙鱈鳕鱉鳖鱒鳟鱔鳝鱖鳜鱗鳞鱘鲟鱝鲼鱟鲎鱠鲙鱣鳣鱤鳡鱧鳢鱭鲚鱯鳠鱸鲈鱺鲡鳥鸟鳧凫鳩鸠鳬凫鳲鸤鳳凤鳴鸣鳶鸢鳾䴓鴆鸩鴇鸨鴉鸦鴒鸰鴕鸵鴛鸳鴝鸲鴞鸮鴟鸱鴣鸪鴦鸯鴨鸭鴯鸸鴰鸹鴴鸻鴷䴕鴻鸿鴿鸽" +
  "鵁䴔鵂鸺鵃鸼鵐鹀鵑鹃鵒鹆鵓鹁鵜鹈鵝鹅鵠鹄鵡鹉鵪鹌鵬鹏鵮鹐鵯鹎鵲鹊鵷鹓鵾鹍鶄䴖鶇鸫鶉鹑鶊鹒鶓鹋鶖鹙鶘鹕鶚鹗鶡鹖鶥鹛鶩鹜鶪䴗鶬鸧鶯莺鶲鹟鶴鹤鶹鹠鶺鹡鶻鹘鶼鹣鷀鹚鷁鹢鷂鹞鷄鸡鷈䴘鷉䴘鷊鹝鷓鹧鷖鹥鷗鸥" +
  "鷙鸷鷚鹨鷥鸶鷦鹪鷫鹔鷯鹩鷲鹫鷳鹇鷸鹬鷹鹰鷺鹭鷽鸴鸂㶉鸇鹯鸊䴙鸌鹱鸏鹲鸕鸬鸘鹴鸚鹦鸛鹳鸝鹂鸞鸾鹵卤鹹咸鹺鹾鹼硷鹽盐麗丽麥麦麩麸麴麹麵面麼么麽么黃黄黌黉點点黨党黲黪黴霉黶黡黷黩黽黾黿鼋鼂鼌鼉鼍鼕冬" +
  "鼴鼹齊齐齋斋齎赍齏齑齒齿齔龀齕龁齗龂齙龅齜龇齟龃齠龆齡龄齦龈齪龊齬龉齲龋齶腭齷龌龍龙龎厐龐庞龑䶮龔龚龕龛龜龟鿁䜤鿐䲤鿓鿒鿠鿟鿳鿸";
for (let i=0;i<pairs.length;i+=2) simple[pairs[i]]=pairs[i+1];
function simplify(value) {
  return String(value || "").replace(/[一-鿿]/g, c=>simple[c] || c);
}

function clean(value) {
  value = String(value || "");

  if (value.normalize) {
    value = value.normalize("NFKC");
  }

  return value
    .replace(
      /【[^】]*(?:字幕|高清|高音质|高音質|4K|MV)[^】]*】/gi,
      " "
    )
    .replace(
      /\b(?:official\s*(?:music\s*)?(?:video|audio|mv)?|lyrics?\s*video|visuali[sz]er|1080p|720p|4K|HD|HQ)\b/gi,
      " "
    )
    .replace(/[([]\s*[)\]]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function key(value) {
  return simplify(clean(value))
    .toLowerCase()
    .replace(
      /[\s\[\]()（）【】「」『』《》"'‘’“”.,，。!?！？:：;；/\\_\-–—|・]/g,
      ""
    );
}

function version(value) {
  return String(value || "").toLowerCase().match(
    /\blive\b|\bremix\b|\bcover\b|\bkaraoke\b|\binstrumental\b|\bsped\s*up\b|\bslowed\b|现场|現場|翻唱|伴奏|カバー|ライブ/g
  ) || [];
}

function context(query, config) {
  let value = String(query || "").trim();
  let duration = config.duration;

  const tail = value.match(
    /\s*\|\s*(\d{1,3}:[0-5]\d|\d{2,4})\s*$/
  );

  if (tail) {
    duration = seconds(tail[1]);
    value = value.slice(0, tail.index).trim();
  }

  const title = clean(value);
  const hypotheses = [];
  const quote = value.match(/[『「《]([^』」》]+)[』」》]/);

  if (quote) {
    hypotheses.push({
      title: clean(quote[1]),
      artist: config.artist || clean(value.slice(0, quote.index)),
    });
  }

  const stripped = title.replace(/【[^】]*】/g," ").replace(/[(（][^()（）]*[)）]/g," ").trim();
  if (stripped && stripped!==title && !stripped.includes(" - ")) {
    hypotheses.unshift({title:stripped,artist:config.artist});
  }
  const parts = title.split(/\s+[-–—]\s+/);

  if (parts.length === 2) {
    hypotheses.push({
      title: parts[1],
      artist: config.artist || parts[0],
    });

    hypotheses.push({
      title: parts[0],
      artist: config.artist || parts[1],
    });
  }

  hypotheses.push({
    title: title,
    artist: config.artist,
  });

  return {
    query: title,
    hypotheses: hypotheses,
    duration: duration,
    versions: version(value),
  };
}

function plans(ctx) {
  const list = [];

  ctx.hypotheses.forEach(function (item) {
    if (item.title && item.artist) {
      list.push({
        track_name: item.title,
        artist_name: item.artist,
      });
    }
  });

  ctx.hypotheses.forEach(function (item) {
    if (item.title) {
      list.push({ track_name: item.title });
    }
  });

  list.push({ q: ctx.query });
  if (ctx.hypotheses.length===1 && !ctx.hypotheses[0].artist) list.reverse();

  const seen = new Set();

  return list.filter(function (plan) {
    const id = JSON.stringify(plan);

    if (seen.has(id)) return false;

    seen.add(id);
    return true;
  }).slice(0, 5);
}

function api(path, params) {
  async function run() {
    if (Date.now() < blockedUntil) {
      throw new Error(
        "LRCLIB：请求频繁，请等待 " +
        Math.ceil((blockedUntil - Date.now()) / 1000) +
        " 秒"
      );
    }

    const delay = nextRequestAt - Date.now();

    if (delay > 0) {
      await new Promise(function (resolve) {
        setTimeout(resolve, delay);
      });
    }

    try {
      const response = await axios.get(ROOT + path, {
        headers: headers,
        params: params,
        timeout: 3500,
      });

      if (!response.data || typeof response.data !== "object") {
        throw new Error("LRCLIB：返回格式异常");
      }

      return response.data;
    } catch (error) {
      const response = error.response;

      if (response && response.status === 429) {
        const retry =
          response.headers &&
          response.headers["retry-after"];

        const amount = Number(retry);
        const date = Date.parse(retry || "");

        const wait =
          Number.isFinite(amount) && amount > 0
            ? amount * 1000
            : Number.isFinite(date)
              ? Math.max(1000, date - Date.now())
              : 60000;

        blockedUntil =
          Date.now() + wait + Math.floor(Math.random() * 1000);

        throw new Error("LRCLIB：请求频繁，请稍后再试");
      }

      if (response && response.status === 404) {
        throw new Error("LRCLIB：没有匹配的歌词");
      }

      throw new Error(
        "LRCLIB：" +
        (
          response &&
          response.data &&
          response.data.message ||
          error.message ||
          "网络请求失败"
        )
      );
    } finally {
      nextRequestAt = Date.now() + 300;
    }
  }

  const key = JSON.stringify([path,params]);
  if (inflight.has(key)) return inflight.get(key);
  const result = queue.then(run, run);
  inflight.set(key,result);
  queue = result.then(()=>inflight.delete(key),()=>inflight.delete(key));
  return result;
}

function parseLrc(value, offset) {
  if (typeof value !== "string" || value.length > 250000) {
    return {
      valid: false,
      text: "",
      lines: 0,
      last: 0,
    };
  }

  const metadata = [];
  const entries = [];
  let index = 0;

  value
    .replace(/^\uFEFF/, "")
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .forEach(function (line) {
      const pattern =
        /\[(\d{1,3}):([0-5]\d)(?:[.:](\d{1,3}))?\]/g;

      const times = [];
      let match;

      while ((match = pattern.exec(line))) {
        times.push(
          Number(match[1]) * 60000 +
          Number(match[2]) * 1000 +
          Number((match[3] || "").padEnd(3, "0"))
        );
      }

      if (times.length) {
        const text = line.replace(pattern, "").trim();

        times.forEach(function (time) {
          entries.push({
            time: Math.max(0, time + (offset || 0)),
            text: text,
            index: index++,
          });
        });
      } else if (
        /^\[(?:ar|ti|al|by|offset|length|re|ve):[^\]]*\]\s*$/i.test(
          line.trim()
        )
      ) {
        metadata.push(line.trim());
      }
    });

  entries.sort(function (a, b) {
    return a.time - b.time || a.index - b.index;
  });

  const meaningful = entries.filter(function (entry) {
    return entry.text.length > 0;
  });

  const valid =
    meaningful.length >= 2 &&
    new Set(
      meaningful.map(function (entry) {
        return entry.time;
      })
    ).size >= 2;

  const seen = new Set();

  const lines = entries.filter(function (entry) {
    const id = entry.time + "|" + entry.text;

    if (seen.has(id)) return false;

    seen.add(id);
    return true;
  }).map(function (entry) {
    const ticks = Math.round(entry.time);

    return (
      "[" +
      String(Math.floor(ticks / 60000)).padStart(2, "0") +
      ":" +
      String(Math.floor(ticks % 60000 / 1000)).padStart(2, "0") +
      "." +
      String(ticks % 1000).padStart(3, "0").replace(/(\d\d)0$/, "$1") +
      "]" +
      entry.text
    );
  });

  return {
    valid: valid,
    text: metadata.concat(lines).join("\n"),
    lines: meaningful.length,
    last: meaningful.length
      ? meaningful[meaningful.length - 1].time / 1000
      : 0,
  };
}

function similarity(a, b) {
  a = key(a);
  b = key(b);

  if (!a || !b) return 0;
  if (a === b) return 1;

  if (a.includes(b) || b.includes(a)) {
    return Math.min(a.length, b.length) /
      Math.max(a.length, b.length) * 0.8;
  }

  return 0;
}

// MusicFree opens its manual lyric panel with "title artist" (no separator).
function combined(record, ctx) {
  const title = key(record.trackName), artist = key(record.artistName);
  const query = key(ctx.query);
  return title && artist && (title+artist===query || artist+title===query);
}

function baseScore(record, ctx) {
  let best = combined(record,ctx) ? 290 : -1000;

  ctx.hypotheses.forEach(function (item) {
    const title = similarity(record.trackName, item.title);
    let score = title * 120;

    if (item.artist) {
      const artist = similarity(record.artistName, item.artist);

      score += artist * 170;

      if (artist < 0.35) {
        score -= 100;
      }
    }

    if (title < 0.55) {
      score -= 160;
    }

    best = Math.max(best, score);
  });

  const variants = version(
    record.trackName + " " + record.albumName
  );

  if (!ctx.versions.length && variants.length) {
    best -= 45;
  }

  if (
    ctx.versions.length &&
    !ctx.versions.some(function (item) {
      return variants.includes(item);
    })
  ) {
    best -= 45;
  }

  const duration = seconds(record.duration);

  if (ctx.duration) {
    const difference = Math.abs(duration - ctx.duration);

    best += difference <= 5
      ? 100 - difference * 12
      : difference <= 15
        ? 40 - (difference - 5) * 5
        : -Math.min(180, difference * 4);
  }

  if (/youtube|videos|tiktok|tribute|karaoke/i.test(record.albumName || "")) {
    best -= 15;
  }

  if (/^(?:unknown|optional\(|undefined|null)/i.test(record.albumName || "")) {
    best -= 20;
  }

  return best;
}

function rank(records, ctx, config) {
  let pool = records.filter(r=>r && r.id != null && r.trackName).map(function (record) {
    return {
      record: record,
      lrc: parseLrc(record.syncedLyrics, 0),
      score: baseScore(record, ctx),
    };
  }).filter(function (item) {
    return !item.record.instrumental && (
      item.lrc.valid ||
      config.plain &&
      String(item.record.plainLyrics || "").trim()
    );
  });

  pool = pool.filter(function (item) {
    return combined(item.record,ctx) || ctx.hypotheses.some(function (hypothesis) {
      return similarity(
        item.record.trackName,
        hypothesis.title
      ) >= 0.55;
    });
  });

  const strongest = pool.reduce(function (value, item) {
    return Math.max(value, item.score);
  }, -1000);

  if (strongest >= 240) {
    pool = pool.filter(function (item) {
      return item.score >= strongest - 100;
    });
  }

  pool.forEach(function (item) {
    const record = item.record;
    const duration = seconds(record.duration);

    const peers = pool.filter(function (other) {
      return (
        key(other.record.trackName) === key(record.trackName) &&
        key(other.record.artistName) === key(record.artistName)
      );
    });

    const count = peers.filter(function (other) {
      return Math.abs(
        seconds(other.record.duration) - duration
      ) <= 3;
    }).length;

    item.score += Math.min(8, Math.max(0, count - 1) * 2);

    if (item.lrc.valid) {
      item.score += 15;
    }

    if (duration && item.lrc.last > duration + 10) {
      item.score -= 30;
    }
  });

  pool.sort(function (a, b) {
    return (
      Number(b.lrc.valid) - Number(a.lrc.valid) ||
      b.score - a.score ||
      b.lrc.lines - a.lrc.lines ||
      Number(b.record.id) - Number(a.record.id)
    );
  });

  const selected = [];

  pool.forEach(function (item) {
    const duplicate = selected.some(function (other) {
      return (
        key(other.record.trackName) === key(item.record.trackName) &&
        key(other.record.artistName) === key(item.record.artistName) &&
        key(other.record.albumName) === key(item.record.albumName) &&
        Math.abs(
          seconds(other.record.duration) -
          seconds(item.record.duration)
        ) <= 2
      );
    });

    if (!duplicate) {
      selected.push(item);
    }
  });

  return selected.slice(0, 20);
}

function format(item, config) {
  const record = item.record;

  const rawLrc = lyricText(
    record,
    Object.assign({}, config, { offset: 0 })
  ).rawLrc;

  remember(record);

  return {
    id: "lrclib2:" + record.id,
    title: record.trackName,
    artist: record.artistName,
    album: record.albumName,
    duration: seconds(record.duration) || undefined,
    rawLrc: rawLrc,
    rawLrcTxt: lyricText(record,config).rawLrc,
  };
}

async function search(query, page, type) {
  if (type && type !== "lyric" || Number(page) > 1) {
    return { isEnd: true, data: [] };
  }

  if (!String(query || "").trim()) {
    return { isEnd: true, data: [] };
  }

  const config = settings();
  const ctx = context(query, config);
  const cacheKey = JSON.stringify([ctx, config.plain, config.offset]);
  const saved = cache.get(cacheKey);

  if (saved && Date.now() < saved.expires) {
    return {
      isEnd: true,
      data: saved.data.map(function (item) {
        return Object.assign({}, item);
      }),
    };
  }

  const records = [];
  const seen = new Set();

  for (const plan of plans(ctx).slice(0,3)) {
    const response = await api("/api/search", plan);

    if (!Array.isArray(response)) {
      throw new Error("LRCLIB：搜索返回格式异常");
    }

    response.forEach(function (record) {
      if (
        record &&
        record.id != null &&
        !seen.has(record.id)
      ) {
        seen.add(record.id);
        records.push(record);
      }
    });
    if (rank(records,ctx,config).some(hit=>hit.lrc.valid && hit.score>=125 &&
        (!ctx.duration || Math.abs(seconds(hit.record.duration)-ctx.duration)<=5))) break;
  }

  const data = rank(records, ctx, config).map(function (item) {
    return format(item, config);
  });

  if (cache.size >= 20) {
    cache.delete(cache.keys().next().value);
  }

  cache.set(cacheKey, {
    expires: Date.now() + 300000,
    data: data,
  });

  return {
    isEnd: true,
    data: data.map(function (item) {
      return Object.assign({}, item);
    }),
  };
}

function lyricText(record, config) {
  if (!record || typeof record !== "object") {
    throw new Error("LRCLIB：歌词记录无效");
  }

  if (record.instrumental) {
    throw new Error("LRCLIB：此版本为纯音乐");
  }

  const parsed = parseLrc(
    record.syncedLyrics,
    config.offset
  );

  if (parsed.valid) {
    return { rawLrc: parsed.text };
  }

  if (
    config.plain &&
    typeof record.plainLyrics === "string" &&
    record.plainLyrics.trim() &&
    record.plainLyrics.length <= 250000
  ) {
    return {
      rawLrc: record.plainLyrics
        .replace(/\r\n?/g, "\n")
        .trim(),
    };
  }

  throw new Error(
    "LRCLIB：此版本没有有效的同步时间轴，请选择其他版本"
  );
}

async function getLyric(item) {
  if (!item || typeof item !== "object") {
    throw new Error("LRCLIB：缺少歌词条目");
  }

  const config = settings();

  const match = String(item.id || "").match(
    /^lrclib2?:(\d+)$/
  );

  if (match) {
    if (
      typeof item.rawLrc === "string" &&
      item.rawLrc.trim()
    ) {
      try {
        return lyricText({
          syncedLyrics: item.rawLrc,
          plainLyrics: item.rawLrc,
        }, config);
      } catch (error) {}
    }

    const saved = recordsCache.get(match[1]);

    if (saved && Date.now() < saved.expires) {
      return lyricText(saved.record, config);
    }

    const record = await api("/api/get/" + match[1]);
    if (String(record.id) !== match[1]) throw new Error("LRCLIB：歌词编号不匹配");
    const result = lyricText(record, config);

    remember(record);

    return result;
  }

  if (!String(item.alias || item.title || "").trim()) {
    throw new Error("LRCLIB：缺少歌曲名称");
  }

  const ctx = context(item.alias || item.title,config);
  ctx.versions = version(item.title || item.alias);

  ctx.duration = seconds(item.duration) || ctx.duration;

  if (item.artist) {
    ctx.hypotheses.forEach(function (hypothesis) {
      hypothesis.artist = clean(item.artist);
    });
  }

  const records = [];
  const seen = new Set();

  for (const plan of plans(ctx).slice(0, 3)) {
    const response = await api("/api/search", plan);

    if (!Array.isArray(response)) continue;

    response.forEach(function (record) {
      if (record && !seen.has(record.id)) {
        seen.add(record.id);
        records.push(record);
      }
    });
  }

  const candidates = rank(records, ctx, config)
    .filter(function (candidate) {
      const matched = ctx.hypotheses.some(function (hypothesis) {
        return (
          similarity(
            candidate.record.trackName,
            hypothesis.title
          ) >= 0.9 &&
          (
            !hypothesis.artist ||
            similarity(
              candidate.record.artistName,
              hypothesis.artist
            ) >= 0.8
          )
        );
      });

      const editions = version(candidate.record.trackName+" "+(candidate.record.albumName || ""));
      if (ctx.versions.some(v=>!editions.includes(v)) || editions.some(v=>!ctx.versions.includes(v))) return false;
      return matched && (
        !ctx.duration ||
        Math.abs(
          seconds(candidate.record.duration) - ctx.duration
        ) <= 5
      );
    });

  if (item.album) {
    const target = key(item.album);
    candidates.sort((a,b)=>Number(key(b.record.albumName)===target)-Number(key(a.record.albumName)===target));
  }
  if (new Set(candidates.map(x=>key(x.record.artistName))).size > 1) return null;
  if (!candidates.length) {
    throw new Error(
      "LRCLIB：没有找到歌手、歌名和时长一致的时间轴，请手动搜索歌词"
    );
  }

  return lyricText(candidates[0].record, config);
}

module.exports = {
  platform: "LRCLIB",
  author: "Johnson Hu",
  version: "3.1.1",
  srcUrl: "https://raw.githubusercontent.com/huyouming57-lab/MusicFree-Plugins-Johnson-Hu/main/plugins/LRCLIB.js",
  appVersion: ">=1.0.0",
  cacheControl: "no-store",
  primaryKey: ["id", "rawLrc"],
  supportedSearchType: ["lyric"],
  defaultSearchType: "lyric",

  userVariables: [
    {
      key: "artist",
      name: "指定歌手（可选）",
      hint: "用于当前搜索，换歌手时请清空",
    },
    {
      key: "duration",
      name: "目标时长（可选）",
      hint: "秒数或 4:55；也可以搜索 Adele - Hello | 4:55",
    },
    {
      key: "offsetMs",
      name: "歌词延后毫秒数（可选）",
      hint: "正数延后，负数提前；如 500 或 -500",
    },
    {
      key: "plainFallback",
      name: "允许无时间轴歌词（可选）",
      hint: "默认允许普通歌词；填写 false 仅显示同步歌词",
    },
  ],

  search: search,
  getLyric: getLyric,
};
