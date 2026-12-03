export const rootLocationOption = 'local-location-root';

const types: Record<string, [label: string, glyph: string]> = {
  world: ['世界', '界'],
  continent: ['大陆', '陆'],
  region: ['区域', '区'],
  country: ['国家', '国'],
  province: ['州郡', '州'],
  city: ['城市', '城'],
  town: ['聚落', '镇'],
  sect: ['宗门', '宗'],
  base: ['据点', '据'],
  building: ['建筑', '建'],
  room: ['房间', '室'],
  landmark: ['地标', '标'],
  wilderness: ['荒野', '野'],
  secret_realm: ['秘境', '秘'],
  ruin: ['遗迹', '遗'],
  forbidden_area: ['禁地', '禁'],
  dimension: ['异空间', '界'],
  virtual_space: ['虚拟空间', '虚'],
  harbor: ['港口', '港'],
  lighthouse: ['灯塔', '塔'],
  other: ['其他', '地'],
};

const glyphs: Record<string, string> = {
  城: '城', 城市: '城', 坊区: '坊', 街巷: '巷', 岛屿: '岛', 关隘: '关',
  ...Object.fromEntries(Object.values(types)),
};

const roles: Record<string, string> = {
  main_stage: '主要舞台', home_base: '核心据点', origin: '起源地',
  destination: '目标地点', trial_ground: '试炼场', conflict_zone: '冲突区域',
  mystery_site: '谜团地点', resource_site: '资源产地', prison: '囚禁地点',
  battlefield: '战场', transit: '中转地点', background: '背景地点',
};

const lifecycles: Record<string, string> = {
  active: '存续', hidden: '隐藏', sealed: '封印', restricted: '限制开放',
  occupied: '被占据', contested: '争夺中', damaged: '受损', destroyed: '被毁',
  abandoned: '废弃', lost: '失落',
};

const visibilities: Record<string, string> = {
  public: '公开', known_to_main_cast: '主角团已知', known_to_some: '少数角色已知',
  private: '私密', hidden: '隐秘', secret: '隐秘', foreshadowed: '仅有伏笔',
  hidden_from_reader: '读者未知',
};

const dangerLevels = [
  ['0', 'safe', '安全'],
  ['1', 'low', '低', '低危险'],
  ['2', 'medium', '中', '中等危险'],
  ['3', 'high', '高', '高危险'],
  ['4', 'deadly', 'fatal', 'extreme', 'forbidden', '致命', '极度危险', '禁入级危险'],
];

function text(value: unknown) {
  return typeof value === 'string' ? value.trim() : '';
}

function labelFor(values: Record<string, string>, value: unknown) {
  const raw = text(value);
  return Object.hasOwn(values, raw.toLowerCase()) ? values[raw.toLowerCase()] : raw;
}

export function locationTypeLabel(value: unknown) {
  const raw = text(value);
  return Object.hasOwn(types, raw.toLowerCase()) ? types[raw.toLowerCase()][0] : raw;
}

export function locationGlyph(value: unknown) {
  const label = locationTypeLabel(value);
  return Object.hasOwn(glyphs, label) ? glyphs[label] : '地';
}

export const locationRoleLabel = (value: unknown) => labelFor(roles, value);
export const locationLifecycleLabel = (value: unknown) => labelFor(lifecycles, value);
export const locationVisibilityLabel = (value: unknown) => labelFor(visibilities, value);

export function locationAliases(value: unknown): string[] {
  return Array.isArray(value) ? value.map(text).filter(Boolean) : [];
}

export function locationDangerLevel(value: unknown) {
  return dangerLevels.findIndex((aliases) => aliases.includes(String(value ?? '').trim().toLowerCase()));
}

export function locationDetailMeta(type: unknown, role: unknown, aliases: unknown, fallback: string) {
  const names = locationAliases(aliases);
  return [locationTypeLabel(type), locationRoleLabel(role), names.length ? `又名 ${names.join('、')}` : '']
    .filter(Boolean).join(' · ') || fallback;
}
