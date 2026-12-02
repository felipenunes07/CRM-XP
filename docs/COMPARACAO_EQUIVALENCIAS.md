# Equivalência na comparação de preços

A comparação usa XP +0, calculado uma vez a partir do catálogo de estoque +5. A revisão de equivalências não muda a base de preço nem os arquivos recebidos dos fornecedores.

## Filtros e atualização dos preços

Os botões Todas, Telas, Baterias, Dock de carga e Outras peças separam a tabela do fornecedor. Os contadores de situação e de motivos sem equivalência respeitam o tipo e a busca selecionados. O Excel exporta os mesmos produtos filtrados.

**Atualizar preços XP** faz uma nova consulta ao catálogo atual e recalcula os valores XP +0, estoque, diferenças e filtros. A consulta não usa cache HTTP e a página consulta novamente quando é aberta. A versão histórica e os preços recebidos do concorrente são preservados; a última consulta XP fica visível na tela e no Excel. Durante uma atualização ou após erro na consulta, a exportação fica desabilitada até a nova leitura bem-sucedida.

O teste `node scripts/verify-price-comparison-controls.mjs` executa a página real em Chrome headless com autenticação e respostas de API isoladas: filtra as categorias, abre uma versão antiga, muda o valor XP recebido, atualiza e confere o Excel baixado. Também verifica falha/repetição da consulta e a disposição em tela de celular, sem gravar dados de negócio.

## Regras de equivalência

Normalizar apenas diferenças de escrita que não mudam o modelo: REDMI13C/REDMI 13C, G7PLAY/G7 PLAY, letras de cor `(P)黑`, `(B)白`, `(A)蓝`, medidas de tela e nomes comerciais. C/R e C/A significam com aro; S/R e S/A significam sem aro. Manter as diferenças de aro, versão 4G/5G, J5/J5 Prime e Mi A3/Redmi A3. Uma variante explícita 4G/5G também vale para uma repetição do mesmo modelo sem rede no nome.

Em baterias, priorizar referências compatíveis. Abreviações Samsung como BA515/A715/G965 correspondem à referência completa quando o núcleo do código coincide; dois sufixos completos diferentes continuam separados. T39 e T44 são abreviações das referências LG BL-T39 e BL-T44. O cadastro XP contém os erros de escrita confirmados EB-BAA505ABU, EB-A315ABY e BT-T51; a normalização corrige essas formas para a comparação. Não interpretar números de modelo de celular como A107 no meio de uma lista de compatibilidade como se fossem outra referência de bateria.

Touch de iPad não é frontal de iPhone. Célula de bateria sem flex não é bateria completa. Um anúncio com duas marcas contraditórias exige revisão. Quando o modelo existe, mas os códigos explícitos de bateria divergem, mostrar **Revisar código da bateria**; não apresentar esse caso como falta de estoque.

A auditoria de 01/12/2026 usa uma captura dos dados efetivamente servidos pelo CRM: 1.037 ofertas FFF e 276 LZH, além de 2.430 itens XP. Antes: FFF tinha 338 ofertas sem equivalência e LZH tinha 134. Depois: 232 e 118, respectivamente. Foram recuperadas 125 ofertas antes sem vínculo (108 FFF e 17 LZH); três vínculos anteriores foram separados para revisão por tipo de peça, marca contraditória ou código divergente. Contagem inclui equivalentes sem estoque.

Repetir sobre a mesma captura:

```powershell
node scripts/review-price-equivalences.mjs captura.json antes.json
# Após uma alteração no comparador:
node scripts/review-price-equivalences.mjs captura.json depois.json antes.json
```

A captura contém `capturedAt`, `catalog` (snapshot e itens XP) e `snapshots` (fornecedor e versão recebida). O relatório preserva cada oferta, os candidatos, os motivos sem vínculo, os vínculos adicionados/removidos e os IDs das versões. Antes/depois só são comparados quando a captura e as versões são idênticas. Sugestões de texto/código no relatório servem para inspeção; não criam vínculos aproximados automaticamente.
