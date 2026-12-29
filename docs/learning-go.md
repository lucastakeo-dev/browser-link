# Aprendendo Go no Browser Link

O servidor foi reescrito em Go. A extensão é escrita em TypeScript e compilada para JavaScript, que usa as APIs do navegador. Depois da compilação, o servidor roda como um executável Linux no WSL; Go e Node não precisam estar instalados na máquina que apenas executar esse binário.

## 1. Comece pela entrada do programa

Abra [`cmd/browser-link-mcp/main.go`](../cmd/browser-link-mcp/main.go). Um executável Go usa `package main` e uma função `main()`.

Aqui `main()` chama `run()`, que retorna um `error`. Isso permite tratar erros em um lugar e usar `defer` dentro de `run()` para liberar os recursos antes de sair. `os.Exit` encerra imediatamente e não executa os `defer` pendentes; por isso ele fica na função externa.

O caminho normal é: ler configuração → abrir ponte WebSocket → registrar ferramentas → servir MCP por stdio. As flags `--generate-token` e `--version` encerram antes de iniciar o servidor.

## 2. Tipos e structs no lugar de objetos livres

Em [`internal/config/config.go`](../internal/config/config.go), `Config` é uma `struct` com `Token string`, `Port int` e `Browser string`. Você define os campos e seus tipos; o compilador rejeita, por exemplo, uma string atribuída a `Port`.

Campos e funções que começam com letra maiúscula são exportados do pacote: `Config`, `Load`, `Request`. Nomes minúsculos, como `pendingCall`, ficam restritos ao pacote.

[`internal/server/server.go`](../internal/server/server.go) contém a struct `arguments`. As tags como `json:"tabId,omitempty"` indicam o nome usado no JSON e quando omitir valores vazios. `TabID` no Go corresponde a `tabId` na extensão.

Alguns campos são ponteiros, como `Value *string`. Isso permite distinguir um valor ausente (`nil`) de uma string vazia (`""`). A ferramenta de preenchimento precisa aceitar uma string vazia para limpar um campo, mas rejeitar a ausência do argumento.

## 3. Erros são valores retornados

Funções Go podem retornar mais de um resultado. `config.Load` retorna `(Config, error)`. O padrão `if err != nil` trata a falha explicitamente antes de usar o resultado.

Uma função que retorna `nil` como erro sinaliza sucesso. Não usamos exceções para falhas normais de configuração ou rede. `fmt.Errorf` com `%w` preserva um erro interno, permitindo verificá-lo depois com `errors.Is`.

## 4. Interfaces descrevem o que precisamos

`BrowserBridge`, em `internal/server/server.go`, exige apenas dois métodos: `Status` e `Request`. O servidor MCP não precisa conhecer o funcionamento do WebSocket.

O tipo `Bridge` implementa esses métodos. Nos testes, `fakeBridge` implementa os mesmos métodos e devolve respostas previsíveis. Go reconhece essa implementação automaticamente; não existe uma palavra-chave `implements`.

Isso separa o contrato de ferramentas da rede e permite testar o MCP com uma ponte simulada.

## 5. Goroutines e canais coordenam a concorrência

Em [`internal/bridge/bridge.go`](../internal/bridge/bridge.go), `go p.heartbeat()` inicia uma goroutine: uma função executada concorrentemente, gerenciada pelo runtime Go.

Cada chamada recebe um ID e um canal de resposta. O leitor WebSocket encontra a chamada pendente pelo ID e envia o resultado ao canal correspondente. `Request` usa `select` para aguardar um dos acontecimentos:

- A resposta chegou.
- A conexão fechou.
- O contexto foi cancelado ou atingiu o timeout.

O canal de resposta tem capacidade 1. Se o cliente parar de esperar antes de uma resposta tardia, o leitor consegue entregar esse resultado sem ficar bloqueado.

Uma goroutine não equivale a uma thread dedicada. Ainda assim, estado compartilhado exige sincronização.

## 6. Mutex protege os mapas

A ponte mantém mapas de navegadores conectados e chamadas pendentes. Conexões e chamadas MCP podem acessar esses mapas simultaneamente.

`sync.Mutex` protege essas leituras e escritas. O padrão é adquirir com `Lock` e liberar com `Unlock`. Sem sincronização, acessos simultâneos a mapas podem causar erros e condições de corrida.

O campo `writeMu` protege especificamente a escrita no WebSocket, pois a biblioteca permite apenas um escritor de mensagens de dados por conexão. `sync.Once` garante que fechar a conexão e o canal `done` aconteça uma única vez.

## 7. Context e defer controlam o tempo de vida

`context.Context` carrega cancelamento e prazo. O SDK entrega o contexto da chamada MCP ao handler; a ponte acrescenta um timeout de 15 segundos com `context.WithTimeout`.

`defer cancel()` libera os recursos desse timeout ao retornar. `defer b.Close()` fecha a ponte quando o servidor termina. `signal.NotifyContext` cancela o processo ao receber interrupção ou SIGTERM.

Cancelar a espera não desfaz uma ação que o navegador já iniciou. Por isso o servidor avisa que um clique pode ter ocorrido antes da desconexão e não o repete automaticamente.

## 8. Bibliotecas, módulo e binário

[`go.mod`](../go.mod) define o nome do módulo, a versão mínima Go e as dependências diretas. `go mod tidy` resolve os pacotes usados e gera `go.sum`, que guarda checksums das dependências. Esses arquivos devem ser revisados e versionados.

O SDK oficial implementa MCP. Gorilla WebSocket implementa o canal com a extensão. O projeto implementa autenticação, validação dos argumentos e roteamento; a seleção das abas e as permissões dos sites são verificadas na extensão.

`CGO_ENABLED=0 go build -trimpath -o bin/browser-link-mcp ./cmd/browser-link-mcp` gera o executável para o sistema e a arquitetura usados na compilação. Um binário Linux amd64 não é automaticamente executável Windows ou Linux arm64; cada alvo exige sua compilação.

## 9. Experimento guiado

Quando Go estiver disponível, comece pelos testes de configuração:

```sh
go mod tidy
gofmt -w cmd internal
go test -v ./internal/config
go test -v ./internal/server
go test -race -v ./internal/bridge
go test -v ./cmd/browser-link-mcp
```

Leia primeiro `TestLoad`, depois `TestParseArguments` e `TestMCPHandshakeToolsAndErrors`. Eles mostram a diferença entre testar uma função, testar argumentos e testar uma conversa MCP.

Como exercício, adicione um caso que verifica a porta `-1` em `TestLoad`. Execute o teste antes de mudar a implementação e observe que a regra existente já cobre esse valor. Depois explore `TestTimeoutCancellationAndDisconnect` para acompanhar o ciclo de uma chamada de rede.

Os testes Go deste projeto ainda não foram executados no ambiente de desenvolvimento inicial por falta do compilador e acesso ao download. O guia descreve o código escrito, sem afirmar que a compilação já foi validada.

## Referências

- [A Tour of Go](https://go.dev/tour/)
- [Effective Go](https://go.dev/doc/effective_go)
- [SDK oficial MCP Go](https://github.com/modelcontextprotocol/go-sdk)
