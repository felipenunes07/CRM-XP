# Conciliação do histórico de trocas

A migração organiza o histórico da planilha DEFEITOS no CRM e compara seus lançamentos com os documentos financeiros existentes. Não transforma o histórico em novas peças, estoque, créditos ou entregas. A autoridade continua paralela durante o treinamento; a planilha do Dropbox continua sendo lida.

## Para Isis

1. Abra **Trocas → Mais opções → Histórico importado**. O quadro **Conferências da Isis** mostra os documentos pendentes. Detalhes e atualização ficam recolhidos em **Detalhes da importação**.
2. Trabalhe na **Conferências da Isis**. Cada grupo reúne as linhas pendentes de um documento; o motivo explica o que precisa ser comprovado.
3. Clique **Conferir** e examine as linhas da origem. Se existir atendimento operacional correspondente, selecione um protocolo do mesmo cliente. Caso contrário, só confirme como histórico depois de conferir a documentação.
4. Preencha **Conclusão** e **Comprovante ou referência**, depois clique **Salvar conferência**. Salvar a conferência organiza o histórico; não confirma teste, pagamento ou entrega física. Essas operações usam as etapas normais do protocolo.
5. As linhas **Em espera automática** são comparadas novamente automaticamente. Elas não entram na fila humana enquanto a origem financeira estiver anterior ao lançamento.

Os técnicos continuam trabalhando nas peças e testes atribuídos a eles. A conferência documental pertence à coordenação/logística; técnicos não podem aprovar esses grupos nem consultar a evidência financeira restrita.

## Regras automáticas

- Linhas vazias com fórmulas são identificadas separadamente e preservadas por impressão digital e ocorrência.
- Um documento financeiro só é associado com cliente, data e valor exato em centavos, tipo de pagamento de troca conhecido e correspondência única. Ambiguidade segue para conferência.
- A origem e sua contrapartida USED podem apontar para o mesmo pagamento. Documentos de origem distintos não reutilizam automaticamente esse pagamento.
- Um protocolo operacional só é vinculado automaticamente quando há referência explícita TR, mesmo cliente e quantidades por SKU compatíveis com peças já identificadas. Similaridade de nome ou data não basta.
- Movimentos históricos assinados permanecem históricos. Contrapartidas de bateria só são reconhecidas se a conta de baterias daquele cliente fechar exatamente em zero com sua origem documentada.
- Notas de análise técnica, identidade ausente, divergências e documentos financeiros sem comprovação suficiente ficam para conferência.
- Novos documentos que deixam saldo aberto após a parte já compensada da conta permanecem pendentes. Se forem posteriores ao arquivo financeiro, aguardam atualização automática; quando o financeiro alcançar a data e faltar contrapartida, seguem para conferência. O histórico anterior já compensado não é reaberto por esse novo lançamento.
- Toda decisão registra regra, origem e evidência. A repetição da mesma comparação não duplica decisões ou operações. Mudanças relevantes preservam a decisão anterior para auditoria.
- A origem de trocas é consultada a cada dois minutos; a fonte financeira é atualizada em processo separado, conforme o intervalo financeiro configurado (padrão cinco minutos), e dispara nova conciliação. Falhas conservam a última leitura válida.

## Provas reproduzíveis

- `scripts/verify-return-legacy-migration.mjs`: importa cópia isolada dos dados, executa a conciliação duas vezes e compara conteúdo bruto, quantidades, valores, financeiro e operações antes/depois. Só aceita banco local de teste.
- `scripts/verify-return-migration-ui.cjs`: navega na fila, verifica filtro por grupo, simula uma conferência na cópia local e verifica que operações e valores financeiros continuam intactos; inclui tela móvel.
- Testes da API cobrem correspondência única, valores exatos, vínculos explícitos, duplicidades de origem, permissões, concorrência, reexecução e preservação do histórico.
- `scripts/verify-return-migration-prefix.mjs`: garante que as migrações já publicadas não foram alteradas.

Conciliação documental não comprova encerramento físico dos casos antigos. As exceções precisam de evidência; o CRM não inventa uma entrega ou pagamento para esvaziar a fila.
