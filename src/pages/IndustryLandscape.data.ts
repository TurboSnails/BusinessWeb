export const SOURCES = {
  solid: {
    label: '固态电池',
    file: 'industry/solid-state.json',
    description: '从电解质路线出发，看材料性能能否在量产成本和整车验证中兑现。',
    guide: [
      ['技术路线', '哪种电解质更适合量产？'],
      ['当前瓶颈', '规模生产卡在哪里？'],
      ['产业化时间表', '哪些量产节点还要核实？'],
    ],
  },
  semi: {
    label: '半导体产业链',
    file: 'industry/semiconductor.json',
    description: '沿材料、设备、制造和终端追踪订单，区分技术突破与客户实际采用。',
    guide: [
      ['上游：基础与工具', '哪些工具难以替代？'],
      ['中游：核心制造环节', '制造能力如何验证？'],
      ['验证日历与证伪', '哪些进展会改变判断？'],
    ],
  },
  ai: {
    label: 'AI算力',
    file: 'industry/ai-compute.json',
    description: '从云厂商的投入追到芯片、网络与电力需求，再看应用收入能否支撑投入。',
    guide: [
      ['云与模型', '谁在为算力付费？'],
      ['网络与光互连', '集群扩大会带动什么？'],
      ['约束与风险', '扩产会受哪些限制？'],
    ],
  },
  aiapp: {
    label: 'AI应用',
    file: 'industry/ai-apps.json',
    description: '把 AI 产品按使用场景拆开，比较付费用户、续费能力与推理成本。',
    guide: [
      ['办公、协同与企业软件', '企业愿意为哪些功能付费？'],
      ['开发者工具、数据库与智能体平台', '开发工具怎样留住用户？'],
      ['约束与风险', '什么会压低利润？'],
    ],
  },
  robot: {
    label: '机器人',
    file: 'industry/robots.json',
    description: '从核心部件到整机集成，用实际部署、效率提升与回收周期检验需求。',
    guide: [
      ['上游：核心零部件', '精度和成本取决于什么？'],
      ['下游：系统集成与应用', '哪些场景已经落地？'],
      ['验证日历与证伪', '如何确认订单兑现？'],
    ],
  },
  ev: {
    label: '新能源车与智驾',
    file: 'industry/ev-adas.json',
    description: '分开看整车销量、单车零部件价值与智驾渗透率，追踪利润落在哪个环节。',
    guide: [
      ['整车', '车企如何竞争？'],
      ['智能驾驶', '智驾如何传导到零部件？'],
      ['验证日历与证伪', '下一步看哪些数据？'],
    ],
  },
  pv: {
    label: '光伏与储能',
    file: 'industry/pv-storage.json',
    description: '从组件产能与价格，到储能需求和电网消纳，分别判断供给与需求。',
    guide: [
      ['光伏：上游到组件', '哪一环节影响成本？'],
      ['储能', '储能需求从哪来？'],
      ['电网与消纳', '电力能否被消纳？'],
    ],
  },
  drug: {
    label: '创新药',
    file: 'industry/innovative-drug.json',
    description: '沿研发、临床、授权和支付路径，逐项核对里程碑与现金流。',
    guide: [
      ['治疗领域与技术平台', '各技术路线如何区分？'],
      ['商业化与支付', '产品如何实现收入？'],
      ['验证日历与证伪', '哪些结果会改变预期？'],
    ],
  },
  onco: {
    label: '精准肿瘤',
    file: 'industry/precision-oncology.json',
    description: '沿患者从筛查、选药到治疗后监测的路径，核对临床证据与支付条件。',
    guide: [
      ['早筛', '筛查面向哪些人群？'],
      ['MRD 复发监测', '治疗后如何跟踪？'],
      ['支付与监管', '推广受哪些条件限制？'],
    ],
  },
  lowalt: {
    label: '低空经济',
    file: 'industry/low-altitude.json',
    description: '从飞行器到基础设施，区分试飞、适航获批和常态化运营。',
    guide: [
      ['飞行器', '主要机型如何区分？'],
      ['运营与场景', '哪些需求能持续？'],
      ['监管与适航', '商用前还差哪些许可？'],
    ],
  },
  space: {
    label: '商业航天',
    file: 'industry/commercial-space.json',
    description: '沿发射、卫星制造和地面服务梳理组网需求，区分建设进度与运营收入。',
    guide: [
      ['运载火箭与发射', '运力受什么限制？'],
      ['卫星制造', '组网带动哪些部件？'],
      ['应用服务', '谁为卫星服务付费？'],
    ],
  },
  military: {
    label: '军工',
    file: 'industry/military.json',
    description: '从材料、分系统到总装，按配套关系和交付周期看需求传导。',
    guide: [
      ['上游：材料与元器件', '关键材料在哪里？'],
      ['中游：分系统', '分系统怎样配套？'],
      ['下游：总装集成', '总装环节如何衔接？'],
    ],
  },
  nuclear: {
    label: '核电与电网',
    file: 'industry/nuclear-grid.json',
    description: '分开看核电项目建设、运营与电网改造，对照设备需求和交付节奏。',
    guide: [
      ['核电', '建设和运营有何不同？'],
      ['新一代核能', '新路线走到了哪一步？'],
      ['智能电网', '电网改造需要什么？'],
    ],
  },
  consumer: {
    label: '消费电子',
    file: 'industry/consumer-electronics.json',
    description: '从终端换机周期追溯到芯片、模组和零部件，区分销量与单机价值。',
    guide: [
      ['整机品牌', '换机需求来自哪里？'],
      ['模组与零部件', '哪些部件价值提高？'],
      ['新品类', '新产品如何验证需求？'],
    ],
  },
  baijiu: {
    label: '白酒',
    file: 'industry/baijiu.json',
    description: '从价格带、渠道库存与终端需求入手，区分出厂发货和实际动销。',
    guide: [
      ['价格带与代表企业', '同价位有哪些品牌？'],
      ['渠道与定价', '库存怎样影响价格？'],
      ['关注指标', '如何验证真实需求？'],
    ],
  },
  bank: {
    label: '银行',
    file: 'industry/banks.json',
    description: '把银行盈利拆成息差、资产质量和资本约束，再看分红能否持续。',
    guide: [
      ['业务条线', '收入来自哪些业务？'],
      ['资产质量', '哪些风险会侵蚀利润？'],
      ['估值与回报', '如何看估值与分红？'],
    ],
  },
  material: {
    label: '新材料',
    file: 'industry/new-materials.json',
    description: '按应用场景找材料，核对客户认证、量产良率与替代空间。',
    guide: [
      ['稀土与永磁', '磁材需求来自哪里？'],
      ['碳纤维与复合材料', '哪些工艺影响量产？'],
      ['约束与风险', '替代要跨过哪些门槛？'],
    ],
  },
  frontier: {
    label: '前沿科技',
    file: 'industry/frontier-tech.json',
    description: '把早期技术按研发、验证和商业化阶段拆开，区分实验进展与持续收入。',
    guide: [
      ['脑机接口', '应用场景有哪些？'],
      ['量子计算', '有哪些技术路线？'],
      ['合成生物', '从研发到生产难在哪？'],
    ],
  },
} as const
export type SourceId = keyof typeof SOURCES
export const CARDS_TAB = { id: 'cards', label: '主题研究卡' } as const
