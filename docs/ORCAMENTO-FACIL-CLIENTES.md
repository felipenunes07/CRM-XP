# Orçamento Fácil: clientes e tabelas

A área **Clientes → Orçamento Fácil** (`/clientes/orcamento-facil`) lista os cadastros do catálogo, com nome, loja, contatos, confirmação, endereço, CL e tabela. Há busca, filtro de cadastros sem CL e paginação.

Quem tem `commercial.customers.view` pode consultar. Para alterar tabela/CL, o backend exige também `commercial.manage` e papel ADMIN ou MANAGER. A lista de clientes existentes do CRM não recebe cadastros fictícios: as contas do catálogo aparecem na nova área e são vinculadas manualmente a um CL real.

## Configuração

Quando o CRM já usa o projeto Supabase do catálogo e tem `SUPABASE_SERVICE_ROLE_KEY` configurada, a API reutiliza essa conexão. Para conectar a partir de outro projeto, configurar o par abaixo no servidor da API:

```dotenv
CATALOG_SUPABASE_URL=https://gxvxgpwdgkeskttasrfz.supabase.co
CATALOG_SUPABASE_SERVICE_ROLE_KEY=
```

A chave deve pertencer ao projeto do catálogo e permanecer somente no servidor. A autenticação da equipe CRM continua usando as variáveis Supabase existentes. Sem integração configurada, a tela apresenta uma mensagem de indisponibilidade, sem simular uma lista vazia.

Aplicar primeiro a migração e configurar Auth conforme `docs/LOGIN-E-TABELAS-CRM.md` no repositório `felipenunes07/orcamento-rapido-catalogo-xp`. Aplicar a migração somente no projeto Supabase do catálogo.

## Operação

1. O cliente se cadastra com e-mail ou telefone e senha, e avisa a equipe.
2. Localizar por nome, loja, e-mail ou telefone. Antes de vincular ou liberar a primeira tabela diferenciada, conferir o contato por um canal que a XP já conhece e marcar a confirmação na tela.
3. Clicar **Vincular** ou **Editar**, buscar por nome, CL, telefone ou e-mail e selecionar o cadastro correto. **Fixar tabela** aplica +1 a +5 manualmente. **Fidelidade automática** usa a faixa alcançada pelo cliente vinculado.
4. Salvar. O servidor valida o CL, registra o operador e exige a versão que a tela leu. Se outro operador alterar a conta, atualizar a lista antes de tentar novamente.
5. A tabela chega ao cliente logado em até 30 segundos ou ao voltar à janela do catálogo. É possível retornar ao Mais 5 a qualquer momento. Itens sem valor na coluna escolhida conservam o preço normal; peças com promoção conservam o preço promocional.

`GET /api/catalog-customers?search=&unlinked=false&page=1` retorna páginas de 50. `PATCH /api/catalog-customers/:id` recebe `priceTier` (inteiro 1..5), `customerCode` (código existente ou null) e `updatedAt` (versão retornada na consulta). O operador é obtido da autenticação do CRM, nunca do corpo enviado.

A aba **Regras comerciais** permite escolher o período, preencher faixas de faturamento e simular a tabela de um cliente antes de ativar. A configuração inicial fica desativada e sem faixas. São consideradas vendas concluídas do histórico e pedidos enviados do Olist. Registros sobrepostos contam uma vez e pedidos cancelados, em aberto ou futuros ficam de fora.

Depois da conferência do contato, o vínculo fica associado ao identificador interno do cliente e libera até oito compras recentes. Vínculos antigos sem esse identificador precisam de uma nova conferência. Alterar ou remover o vínculo invalida o acesso anterior ao histórico.

## Validação

- `npm run build -w @olist-crm/web`
- `npm run build -w @olist-crm/api`
- `npm run test -w @olist-crm/api -- src/modules/crm/catalogCustomerRoutes.test.ts src/modules/crm/catalogCustomerService.test.ts src/modules/crm/catalogLoyaltyService.test.ts`
- `npm run test -w @olist-crm/web -- src/lib/navigationPermissions.test.ts`

Os testes verificam regras por centavo, permissão para salvar, conflito de versão, autenticação separada e isolamento de pedidos. O CRM executa a migração de regras na inicialização. A migração que registra o vínculo verificado deve ser aplicada no Supabase do catálogo antes do deploy da API.
