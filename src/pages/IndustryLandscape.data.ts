export const SOURCES = {
  solid: {
    label: '固态电池',
    file: 'industry/solid-state.json',
    description: '从电解质路线到材料、制造与应用，沿着关键环节读懂产业。',
  },
  semi: {
    label: '半导体产业链',
    file: 'industry/semiconductor.json',
    description: '从材料与工具到设计、制造和终端应用，串起芯片的完整链路。',
  },
  ai: {
    label: 'AI算力',
    file: 'industry/ai-compute.json',
    description: '从算力芯片、服务器与网络，到数据中心、云和模型应用，看清算力需求如何层层传导。',
  },
  aiapp: {
    label: 'AI应用',
    file: 'industry/ai-apps.json',
    description: '办公、开发、搜索营销、游戏内容、行业应用与端侧硬件，看 AI 如何从试点走到规模付费。',
  },
  robot: {
    label: '机器人',
    file: 'industry/robots.json',
    description: '从减速器、伺服、传感器到工业、服务、特种和人形机器人，再到系统集成与应用。',
  },
  ev: {
    label: '新能源车与智驾',
    file: 'industry/ev-adas.json',
    description: '电池材料、电驱电控、智能驾驶与整车出海，串起新能源汽车的完整链条。',
  },
  pv: {
    label: '光伏与储能',
    file: 'industry/pv-storage.json',
    description: '从硅料到组件，从电芯到电网消纳，理解新能源发电与储能的供需与技术路线。',
  },
  drug: {
    label: '创新药',
    file: 'industry/innovative-drug.json',
    description: '研发流程、治疗领域、CXO与对外授权，看懂创新药的价值链与风险结构。',
  },
  onco: {
    label: '精准肿瘤',
    file: 'industry/precision-oncology.json',
    description: '早筛、选药、MRD 复发监测、数据与 AI、个体化疫苗与细胞疗法，沿着患者路径看个体化抗癌的价值链。',
  },
  lowalt: {
    label: '低空经济',
    file: 'industry/low-altitude.json',
    description: 'eVTOL、无人机、核心部件与低空基础设施，以及适航和空域这两道关口。',
  },
  space: {
    label: '商业航天',
    file: 'industry/commercial-space.json',
    description: '运载火箭、卫星制造、地面终端与应用服务，沿着星座组网需求读懂产业。',
  },
  military: {
    label: '军工',
    file: 'industry/military.json',
    description: '从材料与元器件到分系统和总装集成，加上无人装备等新兴领域，读懂军工产业链的分层。',
  },
  nuclear: {
    label: '核电与电网',
    file: 'industry/nuclear-grid.json',
    description: '核电运营、核岛设备、新一代核能，以及智能电网的一次与二次设备。',
  },
  consumer: {
    label: '消费电子',
    file: 'industry/consumer-electronics.json',
    description: '整机品牌、核心芯片、模组零部件和 AI 眼镜等新品类，沿着换机周期看产业。',
  },
  baijiu: {
    label: '白酒',
    file: 'industry/baijiu.json',
    description: '香型、价格带、渠道与库存周期，理解白酒的需求和定价逻辑。',
  },
  bank: {
    label: '银行',
    file: 'industry/banks.json',
    description: '净息差、资产质量与资本分红三个核心变量，以及不同类型银行的差异。',
  },
  material: {
    label: '新材料',
    file: 'industry/new-materials.json',
    description: '稀土永磁、碳纤维、电子材料、高温合金等，看认证壁垒与国产替代的材料链。',
  },
  frontier: {
    label: '前沿科技',
    file: 'industry/frontier-tech.json',
    description: '脑机接口、量子计算与合成生物，最早期方向，多数公司收入有限，适合观察。',
  },
} as const
export type SourceId = keyof typeof SOURCES
export const CARDS_TAB = { id: 'cards', label: '主题研究卡' } as const
