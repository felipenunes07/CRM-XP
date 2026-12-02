# Trocas: lançamentos em linhas e conferência da origem

Fábrica, créditos, entregas e destinos usam tabelas para consultar os registros. Os lançamentos operacionais e técnicos permitem preparar várias linhas, salvar cada uma e acompanhar quais foram confirmadas. A triagem mantém sua tabela com salvamento atômico próprio.

Cada movimento continua passando pelo comando existente da API. Quantidades, vínculo ao parecer/entrada, permissões, versão do protocolo e referências documentais são validados no servidor. As linhas operacionais são independentes: uma falha não desfaz as linhas já confirmadas.

Os rascunhos são guardados na sessão do navegador, por conta, protocolo e operação. Antes de enviar, a referência e o conteúdo exato do comando são persistidos. Se a resposta se perder, **Verificar registro** repete o mesmo comando. Um conflito exige atualizar o protocolo mantendo os rascunhos e conferir a linha antes de salvar novamente.

## Responsabilidades

- Isis acompanha recebimento, fábrica, atendimento, destino físico e entrega; tarefas e prazos permanecem na tabela de responsabilidades.
- Técnicos registram triagem e trabalhos atribuídos. Reteste, recondicionamento e confirmação física continuam distintos.
- O financeiro autorizado confere cálculo, autorização, carteira, uso e conciliação. Isis e técnicos não recebem permissão financeira por causa da mudança de interface.
- WhatsApp permanece fora desta implantação.

## Fonte e migração

O arquivo `/DEFEITOS - XP/坏品表 PLANILHA DEFEITOS 2026.xlsx` continua sendo consultado durante a transição. A versão `66197f16079fcf6964371`, modificada em 1 de dezembro de 2026, foi comparada com a importação ativa por conteúdo, além das contagens.

| Origem | Conferência |
| --- | --- |
| DEFEITOS | 48.733 linhas, incluindo posição, conteúdo original e ocorrência de duplicatas |
| Recondicionado, Estoque Defeitos e CHINA | 2.052 linhas de controles internos preservadas |
| OUT | 145.800 pares cliente/SKU no índice de preços |
| SISTEMA | 2.430 SKUs do catálogo |
| VL AUTO | 33 linhas de motivos; 31 regras distintas, com duas repetições idênticas |
| Inativo | 270 equivalências de SKU |

A conferência de valores compara a fórmula de média ponderada e o arredondamento com uma implementação independente: 145.574 pares calculáveis sem diferença; 226 permanecem sem preço utilizável. A importação repetida em banco isolado não criou duplicatas, protocolos, créditos ou estoque.

**Importação íntegra e corte operacional são conferências diferentes.** Na auditoria de 2 de dezembro, as 48.733 linhas ainda aguardavam classificação ou vínculo. Elas ficam visíveis na tabela da migração. Não se criam entrega, crédito liquidado ou entrada de estoque apenas a partir de uma marcação antiga. O corte continua bloqueado até conferir as linhas e divergências; a autoridade permanece em paralelo.

## Verificação reproduzível

- `scripts/audit-return-workbook-import.mjs origem.xlsx esperado.json`: calcula assinaturas por conteúdo; `auditActiveImport` compara a revisão ativa em uma transação somente leitura.
- `scripts/verify-return-workbook-rules.mjs`: compara a fórmula e os preços com o cálculo independente.
- `scripts/verify-return-workbook-database.mjs`: importa duas vezes no banco local isolado e confere contagens e saldos.
- `scripts/verify-returns-command-rows.cjs`: várias linhas, resposta perdida, recarga, repetição sem duplicidade, concorrência e largura em celular.
- Jornadas `verify-returns-guided`, `complete`, `operations` e `worksheet`: recebimento até encerramento, lote de dois clientes, decisões e entregas parciais, créditos separados, reteste, recuperação, estoque, cancelamento e conciliação.

Os testes que geram fatos recusam endereços de produção. A conferência publicada usa leituras e contas reais, sem criar mercadoria ou movimentação financeira fictícia.
