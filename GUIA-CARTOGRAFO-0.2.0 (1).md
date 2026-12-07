# Cartógrafo 0.2.0 — funcionamento, stack e integração

Data da entrega: 1 de outubro de 2026.

Este guia acompanha o código completo do **Cartógrafo**, editor de mapas de fantasia inspirado no tipo de trabalho oferecido pelo Inkarnate. O projeto tem interface própria; não utiliza código, conta nem API do Inkarnate.

- Versão da aplicação: **0.2.0**.
- Versão do formato editável de mapa: **1**, definida em `lib/map-types.ts`.
- Revisão do código entregue: `785630ba72fc5e02dea43b029ae83c6772555efa`.
- Código da aplicação: pasta `projeto/` dentro do ZIP.
- Histórico de mudanças: `projeto/CHANGELOG.md` e `projeto/public/patch-notes-0.2.0.md`.
- Relatório dos testes anteriores: `projeto/QA.md`.
- Conferência desta cópia: `VERIFICACAO-DA-ENTREGA.md`.

Os caminhos de código citados abaixo são relativos a `projeto/`. O guia também é entregue separadamente; seus arquivos referenciados estão no ZIP.

## 1. O que foi entregue

O pacote contém os 154 arquivos de código, recursos, configuração e documentação mantidos no projeto, além deste guia, das instruções de abertura e dos manifestos de integridade. Inclui frontend, backend, migrações SQL, testes automatizados, imagens dos símbolos, screenshot da versão e arquivos de licença existentes.

`node_modules`, builds gerados, estado do banco local, sessões, credenciais, logs e metadados do Git não acompanham o pacote. O cache gerado `tsconfig.tsbuildinfo` também foi omitido; o TypeScript o recria quando necessário. A lista exata está em `MANIFESTO-DA-ENTREGA.json` e os hashes em `SHA256SUMS.txt`.

O código inclui o exemplo **Terras de Eldara**. Os mapas particulares salvos em uma conta, as imagens privadas enviadas e os rascunhos existentes em um navegador são dados separados; não estão dentro deste código-fonte. Para levar um mapa real para outra instalação, baixe sua cópia editável `.atlas.json` no editor e importe-a na nova instalação.

O `README.md` dentro de `projeto/` foi preservado como estava no starter original. Ele ainda contém descrições genéricas, como schema inicialmente vazio e comandos com npm. Para esta entrega, use as instruções deste guia, que correspondem ao Cartógrafo com **pnpm, D1 e R2**.

## 2. Stack utilizada

As versões abaixo são as declarações do `package.json`; intervalos com `^` continuam sendo intervalos. O `pnpm-lock.yaml` registra a resolução completa e deve acompanhar o código.

| Camada | Tecnologia / versão declarada | Uso |
| --- | --- | --- |
| Runtime de desenvolvimento | Node.js `>=22.13.0` | Scripts, compilação e testes; entrega conferida com Node 24.19.0 |
| Gerenciador | pnpm `11.25.0` | Instalação com lockfile e execução de scripts |
| Linguagem | TypeScript `5.9.3` | Tipos, contratos e validação estática |
| Interface | React e React DOM `19.2.6` | Componentes, estados e eventos do editor |
| Convenções de aplicação | Next `16.3.4` | Estrutura App Router e imports compatíveis com Next |
| Execução do framework | Vinext `1.0.0-beta.5` + Vite `8.0.13` | Executa essas convenções e gera o Worker |
| Desenho | Canvas 2D do navegador | Terreno, símbolos, nomes, caminhos e PNG |
| Estilos | Tailwind CSS `4.2.1`, PostCSS e CSS próprio | Tokens, componentes e layout do editor |
| Componentes | Base shadcn/Radix; `radix-ui ^1.6.7` | Diálogos, sliders, menus, abas e controles |
| Ícones e mensagens | `lucide-react ^1.31.0`, `sonner ^2.0.8` | Ícones e notificações |
| Validação de dados | `zod ^3.25.76` | Valida mapas e imagens de referência serializadas |
| Execução do backend | Cloudflare Workers | Rotas HTTP e acesso aos bindings |
| Banco | Cloudflare D1, com dialeto SQLite | Mapas, proprietário, revisão atual e versões anteriores |
| Schema/migrações | Drizzle ORM `0.45.2`, Drizzle Kit `0.31.10` | Definições das tabelas e geração de SQL |
| Imagens privadas | Cloudflare R2 | Arquivos PNG de referência vinculados ao proprietário |
| Ferramentas Cloudflare | Wrangler `4.92.0`, plugin Vite `1.37.1` | Build e simulação local dos bindings |
| Recuperação local | IndexedDB + Web Storage | Rascunho, identificação da aba e último mapa aberto |
| Testes | `node:test`, `node:sqlite` e TypeScript | 14 testes de regras e rotas reais |
| Verificação de código | ESLint `9.39.4`, TypeScript | Configuração de lint e verificação de tipos |

O projeto não roda com o fluxo padrão `next dev`/`next build`: os scripts atuais usam **Vinext/Vite**. Migrar para Next convencional exige adaptar os módulos Cloudflare e o backend.

A pasta `components/ui/` preserva o conjunto de componentes do starter. Dependências como Recharts, React Hook Form, carrossel e calendário dão suporte a esse conjunto; sua presença não significa que o editor de mapas utilize todas elas. A lista integral está em `package.json`.

As artes são arquivos PNG locais, incluindo um atlas com vários símbolos. Não há geração de imagem por IA durante o uso do editor, nem dependência de uma chave de API da OpenAI. A tipografia do mapa usa fontes de sistema, principalmente Georgia/serif; os resultados podem variar ligeiramente entre sistemas.

## 3. Organização dos arquivos

| Arquivo ou pasta | Responsabilidade |
| --- | --- |
| `app/page.tsx` | Monta `<MapEditor />` na página inicial |
| `app/layout.tsx` | Idioma, metadados e carregamento do CSS global |
| `app/globals.css` | Aparência completa, estados, layout e responsividade |
| `components/map-editor.tsx` | Estado do documento, ferramentas, gestos, seleção, histórico, carregamento, salvamento e exportação |
| `components/organization-panel.tsx` | Camadas, grupos, busca e lista paginada de elementos |
| `components/reference-panel.tsx` | Importação e controles da imagem de referência |
| `components/version-history.tsx` | Consulta e restauração de versões salvas |
| `components/symbol-art.tsx` | Miniaturas, incluindo os recortes do atlas |
| `components/release-notes.tsx` | Notas da versão exibidas no aplicativo |
| `components/ui/` e `hooks/` | Componentes de interface e utilitários do starter |
| `lib/map-types.ts` | Schema, tipos, catálogo, terrenos, IDs e mapas de exemplo |
| `lib/map-renderer.ts` | Desenho em Canvas, carregamento de símbolos, colisão, seleção e caches |
| `lib/map-brushes.ts` | Suavidade, pigmentação, textura e irregularidade dos pincéis |
| `lib/map-organization.ts` | Regras de camadas, grupos, ordem, cópias e movimentos conjuntos |
| `lib/map-operations.ts` | Operações geométricas de movimentação de um elemento |
| `lib/scatter.ts` | Distribuição de símbolos em uma pincelada |
| `lib/symbol-atlas.ts` | Retângulos de recorte dos 16 símbolos do atlas |
| `lib/reference-client.ts` | Preparação, cache, upload, leitura e cópia portátil da referência |
| `lib/reference-storage.ts` | Binding R2, chave por proprietário e inspeção do PNG |
| `lib/draft-storage.ts` | Rascunho no IndexedDB |
| `lib/platform-identity.ts`, `app/chatgpt-auth.ts` | Identidade autenticada, compatibilidade de contas e caminhos de login |
| `lib/maps-db.ts` | Obtém o binding D1 usado pelas rotas de mapas |
| `app/api/maps/route.ts` | Lista, abre e salva mapas |
| `app/api/maps/history/route.ts` | Lista revisões e lê uma versão anterior |
| `app/api/reference/route.ts` | Envia e lê imagens privadas de referência |
| `db/schema.ts`, `drizzle/` | Schema SQLite e duas migrações existentes |
| `tests/core.test.cjs` | Suíte automatizada reproduzível |
| `public/symbols/` | Nove PNGs individuais e o atlas PNG com mais 16 símbolos |
| `public/favicon.svg` | Ícone da aplicação |
| `docs/preview-0.2.0.jpg` | Captura da interface da versão |
| `vite.config.ts`, `build/`, `scripts/` | Runtime, preview, build, Worker e infraestrutura do Sites |
| `.openai/hosting.json`, `cloudflare-env.d.ts` | Declaração dos bindings e identificação do Site original |
| `lib/connector*`, `lib/connectors.ts` | Infraestrutura de conectores herdada do starter |
| `examples/d1/` | Exemplo de D1 do starter; não é uma rota ativa do editor |
| `vendor/` | CSS e licença do material incorporado do starter |

## 4. Como o editor funciona

### Documento e renderização

O estado principal é um `MapDocument`, um objeto serializável. O desenho na tela é uma representação desse documento. O JSON permanece editável; o PNG é uma imagem final.

As coordenadas são pixels do mapa, não pixels da janela. Zoom e deslocamento da área de trabalho afetam a visualização sem mudar as posições armazenadas.

O terreno combina polígonos de ilhas e pinceladas. Os modos `land` e `water` adicionam ou removem terra; `paint` colore os biomas dentro da máscara terrestre. Os seis terrenos são planície, deserto, neve, rocha, pântano e terra outonal. O oceano, a costa, a grade, a moldura e a bússola completam a composição.

Os elementos do mapa são símbolos, textos ou caminhos. Rios, estradas e fronteiras são caminhos com pontos e estilos diferentes. Os elementos são desenhados na ordem das camadas e, dentro delas, na ordem dos objetos. Visibilidade e bloqueio são regras diferentes: um objeto bloqueado continua aparecendo, mas fica fora das transformações normais.

O renderizador mantém caches de terreno e de objetos estáticos. Durante movimentos, desenha a parte móvel preservando a ordem visual. A prévia adapta sua resolução ao espaço disponível, com limite de 2048 pixels na largura e altura proporcional. A exportação cria outro Canvas na resolução original ou em 2× e não usa a resolução reduzida da prévia. O cache de pincéis tem limite de 64 MiB.

### Edição e organização

As nove ferramentas são selecionar, terra, água, terreno, símbolos, caminhos, texto, referência e mover a visualização. Há seleção por caixa, Shift + clique, seleção múltipla pelo painel e agrupamento.

Um grupo pertence a uma única camada. Grupos não são aninhados. Ao duplicar, os objetos e grupos copiados recebem IDs novos; ao mover um conjunto, uma translação comum mantém as distâncias e o formato dos caminhos junto à borda. Excluir uma camada transfere seus elementos para uma camada restante, e a última camada não pode ser removida.

Camadas organizam os objetos — símbolos, nomes e caminhos. As pinceladas de terreno são uma composição de base, e a referência é uma imagem única com controles próprios; elas não viram automaticamente objetos de uma camada.

O modo Dispersar distribui símbolos com variação de tamanho e rotação. A opção Apenas em terra consulta a máscara terrestre. Uma pincelada forma um grupo e ocupa uma ação de desfazer.

O painel de organização tem busca, grupos recolhíveis e até 60 linhas por página. Há 25 símbolos no catálogo: nove arquivos individuais e 16 recortes de `atlas-expansion.png`, incluindo a coleção Alberon. Os recortes são definidos individualmente; não substitua o atlas por uma grade arbitrária sem atualizar `lib/symbol-atlas.ts`.

### Desfazer, salvar e recuperar

São três mecanismos separados:

| Mecanismo | Onde fica | Comportamento |
| --- | --- | --- |
| Desfazer/refazer | Memória da página | Até 60 ações; abrir outro projeto reinicia esse histórico |
| Rascunho de recuperação | IndexedDB do navegador | Atualizado após aproximadamente 300 ms; guarda documento, revisão e Blob da referência quando disponível |
| Histórico de versões | D1, na conta | Até 30 revisões por mapa, criadas a cada salvamento bem-sucedido |

O salvamento automático começa após aproximadamente 1,5 segundo sem novas alterações. A imagem de referência é enviada antes do JSON que a cita. O cliente envia a revisão que conhece; o servidor só aceita a atualização se a revisão ainda for a atual. Um conflito devolve HTTP 409 e preserva o trabalho aberto para o usuário decidir como continuar.

A chave do rascunho combina a conta informada pela API e um identificador da aba. Sem sessão, usa um namespace de visitante. `localStorage` guarda o ID do último mapa; `sessionStorage` identifica a aba. Esses dados são locais ao navegador e à origem, não acompanham automaticamente uma mudança de domínio e podem ser apagados pelo usuário ou pelo navegador.

Restaurar uma versão salva primeiro o trabalho atual e grava o conteúdo escolhido como uma nova revisão. Não altera o passado nem recupera versões anteriores à implantação do armazenamento de histórico.

### Imagem de referência e exportações

O cliente aceita PNG, JPG e WebP de até 20 MiB, recusa mais de 64 milhões de pixels e reduz a maior dimensão para até 3200 pixels. Converte a imagem para PNG e exige resultado de até 8 MiB. O backend aceita PNG com dimensões de até 4096 × 4096 pixels.

A referência tem posição, tamanho, rotação, opacidade, visibilidade, bloqueio e opção de inclusão no PNG. O documento guarda os metadados; o arquivo binário fica no R2. A cópia `.atlas.json` inclui os bytes em `referenceImage`, um data URL PNG em base64, quando há referência.

Importar uma cópia cria outro ID de mapa e outro ID de referência, evitando sobrescrever o projeto original. Exportar PNG gera uma imagem sem seleção e sem controles da interface; elementos e camadas ocultos não aparecem. Um link persistente permite baixar o arquivo preparado se o download automático não começar.

## 5. Modelo de dados e limites

`mapSchema` é a definição executável. Use-o para validar arquivos importados e payloads no servidor.

| Campo | Conteúdo |
| --- | --- |
| `version` | `1`: versão do formato, diferente de `package.json.version` |
| `id`, `name`, `width`, `height` | Identidade, nome e tamanho do mapa |
| `islands` | Polígonos que formam a terra inicial |
| `strokes` | Pinceladas de terra, água ou pintura, com pontos e propriedades do pincel |
| `objects` | União de `symbol`, `text` e `path` |
| `layers`, `groups` | Organização opcional; arquivos antigos recebem a camada principal logicamente |
| `ocean`, `frame`, `grid` | Aparência geral |
| `coastStyle`, `coastWidth` | Acabamento e largura da costa |
| `reference` | Metadados da imagem de referência, quando presente |

Os objetos compartilham ID e visibilidade; podem ter nome, bloqueio, camada e grupo. Símbolos têm tipo de arte, posição, tamanho e rotação. Textos acrescentam conteúdo, cor e estilo. Caminhos têm lista de pontos, largura e estilo.

Os limites atuais incluem:

- Largura entre 600 e 3200 pixels; altura entre 400 e 2400 pixels.
- Até 1500 objetos, 1500 pinceladas, 30 camadas e 1500 grupos.
- Até 30 polígonos de ilhas; até 5000 pontos por pincelada ou caminho.
- Nome do mapa com até 80 caracteres; texto de um elemento com até 120.
- Confirmação de edição: até 900.000 bytes do documento em UTF-8.
- Requisição de salvamento: até 950.000 bytes, incluindo o envelope JSON.
- Arquivo importado: até 12 MiB, incluindo a referência em base64. A checagem interna da importação usa 900.000 caracteres de JSON; caracteres multibyte ainda podem alcançar o limite de bytes na edição ou no salvamento.
- Referência PNG armazenada: até 8 MiB.
- Listagem de projetos: até 100 mapas, ordenados por atualização; não há paginação dessa API.
- PNG em 2×: até 6400 × 4800 pixels, sujeito à memória do navegador.

As validações também rejeitam IDs duplicados, camadas inexistentes, grupos inexistentes e grupos distribuídos por mais de uma camada. Os limites não garantem uma taxa de quadros específica em todo dispositivo.

## 6. Backend e contratos HTTP

As rotas são relativas à mesma origem do editor. Erros retornam JSON com `error`, exceto a resposta binária de leitura de imagem quando bem-sucedida.

| Método e caminho | Entrada | Sucesso |
| --- | --- | --- |
| `GET /api/maps` | Sessão autenticada | `{ maps: [{ id, name, updated_at, revision }], ownerKey }` |
| `GET /api/maps?id=ID` | ID do mapa | `{ document, revision }` |
| `PUT /api/maps` | `{ document, revision }` em JSON | `{ id, revision, updated_at }` |
| `GET /api/maps/history?id=ID` | ID do mapa | `{ versions: [{ revision, name, object_count, created_at }], limit: 30 }` |
| `GET /api/maps/history?id=ID&revision=N` | ID e revisão | `{ document, revision, created_at }` |
| `POST /api/reference` | Bytes PNG; `Content-Type: image/png`; `X-Reference-Id: UUID-v4` | `{ assetId, width, height }` |
| `GET /api/reference?id=UUID-v4` | ID da imagem | Bytes PNG privados |

Para um mapa novo, envie `revision: 0`; a primeira gravação retorna `1`. Para atualizar, envie a última revisão recebida. Não incremente a revisão por conta própria antes de chamar a API.

Exemplo de chamada com o documento já validado e a referência já enviada, se existir:

```ts
const response = await fetch("/api/maps", {
  method: "PUT",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ document: mapa, revision: revisaoConhecida }),
});
const result = await response.json();
if (!response.ok) throw new Error(result.error);
// Guardar result.revision para a próxima gravação.
```

| Status | Situação |
| --- | --- |
| `400` | Documento, parâmetros, ID ou imagem inválidos |
| `401` | Sem identidade autenticada |
| `403` | Origem enviada na gravação difere da origem da requisição |
| `404` | Mapa, versão ou imagem não existe para essa conta |
| `409` | Revisão em conflito ou criação com ID indisponível |
| `413` | Limite de bytes excedido |
| `415` | Upload de referência com Content-Type diferente de PNG |
| `422` | Documento cita referência que ainda não está armazenada para a conta |
| `503` | Falha de infraestrutura ou de processamento tratada pela rota |

Todas as leituras e gravações verificam o proprietário no servidor. O frontend não fornece um `owner_id` confiável. Não há endpoint de exclusão de mapa, compartilhamento, colaboração simultânea nem merge automático de conflitos.

### Tabelas e transação de salvamento

`maps` contém `id`, `owner_id`, `name`, `document` (JSON em texto), `revision` e `updated_at`, com índice por proprietário e atualização.

`map_versions` contém `id`, `map_id`, `revision`, `name`, `document`, `object_count` e `created_at`, com índice por mapa e revisão. O ID de uma versão combina o ID do mapa e a revisão.

Um `db.batch` executa a preservação da revisão anterior, a gravação condicionada à revisão esperada, o registro da nova versão e a remoção das versões além das 30 mais recentes. Ao mudar de banco, preserve a transação e as condições de concorrência. Drizzle define o schema; as rotas atuais usam SQL preparado diretamente no binding D1.

As migrações existentes são `drizzle/0000_nice_sage.sql` e `drizzle/0001_pink_quicksilver.sql`. `pnpm db:generate` cria novas migrações depois de alterações no schema; não aplica as migrações ao banco.

### Identidade e arquivos privados

No Site hospedado, o dispatcher autenticado fornece os cabeçalhos `oai-authenticated-user-id` e `oai-authenticated-user-email`. O ID estável tem preferência; a chave legada é derivada do SHA-256 do email normalizado para manter acesso aos registros antigos. As buscas consideram ambos, e a gravação migra o mapa para o ID atual.

O ID do Sites é específico do Site. Copiar o banco para outro Site ou para outra autenticação exige mapear os proprietários; copiar os arquivos de código não transfere as contas.

Fora desse ambiente, **não trate cabeçalhos recebidos diretamente do cliente como prova de login**. Substitua `getChatGPTUser` por uma verificação da sessão da aplicação de destino e derive o proprietário no servidor. O código original pressupõe a infraestrutura autenticada do Sites.

As referências usam a chave R2 `references/<proprietário-codificado>/<assetId>.png`. A rota valida o dono antes de ler o arquivo; o bucket não precisa ser público. Migrar usuários e imagens exige atualizar essas chaves ou manter uma tabela de correspondência.

## 7. Executar a cópia localmente

Pré-requisitos: Node.js `>=22.13.0`, pnpm **11.25.0**, acesso ao registro de pacotes para a primeira instalação e um navegador moderno. O pacote não inclui dependências instaladas. Preserve `pnpm-lock.yaml`, `pnpm-workspace.yaml` e `.npmrc`.

Depois de extrair o ZIP, entre na pasta `cartografo-0.2.0/projeto`. Todos os comandos desta seção são executados nessa pasta:

```sh
node --version
pnpm --version
pnpm install --frozen-lockfile
pnpm test
pnpm exec tsc --noEmit --incremental false
pnpm build
```

A cópia não leva `.sites-runtime/execution-profile.json`. Sem esse arquivo, `scripts/execution-profile.mjs` seleciona automaticamente o perfil **portable**, que funciona sem os scripts de Bash do ambiente gerenciado.

O build cria `dist/server/wrangler.json`, usado para simular D1 e R2 localmente. Para um **banco local novo**, aplique as duas migrações em ordem:

```sh
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0000_nice_sage.sql
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0001_pink_quicksilver.sql
pnpm dev
```

Não execute novamente um `CREATE TABLE` já aplicado nesse banco. Esses comandos atuam apenas no estado local em `.wrangler/state`; não migram o banco de produção.

O endereço padrão de desenvolvimento é `http://localhost:5173/`; confira o endereço mostrado no terminal. Para simular uma conta local, abra:

```text
http://localhost:5173/signin-with-chatgpt?return_to=/
```

O perfil portable oferece a conta de desenvolvimento `local_seedy` / `seedy@sites.test`, somente em loopback. Use o mesmo host ao abrir o editor e ao entrar. Essa simulação serve para desenvolvimento e não é incluída no build de produção.

O comando `pnpm start`, depois do build, inicia o Worker compilado localmente em loopback. Ele **não simula login**. Para editar com a conta de teste, use `pnpm dev`; não confunda uma resposta 401 no Worker compilado com ausência das tabelas.

Não existe `.env.example` no código original e não é necessária uma chave OpenAI para iniciar. `DB` e `BUCKET` são bindings do Worker, não strings de conexão colocadas no navegador. A configuração de hospedagem original está em `.openai/hosting.json`.

`pnpm install:ci` aponta para o instalador Bash do ambiente gerenciado; para esta cópia portable, use o comando `pnpm install --frozen-lockfile` mostrado acima. Não substitua o lockfile por um lock de outro gerenciador ao fazer a primeira reprodução.

## 8. Colocar o editor em outra aplicação

O editor atual é uma aplicação React completa, com rotas de backend. Ainda não é um pacote npm independente nem um componente com props `value`/`onChange` e adaptador de persistência. A integração depende da interface e do servidor da aplicação de destino.

### Opção A — aproveitar a aplicação completa

Use `projeto/` como base e mantenha a stack Vinext/Workers. Substitua a identidade, o vínculo com o Site e os recursos D1/R2 conforme o ambiente escolhido. Esta opção preserva mais código sem mudanças.

`.openai/hosting.json` inclui o `project_id` do Site original para documentar a configuração entregue. **Ao criar outra aplicação, remova ou substitua esse vínculo pelo projeto novo antes de qualquer publicação.** Os identificadores de banco e bucket no `vite.config.ts` são de simulação local; não são recursos de produção já provisionados na sua conta.

O ZIP não instala um servidor hospedado nem publica a cópia. A publicação externa precisa da configuração de Worker, banco, bucket, autenticação e migrações do ambiente de destino.

### Opção B — incorporar a interface em um projeto React

1. Copie os componentes do editor, os módulos `lib/map-*`, `lib/scatter.ts`, `lib/symbol-atlas.ts`, `lib/reference-client.ts`, `lib/draft-storage.ts`, `lib/utils.ts` e os componentes de UI importados por eles. Copiar `components/` inicialmente mantém as dependências internas disponíveis.
2. Preserve o alias `@/*` para a raiz do código ou ajuste os imports ao alias da aplicação de destino.
3. Disponibilize `public/symbols/`, `public/patch-notes-0.2.0.md` e os recursos visuais usados pela interface.
4. Incorpore `app/globals.css` e o CSS de `vendor/`, mantendo os imports do Tailwind 4. Revise os seletores globais e as variáveis para não afetar outras telas.
5. Monte o editor somente no cliente, pois ele utiliza Canvas, `window`, IndexedDB, `Image` e APIs de arquivo do navegador.
6. Implemente ou adapte os contratos HTTP da seção 6 e conecte a sessão da aplicação de destino.
7. Ajuste os links de entrada/saída e os caminhos absolutos dos recursos, caso a aplicação opere em um subdiretório.
8. Verifique os atalhos globais, o layout e os dados locais se houver mais de uma instância do editor na mesma página ou origem.

Em uma aplicação que já oferece os mesmos imports, estilos, assets e APIs, o ponto de montagem é:

```tsx
"use client";

import MapEditor from "@/components/map-editor";

export default function TelaDoMapa() {
  return <MapEditor />;
}
```

Esse componente não substitui a preparação listada acima. Colocá-lo isoladamente em outra aplicação não cria autenticação, tabelas ou armazenamento.

### Pontos exatos que precisam de adaptação

| Dependência | Onde alterar | Contrato a preservar |
| --- | --- | --- |
| Listar, abrir e salvar mapas | `components/map-editor.tsx` | Documentos validados, revisão e tratamento de conflitos |
| Histórico | `components/version-history.tsx` e fluxo de restauração no editor | Lista de revisões; restauração gravada como nova revisão |
| Upload/leitura da referência | `lib/reference-client.ts` | Blob PNG, ID, privacidade e upload antes do documento |
| Login e identidade | `app/chatgpt-auth.ts`, `lib/platform-identity.ts` e links no editor | Sessão verificada no servidor; proprietário estável |
| Banco | `lib/maps-db.ts` e rotas em `app/api/maps/` | Consultas por dono, escrita condicional e transação |
| Armazenamento de imagens | `lib/reference-storage.ts`, `app/api/reference/route.ts` | Limites, namespace por dono e leitura autenticada |
| Assets em subdiretório | `lib/map-renderer.ts`, `components/symbol-art.tsx`, link das notas | URLs que alcancem os PNGs e o Markdown |
| Rascunhos/preferências | `lib/draft-storage.ts`, chaves Web Storage no editor | Separação por conta/aba e nomes sem conflito com o sistema anfitrião |
| CSS e layout | `app/globals.css`, `app/layout.tsx` | Tokens, fontes, altura disponível e painéis responsivos |
| Runtime | `vite.config.ts`, `build/`, `scripts/` | Substituir o que for específico de Sites/Cloudflare ao mudar de runtime |

Os `fetch` atuais usam `/api/maps`, `/api/maps/history` e `/api/reference` diretamente; não existe uma variável `API_URL` pronta. Se outro backend precisar de prefixo ou domínio diferente, centralize essas chamadas e trate sessão, cookies e CORS de acordo com o ambiente. Para hospedar sob `/editor/`, também ajuste `/symbols/` e os links de notas e autenticação.

Em React sem Next/Vinext, a interface pode ser portada, mas as rotas `app/api/**/route.ts` precisam virar handlers do servidor escolhido. Em Next convencional com runtime Node, imports de `cloudflare:workers` precisam de substituição. Se o banco for PostgreSQL, adapte o dialeto, os placeholders, as funções JSON e a transação; não execute as migrações SQLite sem conversão.

Uma possível evolução é extrair serviços de mapas, histórico e referências para adaptadores e oferecer props de documento/eventos. Isso **não está implementado nesta versão**. Para uma aplicação que não usa React, uma página própria com o editor é uma alternativa a reescrever toda a UI, mas comunicação, autenticação e incorporação por iframe exigem configuração do ambiente.

### Opção C — reutilizar somente o renderizador

Para mostrar um mapa sem os painéis, é possível usar `MapDocument` e as funções de Canvas diretamente no navegador. Exemplo mínimo, **sem imagem de referência**:

```ts
import { mapSchema } from "@/lib/map-types";
import { loadSprites, renderTerrain, renderMap } from "@/lib/map-renderer";

export async function desenharMapa(canvas: HTMLCanvasElement, json: unknown) {
  const mapa = mapSchema.parse(json);
  await loadSprites();
  canvas.width = mapa.width;
  canvas.height = mapa.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D indisponível");
  renderMap(ctx, mapa, renderTerrain(mapa));
}
```

Leve também `map-brushes.ts`, `map-organization.ts`, `symbol-atlas.ts`, os símbolos e as dependências transitivas importadas por esses módulos. Para desenhar a referência, carregue a imagem e forneça o argumento `reference` de `renderMap`. Essa função desenha; não salva mapas nem oferece ferramentas de edição.

## 9. Atalhos e uso cotidiano

| Atalho | Ação |
| --- | --- |
| Ctrl/Cmd + Z | Desfazer |
| Ctrl/Cmd + Shift + Z ou Ctrl/Cmd + Y | Refazer |
| Ctrl/Cmd + S | Salvar |
| Ctrl/Cmd + D | Duplicar seleção |
| Ctrl/Cmd + A | Selecionar elementos disponíveis |
| Ctrl/Cmd + G | Agrupar |
| Ctrl/Cmd + Shift + G | Desagrupar |
| Shift + clique | Adicionar/remover da seleção |
| Setas | Mover seleção em 2 pixels |
| Shift + setas | Mover seleção em 10 pixels |
| Delete/Backspace | Excluir seleção |
| Espaço + arraste | Mover a visualização |
| Escape | Limpar seleção e fechar o inspetor |

Os atalhos evitam interferir nos campos de texto e em vários controles e diálogos da interface. Ao incorporar em outro sistema, ainda convém limitar sua atuação à tela do editor.

## 10. Integrações opcionais

Se o navegador expõe `document.modelContext.registerTool`, o editor registra `read_map_summary` e `add_map_labels`. A primeira lê um resumo do mapa; a segunda adiciona de 1 a 30 nomes com posições validadas, escolhendo uma camada visível e desbloqueada. Sem essa capacidade, o editor continua funcionando normalmente.

Isso é uma integração opcional na página, não um servidor MCP publicado. Os módulos de conectores do starter também acompanham o projeto, mas os fluxos de mapa não dependem de uma conta Google, Slack ou outro conector externo.

## 11. Testes, manutenção e limites conhecidos

O comando `pnpm test` executa 14 testes de identidade, mapas, isolamento de usuários, sessões legadas, concorrência, origem, imagens privadas, histórico, restauração, camadas, grupos, movimentos, compatibilidade de schema e dispersão. Os testes carregam os handlers reais, usam SQLite em memória e simulam o binding de arquivos; não são chamadas ao banco de produção.

Para desenvolvimento:

```sh
pnpm test
pnpm exec tsc --noEmit --incremental false
pnpm build
```

`pnpm lint` também está disponível. Sua existência não é uma declaração de que todo o starter está livre de avisos de lint; os resultados efetivamente obtidos nesta entrega estão no relatório de verificação.

As verificações anteriores de navegador, renderização e desempenho estão detalhadas em `QA.md`. Parte desses testes foi feita com scripts temporários e ferramentas do ambiente de desenvolvimento; esses scripts não são apresentados como uma suíte portátil dentro do pacote. Os 14 testes em `tests/core.test.cjs` são a suíte reproduzível incluída.

Limitações atuais relevantes para a integração:

- Não há colaboração em tempo real, comentários, compartilhamento de mapas, exportação vetorial ou aplicativo nativo.
- O editor ainda concentra boa parte da lógica em `map-editor.tsx`.
- A simulação de login local não deve ser usada como autenticação de produção.
- Uma exportação ampliada aumenta as dimensões do PNG, mas não cria novos detalhes nas artes raster.
- Os testes de navegador anteriores confirmaram a preparação do PNG e o link; o evento automatizado de download expirou. Os bytes de PNG e a leitura do projeto foram verificados separadamente.
- A restauração do histórico foi verificada nos handlers com banco de teste; os testes não restauraram mapas reais do usuário.
- Não há coleta de lixo automática de imagens privadas sem uso nem endpoint de exclusão de mapa nesta versão.

Ao acrescentar um símbolo, atualize o catálogo, o enum do schema, a imagem ou o retângulo no atlas e a visualização. Ao acrescentar campos persistidos, preserve compatibilidade com documentos existentes e crie migrações SQL quando o schema do banco mudar. Ao mudar o protocolo do arquivo editável de forma incompatível, adote uma nova versão de formato e implemente migração explícita.

## 12. Licenças e rastreabilidade

Os arquivos de licença de dependências incorporadas foram preservados, em especial `build/sites-vite-plugin.LICENSE` e `vendor/shadcn-tailwind-4.13.0.LICENSE.md`. As dependências instaladas continuam sujeitas às próprias licenças. O repositório original não contém uma licença geral adicional para todo o produto; esta exportação não inventa uma.

O manifesto permite conferir o conteúdo completo. Nenhum arquivo de implementação foi alterado para produzir esta entrega: o material novo está na documentação e nos arquivos de empacotamento. A versão da aplicação permanece **0.2.0**.
