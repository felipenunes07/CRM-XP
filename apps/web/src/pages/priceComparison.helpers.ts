export type CompetitorItem = { id: string; code: string; name: string; price: number };
export type CatalogItem = { sku: string; model: string; quality: string | null; price: number; stockQuantity: number };
export type PartKind = "Frontal" | "Dock de carga" | "Bateria" | "Outras peças";

export function comparisonCatalog(catalog: CatalogItem[]): CatalogItem[] {
  // A fonte do estoque usa a tabela +5; concorrentes são comparados pela tabela +0.
  return catalog.map(item => ({ ...item, price: Number((item.price - 5).toFixed(2)) }));
}

export function normalise(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\+/g, " plus ").replace(/[^a-z0-9]+/g, " ").replace(/\s+/g, " ").trim();
}

export function partKind(name: string, catalog = false): PartKind {
  const text = normalise(name);
  if (/\b(doc|dock|conector|placa de carga|flex de carga)\b/.test(text)) return "Dock de carga";
  if (/\b(bateria|battery|bat)\b/.test(text)) return "Bateria";
  if (/\b(tampa|camera|lente|carcaca|botao|alto falante|auricular|celular|touch)\b/.test(text)) return "Outras peças";
  if (/\b(frontal|tela|display|screen|dr|kelai|lcd|oled|incell|incel|inecl|oncel|tled|com aro|sem aro)\b/.test(text) || /\b[cs]\s*\/\s*[ar]\b/i.test(name)) return "Frontal";
  if (/\b(aro|flex)\b/.test(text) && !catalog) return "Outras peças";
  return catalog ? "Frontal" : "Outras peças";
}

export function qualityLabel(name: string) {
  const text = normalise(name);
  const qualities = ["premier max", "select max", "soft oled", "hard oled", "oled yk", "ori yk", "original soft", "original dd", "incell jk", "premier", "select", "vivid", "incell", "original", "ori", "amoled", "oled", "fhd", "lcd", "prime"];
  const value = qualities.find((quality) => new RegExp(`\\b${quality}\\b`).test(text.replace(/in cell/g, "incell")));
  return value === "ori" ? "ORIGINAL" : value?.toUpperCase() ?? null;
}

function qualityFamily(quality: string | null) {
  if (quality === "ORIGINAL SOFT") return "SOFT OLED";
  if (quality === "INCELL JK") return "INCELL";
  if (quality === "ORIGINAL DD") return "ORIGINAL";
  if (quality === "ORI YK") return "OLED YK";
  return quality;
}

export function hasFrame(name: string) {
  return /\bcom aro\b/.test(normalise(name)) || /\bc\s*\/\s*[ar]\b/i.test(name);
}

export function supplierFrame(name: string): boolean | null {
  if (hasFrame(name)) return true;
  return /\bsem aro\b/.test(normalise(name)) || /\bs\s*\/\s*[ar]\b/i.test(name) ? false : null;
}

export function compatibleFrame(name: string, model: string) {
  const frame = supplierFrame(name);
  return frame === null || frame === hasFrame(model);
}

function brand(name: string) {
  const text = normalise(name);
  const aliases = [/\b(samsung|sam|sm)\b/, /\b(motorola|moto|mt)\b/, /\b(xiaomi|redmi|mi|poco)\b/, /\b(iphone|ip|apple)\s*\d*\b/, /\bhuawei\b/, /\b(realme|oppo)\b/, /\blg\b/, /\binfinix\b/, /\bnokia\b/, /\b(asus|zenfone|zf)\b/];
  const matches = aliases.flatMap((pattern, index) => pattern.test(text) ? [index] : []);
  return matches.length > 1 ? -2 : matches[0] ?? -1;
}

function xiaomiSeries(name: string) {
  const text = normalise(name);
  const first = normalise(name.split("/")[0] ?? "");
  if (/\b(?:xiaomi|mi)\b/.test(first) && !/\b(?:redmi|poco)(?=\b|[a-z]?\d)|\bmi\s*[a-z]?\d/.test(first)) return [];
  return [
    /\bredmi(?=\b|[a-z]?\d)/.test(text) ? "redmi" : "",
    /\bpoco(?=\b|[a-z]?\d)/.test(text) ? "poco" : "",
    /\bmi\s*[a-z]?\d/.test(text) ? "mi" : "",
  ].filter(Boolean);
}

const stopWords = new Set("frontal tela display screen lcd doc dock de carga conector placa flex bateria battery bat samsung sam sm motorola moto mt xiaomi mi redmi iphone ip apple huawei realme oppo dr kelai original origina originao ori fhd incell incelll incel inecl oncel in cell prime premier select oled amoled ips service pack copy com sem troca ci aro preto branco azul auzl cinza dourado dourodo rosa roxo vermelha vermelho verde prata destaque nacional nacilnal premium qualidade touch compativel para vivid jk dd soft hard cof borda hz outlet yk qx ttc fx fff max big grande grange menor canal unico".split(" "));

const batteryCodePattern = /\b(?:EB[- ]?[A-Z0-9-]+|SCUD[- ][A-Z0-9-]+|WT[- ][A-Z0-9-]+|HQ[- ]?[A-Z0-9-]+|SLC[- ]?\d+|QL\d+|BL[- ]?[A-Z0-9-]+|BT[- ]?T\d{2}|B[AGJSMN]\d{3}(?:[A-Z]{3})?|B[NMP][A-Z0-9]{2}(?:\([AB]\))?|(?!(?:IP|MI|SM|MT|XT)\d)[A-Z]{2}\d{2})(?=$|[\s/])/gi;
function batteryCodes(name: string) {
  const explicit = [...name.matchAll(batteryCodePattern)].map(match => match[0].replace(/[^a-z0-9]/gi, "").toUpperCase()
    .replace(/^EBBAA(?=\d{3})/, "EBBA").replace(/^EB(?=[AGJSMN]\d{3})/, "EBB").replace(/^BTT(?=51$)/, "BLT")).filter(code => /\d/.test(code));
  if (!explicit.length && /\b(?:bateria|battery|lg)\b/i.test(name)) {
    explicit.push(...[...name.matchAll(/\bT(?:36|39|44|45|49|51)\b/gi)].map(match => match[0].toUpperCase()));
  }
  if (explicit.length || !/\b(samsung|sam|sm)\b/i.test(name)) return explicit;
  const shorthand = name.match(/\b(?:samsung|sam|sm)\s+([AGJSMN]\d{3}(?:[A-Z]{3})?)(?=$|[\s/])/i);
  return shorthand ? [shorthand[1]!.toUpperCase()] : [];
}

function samsungBatteryCode(code: string) {
  const match = code.match(/^(?:EB)?B?([AGJSMN]\d{3})([A-Z]{3})?$/);
  return match ? { stem: match[1]!, suffix: match[2] } : null;
}

function batteryCodeKeys(code: string) {
  const samsung = samsungBatteryCode(code);
  const lg = code.match(/^(?:BL)?T(\d{2})$/);
  if (lg) return [code, `lg:T${lg[1]}`];
  return samsung ? [code, `samsung:${samsung.stem}`] : [code];
}

function compatibleBatteryCode(left: string, right: string) {
  if (left === right) return true;
  if (/^(?:BL)?T\d{2}$/.test(left) && /^(?:BL)?T\d{2}$/.test(right)) return left.replace(/^BL/, "") === right.replace(/^BL/, "");
  const a = samsungBatteryCode(left), b = samsungBatteryCode(right);
  return Boolean(a && b && a.stem === b.stem && (!a.suffix || !b.suffix || a.suffix === b.suffix));
}

export function modelKeys(name: string): string[] {
  const battery = partKind(name) === "Bateria";
  const withoutCode = battery ? name.replace(batteryCodePattern, " ").replace(/(\d)(prime)\b/gi, "$1 $2") : name;
  const modelName = withoutCode.replace(/\[[^\]]*\]/g, " ").replace(/\\/g, "/").replace(/\b1\s*:\s*1\b/g, " ")
    .replace(/[（(]\s*[PBRAD]\s*[）)](?=\s*(?:[黑白蓝金紫粉]|$))/gi, " ")
    .replace(/\b[cs]\s*\/\s*[ar]\b/gi, " ")
    .replace(/\b[4-8][.,]\d{1,2}\b/g, " ")
    .replace(/\b(premier|select)\s+p\b/gi, "$1")
    .replace(/\b(j\d+)\s*prime\b/gi, "$1prime")
    .replace(/\b(redmi|mi|realme|realmi)(?=[a-z]?\d)/gi, "$1 ")
    .replace(/(\d[a-z0-9]*|pro|plus|lite|ultra)([45]g)\b/gi, "$1 $2")
    .replace(/(\S)\s+(?=(?:[A-Z]{1,3}\d[\w-]*|(?:NOTE|REDMI|MI|POCO|MOTO|EDGE)\s*\d))/gi, "$1/");
  const text = normalise(modelName.replace(/^\d[\w/-]*\s+-\s+/, "")).replace(/\b(ip|iphone)(?=\d|x\b|xs\b|xr\b|se\b)/g, "$1 ");
  // Read the phone variant before removing commercial quality suffixes such as SELECT MAX.
  if (/\b(?:iphone|ip)\b/.test(text) || (battery && /^(?:(?:bateria|battery|bat)\s+)+(?:6s\s+plus|xs(?:\s+max)?|xr)\b/.test(text))) {
    const segments = modelName.split("/");
    return [...new Set(segments.flatMap((segment, index) => {
      const cleaned = normalise(segment).replace(/\b(ip|iphone)(?=\d|x\b|xs\b|xr\b|se\b)/g, "$1 ");
      const start = (index === 0 ? cleaned.replace(/^.*?\b(?:iphone|ip)\s*/, "") : cleaned).replace(/^(?:(?:iphone|ip|bateria|battery|bat|frontal|tela|jk)\b\s*)+/, "");
      const match = start.match(/^(\d{1,2}[se]?|xs|xr|x|se)(?:g)?(?:\s*(pro\s*max|pro|mini|plus|max))?(?=\s|$)/);
      return match ? [`iphone${match[1]} ${(match[2] ?? "").replace(/pro\s*max/, "pro max")}`.trim()] : [];
    }))];
  }
  const keys: string[] = [];
  let previousModel = "";
  for (const segment of modelName.split("/")) {
    let cleaned = normalise(segment)
      .replace(/(\d[s]?)(core|pro|max|plus|ultra|lite|play|power|fusion)(?=\b|(?:max|plus|lite)\b)/g, "$1 $2")
      .replace(/\b(power|pro)(max|plus|lite)\b/g, "$1 $2")
      .replace(/\b(premier|select|prime)\s+max\b/g, " ")
      .replace(/\b(lg|infinix|nokia|asus|zenfone|zf|realmi|diamonds|daimonds|dimonds|diamond|master|prteo|vremlha|tled|incel|biometria|biomenteria|fuciona|funciona|maior)\b/g, " ")
      .replace(/\b(s\d+)\s+fe\b/g, "$1fe")
      .split(" ").filter((word) => (!stopWords.has(word) || (battery && word === "prime")) && !/^\d+hz$/.test(word)).join(" ")
      .replace(/\b([a-z]+)\s+((?![45]g\b)\d+[a-z]*)\b/g, "$1$2");
    if (/^\d/.test(cleaned) && !/^[45]g$/.test(cleaned) && /\bnote\d/.test(previousModel)) cleaned = "note" + cleaned;
    const tokens = cleaned.split(" ").filter(Boolean);
    const networks = tokens.filter((token) => /^(?:4|5)g$/.test(token));
    const modelTokens = tokens.filter((token) => !/^(?:4|5)g$/.test(token));
    if (!modelTokens.some((token) => /\d/.test(token)) && !/\b(one|edge|z)\b/.test(modelTokens.join(" "))) {
      if (previousModel && networks.length === 1 && tokens.length === 1) keys.push(`${previousModel} ${networks[0]}`);
      continue;
    }
    const model = [...new Set(modelTokens)].sort().join(" ");
    previousModel = model;
    if (networks.length) networks.forEach((network) => keys.push(`${model} ${network}`));
    else keys.push(model);
  }
  const explicitNetworks = new Set(keys.filter(key => /\s[45]g$/.test(key)).map(key => key.replace(/\s[45]g$/, "")));
  return [...new Set(keys)].filter(key => !explicitNetworks.has(key));
}

type IndexedItem = { item: CatalogItem; brand: number; quality: string | null; frame: boolean; batteryCodes: string[] };
export function indexCatalog(catalog: CatalogItem[], inStockOnly = true) {
  const index = new Map<string, IndexedItem[]>();
  for (const item of catalog) {
    if (inStockOnly && !(item.stockQuantity > 0)) continue;
    const entry = { item, brand: brand(item.model), quality: qualityLabel(item.quality ?? "") ?? qualityLabel(item.model), frame: hasFrame(item.model), batteryCodes: partKind(item.model, true) === "Bateria" ? batteryCodes(item.model) : [] };
    for (const code of entry.batteryCodes.flatMap(batteryCodeKeys)) {
      const key = `Bateria|code:${code}`;
      const group = index.get(key) ?? [];
      group.push(entry);
      index.set(key, group);
    }
    for (const model of modelKeys(item.model)) {
      const key = `${partKind(item.model, true)}|${model}`;
      const group = index.get(key) ?? [];
      group.push(entry);
      index.set(key, group);
      if (/\s[45]g$/.test(model)) {
        const variantKey = `${partKind(item.model, true)}|${model.replace(/\s[45]g$/, "")}|network-unspecified`;
        const variants = index.get(variantKey) ?? [];
        variants.push(entry);
        index.set(variantKey, variants);
      }
    }
  }
  return index;
}

export function matchCatalog(item: CompetitorItem, catalog: CatalogItem[] | ReturnType<typeof indexCatalog>) {
  const kind = partKind(item.name);
  const index = Array.isArray(catalog) ? indexCatalog(catalog) : catalog;
  const itemBrand = brand(item.name);
  const itemQuality = qualityLabel(item.name);
  const frame = supplierFrame(item.name);
  const series = xiaomiSeries(item.name);
  const codes = kind === "Bateria" ? [...new Set([...batteryCodes(item.code), ...batteryCodes(item.name)])] : [];
  const found = new Map<string, IndexedItem>();
  const compatible = (entry: IndexedItem) => itemBrand !== -2 && entry.brand !== -2
    && (itemBrand < 0 || entry.brand < 0 || itemBrand === entry.brand)
    && (frame === null || entry.frame === frame)
    && (kind !== "Bateria" || /\bsem flex\b/.test(normalise(item.name)) === /\bsem flex\b/.test(normalise(entry.item.model)))
    && (!codes.length || !entry.batteryCodes.length || codes.some(code => entry.batteryCodes.some(other => compatibleBatteryCode(code, other))));
  const addMatches = (models: string[], includeVariants = true) => {
    for (const model of models) {
      const entries = [...index.get(`${kind}|${model}`) ?? [], ...(includeVariants && !/\s[45]g$/.test(model) ? index.get(`${kind}|${model}|network-unspecified`) ?? [] : [])];
      for (const entry of entries) {
        if (!compatible(entry)) continue;
        const candidateSeries = xiaomiSeries(entry.item.model);
        if (series.length && candidateSeries.length && !series.some(value => candidateSeries.includes(value))) continue;
        found.set(entry.item.sku, entry);
      }
    }
  };
  if (kind !== "Outras peças") {
    for (const code of codes.flatMap(batteryCodeKeys)) {
      for (const entry of index.get(`Bateria|code:${code}`) ?? []) {
        if (compatible(entry)) found.set(entry.item.sku, entry);
      }
    }
    const models = modelKeys(item.name);
    if (!found.size) addMatches(models);
    // XP's grouped compatibility records sometimes omit 4G/5G. Use them only
    // as a fallback; explicit variants are never cross-matched.
    if (!found.size) addMatches(models.map((model) => model.replace(/\s+[45]g$/, "")), false);
  }
  const ranked = [...found.values()].sort((a, b) => {
    const targetQuality = qualityFamily(itemQuality);
    const rank = (entry: IndexedItem) => (entry.quality === itemQuality && itemQuality ? 200 : qualityFamily(entry.quality) === targetQuality && targetQuality ? 100 : 0);
    return rank(b) - rank(a) || a.item.price - b.item.price || a.item.sku.localeCompare(b.item.sku);
  });
  return { kind, quality: itemQuality, candidates: ranked.map((entry) => entry.item) };
}

export function compareCatalogItem(item: CompetitorItem, catalog: ReturnType<typeof indexCatalog>, fullCatalog: ReturnType<typeof indexCatalog>) {
  const full = matchCatalog(item, fullCatalog);
  const match = matchCatalog(item, catalog);
  return { item, ...match, totalCandidates: full.candidates.length, missingReason: match.candidates.length ? null : missingReason(item, fullCatalog) };
}

export type MissingReason = "out-of-stock" | "frame" | "brand" | "code" | "model";

export function missingReason(item: CompetitorItem, fullCatalog: ReturnType<typeof indexCatalog>): MissingReason {
  if (matchCatalog(item, fullCatalog).candidates.length) return "out-of-stock";
  const kind = partKind(item.name);
  if (brand(item.name) === -2) return "brand";
  const models = modelKeys(item.name);
  const entries = models.flatMap((model) => [...fullCatalog.get(`${kind}|${model}`) ?? [], ...(!/\s[45]g$/.test(model) ? fullCatalog.get(`${kind}|${model}|network-unspecified`) ?? [] : [])]);
  if (!entries.length) entries.push(...models.flatMap((model) => fullCatalog.get(`${kind}|${model.replace(/\s[45]g$/, "")}`) ?? []));
  const itemBrand = brand(item.name);
  const compatibleBrand = entries.filter((entry) => entry.brand !== -2 && (itemBrand < 0 || entry.brand < 0 || itemBrand === entry.brand));
  const sameFrame = compatibleBrand.filter((entry) => compatibleFrame(item.name, entry.item.model));
  const codes = kind === "Bateria" ? [...batteryCodes(item.code), ...batteryCodes(item.name)] : [];
  if (sameFrame.length && codes.length && sameFrame.every(entry => entry.batteryCodes.length && !codes.some(code => entry.batteryCodes.some(other => compatibleBatteryCode(code, other))))) return "code";
  if (sameFrame.length) return "model";
  if (compatibleBrand.length) return "frame";
  if (entries.length) return "brand";
  return "model";
}

export function comparisonNote(competitor: CompetitorItem, xp: CatalogItem) {
  const left = qualityLabel(competitor.name);
  const right = qualityLabel(xp.quality ?? "") ?? qualityLabel(xp.model);
  const notes = [left && qualityFamily(left) === qualityFamily(right) ? "Qualidade semelhante no nome" : left ? "Outra qualidade XP" : "Qualidade do concorrente não informada"];
  if (partKind(competitor.name) === "Bateria") {
    const sourceCodes = [...batteryCodes(competitor.code), ...batteryCodes(competitor.name)], xpCodes = batteryCodes(xp.model);
    if (sourceCodes.length && xpCodes.length && !sourceCodes.some(code => xpCodes.includes(code))) notes.push("Referência XP abreviada; confira o código completo");
  }
  if (supplierFrame(competitor.name) === null && partKind(competitor.name) === "Frontal") notes.push("Aro do fornecedor não informado; confira antes de comprar");
  if (!modelKeys(competitor.name).some((key) => /\s[45]g$/.test(key)) && modelKeys(xp.model).some((key) => /\s[45]g$/.test(key))) notes.push("Rede do fornecedor não informada; confira 4G/5G");
  if (hasFrame(competitor.name) !== hasFrame(xp.model)) notes.push(hasFrame(xp.model) ? "XP com aro" : "XP sem aro explícito");
  return notes.join(" · ");
}
