// 只有英文名的公司，加上中文名或一句「它是做什么的」，不懂英文也能认出来。英文留着，照样能搜到。
// 有通用中文名的写「中文 英文」；没有的写「英文（做什么）」。改名、上市公司新增时在这里补。
import type { Company } from './companies'

const NAMES: Record<string, string> = {
  // 软件、互联网
  'us:ADBE': 'Adobe（修图和文档软件）', 'us:APP': 'AppLovin（手机广告）', 'us:DDOG': 'Datadog（电脑系统监控）', 'us:FFIV': 'F5（网络设备和安全）', 'us:FICO': 'FICO（信用评分）',
  'us:PTC': 'PTC（工业设计软件）', 'us:WDAY': 'Workday（人事软件）', 'us:NOW': 'ServiceNow（办公流程软件）', 'us:CRWD': 'CrowdStrike（网络安全）', 'us:VEEV': 'Veeva（药厂用的软件）',
  'us:GDDY': 'GoDaddy（网址和建网站）', 'us:GEN': 'Gen Digital（杀毒软件）', 'us:META': 'Meta（脸书）', 'us:PLTR': 'Palantir（数据软件）', 'us:RDDT': 'Reddit（网上论坛）',
  'us:OKTA': 'Okta（登录安全）', 'us:TWLO': 'Twilio（短信通信软件）', 'us:TTWO': 'Take-Two（电子游戏）', 'us:FDS': 'FactSet（金融数据）', 'adr:SAP': 'SAP（企业软件）', 'adr:SHOP': 'Shopify（开网店软件）',
  'adr:SPOT': 'Spotify（听歌软件）', 'hk:00100': 'MiniMax（AI 大模型）', 'ndx:MSTR': 'Strategy（买比特币的公司）',
  'adr:SNOW': 'Snowflake（企业数据软件）', 'adr:MDB': 'MongoDB（数据库软件）', 'adr:ANT': 'Anthropic（AI 大模型）',
  // 硬件、芯片、AI 机房
  'us:ANET': 'Arista（网络设备）', 'us:CDW': 'CDW（卖电脑设备）', 'us:COHR': 'Coherent（光器件）', 'us:LITE': 'Lumentum（光器件）', 'us:P': 'Everpure（数据存储，原 Pure Storage）',
  'us:Q': 'Qnity（芯片材料）', 'us:VRT': 'Vertiv（机房供电和散热）', 'adr:CBRS': 'Cerebras（AI 芯片）', 'ndx:ALAB': 'Astera Labs（芯片）', 'ndx:CRWV': 'CoreWeave（出租 AI 机房）',
  'ndx:NBIS': 'Nebius（出租 AI 机房）', 'hk:00522': 'ASMPT（芯片封装设备）',
  // 医药、医疗
  'us:SOLV': 'Solventum（医疗用品）', 'us:NTRA': 'Natera（基因检测）', 'us:TEM': 'Tempus AI（医疗数据）', 'us:GH': 'Guardant Health（癌症检测）', 'us:CAI': 'Caris（癌症检测）',
  'us:BLLN': 'BillionToOne（基因检测）', 'us:VCYT': 'Veracyte（癌症检测）', 'us:ADPT': 'Adaptive（免疫检测）', 'us:GRAL': 'GRAIL（癌症早查）', 'us:IOVA': 'Iovance（癌症药）',
  'us:ELV': 'Elevance（医疗保险）', 'us:HCA': 'HCA（连锁医院）', 'us:UHS': 'Universal Health（连锁医院）', 'ndx:ALNY': 'Alnylam（罕见病药）',
  // 银行、保险、支付、资管
  'us:TFC': 'Truist（银行）', 'us:KKR': 'KKR（替人管钱）', 'us:ARES': 'Ares（替人管钱）', 'us:CBOE': 'Cboe（期权交易所）', 'us:XYZ': 'Block（手机支付）', 'us:CPAY': 'Corpay（企业付款）',
  'us:COIN': 'Coinbase（加密货币交易所）', 'us:HOOD': 'Robinhood（网上炒股）', 'us:EG': 'Everest（再保险）', 'us:SYF': 'Synchrony（信用卡）', 'us:WTW': '韦莱韬悦 WTW（保险经纪）',
  'adr:NU': 'Nubank（巴西手机银行）', 'adr:STNE': 'StoneCo（巴西支付）', 'adr:PAGS': 'PagSeguro（巴西支付）', 'adr:SOFI': 'SoFi（网上银行）',
  // 消费、旅游、娱乐
  'us:DASH': 'DoorDash（送外卖）', 'us:LULU': '露露乐蒙 Lululemon', 'us:RL': '拉夫劳伦 Ralph Lauren', 'us:TPR': 'Tapestry（蔻驰的母公司）', 'us:DECK': 'Deckers（卖 UGG 和 HOKA 鞋）',
  'us:ROST': 'Ross（折扣店）', 'us:TJX': 'TJX（折扣店）', 'us:CVNA': 'Carvana（网上卖二手车）', 'us:BKNG': '缤客 Booking（订酒店）', 'us:EXPE': 'Expedia（订酒店机票）',
  'us:CASY': "Casey's（便利店和加油站）", 'us:LYV': 'Live Nation（演唱会）', 'us:TKO': 'TKO（摔角和格斗比赛）', 'us:SKYD': 'Skydance（派拉蒙影视）', 'us:VICI': 'VICI（赌场房东）',
  'us:TMUS': 'T-Mobile（手机通信）', 'adr:GRAB': 'Grab（东南亚打车外卖）', 'adr:SE': 'Sea（虾皮购物）', 'adr:MELI': 'MercadoLibre（拉美网购）', 'adr:CPNG': 'Coupang（韩国网购）',
  // 工业、军工
  'us:NVR': 'NVR（盖房子）', 'us:AMCR': 'Amcor（包装）', 'us:AXON': 'Axon（警用设备）', 'us:CARR': '开利 Carrier（空调）', 'us:FDXF': '联邦快递货运 FedEx Freight', 'us:FERG': 'Ferguson（水管暖气材料）',
  'us:FIX': 'Comfort Systems（楼宇水电空调安装）', 'us:FTV': 'Fortive（工业仪器）', 'us:GEV': 'GE Vernova（发电设备）', 'us:GNRC': 'Generac（发电机）', 'us:HWM': 'Howmet（飞机零件）',
  'us:IEX': 'IDEX（泵和阀门）', 'us:J': 'Jacobs（工程设计）', 'us:LDOS': 'Leidos（政府科技外包）', 'us:LHX': 'L3Harris（军工）', 'us:LIN': '林德 Linde（工业气体）', 'us:ODFL': 'Old Dominion（卡车货运）',
  'us:OTIS': '奥的斯 Otis（电梯）', 'us:ROL': 'Rollins（除虫）', 'us:STLD': 'Steel Dynamics（钢铁）', 'us:SW': 'Smurfit Westrock（纸箱）', 'us:TDG': 'TransDigm（飞机零件）', 'us:TDY': 'Teledyne（传感器）',
  'us:VLTO': 'Veralto（水质检测）', 'us:CTVA': '科迪华 Corteva（农药）', 'us:VYLR': 'Vylor（种子）', 'adr:SPCX': 'SpaceX（火箭和卫星上网）', 'ndx:RKLB': 'Rocket Lab（火箭）', 'ndx:FER': 'Ferrovial（高速公路和机场）',
  // 能源、电力
  'us:ATO': 'Atmos（天然气公司）', 'us:BE': 'Bloom Energy（燃料电池发电）', 'us:BKR': '贝克休斯 Baker Hughes（油田设备）', 'us:CEG': 'Constellation（核电）', 'us:EVRG': 'Evergy（电力）',
  'us:EXE': 'Expand Energy（天然气）', 'us:FANG': 'Diamondback（页岩油）', 'us:NRG': 'NRG（电力）', 'us:PSX': 'Phillips 66（炼油）', 'us:TPL': 'Texas Pacific Land（油田地主）', 'us:TRGP': 'Targa（天然气管道）', 'us:VST': 'Vistra（电力）',
  // 房地产
  'us:BXP': 'BXP（写字楼房东）', 'us:DOC': 'Healthpeak（医疗楼房东）', 'us:EXR': 'Extra Space（出租小仓库）', 'us:INVH': 'Invitation Homes（出租独栋房）', 'us:O': 'Realty Income（商铺房东）',
  'us:REG': 'Regency（购物中心房东）', 'us:VMRK': 'Vivmark（出租公寓）', 'us:WELL': 'Welltower（养老房产）',
}

/** 公司页、列表、索引都用这个名字；已经带中文的不动 */
export function withReadableName(c: Company): Company {
  const name = NAMES[`${c.market}:${c.code}`]
  return name && c.name !== name && !/[\u4e00-\u9fff]/.test(c.name) ? { ...c, name } : c
}
