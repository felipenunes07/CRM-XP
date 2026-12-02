# Tabelas de baterias LZH / MEGAFOX

O fornecedor é **LZH**, conforme identificação do usuário. O nome MEGAFOX vem da planilha original. A referência `11月30日` significa 30/11; o arquivo não declara o ano da tabela. A captura no CRM tem a data efetiva da importação.

O importador reconhece a assinatura `MEGAFOX Bateria` em A1 e os títulos MI, MOTO e SANSUNG em E2, I2 e M2. Cada bloco é independente: A:C, E:G, I:K e M:O. As colunas intermediárias ficam vazias. Produtos começam na linha 3. Não tratar cada linha física como um único produto.

- No primeiro bloco, iPhones começam sem título; o modelo fica em A e o preço em C. Modelos numéricos (11, 13 etc.) são texto de modelo, não preço.
- Cabeçalhos INFINIX, LG e NOKIA mudam a marca do primeiro bloco. Registros BLP nesse bloco são da família REALME, apesar do cabeçalho REDEMI; há modelos explicitamente escritos Realme na própria fonte.
- `(BT)... Sem mensagem` identifica outra oferta de iPhone. Preservar `[SEM MENSAGEM]` no nome; não fundir com a oferta convencional nem afirmar que a bateria XP tem essa característica.
- Manter códigos em campo separado do modelo. Códigos iguais podem ter preços diferentes; preservar as ofertas e a célula original de cada uma.
- Não inventar preço, qualidade ou compatibilidade. Descrições duvidosas permanecem como recebidas. O código BL-49JX no bloco MI fica sem marca inferida.
- Na comparação de baterias, priorizar código idêntico e marca compatível. Dois códigos explícitos diferentes não são equivalentes só por compartilhar o celular. Sem código, usar modelo e variante; PRIME faz parte do modelo da bateria.
- A comparação usa a tabela **XP +0**: o catálogo recebido do estoque está na tabela +5, então remover R$ 5 uma única vez na entrada da comparação. Tela, filtros, diferenças e Excel usam esse mesmo valor. Exemplo BL270: estoque 46, comparação 41, LZH 38, diferença 3. A transformação pertence à comparação e não altera a fonte do estoque nem as tabelas dos concorrentes.

Arquivo recebido em 01/12/2026: 276 ofertas com preço (72 + 80 + 49 + 75 nos quatro blocos). Controle de soma dos preços unitários: 13.785; é uma conferência de extração, não um valor de estoque ou compra. M85:O85 tem EB-BA530ABE / A530 sem preço e não é importado. BL-49JX tem preços 41 e 43; EB-BA336ABY tem 45 e 38. Esses valores são preservados.

Para conferir outra tabela neste padrão, execute com Node 24 ou `tsx`:

```powershell
node scripts/prepare-lzh-batteries.mjs 'caminho/tabela.xlsx' 'diretorio-de-auditoria'
```

O script compara contagem, soma e cada célula de preço com as ofertas preparadas. A regra de leitura mora em `packages/shared/src/lzhBatteryPrices.ts` e é usada pelo importador normal do CRM. O original é mantido no histórico do fornecedor.
