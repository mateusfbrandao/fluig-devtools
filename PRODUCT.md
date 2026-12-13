# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Desenvolvedores e analistas TOTVS Fluig em geral, atuando na depuração de formulários, processos, widgets e datasets em ambientes de desenvolvimento, homologação ou produção no navegador Chrome — abrangendo tanto o uso pessoal do mantenedor quanto a distribuição pública na Chrome Web Store.

## Product Purpose

Acelerar o diagnóstico e a inspeção de páginas TOTVS Fluig diretamente no painel do Chrome DevTools (F12), expondo de forma estruturada e acionável o estado do processo, metadados e eventos de formulário, campos e tabelas Pai x Filho (atravessando iframes same-origin), `SuperWidget`, consultas de `DatasetFactory`, chamadas de rede Fluig e exportação de Dump JSON mascarado — sem exigir alterações no servidor nem permissões amplas no navegador.

## Positioning

Extensão Chrome Manifest V3 puramente baseada em `devtools_page`, com zero permissões extras, zero telemetria/persistência de dados inspecionados e execução 100% local no contexto da aba aberta, aliada ao entendimento nativo das estruturas internas do TOTVS Fluig (`WCMAPI`, `FLUIGC`, `pageworkflowview`, `tablename` Pai x Filho, `SuperWidget`, `DatasetFactory` e `ECMCardIndexService`).

## Operating Context

- **Ambiente:** painel customizado dentro do Chrome DevTools (F12) em Google Chrome >= 88.
- **Ativação e ciclo de vida:** detecta páginas Fluig por `WCMAPI` ou `FLUIGC`; pausa varreduras, captura de rede e hooks quando o usuário navega para páginas não-Fluig ou oculta a aba do painel.
- **Fluxos reais:** investigação de solicitações/workflow, validação de campos e eventos de formulário, teste de datasets com a sessão autenticada do usuário, análise de falhas de API Fluig no monitor de rede e geração de Dump JSON sanitizado para suporte ou análise assistida.
- **Distribuição:** empacotamento reproduzível para Chrome Web Store via `./scripts/package.sh` (gerando pacote limpo sem `update_url` nem `key`).

## Capabilities and Constraints

- **Compromisso inegociável confirmado:** zero permissões extras em `manifest.json` (`permissions`/`host_permissions`), zero telemetria, zero persistência de dados da página em storage externo e execução 100% local via Chrome DevTools (F12).
- **Capacidades atuais (6 abas):**
  - **Processo:** leitura de metadados e histórico da solicitação (somente leitura).
  - **Formulário:** metadados, eventos de formulário (`ECMCardIndexService` + hooks observacionais), leitura e alteração volátil no DOM, localizador na página e browser de campos/tabelas Pai x Filho.
  - **Widget:** inspeção de instâncias `SuperWidget` (somente leitura).
  - **Consultar Dataset:** consulta via `DatasetFactory.getDataset` usando a sessão autenticada do usuário (apenas `dsSetCardValue` é bloqueado no cliente; datasets customizados executam código server-side).
  - **Rede Fluig:** captura HAR filtrada para endpoints Fluig com detecção de erros de aplicação.
  - **Dump JSON:** exportação estruturada com mascaramento opcional de dados sensíveis e captura opt-in de logs do console.
- **Restrições técnicas do repositório:** Manifest V3 (`minimum_chrome_version: "88"`), exclusivamente `devtools_page` (sem `background` service worker nem `content_scripts`), CSP padrão do MV3 (sem scripts inline ou código remoto), scripts clássicos sem dependências npm em runtime e suíte de testes nativa via `node --test tests/*.test.js`.
- **Decisões deliberadamente em aberto:** suporte a outros idiomas além do PT-BR e restrições formais adicionais de marca/identidade permanecem abertos.

## Brand Commitments

- **Nome:** Fluig devtools (ferramenta independente voltada ao ecossistema TOTVS Fluig).
- **Idioma atual:** português do Brasil (PT-BR) na interface e documentação.
- **Restrições visuais vinculantes:** nenhuma especificada no init.

## Evidence on Hand

- Código-fonte completo da extensão: `manifest.json`, `devtools.html`, `devtools.js`, `panel.html`, `css/panel.css` e 24 módulos em `js/`.
- Ícones publicados da extensão: `icons/icon16.png`, `icons/icon48.png`, `icons/icon128.png`.
- Documentação e verificação: `README.md`, `EXTENSAO.md` (local, gitignored), suíte de 40 testes automatizados em `tests/` e empacotamento em `scripts/package.sh`.
- **Ausências declaradas (não fabricar):** não há depoimentos de usuários, métricas da Chrome Web Store, estudos de caso ou benchmarks comparativos.

## Product Principles

1. **Privilégio mínimo e privacidade absoluta:** operar com zero permissões extras, zero telemetria e execução estritamente local sob controle do usuário no DevTools.
2. **Fidelidade ao ecossistema Fluig:** refletir com precisão as convenções reais da plataforma (`WCMAPI`, `FLUIGC`, iframes `pageworkflowview`, Pai x Filho, `SuperWidget`, `DatasetFactory`) sem exigir instalação ou mudanças no servidor.
3. **Segurança e transparência operacional:** evitar efeitos colaterais silenciosos (pausar fora do Fluig/painel oculto, logs opt-in, mascaramento ao exportar e aviso explícito quando uma consulta executa código server-side).
4. **Precisão de ferramenta operacional:** priorizar velocidade de diagnóstico, escaneabilidade e resiliência em páginas complexas acima de ornamentação.

## Accessibility & Inclusion

A implementação atual inclui papéis/atributos ARIA, navegação por teclado nas abas e grade, foco visível e suporte a `prefers-reduced-motion` e temas claro/escuro. Nenhum padrão normativo adicional foi definido como requisito fechado no init.
