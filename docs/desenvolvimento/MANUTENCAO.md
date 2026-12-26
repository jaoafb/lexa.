# Manutenção do Lexa

A biblioteca reúne 117 legislações federais (13 coleções originais com PDFs arquivados + 13 códigos, 16 estatutos e 75 leis/decretos federais incorporados diretamente via HTML oficial do Planalto), com Constituição e ADCT, além de súmulas vinculantes do STF e das Emendas Constitucionais nº 1–141. Veja o [acervo no guia de consulta](../consulta/GUIA-DE-CONSULTA.md#acervo).

O fluxo corrente de redações anteriores está em [HTML simples](../redacoes-anteriores/REDACOES-ANTERIORES-SIMPLES.md); as responsabilidades das pastas e a preservação externa estão em [Estrutura](ESTRUTURA.md).

Os comandos abaixo devem ser executados na raiz do repositório. Para uma apresentação do site, veja o [README principal](../../README.md).

## Executar e validar

Use Node.js 22 ou superior, sem dependências npm:

```sh
npm start
npm test
```

O servidor usa a porta 3000 (`PORT` permite substituí-la). `npm run build` gera um shell `dist/index.html` com CSS, JavaScript e metadados, `dist/catalog.json` e arquivos `dist/data/<id>.<sha256>.json` por norma e para o histórico. Os textos não ficam no HTML. Sirva o diretório completo por HTTP; uma prévia com somente `index.html` não funciona para leitura. Os PDFs de origem estão disponíveis quando o site é servido completo; não são incorporados ao HTML.

Edite o HTML-base em `src/index.html`, os estilos em `src/styles.css`, o catálogo em `src/catalog.js`, a busca em `src/data.js` e o carregamento em `src/loading.js` e o comportamento em `src/app.js`. `npm start` e `npm run dev` também geram o HTML antes de iniciar. O código usa fontes locais.

## Conteúdo e proveniência

Os PDFs fornecidos pelo usuário estão preservados em `sources/`. `sources/manifest.json` registra o nome original, número de páginas, data de importação e SHA-256 de cada documento. `data/archive/legislation.js` preserva a extração dos PDFs. `data/official/legislation.js` recebe as edições extraídas das fontes oficiais, depois de geradas e mescladas por proposta revisada; quando existe uma edição oficial para uma legislação, o leitor a utiliza. `sources/official-manifest.json`, quando gerado, registra a procedência dessas edições. `sources/import-report.json` registra a cobertura e possíveis linhas sem atribuição; a importação falha quando há números-base ausentes ou linhas não atribuídas.

Os PDFs de referência dos cinco códigos foram impressos do Planalto em 15/10/2026. O PDF da Constituição é a 69ª edição da Câmara (2026), até a EC 138/2025. Essas referências continuam arquivadas. Nas edições HTML incorporadas por revisão, o leitor informa a página oficial, a data de coleta e o hash do texto extraído. **Nenhuma dessas datas certifica a redação vigente ou o início dos efeitos de uma alteração.** Constituição e ADCT permanecem separados; o importador não mistura as emendas ou os tratados anexos aos artigos constitucionais.

A extração preserva parágrafos, incisos, alíneas, notas de alterações e redações riscadas nos dados de origem. A consulta principal filtra os trechos riscados; o painel de Redações anteriores é independente do Histórico de versões. Artigos com letras têm identificadores próprios, inclusive sufixos como `359-M-A`. Revogações agrupadas são mantidas como no documento: buscar o art. 55 do CTN abre a referência aos arts. 52 a 58, sem inventar uma redação para cada dispositivo revogado.

Nas edições PDF, o leitor informa o arquivo e a página inicial; nas edições oficiais HTML, informa fonte e data da coleta, com referências internas ao bloco original para rastreabilidade. Houve validação automatizada e conferência de casos representativos; **não houve revisão jurídica integral nem comparação com alterações posteriores aos PDFs**. A presença de notas de vigência no arquivo não significa que o sistema tenha calculado automaticamente seus efeitos.

## Navegação

- Busca por expressão, sem distinção de acentos, ou número (`186`, `Art. 1.022`, `54-A`).
- Links diretos: `#/civil/186`, `#/cpc/1022`, `#/cf/5`, `#/cf/adct-1`.
- Índice de capítulos, leitura em grupos de 15 entradas e navegação anterior/próxima.
- Constituição e ADCT com buscas separadas. `ADCT 1` também busca diretamente no ADCT.
- Destaque de resultados, tamanho da fonte e tema escuro.
- Favoritos armazenados somente no navegador atual, acessíveis pela página “Favoritos” e pelo filtro “Somente favoritos”.
- Página “Atualizações” (`#/atualizacoes`), com registros por legislação, filtros por artigo e comparação lado a lado. O verde destaca diferenças na versão coletada; o rosa, na anterior. Riscados já existentes na fonte continuam riscados.

O histórico persistente é gerado em `data/history/legislation.js` junto com cada proposta de textos oficiais. O primeiro registro estabelece uma referência inicial, sem tratar a conversão de PDFs para HTML como mudança legislativa. As versões seguintes guardam os textos anterior e novo dos artigos modificados. Mudanças apenas de espaços ou quebras de parágrafo não contam como alteração de artigo. Ausência de artigo, adição de texto e alteração de redação são descrições da comparação, não decisões sobre revogação ou vigência. A página não usa dados fictícios para preencher o histórico inicial.

## Reimportação e manutenção

A conferência diária compara a edição publicada com as fontes da Câmara. A preparação de propostas pela fonte antiga do Planalto é manual. Veja o [monitor das legislações](../../monitor/README.md). O procedimento a seguir reconstrói a base PDF arquivada em `data/archive/`. O leitor continua usando as edições HTML incorporadas em `data/official/legislation.js` quando disponíveis.

1. Obtenha nova edição consolidada em fonte oficial. Confirme sua data de referência e guarde a versão anterior em histórico de Git ou armazenamento versionado antes da substituição.
2. Compare os arquivos e as alterações de redação. A Constituição desta importação tem limites de páginas específicos (texto constitucional nas páginas PDF 8–142 e ADCT nas páginas 143–193). Antes de importar outra edição, revise esses limites, o ano, a referência às emendas e os números finais em `scripts/import_pdfs.py`. Não reutilize os metadados antigos em outra edição.
3. Substitua os PDFs correspondentes em `sources/` e atualize os metadados do importador. Os nomes internos são `civil.pdf`, `penal.pdf`, `cpc.pdf`, `cdc.pdf`, `ctn.pdf`, `cf.pdf`.
4. Em ambiente Python com PyMuPDF, execute:

```sh
python3 -m venv /tmp/lexa-import-venv
/tmp/lexa-import-venv/bin/pip install -r scripts/requirements-import.txt
/tmp/lexa-import-venv/bin/python scripts/import_pdfs.py
npm test
npm run build
```

5. Revise o relatório, o diff dos textos, as redações riscadas, as regras de vigência e a interface antes de publicar. Falhas de validação bloqueiam a importação; não remova essas verificações apenas para aceitar uma nova edição.

Na preparação manual de uma proposta, `scripts/import_official.py` converte as capturas validadas para o leitor. O workflow gera os testes e a prévia. As mudanças entram no acervo após revisão e merge. Veja [como preparar e revisar uma proposta](../../monitor/README.md#preparação-de-propostas-pela-fonte-antiga-manual).

### Súmulas vinculantes do STF

A biblioteca inclui uma coleção própria em `#/sv`, com links como `#/sv/13`, busca por `SV 13`, `Súmula Vinculante 13` ou expressão, favoritos e navegação por intervalos. O enunciado aparece primeiro; precedentes, jurisprudência e observações ficam em uma seção expansível. A busca também alcança esse material de aplicação.

A fonte desta importação é **somente** `sources/Sumulas_Vinculantes_STF_Completo.pdf`, com 236 páginas e 63 entradas numeradas de 1 a 63. O PDF declara consulta em 16/10/2026; isso não equivale a uma conferência ao vivo pelo importador. A SV 9 permanece identificada como cancelada e a SV 30 como pendente de publicação, conforme o documento. O arquivo `revsum.pdf` foi descartado e não integra esta base.

`python3 scripts/import_sumulas.py` reconstrói `data/archive/sumulas.js` usando PyMuPDF (mesma dependência de `scripts/requirements-import.txt`). O processo valida o SHA-256 registrado em `sources/sumulas-manifest.json`, a numeração, os cabeçalhos e os links individuais do STF. Uma nova edição exige revisão do manifesto e das regras de extração; não substitua a fonte apenas para iniciar o site.

A consulta automática das súmulas está **pausada** por decisão do mantenedor, após falhas de acesso ao STF. O arquivo de workflow mantém somente a execução manual para diagnóstico futuro. Não há agenda nem execução por push para as súmulas. A coleção permanece baseada no PDF fornecido e deve ser revista ao receber nova edição. A conferência diária das legislações pela Câmara funciona separadamente.

## Publicar no GitHub Pages

O repositório público inclui o workflow **Publicar Lexa no GitHub Pages**, que testa e publica cada mudança incorporada na `main`. Pull requests em rascunho dos monitores não são publicados até serem revisados e mesclados.

1. Em **Settings → Pages → Build and deployment → Source**, escolha **GitHub Actions**.
2. Em **Actions → Publicar Lexa no GitHub Pages**, execute **Run workflow** na `main` se não houver uma execução em andamento após a ativação.
3. A etapa de publicação informa o endereço real do site; para o nome atual do repositório, o endereço esperado é `https://pajaao.github.io/lexa./`.

`npm run build:pages` gera `dist/` com o shell HTML, catálogo, JSONs com hash, os ícones do site, `.nojekyll` e os PDFs arquivados. Somente esse pacote é enviado ao Pages; scripts de manutenção, capturas brutas, relatórios e arquivos Git não fazem parte da publicação. O pacote é gerado novamente a cada execução e não é versionado. Nenhum token pessoal é necessário: o workflow usa as permissões oficiais do GitHub Pages.

As rotas usam fragmentos, como `/lexa./#/civil/186` e `/lexa./#/sv/13`, e os PDFs usam caminhos relativos, funcionando tanto em uma subpasta do projeto quanto em um domínio próprio. Favoritos continuam locais ao navegador. A interface informa a fonte e a edição de cada base e traz um aviso de consulta no rodapé. A publicação não executa coletas de fontes na rede: falhas do Planalto ou do STF não impedem publicar uma versão já revisada e testada.

## Verificar os controles de leitura no navegador

Com Playwright para Python e Chromium disponíveis, execute `npm run build` e `python3 tests/browser/reading.py`. O teste usa `/usr/bin/chromium`, inicia um servidor local temporário e verifica fonte, espaçamento, foco, retomada, telas menores e armazenamento indisponível. É uma verificação adicional de interface; não consulta fontes jurídicas na rede.

Os ajustes de fonte e espaçamento são salvos em `lexa-reading`, e a última entrada consultada em `lexa-last-reading`, no armazenamento local do navegador. A retomada guarda a referência do artigo ou da súmula, sem sincronização entre aparelhos. O modo de foco dura somente durante a leitura atual.

## PWA e versões offline

`public/manifest.webmanifest` usa caminhos relativos para funcionar na subpasta do GitHub Pages e em um domínio próprio. Os ícones PNG de 192 e 512 pixels incluem uma variante com área segura para recorte. A instalação depende do suporte do navegador; o Safari usa o menu Compartilhar.

`src/pwa.js` registra o worker somente em contexto seguro, mostra o estado offline e oferece a ativação de uma versão pendente. `src/sw.js` é o modelo do service worker. O build calcula uma versão SHA-256 a partir do HTML, worker e recursos offline; cada atualização de textos também produz uma nova versão. Não edite `dist/sw.js` diretamente.

Ao voltar ao primeiro plano ou recuperar a conexão, o aplicativo solicita uma verificação, com intervalo mínimo de cinco minutos entre tentativas automáticas. Em **Sobre e ajustes → Instalar e usar offline**, **Verificar atualizações** permite uma tentativa manual sem aguardar esse intervalo. Pedidos simultâneos compartilham a mesma operação; o estado acessível distingue verificação, aplicativo atualizado, versão disponível e falha, inclusive na preparação dos arquivos. Uma versão disponível continua dependendo da confirmação em **Atualizar agora**. Essa verificação é do aplicativo, não uma consulta de vigência ou atualização das fontes jurídicas. `tests/browser/pwa_update_check.py` cobre o fluxo manual, a retomada simulada, frequência, falhas e preservação da leitura e dos dados.

Na primeira visita, o worker prepara o shell, o catálogo, o manifesto, os ícones e os módulos. Os dados consultados são guardados à medida que são carregados. **Preparar biblioteca completa offline** guarda todos os arquivos de normas, busca e histórico. Na atualização, o worker prepara a nova versão de acordo com os conteúdos já guardados. O build registra o SHA-256 de cada arquivo e o worker verifica os bytes antes de usar o cache. Arquivos imutáveis podem ser reutilizados de versões anteriores após nova verificação. Se a instalação falhar, a edição anterior continua ativa. Após a confirmação em **Atualizar agora**, o worker remove os caches anteriores do mesmo escopo e pode manter uma edição anterior enquanto outra aba estiver lendo. Favoritos e preferências ficam no armazenamento local do navegador.

Não são armazenados PDFs nem páginas externas. O worker intercepta somente navegação para a raiz do aplicativo ou `index.html` e os recursos explícitos do pacote, dentro do próprio escopo. A leitura offline não verifica alterações nas fontes oficiais nem certifica vigência. Em navegação privada, falta de espaço ou limpeza de dados, o armazenamento pode ficar indisponível.

Para validar o ciclo real do worker, com Playwright para Python e `/usr/bin/chromium`, execute `npm run build` e `python3 tests/browser/pwa.py`. O teste usa uma subpasta temporária, desconecta a rede, simula versões novas, um shell indisponível e JSON adulterado em atualização e em primeira instalação, e verifica a preservação das preferências e de caches de outros projetos e a ausência de download de JSONs inalterados. A instalação pela interface do sistema operacional deve ser conferida no dispositivo de destino.

## Hierarquia na leitura

`src/structure.js` organiza os caminhos já registrados em `sections[].title`, preservando ordem, identidades e separação entre Constituição e ADCT. O índice permite expandir os níveis e filtrar uma divisão com seus descendentes. A apresentação não acrescenta títulos ausentes na edição importada. No começo de cada página de leitura, a cadeia de divisões é exibida novamente para manter o contexto.

Os recuos dos parágrafos são classificados pelos marcadores existentes (§, parágrafo único, numerais romanos, letras e itens). O texto, os riscados e a numeração não são reescritos. A classificação é visual, não uma nova interpretação do conteúdo. Os precedentes das súmulas permanecem separados do enunciado.

`npm test` verifica a cobertura e a ordem da árvore. Com Playwright para Python e Chromium, `python3 tests/browser/structure.py` confere as coleções cadastradas, compara os parágrafos renderizados com a base e testa índice, filtros, busca, paginação, ADCT e telas menores.

## Favoritos e controles compactos

A rota `#/favoritos` reúne as marcações da chave existente `lexa-saved`, agrupadas por norma, sem migração de armazenamento. A busca aceita nome, expressão e referências como `Art. 186 CC` e `SV 13`. A remoção atualiza a mesma lista usada pelas estrelas e pelo filtro de favoritos de cada norma. Referências indisponíveis na edição atual permanecem identificadas na lista para conferência ou remoção pelo usuário.

Os controles de fonte e espaçamento ficam em um `details` chamado “Ajustes de leitura”, recolhido inicialmente em telas de até 700px. Um ResizeObserver ajusta a margem de rolagem dos artigos à altura real da barra, inclusive quando os ajustes estão abertos. Preferências continuam na mesma chave `lexa-reading`.

Com Playwright e Chromium, execute `python3 tests/browser/favorites.py` após gerar o pacote. O teste confere favoritos preexistentes, referências de CF/ADCT e súmulas, busca, remoção, persistência, estados vazios e controles em telas pequenas.

## Copiar texto e referência

O menu “Copiar” de cada entrada oferece texto com referência ou somente o link. `src/copy.js` mantém a ordem e o conteúdo dos parágrafos, a identidade CF/ADCT, intervalos de revogação agrupada e as situações registradas nas súmulas. O texto inclui edição, documento/páginas quando disponíveis, fonte oficial para conferência e link do Lexa. Nas súmulas, são copiados os parágrafos do enunciado, sem misturar precedentes ou notas de aplicação.

Como a área de transferência usa texto simples, cada trecho riscado recebe a indicação explícita `[Trecho riscado na fonte: …]`, sem eliminar as redações históricas nem confundi-las com as demais. Não é gerada uma classificação de vigência ou uma referência acadêmica padronizada.

Quando a API de cópia não está disponível ou a permissão é negada, uma janela oferece o conteúdo em um campo somente de leitura, com seleção manual. A falha não redireciona a pessoa nem altera a leitura. `npm test` verifica o formato e a preservação dos dados; com Playwright e Chromium, `python3 tests/browser/clipboard.py` verifica a área de transferência, a alternativa manual, navegação por teclado e telas pequenas.

## Busca textual em toda a biblioteca

`src/library-search.js` procura palavras e expressões a partir de dois caracteres nos parágrafos e títulos dos artigos e nos enunciados e notas de aplicação das súmulas. A busca ignora acentos e caixa, procura a sequência digitada e agrupa entradas por coleção na ordem dos dispositivos, incluindo CF e ADCT com identidades próprias. Não faz busca semântica nem classifica relevância ou vigência. As referências diretas continuam sob responsabilidade de `searchLibraryReferences`.

O índice é preparado em memória no navegador quando necessário, sem serviço externo. As contagens se referem a entradas, não ao número de repetições da expressão. A interface começa com quatro entradas por grupo e permite carregar mais seis. Trechos preservam os caracteres e as marcações de exclusão da base; ocorrências em notas de aplicação são identificadas separadamente do enunciado. Os links carregam a expressão no parâmetro `q` do fragmento para destacá-la no leitor. A última busca da biblioteca é mantida durante a navegação na sessão, sem gravar histórico permanente.

`npm test` compara a cobertura dos resultados com a base e verifica filtros, acentos, escopos, trechos e notas. `python3 tests/browser/library_search.py` verifica grupos, expansão, filtros, referências, abertura no leitor, retorno à busca, estados vazios e celular. O teste de PWA também verifica a busca sem conexão.

## Novas normas federais (16/10/2026)

CPP, ECA, LEP, Lei Maria da Penha, Improbidade e Licitações têm PDFs originais arquivados, extração validada por cobertura dos números-base e edições de leitura consultadas diretamente no Planalto. As seis normas foram adicionadas a `monitor/sources.json`; a rotina passa a consultar doze fontes e bloqueia propostas parciais quando alguma falha. A referência inicial de cada nova norma não é apresentada como alteração jurídica.

O CPP exige preservar duas sequências dos arts. 406 a 497 e caputs repetidos com redações históricas: `repeated_article_range` identifica esse bloco. O conversor reúne os textos pelo identificador, sem anexar os novos arts. 406 a 496 ao art. 497 anterior. Em Licitações, `quoted_amendments` mantém os arts. 337-E a 337-P do Código Penal dentro do art. 178 da Lei nº 14.133, sem criar artigos próprios de numeração 337 na coleção. Alterações nessas convenções exigem revisar os testes de extração.

A página da Lei Maria da Penha possui BOM UTF-16 e preenchimento ASCII após o fechamento do HTML. O coletor reconhece o BOM e desconsidera apenas preenchimento comprovadamente externo a um documento completo, mantendo decodificação estrita e os hashes dos bytes originais.

Para reimportar somente os novos PDFs, use `python3 scripts/import_pdfs.py --only cpp eca lep maria-penha improbidade licitacoes`. A escrita ocorre depois de todas as extrações solicitadas passarem; os dados anteriores das demais normas são preservados. O primeiro PDF da CLT terminava no art. 510-C e foi substituído por um documento completo antes da incorporação.

## CLT

O PDF completo `sources/clt.pdf` tem 205 páginas e inclui o art. 922 e os anexos. A extração e a edição HTML começam somente no marcador “CONSOLIDAÇÃO DAS LEIS DO TRABALHO”, para não confundir os arts. 1º e 2º do decreto aprovador com os arts. 1º e 2º da CLT. Esse limite é configurado como `content_start` no monitor e também é aplicado na validação de cobertura. O decreto de aprovação e os anexos permanecem disponíveis no PDF integral.

Para reimportar esse PDF, use `python3 scripts/import_pdfs.py --only clt`. Rubricas em negrito são preservadas como títulos dos dispositivos; a referência “Capítulo I do CPC” no art. 896 permanece no parágrafo correspondente, sem ser tomada como capítulo da CLT. São verificadas a cobertura dos 922 números-base, as entradas com letras e a preservação de notas e riscados. A biblioteca e o monitor passam a incluir treze legislações, além das súmulas.

## Expansão de Códigos, Estatutos e Leis Essenciais via HTML oficial (21/12/2026)

Foram incorporados **13 códigos**, **16 estatutos** e **75 leis/decretos federais** (totalizando 104 novas legislações e 117 no acervo) diretamente a partir das páginas oficiais do Planalto, sem exigir PDF arquivado em `sources/` e sem alterar os 13 textos originais, PDFs ou artefatos de Redações anteriores.

- **Marcadores literais do Planalto:** `scripts/official_html.py` reconhece `At.`/`Ar.` (arts. 248 e 373 do Código Eleitoral), `Art .` com espaço antes do ponto (Estatuto dos Militares) e espaço interno em número seguido de ponto (`Art. 5 7.` na LGPD) sem alterar o texto literal da fonte.
- **Alterações citadas (`quoted_amendments`) e blocos repetidos (`repeated_article_range`):** `migracao` (art. 115 → CP 232-A), `pcd` (art. 116 → CC 1.783-A), `alimentos` (art. 19 → 921), `hediondos` (art. 6 → CP 159–270), `org-criminosas` (art. 24 → CP 288), `comite-gestor-ibs` (art. 172 → 79; art. 174 → LC 214 arts. 98, 323–493), `antifeminicidio` (art. 1 → CP 129–147; art. 2 → CP 121-A) e `duplicatas` (`repeated_article_range: [15, 18]`).
- **Integridade de Redações anteriores:** `scripts/previous-wordings-release.mjs` continua validando o SHA-256 exato do subconjunto das 13 normas cobertas por `data/previous-wordings/release.json`.
- **Conferência diária da Câmara:** `ctb`, `lgpd`, `eoab` e `juizados-especiais` estão mapeados em `scripts/camara_sources.py` (17 normas monitoradas diariamente); as demais 100 normas novas permanecem com `"daily_camara": false` em `monitor/sources.json` até o mapeamento e conferência das respectivas URLs `normaatualizada` na Câmara (observando que `conduta-aaf` é Exposição de Motivos do Executivo e não integra o `legin` da Câmara).

## Carregamento e desempenho

A home usa somente metadados, contagens e fontes. A interface carrega JSONs jurídicos sob demanda. Você pode usar **Preparar biblioteca completa offline** para baixar o acervo inteiro. Favoritos carregam apenas as normas marcadas. O histórico usa um JSON próprio. A retomada usa a referência local e a valida assim que a norma é carregada.

Uma referência com sigla carrega apenas sua coleção; referências sem sigla e busca textual preparam todas as coleções, com no máximo três carregamentos simultâneos. Os índices de busca são calculados por norma quando usados. A interface mostra estados acessíveis de carregamento, permite repetir uma falha e ignora respostas que chegam após trocar de página ou consulta. Favoritos, avisos legais e rotas públicas permanecem preservados.

`python3 tests/browser/data_loading.py` confere carga seletiva, retry, navegação concorrente e a lista exata dos 52 resultados de “dignidade” em 12 coleções registrada antes da refatoração. `tests/browser/interface_review.py` confere frases no celular, chips por teclado, histórico inicial, SVG e recuo. `python3 tests/browser/performance.py` mede cinco visitas locais com cache novo, service worker bloqueado e CPU 4× mais lenta; requer Playwright e Chromium e não consulta a internet. Um diretório alternativo pode ser passado como argumento para medir outra compilação.

O teste de build impõe HTML abaixo de 300 KB e verifica que mudar somente CSS preserva todos os nomes e bytes dos JSONs. O servidor local fornece JSON com MIME apropriado e cache imutável para nomes com hash. O artefato de prévia do monitor contém `dist/` inteiro.

## Baseline e testes automatizados de navegador

Consulte [metodologia, comandos e resultados](BASELINE-DESEMPENHO.md). PRs e publicação executam a suíte essencial de Chromium além dos testes Node e Python. `python scripts/run_browser_tests.py --suite all` inclui todas as verificações de navegador. O benchmark ampliado em `tests/browser/performance.py` separa cache HTTP, memória e instalação offline; suas durações não são limites de aprovação do CI.
