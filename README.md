# Fluig devtools

Painel do Chrome DevTools (F12) para depurar páginas da plataforma TOTVS Fluig. Versão **2.0.0**.

A extensão evita o trabalho manual de atravessar iframes, decifrar nomes dinâmicos de campos e colar scripts no console. O painel só aparece quando a página tem os objetos globais `WCMAPI` ou `FLUIGC`. Fora do Fluig, ela fica inerte.

Tudo roda na aba inspecionada. A extensão não pede permissão de rede, armazenamento nem `<all_urls>`, e não envia dados para servidores externos.

## Abas

| Aba | O que faz |
| --- | --- |
| **Processo** | Número, código, descrição e versão do processo, situação, solicitante, início e fim, formulário, atividade atual, responsáveis, destinos seguintes e a trilha de movimentos (atividade, data, hora, responsável), somente leitura. Sem solicitação, indica a aba Formulário. Eventos de processo rodam no servidor e não aparecem no cliente. |
| **Formulário** | Lista campos simples e tabelas pai-filho. Lê, localiza e altera o valor no DOM. A leitura de zoom mostra valor gravado, texto exibido e dataset, sem abrir a lupa e sem consultar o dataset. No topo, mostra nome, versão, id do formulário, id da ficha e empresa quando a página tem ficha. Abaixo, lista os cinco eventos do formulário como presente ou ausente. Se o Fluig devolver o catálogo, omite os scripts. Se o catálogo não vier, lista também os scripts carregados. |
| **Widget** | Instâncias SuperWidget da página: código, instanceId, slot, classes, bindings, métodos e configurações em texto. Não chama `init` nem handlers. |
| **Consultar Dataset** | Executa `DatasetFactory.getDataset` (nome, colunas, ordenação e filtros) com a sessão autenticada do usuário. No cliente, bloqueia apenas `dsSetCardValue` e pede confirmação para nomes sugestivos de escrita; datasets customizados executam código server-side. |
| **Rede Fluig** | Chamadas de dataset e REST capturadas com o DevTools aberto. Filtra por tipo, oculta ruído interno do portal e permite inspecionar cada chamada. |
| **Dump JSON** | Exporta campos, tabelas, logs do console, contexto da solicitação e chamadas de rede, para colar numa IA. Dados sensíveis podem ser mascarados. |

Processo, Formulário e Widget releem a página quando a URL, o `src` de um iframe, os widgets ou os nomes dos campos mudam, sem fechar o DevTools.

## Eventos de formulário

Na aba Formulário, abaixo do cabeçalho, o painel lê os eventos do formulário com a sessão da página (`getCustomizationEvents`, usuário e senha vazios). O grupo Eventos do formulário começa recolhido e recolhe com a mesma faixa das tabelas pai-filho. O id enviado é o do índice da ficha (`formId`, `cardIndexDocumentId` ou `parentDocumentId`), não o id do card. A lista mostra sempre `displayFields`, `enableFields`, `inputFields`, `validateForm` e `beforeSendValidate`, nesta ordem, e marca cada um como presente ou ausente. O fonte do evento não aparece.

presente quando o nome está no catálogo ou quando a função existe no cliente. ausente quando o catálogo foi lido, o nome não veio e não há função no cliente. Com catálogo, os scripts carregados ficam de fora.

Se a função existir no cliente e o Fluig a executar depois que o painel abriu, a linha começa com presente e mantém o frame, a contagem, a hora da última chamada e o erro. Se não rodou, a linha fica só presente ou ausente.

Quando o catálogo falha, vem vazio ou a página não tem id de formulário, a lista continua com os cinco nomes e os scripts que o formulário carregou. Sem catálogo, presente só se a função existir no cliente ou um script definir a função de verdade (`function nome` ou `nome = function`). Uma variável com o mesmo nome, como `var inputFields = document.getElementsByTagName`, não conta como evento.

`displayFields`, `enableFields`, `inputFields` e `validateForm` rodam no servidor. `beforeSendValidate` roda no navegador. A contagem começa em zero mesmo que o evento já tenha rodado antes. O painel só observa a execução feita pelo Fluig: não chama a função e não grava nada. Se a função devolver um valor, inclusive `false`, esse retorno chega intacto a quem chamou. Se ela lançar, o erro fica registrado e é relançado.

Na aba Processo, uma linha lembra que eventos de processo rodam no servidor. O envio visível no cliente é `beforeSendValidate`, listado na aba Formulário.

## O que a alteração de campo faz

Alterar um campo aplica o valor no DOM da página (`jQuery.val` ou o equivalente nativo), dispara `change` e `blur` nativos e relê o resultado. Isso não grava no Fluig e não depende de dataset customizado.

O localizador abre painéis fechados (`.collapse`, `.tab-pane`, `<details>`), rola até o campo e aplica um destaque temporário.

Nomes de campo são resolvidos nas formas que o Fluig usa:

- nome ou id simples (`codigo`)
- campo desabilitado com prefixo `_` (`_codigo`)
- linha de tabela pai-filho com sufixo `___N` (`item___1`)
- modo visualização, em que o valor fica no texto de um `<span>`

## Segurança e Privacidade

- **Processo 100% Local:** Todo o processamento ocorre exclusivamente na aba inspecionada do navegador. A extensão não coleta, transmite nem armazena telemetria, credenciais ou dados em servidores externos.
- **Sem Gravação em Produção:** Alterações em campos de formulários atuam estritamente no DOM em memória (volátil). A extensão não executa gravação no banco de dados do Fluig. Um recarregamento da página (F5) descarta qualquer alteração.
- **Sessão Autenticada e Escopo de Escrita:** Inspeções de processo, formulário e widget são somente leitura no cliente. Na aba **Consultar Dataset**, a chamada usa `DatasetFactory.getDataset` com a sessão autenticada do usuário e bloqueia apenas `dsSetCardValue` no cliente (exibindo confirmação para nomes sugestivos de mutação); não há garantia técnica de imutabilidade server-side para datasets customizados.
- **Privilégios Mínimos (Manifest V3):** Zero permissões de rede abusivas, armazenamento persistente ou `<all_urls>`.
- **Inerte fora do Fluig:** O painel permanece totalmente inativo até que os objetos globais `WCMAPI` ou `FLUIGC` sejam detectados.

## Requisitos

- Google Chrome 88 ou superior (Manifest V3)
- Uma página Fluig aberta e autenticada na sessão do usuário

## Instalação

### Chrome Web Store

Instale diretamente pela página da extensão na [Chrome Web Store](https://chromewebstore.google.com/detail/fnabbgjmgphompfdekgmaflfldpocmde?utm_source=item-share-github).

### Manual (modo desenvolvedor)

1. Abra `chrome://extensions`.
2. Ative o **Modo do desenvolvedor**.
3. Clique em **Carregar sem compactação**.
4. Selecione a pasta deste repositório (a que contém `manifest.json`).
5. Abra uma página Fluig, pressione F12 e escolha o painel **Fluig devtools**.

Se o painel não aparecer, a página ainda não expôs `WCMAPI` ou `FLUIGC`. Recarregue a página com o DevTools aberto.

Depois de atualizar os arquivos, clique em **Recarregar** no cartão da extensão em `chrome://extensions`.

## Limitações

- **Escopo de Rede:** A aba **Rede Fluig** e as chamadas incluídas no dump monitoram exclusivamente as requisições XHR/Fetch realizadas na página com o painel do DevTools aberto.
- **Modo Volátil (DOM) e Datasets:** Alterações em campos de formulários refletem estritamente no DOM em memória e são descartadas no próximo recarregamento da página (F5). Já a aba **Consultar Dataset** invoca `DatasetFactory.getDataset` na sessão do usuário — bloqueando apenas `dsSetCardValue` no cliente —, de modo que datasets customizados executam seu código server-side normalmente.
- **Sessão e Permissões:** Consultas de dataset e inspeções respeitam estritamente o escopo de privilégios e a sessão ativa do usuário logado na plataforma.

## Testes e Empacotamento

Os testes usam o runner nativo do Node.js (`node:test`), sem dependências npm no repositório:

```bash
for f in devtools.js js/*.js; do node --check "$f" || exit 1; done
node --test tests/*.test.js
```

Para gerar a pasta descomprimida (`dist/pkg/`) e o pacote para envio à Chrome Web Store (`dist/fluig-devtools-<versão>.zip`), execute:

```bash
./scripts/package.sh
```

O script valida os arquivos referenciados por `manifest.json`, `devtools.html`, `panel.html` e `css/panel.css`, roda `node --check` e `node --test tests/*.test.js` (pode ser pulado com `--skip-tests`), remove `update_url`/`key` na cópia empacotada e compacta JS/CSS/HTML via `esbuild` (`npx`).

## Estrutura

```text
manifest.json          Manifest V3 e página do DevTools
devtools.html          Página oculta que carrega js/form-events.js e devtools.js
devtools.js            Detecta o Fluig, instala hook de eventos e cria o painel
panel.html             Interface do painel
css/panel.css          Estilos e tokens do painel (claro e escuro)
js/                    Leitura da página, abas e comunicação via eval
icons/                 Ícones da extensão
tests/                 Suíte de testes unitários e de contrato (node:test)
scripts/package.sh     Validação, minificação e empacotamento para distribuição
```

A comunicação com a página usa `chrome.devtools.inspectedWindow.eval`. A busca no DOM percorre o documento principal e os iframes de mesma origem, inclusive o `pageworkflowview`.

## Licença

Fluig devtools é software livre sob a [GNU General Public License v3.0](LICENSE) (GPL-3.0). Você pode usar, estudar, modificar e redistribuir o programa, e as versões modificadas precisam permanecer sob a mesma licença. O texto completo está em `LICENSE`.
