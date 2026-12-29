# Validação atual

## Waves — migração da extensão para TypeScript

| Wave | Áreas | Estado | Próximo passo |
| --- | --- | --- | --- |
| 1 — Revisar entradas e build | WebSocket, storage, DOM e ferramentas locais | Concluída | Contratos definidos com tipos e validação runtime |
| 2 — Migrar e validar dados | `extension/*.ts`, `test/*.ts`, tsconfigs e build | Concluída | Tipos estritos, mensagens e limites testados |
| 3 — Validar e documentar | lockfile, CI, Makefile, README e artefatos | Concluída localmente | Testar a extensão compilada no Edge com o servidor Go |

## Evidência local da extensão

- Ambiente: WSL/Linux, Node.js 26.13.0, TypeScript 5.9.3.
- Ferramentas de desenvolvimento instaladas offline a partir do cache público local do npm. A consulta online ao registro continuou falhando com `EAI_AGAIN`; nenhuma restrição de rede foi contornada.
- `package-lock.json` gerado com versões e integridades das dependências de desenvolvimento. A extensão não depende de bibliotecas externas em runtime.
- `npm run check`: aprovado com `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitReturns`, verificação de variáveis não usadas e erros de catch como `unknown`.
- `npm run build`: aprovado; gera JavaScript e arquivos estáticos em `dist/extension`. O diretório de saída é limpo a cada build e ignorado no Git.
- `node --test --test-isolation=none test/*.test.ts`: 36 testes passaram, sem falhas ou skips.
- Cobertura funcional: configurações, compartilhamento de abas e permissões de sites; argumentos, URLs e seletores; validação de mensagens WebSocket; autenticação e rejeição de comandos antecipados/duplicados; origem das mensagens de reconexão; resultados de página e limite UTF-8 de 1 MiB; cliques e preenchimento sem submissão.
- Verificação adicional dos 11 artefatos gerados: manifest e arquivos estáticos presentes, imports convertidos para `.js` e função de página compilada executada isoladamente sem depender do escopo do módulo.
- Os testes da extensão usam APIs de navegador e DOM simulados. Não substituem testes no Edge real.
- O runner Node deste ambiente apresenta apenas o resumo de arquivos com isolamento padrão. O comando acima executa os casos explicitamente e expõe os resultados individuais.
- Comentários de código não foram adicionados. `docs/agents.md` não existe.

## Estado do servidor Go

O código Go permanece na versão anterior: dependências diretas fixadas no `go.mod` (SDK oficial MCP Go 1.9.1 e Gorilla WebSocket 1.5.3), exigindo Go 1.25+. Go não está instalado no ambiente; download oficial falhou por DNS. Ainda não houve compilação, gofmt, go vet ou execução dos testes Go. `go.sum` permanece pendente.

## Roteiro para validar o fluxo completo

1. Em um WSL com uma versão suportada do Go 1.25+, executar `go mod tidy` e revisar `go.mod`/`go.sum`.
2. Executar `gofmt -w cmd internal`, `go vet ./...` e `go test -race -count=1 -timeout=60s ./...`.
3. Compilar com `CGO_ENABLED=0 go build -trimpath -o bin/browser-link-mcp ./cmd/browser-link-mcp`.
4. Executar `npm ci`, `npm run check`, `npm test` e `npm run build`. Carregar exclusivamente `dist/extension` no Edge (Chromium 120+).
5. Gerar um token com `--generate-token`, configurar o binário por stdio no cliente MCP e salvar o mesmo token/porta na extensão. Não versionar tokens.
6. Confirmar lista vazia de navegadores antes de conectar; token incorreto deve falhar e token correto deve conectar.
7. Compartilhar uma aba de teste sem dados reais. Verificar leitura, clique sem efeito externo e preenchimento sem submissão. Confirmar bloqueios para aba não compartilhada, senha/arquivo, seletor ambíguo e site de destino sem permissão.
8. Autorizar outro site de teste e navegar. Aguardar o carregamento antes de ler. Atualizar a lista se a aba mudar durante a concessão da permissão.
9. Revogar a aba e confirmar rejeição nas chamadas seguintes. Reiniciar o navegador e confirmar que precisa compartilhar novamente.
10. Reiniciar o servidor e conferir reconexão. Encerrar o cliente MCP e verificar que o processo e a porta são liberados.
11. Repetir no Chrome; conectar Edge e Chrome simultaneamente e confirmar roteamento pelo argumento `browser`. Dois perfis do mesmo tipo devem ser rejeitados.

## Publicação

Publicação inicial autorizada pelo usuário em `lucastakeo-dev/browser-link`, repositório público, na branch `main`. Typecheck, build e os 36 testes da extensão foram revalidados para esta entrega. O projeto permanece identificado como protótipo até compilar o servidor Go e concluir a validação em navegador real. A autorização desta entrega não autoriza pushes de novas tarefas.
