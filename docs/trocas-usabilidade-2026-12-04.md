# Trocas: lançamento e próxima ação

O lançamento de peças tinha onze colunas e os formulários de movimentos exigiam rolagem lateral. O cabeçalho e as explicações deixavam a primeira peça fora da tela em 1366×768.

A tabela principal agora mostra peça, quantidade, fábrica/selo e resultado. SKU, aro, cor e motivos padronizados continuam nos detalhes da linha. A identificação sugere produtos ao digitar e prioriza compras do cliente do protocolo. Escolher uma sugestão não confirma garantia, teste, quantidade nem crédito.

O atendimento destaca a fase e o responsável atual. Outras etapas e o histórico ficam disponíveis em consultas recolhidas. Os formulários de movimentos usam campos verticais, preservando os rascunhos, identificadores de requisição e controle de versão existentes. Salvar um registro não abre outro formulário vazio.

Na fábrica, preparar o envio, confirmar a saída, registrar o parecer e conferir o retorno aparecem conforme os registros existentes. O retorno original pode anteceder o parecer; uma reposição do estoque pode existir sem envio à fábrica. As ações secundárias continuam disponíveis para recuperar rascunhos. A validação de cada movimento permanece no servidor.

## Verificação reproduzível

Use somente PostgreSQL e URLs locais de teste com `scripts/preview-returns.mts`.

- `scripts/verify-returns-intuitive.cjs`: autocomplete por cliente, escolha pelo teclado, rascunho, primeira peça visível em 1366×768, sequência da fábrica, retorno antes do parecer, formulário sem rolagem lateral e celular.
- `scripts/verify-returns-complete.cjs`: lote com dois clientes, retorno parcial, créditos independentes de cliente e fornecedor, retirada/despacho, custódia e encerramento bloqueado até quitar as pendências.
- `scripts/verify-returns-command-rows.cjs`: resposta perdida, repetição da mesma requisição, atualização concorrente e preservação do segundo rascunho sem duplicar fatos.
- Integração de `returnService.integration.test.ts`: catálogo por cliente, fontes de venda e aliases, clientes corrigidos sem misturar compras, compras canceladas/inválidas, permissões e ausência de efeitos financeiros na consulta.
- Testes de `returnWorksheet`, `returnIdentification`, `returnFactoryView`, `ReturnWorkSummary` e `ReturnNativePanel`.
- Builds de API/web e `scripts/verify-return-migration-prefix.mjs`. Nenhuma migração adicionada.

Os testes de operações completas criam dados fictícios exclusivamente no ambiente isolado. A conferência em produção usa consultas e navegação sem salvar lançamentos de teste.

A consulta de sugestões restringe os códigos de origem antes de aplicar a identidade corrigida do cliente e reutiliza as vendas filtradas. A comparação somente de leitura em produção confirmou as mesmas sugestões em cinco pares de consultas.
