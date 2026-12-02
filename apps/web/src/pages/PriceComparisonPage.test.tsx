import { afterEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import * as XLSX from "xlsx";
import { parseSheet, PriceComparisonPage, PriceComparisonRows } from "./PriceComparisonPage";
import { compareCatalogItem, comparisonCatalog, comparisonNote, indexCatalog, matchCatalog, missingReason, modelKeys, partKind, qualityLabel, type CatalogItem } from "./priceComparison.helpers";

const queryData = vi.hoisted(() => new Map<string, unknown>());
vi.mock("../hooks/useAuth", () => ({ useAuth: () => ({ token: "test" }) }));
vi.mock("@tanstack/react-query", () => ({ useQuery: ({ queryKey }: { queryKey: string[] }) => ({ data: queryData.get(queryKey[0]!) ?? { items: [] }, isLoading: false }), useQueryClient: () => ({ invalidateQueries: vi.fn() }) }));
afterEach(() => queryData.clear());

describe("Tabela XP +0", () => {
  it("retira R$ 5 uma vez de telas, baterias e docks, preservando a fonte e os centavos", () => {
    const source = [
      { sku: "screen", model: "FRONTAL SAMSUNG A05", quality: null, price: 42, stockQuantity: 10 },
      { sku: "battery", model: "[BATERIA] MOTOROLA BL270 G6 PLAY", quality: null, price: 46, stockQuantity: 815 },
      { sku: "dock", model: "[DOC DE CARGA] SAMSUNG A05", quality: null, price: 12.9, stockQuantity: 10 },
    ];
    const converted = comparisonCatalog(source);
    expect(converted.map(item => item.price)).toEqual([37, 41, 7.9]);
    expect(source.map(item => item.price)).toEqual([42, 46, 12.9]);
    expect(converted[1]).toMatchObject({ sku: "battery", stockQuantity: 815 });
    expect(comparisonCatalog([{ ...source[0]!, price: 5 }])[0]?.price).toBe(0);
  });

  it.each([
    { original: 46, displayed: "41,00", difference: "3,00", filter: "XP mais caro" },
    { original: 42, displayed: "37,00", difference: "1,00", filter: "XP igual ou menor" },
  ])("usa +0 no valor, na diferença e no filtro com preço original $original", ({ original, displayed, difference, filter }) => {
    const source = [{ sku: "B-0037", model: "[BATERIA] MOTOROLA BL270 G6 PLAY/E5", quality: "CONECTOR", price: original, stockQuantity: 815 }];
    queryData.set("price-suppliers", { suppliers: [{ id: "uuf", name: "UUF", latestSnapshotId: "version-1", itemCount: 1 }] });
    queryData.set("inventory-price-catalog", { items: source });
    queryData.set("price-snapshot", { fileName: "baterias.xlsx", capturedAt: "2026-12-01T23:37:35Z", items: [{ id: "bl270", code: "BL270", name: "BATERIA MOTOROLA G6PLAY/E5", price: 38 }] });
    const html = renderToStaticMarkup(<PriceComparisonPage />);
    expect(html).toContain("Preço XP (+0)");
    expect(html).toMatch(new RegExp("R\\$\\s*" + displayed));
    expect(html).toMatch(new RegExp((original === 46 ? "\\+" : "−") + "R\\$\\s*" + difference));
    expect(html).toContain(filter + "<b>1</b>");
    expect(source[0]?.price).toBe(original);
  });
});

function spreadsheet(rows: unknown[][]) {
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), "UUF");
  const buffer = XLSX.write(book, { type: "array", bookType: "xlsx" });
  return { arrayBuffer: async () => buffer } as File;
}

describe("Importação UUF", () => {
  it("importa CSV UTF-8 com acentos", async () => {
    const file = { name: "precos.csv", arrayBuffer: async () => new TextEncoder().encode("Produto;Preço mínimo\nFRONTAL A01;33").buffer } as File;
    expect((await parseSheet(file))[0]).toMatchObject({ name: "FRONTAL A01", price: 33 });
  });
  it("mostra um botão real de importação e identifica a UUF antes de selecionar arquivo", () => {
    const html = renderToStaticMarkup(<PriceComparisonPage />);
    expect(html).toContain("Importar planilha");
    expect(html).toContain("Adicionar concorrente");
    expect(html).toContain("Atualizar preços XP");
    expect(html).toContain('aria-label="Tipo de peça"');
    expect(html).toContain("Telas<b>0</b>");
    expect(html).toContain("Baterias<b>0</b>");
    expect(html).toContain('role="tab"');
    expect(html).not.toContain("Trocar planilha UUF");
    expect(html).toContain('type="file"');
    expect(html).toContain('aria-label="Somente peças em estoque"');
    expect(html).toContain("checked");
  });

  it("localiza o cabeçalho após o título e prioriza o preço mínimo com moeda brasileira", async () => {
    const rows = await parseSheet(spreadsheet([
      ["Tabela UUF"], [], ["Produto", "Preço", "Preço mínimo"],
      ["Tela Samsung A10", 1500, "R$ 1.234,56"],
    ]));
    expect(rows).toEqual([{ id: "0-Tela Samsung A10", name: "Tela Samsung A10", code: "", price: 1234.56 }]);
  });

  it("preserva cabeçalhos chineses e preços numéricos", async () => {
    const rows = await parseSheet(spreadsheet([["编号", "商品名称", "售价"], ["ABC", "iPhone 11", 59.9]]));
    expect(rows[0]).toMatchObject({ code: "ABC", name: "iPhone 11", price: 59.9 });
  });

  it("recusa arquivo sem colunas identificáveis em vez de comparar colunas erradas", async () => {
    await expect(parseSheet(spreadsheet([["Coluna A", "Coluna B"], ["Tela", 59]]))).rejects.toThrow("cabeçalho");
  });
});

describe("Equivalência de peças", () => {
  it("reconhece G5SPLUS e herda NOTE em compatibilidades como NOTE5/5PRO", () => {
    const stock = [
      { sku: "g5splus", model: "MT-G5S PLUS", quality: null, price: 46, stockQuantity: 10 },
      { sku: "g5s", model: "MT-G5S", quality: null, price: 46, stockQuantity: 10 },
      { sku: "note5pro", model: "MI-NOTE 5 PRO", quality: null, price: 46, stockQuantity: 10 },
    ];
    const offer = (name: string) => ({ id: "fff", code: "", name, price: 35 });
    expect(matchCatalog(offer("FRONTAL MOTOROLA G5SPLUS (D)金"), stock).candidates.map(item => item.sku)).toEqual(["g5splus"]);
    expect(matchCatalog(offer("FRONTAL XIAOMI NOTE5/5PRO"), stock).candidates.map(item => item.sku)).toEqual(["note5pro"]);
    expect(modelKeys("FRONTAL MOTOROLA G8POWERLITE")).toEqual(modelKeys("MT-G8 POWER LITE"));
  });

  it("reconhece T39/T44 como referências LG abreviadas sem misturar códigos", () => {
    const stock = [
      { sku: "t39", model: "[BATERIA] LG BL-T39 Q7/K40", quality: null, price: 46, stockQuantity: 10 },
      { sku: "t44", model: "[BATERIA] LG BLT44 K50/K51/BL-T44", quality: null, price: 46, stockQuantity: 10 },
    ];
    expect(matchCatalog({ id: "fff", code: "", name: "BATERIA BATERIA K12PLUS/T39 DIAMONDS", price: 35 }, stock).candidates.map(item => item.sku)).toEqual(["t39"]);
    expect(matchCatalog({ id: "fff", code: "", name: "BATERIA BATERIA K40S/T44 DIAMONDS", price: 35 }, stock).candidates.map(item => item.sku)).toEqual(["t44"]);
  });

  it("ignora códigos de cor e espaços omitidos no modelo da frontal", () => {
    const stock = [{ sku: "g7", model: "MT-G7 PLAY * COM ARO * PREMIER", quality: "PREMIER", price: 46, stockQuantity: 10 }];
    expect(matchCatalog({ id: "fff", code: "377", name: "FRONTAL MOTOROLA G7PLAY COM ARO (P)黑 DIAMONDS", price: 35 }, stock).candidates.map(item => item.sku)).toEqual(["g7"]);
    expect(modelKeys("FRONTAL XIAOMI NOTE13 4G OLED DIAMONDS(A)蓝")).toEqual(["note13 4g"]);
  });

  it("reconhece REDMI13C sem confundir Redmi A3 com Mi A3", () => {
    const stock = [
      { sku: "13c", model: "MI-REDMI 13C 4G/13C 5G * COM ARO * PREMIER MAX", quality: null, price: 46, stockQuantity: 10 },
      { sku: "redmi-a3", model: "MI-REDMI A3 * COM ARO *", quality: null, price: 46, stockQuantity: 10 },
      { sku: "mi-a3", model: "MI-MI A3/CC9E", quality: null, price: 46, stockQuantity: 10 },
    ];
    const offer = (name: string) => ({ id: "fff", code: "", name, price: 35 });
    expect(matchCatalog(offer("FRONTAL XIAOMI REDMI13C COM ARO"), stock).candidates.map(item => item.sku)).toEqual(["13c"]);
    expect(matchCatalog(offer("FRONTAL XIAOMI REDMIA3"), stock).candidates.map(item => item.sku)).toEqual(["redmi-a3"]);
    expect(matchCatalog(offer("FRONTAL XIAOMI MiA3"), stock).candidates.map(item => item.sku)).toEqual(["mi-a3"]);
    expect(missingReason(offer("FRONTAL XIAOMI MiA3"), indexCatalog(stock.filter(item => item.sku !== "mi-a3"), false))).toBe("model");
  });

  it("preserva compatibilidades agrupadas entre Redmi e Poco", () => {
    const stock = [{ sku: "9a", model: "MI-REDMI 9A/9C/10A * COM ARO *", quality: null, price: 46, stockQuantity: 10 }];
    expect(matchCatalog({ id: "fff", code: "", name: "FRONTAL XIAOMI 9A/9C/10A/POCO C3/C31 ORI", price: 35 }, stock).candidates.map(item => item.sku)).toEqual(["9a"]);
  });

  it("reconhece rede após PRO e impede 4G/5G cruzados com PRIME repetido", () => {
    expect(modelKeys("FRONTAL XIAOMI NOTE13PRO5G")).toEqual(["note13 pro 5g"]);
    expect(modelKeys("FRONTAL XIAOMI REDMI10 4G/REDMI10 PRIME")).toEqual(["10 4g"]);
    const stock = [
      { sku: "4g", model: "MI-NOTE 13 PRO 4G COM ARO", quality: null, price: 46, stockQuantity: 10 },
      { sku: "5g", model: "MI-NOTE 13 PRO 5G COM ARO", quality: null, price: 46, stockQuantity: 10 },
    ];
    expect(matchCatalog({ id: "fff", code: "", name: "FRONTAL XIAOMI NOTE13PRO5G COM ARO", price: 35 }, stock).candidates.map(item => item.sku)).toEqual(["5g"]);
  });

  it("entende C/R como com aro e S/R como sem aro", () => {
    const stock = [
      { sku: "frame", model: "MT-G41 COM ARO", quality: null, price: 46, stockQuantity: 10 },
      { sku: "no-frame", model: "MT-G41", quality: null, price: 46, stockQuantity: 10 },
    ];
    const offer = (frame: string) => ({ id: "fff", code: "", name: `FRONTAL MOTOROLA G41 INCEL ${frame} DIAMONDS`, price: 35 });
    expect(matchCatalog(offer("C/R"), stock).candidates.map(item => item.sku)).toEqual(["frame"]);
    expect(matchCatalog(offer("S/R"), stock).candidates.map(item => item.sku)).toEqual(["no-frame"]);
  });

  it("aceita a referência Samsung abreviada e mantém sufixos explícitos diferentes separados", () => {
    const stock = [
      { sku: "4g", model: "[BATERIA] SAMSUNG BA515 A51 4G", quality: null, price: 46, stockQuantity: 10 },
      { sku: "5g", model: "[BATERIA] SAMSUNG BA516 A51 5G", quality: null, price: 46, stockQuantity: 10 },
      { sku: "different-suffix", model: "[BATERIA] SAMSUNG EB-BA515ABU A51", quality: null, price: 46, stockQuantity: 10 },
    ];
    expect(matchCatalog({ id: "lzh", code: "EB-BA515ABY", name: "BATERIA SAMSUNG A51", price: 35 }, stock).candidates.map(item => item.sku)).toEqual(["4g"]);
    expect(comparisonNote({ id: "lzh", code: "EB-BA515ABY", name: "BATERIA SAMSUNG A51", price: 35 }, stock[0]!)).toContain("Referência XP abreviada");
  });

  it("reconhece abreviações numéricas Samsung e erros confirmados de digitação do cadastro", () => {
    const stock = [
      { sku: "a71", model: "[BATERIA] SAMSUNG A715 A71", quality: null, price: 46, stockQuantity: 10 },
      { sku: "a50", model: "[BATERIA] SAMSUNG EB-BAA505ABU A20/A30/A30S/A50", quality: null, price: 46, stockQuantity: 10 },
      { sku: "a31", model: "[BATERIA] SAMSUNG EB-A315ABY A31/A32 4G", quality: null, price: 46, stockQuantity: 10 },
    ];
    const offer = (code: string, name: string) => ({ id: "lzh", code, name: "BATERIA SAMSUNG " + name, price: 35 });
    expect(matchCatalog(offer("EB-BA715ABY", "A71"), stock).candidates.map(item => item.sku)).toEqual(["a71"]);
    expect(matchCatalog(offer("EB-BA505ABU", "A20/A30/A30S/A50"), stock).candidates.map(item => item.sku)).toEqual(["a50"]);
    expect(matchCatalog(offer("EB-BA315ABY", "A31/A32"), stock).candidates.map(item => item.sku)).toEqual(["a31"]);
  });

  it("não interpreta IDs de celulares no meio da lista como códigos da bateria", () => {
    const stock = [{ sku: "a10s", model: "[BATERIA] SAMSUNG A10s A10S/A107/A20S/A207", quality: null, price: 46, stockQuantity: 10 }];
    expect(matchCatalog({ id: "lzh", code: "SCUD-WT-N6", name: "BATERIA SAMSUNG A10S/A20S", price: 35 }, stock).candidates.map(item => item.sku)).toEqual(["a10s"]);
  });

  it("não mistura J5 com J5 Prime nem touch de iPad com frontal de iPhone", () => {
    const stock = [
      { sku: "prime", model: "SM-J5 PRIME", quality: null, price: 46, stockQuantity: 10 },
      { sku: "iphone8", model: "IP-8G", quality: null, price: 46, stockQuantity: 10 },
    ];
    const offer = (name: string) => ({ id: "fff", code: "", name, price: 35 });
    expect(matchCatalog(offer("FRONTAL SAMSUNG J5 INCELL(D)金"), stock).candidates).toEqual([]);
    expect(matchCatalog(offer("FRONTAL SAMSUNG J5PRIME (P)黑"), stock).candidates.map(item => item.sku)).toEqual(["prime"]);
    expect(matchCatalog(offer("FRONTAL IPHONE TOUCH IPAD 7/8 PRETO"), stock).candidates).toEqual([]);
  });

  it("separa célula sem flex de bateria completa e sinaliza marcas contraditórias", () => {
    const stock = [
      { sku: "xr", model: "[BATERIA] IPHONE XR", quality: null, price: 46, stockQuantity: 10 },
      { sku: "realme", model: "REALME C75 COM ARO", quality: null, price: 46, stockQuantity: 10 },
    ];
    const cell = { id: "fff", code: "", name: "BATERIA Bateria XR SEM FLEX DIAMONDS", price: 35 };
    const contradiction = { id: "fff", code: "", name: "FRONTAL INFINIX REALME C75 COM ARO", price: 35 };
    expect(matchCatalog(cell, stock).candidates).toEqual([]);
    expect(missingReason(cell, indexCatalog(stock, false))).toBe("model");
    expect(matchCatalog(contradiction, stock).candidates).toEqual([]);
    expect(missingReason(contradiction, indexCatalog(stock, false))).toBe("brand");
  });

  it("compara a bateria pelo código mesmo com descrições diferentes", () => {
    const stock = [{ sku: "bn31", model: "[BATERIA] XIAOMI BN31 MI5X/NOTE 5A", quality: null, price: 45, stockQuantity: 10 }];
    const offer = { id: "lzh", code: "BN31", name: "BATERIA XIAOMI REDMI A1/S2", price: 35 };
    expect(matchCatalog(offer, stock).candidates.map(item => item.sku)).toEqual(["bn31"]);
  });

  it("não aproxima códigos diferentes pela compatibilidade informada", () => {
    const stock = [{ sku: "bn56", model: "[BATERIA] XIAOMI BN56 REDMI A1", quality: null, price: 49, stockQuantity: 10 }];
    const offer = { id: "lzh", code: "BN31", name: "BATERIA XIAOMI REDMI A1", price: 35 };
    expect(matchCatalog(offer, stock).candidates).toEqual([]);
    expect(missingReason(offer, indexCatalog(stock, false))).toBe("code");
    const match = compareCatalogItem(offer, indexCatalog(stock), indexCatalog(stock, false));
    const html = renderToStaticMarkup(<table><tbody><PriceComparisonRows row={match} /></tbody></table>);
    expect(html).toContain("Revisar código da bateria");
    expect(html).not.toContain("Só sem estoque");
  });

  it("remove o código da descrição XP para comparar modelos quando não há código de origem", () => {
    const stock = [{ sku: "je40", model: "[BATERIA] MOTOROLA JE40 G7PLAY/ONE", quality: null, price: 43, stockQuantity: 10 }];
    expect(matchCatalog({ id: "x", code: "", name: "BATERIA MOTOROLA G7 PLAY", price: 35 }, stock).candidates).toHaveLength(1);
    expect(matchCatalog({ id: "x", code: "001234", name: "BATERIA MOTOROLA G7 PLAY", price: 35 }, stock).candidates).toHaveLength(1);
  });

  it("preserva PRIME como variante da bateria e não mistura marcas por código", () => {
    const stock = [{ sku: "prime", model: "[BATERIA] SAMSUNG J7 PRIME", quality: null, price: 46, stockQuantity: 10 }];
    expect(matchCatalog({ id: "x", code: "", name: "BATERIA SAMSUNG J7", price: 31 }, stock).candidates).toEqual([]);
    const sameCode = [{ ...stock[0]!, model: "[BATERIA] MOTOROLA JE40 G7" }];
    expect(matchCatalog({ id: "x", code: "JE40", name: "BATERIA XIAOMI G7", price: 35 }, sameCode).candidates).toEqual([]);
  });

  const catalog: CatalogItem[] = [
    { sku: "screen", model: "SAMSUNG A01", quality: "PREMIER", price: 60, stockQuantity: 10 },
    { sku: "dock", model: "[DOC DE CARGA] SAMSUNG A01", quality: "PREMIER", price: 10, stockQuantity: 10 },
    { sku: "other-model", model: "SAMSUNG A01 CORE", quality: "PREMIER", price: 55, stockQuantity: 10 },
    { sku: "oled", model: "SAMSUNG A01", quality: "OLED", price: 80, stockQuantity: 10 },
  ];
  const item = (name: string) => ({ id: "1", code: "", name, price: 33 });

  it("encontra A01 e A01 Core com aro quando o fornecedor não informa o aro", () => {
    const stock = [
      { sku: "0669-1", model: "SM-A01 BIG * COM ARO *", quality: "LCD", price: 40, stockQuantity: 430 },
      { sku: "0647-1", model: "SM-A01 CORE * COM ARO *", quality: "LCD", price: 41, stockQuantity: 184 },
    ];
    expect(matchCatalog(item("FRONTAL A01"), stock).candidates.map((xp) => xp.sku)).toEqual(["0669-1"]);
    expect(matchCatalog(item("FRONTAL A01 CORE"), stock).candidates.map((xp) => xp.sku)).toEqual(["0647-1"]);
    expect(matchCatalog(item("FRONTAL A01 SEM ARO"), stock).candidates).toEqual([]);
    expect(comparisonNote(item("FRONTAL A01"), stock[0]!)).toContain("Aro do fornecedor não informado");
  });

  it("distingue equivalente sem estoque de produto sem vínculo", () => {
    const stock = [{ sku: "01", model: "SM-A01", quality: "LCD", price: 40, stockQuantity: 0 }];
    const row = compareCatalogItem(item("FRONTAL A01"), indexCatalog(stock), indexCatalog(stock, false));
    expect(row.totalCandidates).toBe(1);
    expect(row.candidates).toEqual([]);
    expect(row.missingReason).toBe("out-of-stock");
    expect(compareCatalogItem(item("FRONTAL A01 CORE"), indexCatalog(stock), indexCatalog(stock, false)).totalCandidates).toBe(0);
  });

  it("lê LG, Zenfone, Moto One, 6S e 7G PLUS sem inventar modelos de números de qualidade", () => {
    expect(modelKeys("LG-K40S PREMIER")).toEqual(modelKeys("FRONTAL K40S"));
    expect(modelKeys("ZF-ZB634KL")).toEqual(modelKeys("FRONTAL ZENFONE ZB634KL"));
    expect(modelKeys("MT-ONE FUSION PLUS")).toEqual(modelKeys("FRONTAL MOTO ONE FUSION PLUS"));
    expect(modelKeys("IP-6S")).toEqual(["iphone6s"]);
    expect(modelKeys("FRONTAL IPHONE 7G PLUS")).toEqual(["iphone7 plus"]);
    expect(modelKeys("IP14PROMAX OLED SOFT 1:1 ORIGINAL")).toEqual(["iphone14 pro max"]);
    expect(modelKeys("IP-12/12 PRO")).toEqual(["iphone12", "iphone12 pro"]);
  });

  it("impede colisões entre Infinix Note 12, Redmi Note 12 e Nokia C21/Realme C21", () => {
    const stock = [
      { sku: "redmi", model: "MI-NOTE 12 4G/NOTE 12 5G", quality: "LCD", price: 40, stockQuantity: 4 },
      { sku: "nokia", model: "NOKIA C10/C20/C21", quality: "LCD", price: 40, stockQuantity: 4 },
    ];
    expect(matchCatalog(item("FRONTAL INFINIX NOTE 12"), stock).candidates).toEqual([]);
    expect(matchCatalog(item("FRONTAL REALME C21"), stock).candidates).toEqual([]);
    expect(matchCatalog(item("FRONTAL REDMI NOTE 12"), stock).candidates.map((xp) => xp.sku)).toEqual(["redmi"]);
  });

  it("nunca sugere dock para frontal nem frontal para doc", () => {
    expect(matchCatalog(item("FRONTAL A01 PREMIER"), catalog).candidates.map((xp) => xp.sku)).toEqual(["screen", "oled"]);
    for (const name of ["DOC A01 PREMIER", "DOC DE CARGA A01 PREMIER", "DOCK A01 PREMIER"]) {
      expect(matchCatalog(item(name), catalog).candidates.map((xp) => xp.sku)).toEqual(["dock"]);
    }
  });
  it("mostra outras qualidades automaticamente, prioriza a qualidade no nome e preserva o modelo", () => {
    expect(matchCatalog(item("FRONTAL A01"), catalog).candidates).toHaveLength(2);
    expect(matchCatalog(item("FRONTAL A01 PREMIER"), catalog).candidates[0]?.sku).toBe("screen");
    expect(matchCatalog(item("FRONTAL A01 OLED"), catalog).candidates[0]?.sku).toBe("oled");
    expect(matchCatalog(item("FRONTAL A01 CORE PREMIER"), catalog).candidates.map((xp) => xp.sku)).toEqual(["other-model"]);
    expect(matchCatalog(item("FRONTAL A01S PREMIER"), catalog).candidates).toHaveLength(0);
  });
  it("não deduz frontal para peças desconhecidas", () => {
    expect(partKind("TAMPA A01")).toBe("Outras peças");
    expect(matchCatalog(item("A01"), catalog).candidates).toHaveLength(0);
    expect(matchCatalog(item("BATERIA A01"), catalog).candidates).toHaveLength(0);
  });
});

describe("Comparação automática com múltiplas qualidades", () => {
  const catalog: CatalogItem[] = [
    { sku: "0542-1", model: "SM-A05 PREMIER MAX", quality: "PREMIER MAX", price: 43, stockQuantity: 1786 },
    { sku: "0590-1", model: "SM-A05 * COM ARO * PREMIER MAX", quality: "PREMIER MAX", price: 48, stockQuantity: 477 },
    { sku: "1162-1", model: "SM-A05S PREMIER MAX", quality: "PREMIER MAX", price: 45, stockQuantity: 1902 },
    { sku: "1307-1", model: "[DOC DE CARGA] SAMSUNG A05 PREMIER", quality: "PREMIER", price: 11, stockQuantity: 158 },
    { sku: "1173-1", model: "IP-13 FHD COF (TROCA CI)", quality: "LCD", price: 90, stockQuantity: 573 },
    { sku: "CX275-1", model: "[ De ] IP-13 FHD (TROCA CI) 120Hz", quality: "SOFT OLED", price: 213, stockQuantity: 859 },
    { sku: "1272-1", model: "IP-13 (TROCA CI) MAX [Borda Original]", quality: "SELECT MAX", price: 72, stockQuantity: 0 },
    { sku: "pro", model: "IP-13 PRO (TROCA CI)", quality: "OLED", price: 197, stockQuantity: 0 },
    { sku: "mini", model: "IP-13 MINI (TROCA CI)", quality: "LCD", price: 86, stockQuantity: 0 },
    { sku: "dock-ip", model: "[DOC DE CARGA] IPHONE 13", quality: "CONECTOR", price: 34.5, stockQuantity: 0 },
  ];
  const competitor = (name: string) => ({ id: "test", name, code: "DR-UP182", price: 132 });

  it("decodifica DR IPHONE 13 ORIGINAL e oferece as qualidades do IP-13 sem incluir PRO, MINI ou dock", () => {
    const result = matchCatalog(competitor("DR IPHONE 13 ORIGINAL"), indexCatalog(catalog));
    expect(result.kind).toBe("Frontal");
    expect(result.quality).toBe("ORIGINAL");
    expect(result.candidates.map((xp) => xp.sku)).toEqual(["1173-1", "CX275-1"]);
  });
  it("separa aro e linha de qualidade do modelo A05 e mantém A05S independente", () => {
    expect(matchCatalog(competitor("FRONTAL A05 SEM ARO"), catalog).candidates.map((xp) => xp.sku)).toEqual(["0542-1"]);
    expect(matchCatalog(competitor("FRONTAL A05 COM ARO VIVID"), catalog).candidates.map((xp) => xp.sku)).toEqual(["0590-1"]);
    expect(matchCatalog(competitor("DR A05S"), catalog).candidates.map((xp) => xp.sku)).toEqual(["1162-1"]);
  });
  it("trata BIG como nomenclatura interna, sem aproximar CORE, PRO ou MAX", () => {
    const variants = [
      { sku: "a01-big", model: "SM-A01 BIG COM ARO", quality: "PREMIER", price: 37, stockQuantity: 8 },
      { sku: "a03", model: "SM-A03 COM ARO", quality: "PREMIER", price: 40, stockQuantity: 8 },
      { sku: "a03-core", model: "SM-A03 CORE COM ARO", quality: "PREMIER", price: 41, stockQuantity: 8 },
      { sku: "ip13", model: "IP-13 COM ARO", quality: "PREMIER", price: 90, stockQuantity: 8 },
      { sku: "ip13-pro", model: "IP-13 PRO COM ARO", quality: "PREMIER", price: 100, stockQuantity: 8 },
      { sku: "ip13-pro-max", model: "IP-13 PRO MAX COM ARO", quality: "PREMIER", price: 110, stockQuantity: 8 },
    ];
    expect(matchCatalog(competitor("FRONTAL A01 COM ARO"), variants).candidates.map((xp) => xp.sku)).toEqual(["a01-big"]);
    expect(matchCatalog(competitor("FRONTAL A03 CORE COM ARO"), variants).candidates.map((xp) => xp.sku)).toEqual(["a03-core"]);
    expect(matchCatalog(competitor("DR IPHONE 13 PRO COM ARO"), variants).candidates.map((xp) => xp.sku)).toEqual(["ip13-pro"]);
    expect(matchCatalog(competitor("DR IPHONE 13 PRO MAX COM ARO"), variants).candidates.map((xp) => xp.sku)).toEqual(["ip13-pro-max"]);
  });
  it("encontra A24 com aro em estoque apesar da anotação de borda", () => {
    const catalog = [
      { sku: "0493-1", model: "SM-A24 * COM ARO *", quality: "LCD", price: 51, stockQuantity: 0 },
      { sku: "0322-1", model: "SM-A24 * COM ARO * [Borda Grossa]", quality: "OLED", price: 121, stockQuantity: 71 },
      { sku: "1666-1", model: "SM-A24/A25/M34/F34 PREMIER MAX", quality: "PREMIER MAX", price: 48, stockQuantity: 90 },
    ];
    expect(matchCatalog(competitor("FRONTAL A24 INCELL COM ARO VIVID"), catalog).candidates.map((xp) => xp.sku)).toEqual(["0322-1"]);
    expect(matchCatalog(competitor("FRONTAL A24 ORIGINAL DISPLAY GRANDE COM ARO"), catalog).candidates.map((xp) => xp.sku)).toEqual(["0322-1"]);
  });
  it("entende abreviação SAM e erros de descrição sem trocar o modelo", () => {
    const catalog = [
      { sku: "s21", model: "SM-S21 * COM ARO *", quality: "OLED", price: 90, stockQuantity: 4 },
      { sku: "s21-ultra", model: "SM-S21 ULTRA * COM ARO *", quality: "OLED", price: 120, stockQuantity: 4 },
      { sku: "a33", model: "SM-A33 * COM ARO * [Borda Fina]", quality: "OLED", price: 95, stockQuantity: 4 },
    ];
    expect(matchCatalog(competitor("FRONTAL SAM S21 INCELLL COM ARO"), catalog).candidates.map((xp) => xp.sku)).toEqual(["s21"]);
    expect(matchCatalog(competitor("FRONTAL A33 ORIGINAL DISPLAY GRANGE COM ARO VIVID"), catalog).candidates.map((xp) => xp.sku)).toEqual(["a33"]);
  });
  it("classifica os motivos sem equivalente conforme o catálogo", () => {
    const catalog = indexCatalog([
      { sku: "empty", model: "SM-A01", quality: "LCD", price: 30, stockQuantity: 0 },
      { sku: "frame", model: "SM-A02 COM ARO", quality: "LCD", price: 30, stockQuantity: 2 },
      { sku: "brand", model: "REALME A03", quality: "LCD", price: 30, stockQuantity: 2 },
    ], false);
    expect(missingReason(competitor("FRONTAL A01"), catalog)).toBe("out-of-stock");
    expect(missingReason(competitor("FRONTAL A02 SEM ARO"), catalog)).toBe("frame");
    expect(missingReason(competitor("FRONTAL SAMSUNG A03"), catalog)).toBe("brand");
    expect(missingReason(competitor("FRONTAL A04"), catalog)).toBe("model");
  });
  it("lê listas de compatibilidade e mantém 4G e 5G separados", () => {
    const generic = { sku: "a17-generic", model: "REALME C35/OPPO A17/A57/A77/A38/A58 5G COM ARO", quality: "PREMIER", price: 36.1, stockQuantity: 8 };
    const a17FourG = { sku: "a17-4g", model: "OPPO A17 4G COM ARO", quality: "PREMIER", price: 37, stockQuantity: 8 };
    const a17FiveG = { sku: "a17-5g", model: "OPPO A17 5G COM ARO", quality: "PREMIER", price: 38, stockQuantity: 8 };
    expect(matchCatalog(competitor("FRONTAL A17 4G COM ARO"), [generic, a17FourG, a17FiveG]).candidates.map((xp) => xp.sku)).toEqual(["a17-4g"]);
    expect(matchCatalog(competitor("FRONTAL A17 5G COM ARO"), [generic, a17FourG, a17FiveG]).candidates.map((xp) => xp.sku)).toEqual(["a17-5g"]);
    expect(matchCatalog(competitor("FRONTAL A17 4G/5G COM ARO"), [generic, a17FourG, a17FiveG]).candidates.map((xp) => xp.sku).sort()).toEqual(["a17-4g", "a17-5g"]);
    expect(matchCatalog(competitor("FRONTAL A17 5G COM ARO"), [a17FourG]).candidates).toHaveLength(0);
    expect(matchCatalog(competitor("FRONTAL A17 5G COM ARO"), [generic]).candidates.map((xp) => xp.sku)).toEqual(["a17-generic"]);
  });
  it("reconhece ORI e mantém a variante PRO MAX", () => {
    expect(qualityLabel("ORI")).toBe("ORIGINAL");
    const variants = [...catalog, { sku: "pm", model: "IP-13 PRO MAX MAX [Borda Original] 120Hz", quality: "SELECT MAX", price: 96, stockQuantity: 12 }];
    expect(matchCatalog(competitor("DR IPHONE 13 PRO MAX ORIGINAL"), variants).candidates.map((xp) => xp.sku)).toEqual(["pm"]);
  });
  it("lê qualificadores compostos que aparecem nos nomes da UUF", () => {
    expect(qualityLabel("FRONTAL IPHONE 13 ORIGINAL SOFT")).toBe("ORIGINAL SOFT");
    expect(qualityLabel("FRONTAL IPHONE 13 INCELL JK")).toBe("INCELL JK");
    expect(qualityLabel("FRONTAL IPHONE 13 ORIGINAL DD")).toBe("ORIGINAL DD");
    expect(qualityLabel("FRONTAL A05 ORIGINAL DISPLAY GRANDE COM ARO VIVID")).toBe("VIVID");
    const variants = [
      { sku: "lcd", model: "IP-13 LCD", quality: "LCD", price: 50, stockQuantity: 1 },
      { sku: "soft", model: "IP-13 SOFT OLED", quality: "SOFT OLED", price: 80, stockQuantity: 1 },
    ];
    expect(matchCatalog(competitor("FRONTAL IPHONE 13 ORIGINAL SOFT"), variants).candidates.map((xp) => xp.sku)).toEqual(["soft", "lcd"]);
  });
  it("compara modelos compatíveis listados com barra sem ampliar para modelos vizinhos", () => {
    expect(matchCatalog(competitor("DR A05/A05S SEM ARO"), catalog).candidates.map((xp) => xp.sku).sort()).toEqual(["0542-1", "1162-1"]);
  });
  it("renderiza todas as qualidades e diferenças diretamente, sem seletor de mapeamento", () => {
    const item = competitor("DR IPHONE 13 ORIGINAL");
    const match = matchCatalog(item, catalog);
    const html = renderToStaticMarkup(<table><tbody><PriceComparisonRows row={{ item, ...match, totalCandidates: match.candidates.length }} /></tbody></table>);
    expect(html).toContain("SOFT OLED");
    expect(html).not.toContain("SELECT MAX");
    expect(html).toContain("1173-1");
    expect(html).toContain("CX275-1");
    expect(html).not.toContain("Sem estoque");
    expect(html).toContain("Outra qualidade XP");
    expect(html).toContain('rowSpan="2"');
    expect(html.match(/class="comparison-money comparison-supplier-price"/g)).toHaveLength(2);
    expect(html).not.toContain("<select");
  });

  it("exclui estoque zero ou negativo mesmo quando a qualidade seria idêntica", () => {
    const result = matchCatalog(competitor("FRONTAL A05 SEM ARO PREMIER"), [
      ...catalog,
      { sku: "zero", model: "SM-A05 PREMIER", quality: "PREMIER", price: 10, stockQuantity: 0 },
      { sku: "negative", model: "SM-A05 PREMIER", quality: "PREMIER", price: 10, stockQuantity: -2 },
    ]);
    expect(result.candidates.map((xp) => xp.sku)).toEqual(["0542-1"]);
  });

  it("inclui peças sem estoque quando o filtro de estoque é desligado", () => {
    const variants = [...catalog, { sku: "zero", model: "SM-A05 PREMIER", quality: "PREMIER", price: 10, stockQuantity: 0 }];
    expect(matchCatalog(competitor("FRONTAL A05 SEM ARO PREMIER"), indexCatalog(variants, false)).candidates.map((xp) => xp.sku)).toEqual(["zero", "0542-1"]);
  });

  it("mostra a qualidade mais semelhante primeiro, acima de uma qualidade mais barata", () => {
    const variants = [...catalog, { sku: "same-grade", model: "SM-A05 PREMIER", quality: "PREMIER", price: 99, stockQuantity: 1 }];
    expect(matchCatalog(competitor("FRONTAL A05 SEM ARO PREMIER"), variants).candidates.map((xp) => xp.sku)).toEqual(["same-grade", "0542-1"]);
  });

  it("identifica com aro e sem aro e impede opções incompatíveis também na renderização", () => {
    const item = competitor("FRONTAL A05 COM ARO");
    const html = renderToStaticMarkup(<table><tbody><PriceComparisonRows row={{ item, kind: "Frontal", quality: null, candidates: catalog, totalCandidates: catalog.length }} /></tbody></table>);
    expect(html).toContain("0590-1");
    expect(html).toContain("Com aro");
    expect(html).not.toContain("0542-1");
    expect(html).not.toContain("1272-1");
  });
});
