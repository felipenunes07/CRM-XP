import path from "node:path";
import dotenv from "dotenv";
import { z } from "zod";

for (const candidate of [
  path.resolve(process.cwd(), ".env"),
  path.resolve(process.cwd(), "../../.env"),
  path.resolve(process.cwd(), "../../../.env"),
]) {
  dotenv.config({ path: candidate, override: false });
}

/**
 * Boolean tolerante para env de painel (EasyPanel etc.): aceita "true"/"True"/
 * "TRUE"/"1"/"yes"/"on" (e as variantes de false), com espacos. O enum estrito
 * ["true","false"] derruba a API inteira se alguem digitar "True".
 */
const flexibleBoolean = (defaultValue: boolean) =>
  z.preprocess((value) => {
    if (value === undefined || value === null || value === "") return defaultValue;
    const normalized = String(value).trim().toLowerCase();
    if (["true", "1", "yes", "on", "sim"].includes(normalized)) return true;
    if (["false", "0", "no", "off", "nao"].includes(normalized)) return false;
    return defaultValue;
  }, z.boolean());

const envSchema = z.object({
  CATALOG_SUPABASE_URL: z.string().default(""),
  CATALOG_SUPABASE_SERVICE_ROLE_KEY: z.string().default(""),
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().default(4000),
  WEB_ORIGIN: z.string().default("http://localhost:5173"),
  PUBLIC_URL: z.string().default(""),
  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().default(""),
  JWT_SECRET: z.string().min(8),
  JWT_EXPIRES_IN: z.string().default("12h"),
  DEFAULT_ADMIN_EMAIL: z.string().email().default("admin@example.com"),
  DEFAULT_ADMIN_PASSWORD: z.string().min(6).default("change-me"),
  EVOLUTION_API_BASE_URL: z.string().default(""),
  EVOLUTION_API_KEY: z.string().default(""),
  EVOLUTION_INSTANCE_NAME: z.string().default(""),
  WHATSAPP_ATTENDANCE_REPORT_ENABLED: flexibleBoolean(false),
  WHATSAPP_ATTENDANCE_REPORT_GROUP_JID: z.string().default(""),
  WHATSAPP_ATTENDANCE_REPORT_INSTANCE_ID: z.string().default("Lili"),
  WHATSAPP_REACTIVATION_REPORT_ENABLED: flexibleBoolean(false),
  WHATSAPP_PROSPECT_FOLLOWUP_ENABLED: flexibleBoolean(false),
  // Quando "true", o CRM (re)configura o webhook das instâncias uazapi no startup
  // e ao criar campanha, apontando para /api/webhooks/uazapi. Padrão "false":
  // o CRM NÃO mexe no webhook da uazapi (deixa o que já estiver lá).
  UAZAPI_AUTO_CONFIGURE_WEBHOOK: z
    .enum(["true", "false"])
    .default("false")
    .transform((value) => value === "true"),
  WHATSAPP_GROUPS_SHEET_CSV_URL: z
    .string()
    .default(
      "https://docs.google.com/spreadsheets/d/1qAuw2ebWPJmcy_gl4Qf48GfmnSGLZumDfs62fpG2BGA/export?format=csv&gid=1602908530",
    ),
  GEOGRAPHIC_SHEET_CSV_URL: z
    .string()
    .default(
      "https://docs.google.com/spreadsheets/d/1qAuw2ebWPJmcy_gl4Qf48GfmnSGLZumDfs62fpG2BGA/export?format=csv&gid=1582301730",
    ),
  WHATSAPP_MIN_DELAY_SECONDS: z.coerce.number().int().min(1).default(183),
  WHATSAPP_MAX_DELAY_SECONDS: z.coerce.number().int().min(1).default(304),
  WHATSAPP_RECENT_CONTACT_BLOCK_DAYS: z.coerce.number().int().min(1).default(7),
  OLIST_API_TOKEN: z.string().optional(),
  OLIST_API_BASE_URL: z.string().default("https://api.tiny.com.br/api2"),
  OLIST_SYNC_START_DATE: z.string().default("2026-01-01"),
  // Janela de segurança (dias) que a sync incremental sempre revarre, mesmo que
  // o cursor esteja mais recente — garante que vendas de hoje nunca fiquem de
  // fora por cursor adiantado ou falha de sync.
  OLIST_SYNC_SAFETY_DAYS: z.coerce.number().int().min(1).max(30).default(2),
  // Segredo compartilhado na URL do webhook da Olist (?token=...). A Tiny nao
  // assina o payload, entao o segredo na URL e o que impede terceiros de
  // dispararem sync na nossa conta. Vazio desliga o webhook.
  OLIST_WEBHOOK_TOKEN: z.string().optional(),
  STARTUP_SYNC_ENABLED: z
    .enum(["true", "false"])
    .default("false")
    .transform((value) => value === "true"),
  // Reconstrucao completa diaria dos read-models (orders/order_items/snapshots) a
  // partir do sales_raw. Rede de seguranca contra drift: se um sync for interrompido
  // e deixar pedidos de algum cliente sem reconstruir, o rebuild diario autocorrige.
  DAILY_REBUILD_ENABLED: z
    .enum(["true", "false"])
    .default("true")
    .transform((value) => value === "true"),
  DAILY_REBUILD_HOUR: z.coerce.number().int().min(0).max(23).default(4),
  // Limpeza de rotina dos payloads crus de auditoria (raw_payload, provider_payload,
  // response_payload) que incham as tabelas de mensagem. NULLifica essas colunas em
  // linhas mais antigas que PAYLOAD_RETENTION_DAYS, mantendo texto/metadados. Só toca
  // colunas que o runtime NÃO lê. Roda 1x/dia, em lotes, sem travar escrita.
  PAYLOAD_CLEANUP_ENABLED: z
    .enum(["true", "false"])
    .default("true")
    .transform((value) => value === "true"),
  PAYLOAD_CLEANUP_HOUR: z.coerce.number().int().min(0).max(23).default(3),
  PAYLOAD_RETENTION_DAYS: z.coerce.number().int().min(7).default(90),
  // A mídia (foto/áudio/vídeo) é guardada em base64 dentro de media_json (~737KB/linha
  // = os 21GB de whatsapp_monitor_messages). Após esta janela, removemos só a chave
  // mediaBase64 (o chat cai pro mediaUrl). Mídia mais nova que isso continua inline.
  MEDIA_BASE64_RETENTION_DAYS: z.coerce.number().int().min(7).default(30),
  WORKER_OLIST_SYNC_ENABLED: z
    .enum(["true", "false"])
    .default("false")
    .transform((value) => value === "true"),
  WORKER_OLIST_SYNC_INTERVAL_MINUTES: z.coerce.number().int().positive().default(1),
  WORKER_GEOGRAPHIC_SYNC_ENABLED: z
    .enum(["true", "false"])
    .default("false")
    .transform((value) => value === "true"),
  WORKER_GEOGRAPHIC_SYNC_INTERVAL_HOURS: z.coerce.number().int().positive().default(24),
  WORKER_WHATSAPP_SYNC_ENABLED: z
    .enum(["true", "false"])
    .default("false")
    .transform((value) => value === "true"),
  WORKER_WHATSAPP_SYNC_INTERVAL_HOURS: z.coerce.number().int().positive().default(12),
  WORKER_CREDIT_SYNC_ENABLED: z
    .enum(["true", "false"])
    .default("true")
    .transform((value) => value === "true"),
  WORKER_CREDIT_SYNC_INTERVAL_MINUTES: z.coerce.number().int().positive().default(5),
  // Escuta a pasta do Dropbox (longpoll) e reprocessa a planilha de saldo
  // segundos depois que ela e salva, sem esperar o ciclo acima.
  WORKER_CREDIT_WATCH_ENABLED: z
    .enum(["true", "false"])
    .default("true")
    .transform((value) => value === "true"),
  WORKER_DEFECT_SYNC_ENABLED: z
    .enum(["true", "false"])
    .default("false")
    .transform((value) => value === "true"),
  WORKER_DEFECT_SYNC_HOUR: z.coerce.number().int().min(0).max(23).default(5),
  WORKER_SENTIMENT_AGGREGATION_ENABLED: z
    .enum(["true", "false"])
    .default("true")
    .transform((value) => value === "true"),
  WORKER_SENTIMENT_AGGREGATION_INTERVAL_HOURS: z.coerce.number().int().positive().default(6),
  WORKER_WHATSAPP_ACTIVITY_ROLLUP_ENABLED: z
    .enum(["true", "false"])
    .default("true")
    .transform((value) => value === "true"),
  WORKER_WHATSAPP_ACTIVITY_ROLLUP_INTERVAL_MINUTES: z.coerce.number().int().positive().default(15),
  WORKER_WHATSAPP_WEBHOOK_WATCHDOG_ENABLED: z
    .enum(["true", "false"])
    .default("true")
    .transform((value) => value === "true"),
  // A conexão também é acompanhada por CONNECTION_UPDATE, mas este polling de
  // 1 minuto é a rede de segurança caso a Evolution não entregue o evento.
  WORKER_WHATSAPP_WEBHOOK_WATCHDOG_INTERVAL_MINUTES: z.coerce.number().int().positive().default(1),
  WHATSAPP_DISCONNECT_ALERT_ENABLED: flexibleBoolean(true),
  // Grupo "XP - Mídias e posts". Pode ser sobrescrito no ambiente.
  WHATSAPP_DISCONNECT_ALERT_GROUP_JID: z.string().default("120363025402961504@g.us"),
  // Vazio = tenta outro número ativo, priorizando UAZAPI e a instância padrão.
  WHATSAPP_DISCONNECT_ALERT_INSTANCE_ID: z.string().default(""),
  WHATSAPP_DISCONNECT_ALERT_TIMEZONE: z.string().default("America/Sao_Paulo"),
  WHATSAPP_ACTIVITY_ROLLUP_REFRESH_DAYS: z.coerce.number().int().min(2).max(120).default(3),
  // Quão "velho" o rollup de hoje pode estar antes de uma visita ao dashboard
  // disparar um refresh em background. Era fixo em 5min (refazia a query pesada
  // a cada acesso); 15min reduz a CPU sem o painel ficar perceptivelmente atrasado.
  WHATSAPP_ACTIVITY_ROLLUP_STALE_MINUTES: z.coerce.number().int().positive().default(15),
  WHATSAPP_ACTIVITY_ROLLUP_STATEMENT_TIMEOUT_MS: z.coerce.number().int().min(5_000).max(300_000).default(90_000),
  WHATSAPP_INCOMING_RETENTION_DAYS: z.coerce.number().int().min(1).max(365).default(90),
  WHATSAPP_ACTIVITY_RETENTION_DAYS: z.coerce.number().int().min(30).max(3650).default(90),
  WHATSAPP_ROLLUP_RETENTION_DAYS: z.coerce.number().int().min(30).max(3650).default(90),
  // Pedido do gestor: dados da aba de eventos somem depois de ~30 dias.
  EVENTS_RESOLVED_RETENTION_DAYS: z.coerce.number().int().min(1).max(3650).default(30),
  EVENTS_LOW_RETENTION_DAYS: z.coerce.number().int().min(1).max(3650).default(30),
  EVENTS_SENTIMENT_RETENTION_DAYS: z.coerce.number().int().min(1).max(3650).default(180),
  EVENTS_AI_BATCH_ENABLED: flexibleBoolean(false),
  EVENTS_AI_PROVIDER: z.enum(["gemini", "cerebras", "auto"]).default("auto"),
  EVENTS_AI_MODEL: z.string().default("gemini-2.5-flash-lite"),
  CEREBRAS_MODEL: z.string().default("gpt-oss-120b"),
  EVENTS_AI_TIMEZONE: z.string().default("America/Sao_Paulo"),
  EVENTS_AI_BUSINESS_START_HOUR: z.coerce.number().int().min(0).max(23).default(8),
  EVENTS_AI_BUSINESS_END_HOUR: z.coerce.number().int().min(1).max(24).default(18),
  EVENTS_AI_BUSINESS_DAYS: z.string().default("1,2,3,4,5"),
  EVENTS_AI_BATCH_INTERVAL_MINUTES: z.coerce.number().int().min(15).max(24 * 60).default(60),
  // Orcamento diario dentro do free tier do Cerebras (14.400 req/dia, ~1M
  // tokens/dia) e do Gemini: da para ler o dia inteiro (~120 conversas)
  // algumas vezes sem pagar nada.
  EVENTS_AI_DAILY_REQUEST_LIMIT: z.coerce.number().int().min(0).max(2000).default(120),
  EVENTS_AI_DAILY_TOKEN_LIMIT: z.coerce.number().int().min(0).max(20_000_000).default(900_000),
  EVENTS_AI_MAX_EVENTS_PER_BATCH: z.coerce.number().int().min(10).max(1000).default(200),
  EVENTS_AI_LOOKBACK_HOURS: z.coerce.number().int().min(1).max(168).default(24),
  EVENTS_AI_SUMMARY_RETENTION_DAYS: z.coerce.number().int().min(1).max(3650).default(180),
  // Inteligencia de Mensagens v2: analise de conversas inteiras por IA.
  // 150 conversas/rodada em lotes de 8 cobre o dia inteiro (~120 conversas)
  // numa unica execucao; pendentes e com sinal de reclamacao/risco primeiro.
  EVENTS_AI_MAX_CONVERSATIONS_PER_RUN: z.coerce.number().int().min(5).max(500).default(150),
  EVENTS_AI_CONVERSATIONS_PER_REQUEST: z.coerce.number().int().min(1).max(20).default(8),
  EVENTS_AI_MAX_MESSAGES_PER_CONVERSATION: z.coerce.number().int().min(10).max(200).default(40),
  // Trava do briefing: regenera no maximo a cada N minutos (manual ignora).
  EVENTS_AI_BRIEFING_MIN_INTERVAL_MINUTES: z.coerce.number().int().min(0).max(24 * 60).default(110),
  // Pedido do Felipe: analise automatica UMA vez por dia (16h), e durante o
  // dia quem quiser roda manualmente. "hourly" volta ao ciclo por intervalo.
  EVENTS_AI_SCHEDULE_MODE: z.enum(["daily", "hourly"]).default("daily"),
  EVENTS_AI_DAILY_RUN_HOUR: z.coerce.number().int().min(0).max(23).default(16),
  // Quantos dias as analises de conversa e briefings ficam guardados antes da
  // limpeza diaria apagar (pedido do gestor: ~30 dias e some).
  EVENTS_INTELLIGENCE_RETENTION_DAYS: z.coerce.number().int().min(7).max(365).default(30),
  GEMINI_API_KEY: z.string().default(""),
  CEREBRAS_API_KEY: z.string().default(""),
  DATABASE_CLEANUP_BATCH_SIZE: z.coerce.number().int().min(100).max(50_000).default(5_000),
  SUPABASE_DATABASE_URL: z.string().optional(),
  SUPABASE_TABLE_2026: z.string().default("f_vendas_2026"),
  // Janela de seguranca (dias) que a sync do Supabase sempre revarre, mesmo que o
  // cursor (maior data ja importada) esteja a frente — garante que vendas lancadas
  // com data retroativa nunca fiquem de fora. Dedup por fingerprint evita duplicar.
  SUPABASE_SYNC_SAFETY_DAYS: z.coerce.number().int().min(0).max(365).default(60),
  SUPABASE_URL: z.string().default(""),
  SUPABASE_ANON_KEY: z.string().default(""),
  SUPABASE_SERVICE_ROLE_KEY: z.string().default(""),
  VITE_SUPABASE_URL: z.string().default(""),
  VITE_SUPABASE_ANON_KEY: z.string().default(""),
  HISTORICAL_FILES: z.string().default(""),
  // Dropbox API
  DROPBOX_ACCESS_TOKEN: z.string().optional(),
  DROPBOX_REFRESH_TOKEN: z.string().optional(),
  DROPBOX_APP_KEY: z.string().optional(),
  DROPBOX_APP_SECRET: z.string().optional(),
  // Caminho no Dropbox (ex: /XP SALDO TEMPORARIO)
  DROPBOX_CUSTOMER_CREDIT_PATH: z.string().default("/XP SALDO TEMPORARIO"),
  DROPBOX_PACKLIST_FILE_PATH: z.string().default("/Packlist/Telas PACKLIST.xlsx"),
  PACKLIST_WORKBOOK_PATH: z.string().default("C:\\Users\\Felipe\\Dropbox\\Packlist\\Telas PACKLIST.xlsx"),
  PACKLIST_SYNC_INTERVAL_MINUTES: z.coerce.number().int().min(1).max(1440).default(15),
  CUSTOMER_CREDIT_WORKBOOK_DIR: z
    .string()
    .default("C:\\Users\\Felipe\\Dropbox\\XP SALDO TEMPORARIO"),
  CUSTOMER_CREDIT_WORKBOOK_PREFIX: z.string().default("SALDO VENDAS"),
  DROPBOX_CUSTOMER_DEFECT_PATH: z.string().default("/DEFEITOS - XP"),
  CUSTOMER_DEFECT_WORKBOOK_DIR: z
    .string()
    .default("C:\\Users\\Felipe\\Dropbox\\DEFEITOS - XP"),
  CUSTOMER_DEFECT_WORKBOOK_PREFIX: z.string().default("坏品表 PLANILHA DEFEITOS 2026"),
  INVENTORY_SHEET_SOURCE_NAME: z.string().default("APP Orçamento Facil Expor telas"),
  INVENTORY_SHEET_CSV_URL: z
    .string()
    .default(
      "https://docs.google.com/spreadsheets/d/1qAuw2ebWPJmcy_gl4Qf48GfmnSGLZumDfs62fpG2BGA/export?format=csv&gid=1219258954",
    ),
  GOOGLE_MAPS_API_KEY: z.string().optional(),
  META_ADS_ACCESS_TOKEN: z.string().optional(),
  META_ADS_ACCOUNT_ID: z.string().default(""),
  META_ADS_API_VERSION: z.string().default("v23.0"),
  META_ADS_CURRENCY: z.string().default("BRL"),
  META_ADS_TIMEZONE: z.string().default("America/Sao_Paulo"),
  META_ADS_INVOICE_SUMMARY_PATH: z.string().default(""),
  PROSPECTING_DAILY_TARGET: z.coerce.number().int().positive().default(5),
  PROSPECTING_SEARCH_PAGE_SIZE: z.coerce.number().int().min(1).max(10).default(10),
  PROSPECTING_SNAPSHOT_CACHE_HOURS: z.coerce.number().int().min(1).max(24 * 30).default(24 * 7),
  PROSPECTING_DETAIL_CACHE_HOURS: z.coerce.number().int().min(1).max(24 * 30).default(24 * 30),
  PROSPECTING_TEXT_SEARCH_DAILY_LIMIT: z.coerce.number().int().positive().default(125),
  PROSPECTING_TEXT_SEARCH_MONTHLY_LIMIT: z.coerce.number().int().positive().default(4000),
  PROSPECTING_PLACE_DETAILS_DAILY_LIMIT: z.coerce.number().int().positive().default(25),
  PROSPECTING_PLACE_DETAILS_MONTHLY_LIMIT: z.coerce.number().int().positive().default(800),
  PROSPECTING_TIMEZONE: z.string().default("America/Sao_Paulo"),
  EVOLUTION_PROCESS_GROUP_MESSAGES: z
    .enum(["true", "false"])
    .default("false")
    .transform((value) => value === "true"),
  // Alerta diario de "Saida da Base": detecta quem virou INATIVO (cruzou 90 dias
  // sem comprar) desde ontem e avisa num grupo de WhatsApp, uma mensagem por
  // cliente. Desligado por padrao para nao disparar no grupo sem querer — ligue
  // OFFBOARDING_ALERT_ENABLED=true e defina OFFBOARDING_ALERT_GROUP_JID.
  OFFBOARDING_ALERT_ENABLED: z
    .enum(["true", "false"])
    .default("false")
    .transform((value) => value === "true"),
  OFFBOARDING_ALERT_GROUP_JID: z.string().default("120363425564890886@g.us"),
  OFFBOARDING_ALERT_HOUR: z.coerce.number().int().min(0).max(23).default(8),
  OFFBOARDING_ALERT_TIMEZONE: z.string().default("America/Sao_Paulo"),
  // Instancia de WhatsApp que envia o alerta. Vazio = usa a instancia padrao
  // (is_default) ativa do banco, qualquer provedor (UAZAPI/Evolution). Preencha
  // com o id de uma whatsapp_instances para fixar um remetente especifico.
  OFFBOARDING_ALERT_INSTANCE_ID: z.string().default(""),
  // Alerta de cobranca (financeiro): uma vez por semana, no dia/horario abaixo,
  // manda ao grupo o relatorio geral. Alertas pontuais nao nascem da simples
  // reimportacao da planilha: sao avaliados por pedido recebido da Olist e
  // mostram somente o cliente afetado. Desligado por padrao — ligue
  // BILLING_ALERT_ENABLED=true e defina BILLING_ALERT_GROUP_JID.
  BILLING_ALERT_ENABLED: z
    .enum(["true", "false"])
    .default("false")
    .transform((value) => value === "true"),
  // Grupo dos alertas de COBRANCA (passou do prazo / do credito). Vazio = nao envia.
  BILLING_ALERT_GROUP_JID: z.string().default(""),
  // 0=domingo, 1=segunda, ... 6=sabado.
  BILLING_ALERT_WEEKDAY: z.coerce.number().int().min(0).max(6).default(1),
  BILLING_ALERT_HOUR: z.coerce.number().int().min(0).max(23).default(9),
  BILLING_ALERT_TIMEZONE: z.string().default("America/Sao_Paulo"),
  // Quem envia: id da whatsapp_instances OU nome da instancia. "Lili" = Lili
  // Assistente, que esta no grupo "XP - CRM Financeiro".
  BILLING_ALERT_INSTANCE_ID: z.string().default("Lili"),
  BILLING_ALERT_NEAR_LIMIT_PERCENT: z.coerce.number().min(1).max(100).default(80),
  // Legado: mantido para nao quebrar ambientes antigos. A planilha nao dispara
  // mais alertas; o aviso individual e acionado pelo pedido da Olist.
  BILLING_ALERT_INSTANT_ENABLED: z
    .enum(["true", "false"])
    .default("false")
    .transform((value) => value === "true"),
  BILLING_ALERT_INSTANT_UNTIL_HOUR: z.coerce.number().int().min(0).max(23).default(20),
  // Numero para marcar (@) cada vendedora no grupo, quando nao for o da
  // instancia dela no CRM. Formato: "Thais=5511999999999;Suelen=5511888888888".
  BILLING_ALERT_SELLER_PHONES: z.string().default(""),
  // Cobrar tambem quem deve e NAO tem credito cadastrado (nem CREDITO nem
  // CREDITO INTERNO), qualquer valor a partir de BILLING_ALERT_NO_CREDIT_MIN_DEBT
  // (padrao R$ 1), do maior para o menor.
  BILLING_ALERT_NO_CREDIT_ENABLED: z
    .enum(["true", "false"])
    // Regra operacional: proposta/pedido so entra no alerta de credito quando
    // o cliente possui algum limite aprovado. Manter desligado por padrao evita
    // inundar o grupo com qualquer saldo de clientes sem credito cadastrado.
    .default("false")
    .transform((value) => value === "true"),
  BILLING_ALERT_NO_CREDIT_MIN_DEBT: z.coerce.number().min(0).default(1),
  // Aviso no grupo do financeiro quando alguem altera credito, credito interno
  // ou prazo de um cliente pelo CRM. Padrao: grupo "XP - CRM Financeiro".
  CREDIT_CHANGE_ALERT_ENABLED: z
    .enum(["true", "false"])
    .default("true")
    .transform((value) => value === "true"),
  CREDIT_CHANGE_ALERT_GROUP_JID: z.string().default("120363410602450990@g.us"),
  // Automacao de carteira ("regua de relacionamento"): manda o template do estagio
  // direto pro cliente quando ele cruza Atencao 1/2, Inativo, Inativo +30. Comeca
  // DESLIGADA. Mesmo ligada, LIFECYCLE_SIMULATION_ONLY=true so registra o que
  // MANDARIA (sem enviar) — fase de validacao antes do disparo real.
  LIFECYCLE_AUTOMATION_ENABLED: z
    .enum(["true", "false"])
    .default("false")
    .transform((value) => value === "true"),
  LIFECYCLE_SIMULATION_ONLY: z
    .enum(["true", "false"])
    .default("true")
    .transform((value) => value === "true"),
  LIFECYCLE_AUTOMATION_HOUR: z.coerce.number().int().min(0).max(23).default(9),
  LIFECYCLE_AUTOMATION_TIMEZONE: z.string().default("America/Sao_Paulo"),
  // Instancia de WhatsApp que envia ao cliente (mesma logica do offboarding).
  LIFECYCLE_AUTOMATION_INSTANCE_ID: z.string().default(""),
  // Grupo (ou numero) que recebe o aviso de handoff quando um cliente responde ao
  // follow-up — para uma vendedora assumir. Vazio = botao de avisar fica inativo.
  LIFECYCLE_HANDOFF_GROUP_JID: z.string().default(""),
});

export const env = envSchema.parse(process.env);

export const webOrigins = env.WEB_ORIGIN.split(",")
  .map((value) => value.trim().replace(/\/+$/, ""))
  .filter(Boolean);

export const historicalFiles = env.HISTORICAL_FILES.split(";")
  .map((value) => value.trim())
  .filter(Boolean);
