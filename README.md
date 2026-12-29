# Browser Link MCP

Conecte seu cliente MCP no WSL às abas que você já usa no Microsoft Edge ou Google Chrome no Windows.

**Estado: protótipo em desenvolvimento.** O fluxo completo no Edge/Windows ainda precisa ser validado. Não está publicado no npm nem nas lojas de extensões.

O servidor MCP é escrito em **Go**, usando o SDK oficial MCP e Gorilla WebSocket. Uma extensão escrita em TypeScript e compilada para JavaScript inicia a conexão WebSocket local autenticada. Você escolhe as abas compartilhadas; o servidor disponibiliza ferramentas para ler e interagir com elas. A sessão do navegador continua sendo a sua, com os sites onde você já está autenticado.

## Requisitos

- Windows com WSL 2 e encaminhamento de localhost funcionando.
- Go 1.25 ou superior no WSL para compilar (use uma versão ainda suportada do Go).
- Node.js 22.18+ e npm apenas para compilar/testar a extensão; não são necessários para executar o servidor compilado.
- Edge ou Chrome atualizado, com suporte a extensões Manifest V3 e WebSocket em service worker e alarmes de 30 segundos (Chromium 120+).
- Um cliente MCP executando no WSL que aceite servidores stdio.

O mesmo código de extensão atende Edge e Chrome. Outros navegadores e Firefox não são suportados nesta versão.

## 1. Instalar no WSL

Na pasta do projeto:

```sh
go mod tidy
gofmt -w cmd internal
go vet ./...
go test -race -count=1 -timeout=60s ./...
mkdir -p bin
CGO_ENABLED=0 go build -trimpath -o bin/browser-link-mcp ./cmd/browser-link-mcp
npm ci
npm run check
npm test
npm run build
```

Gere um token exclusivo para a conexão:

```sh
./bin/browser-link-mcp --generate-token
```

O comando acima imprime um novo token de 256 bits e encerra, sem iniciar o servidor. Guarde esse valor em uma configuração local do cliente MCP e na extensão. Não coloque tokens no Git, em issues, capturas de tela ou comandos versionados.

## 2. Configurar o cliente MCP

Exemplo genérico para um cliente iniciado no WSL. Substitua o caminho do executável compilado e o token:

```json
{
  "mcpServers": {
    "browser-link": {
      "command": "/caminho/absoluto/browser-link/bin/browser-link-mcp",
      "args": [],
      "env": {
        "BROWSER_LINK_TOKEN": "SUBSTITUA_PELO_TOKEN_HEXADECIMAL_DE_64_CARACTERES",
        "BROWSER_LINK_BROWSER": "edge",
        "BROWSER_LINK_PORT": "18765"
      }
    }
  }
}
```

O formato exato da configuração depende do cliente. Para Chrome, use `chrome` em `BROWSER_LINK_BROWSER`. A escolha define o navegador padrão das ferramentas; o parâmetro `browser` permite selecionar outro navegador conectado.

Reinicie o cliente MCP após salvar. Ele inicia o servidor automaticamente; não execute uma segunda cópia do binário ao mesmo tempo na mesma porta. O processo fala MCP por stdin/stdout e registra erros em stderr.

Cada processo MCP possui sua porta. Para usar clientes MCP simultâneos, configure portas diferentes e conexões de extensão separadas. Um perfil da extensão mantém uma conexão, e cada servidor aceita um perfil por tipo de navegador.

## 3. Carregar a extensão no Edge ou Chrome

1. No WSL, execute `explorer.exe .` para abrir a pasta do projeto no Explorer. Depois de executar `npm run build`, copie a pasta gerada `dist/extension` para um diretório persistente do Windows, como `C:\dev\browser-link-extension`. Atualize essa cópia após alterações no projeto.
2. Abra `edge://extensions` ou `chrome://extensions` no navegador escolhido.
3. Ative o **Modo do desenvolvedor** e selecione **Carregar sem compactação / Load unpacked**.
4. Selecione a pasta gerada `dist/extension` copiada para o Windows. A pasta fonte `extension/` contém TypeScript e não pode ser carregada diretamente.
5. Clique no ícone da extensão para abrir suas configurações.
6. Informe o mesmo token e porta do servidor, marque **Permitir conexão com este navegador** e clique em **Salvar e conectar**.
7. Na lista de abas, clique em **Compartilhar** nas abas desejadas e conceda a permissão do site.

O estado deve mudar para `connected`. É possível instalar a extensão em ambos os navegadores com o mesmo token e porta para conectá-los ao mesmo servidor.

As abas compartilhadas são mantidas apenas durante a sessão do navegador. Ao reiniciar, compartilhe novamente. **Revogar** remove uma aba do acesso pelo MCP. **Desconectar e revogar abas** desliga a conexão e limpa a lista. As permissões de site já concedidas podem ser removidas nas configurações da extensão no navegador.

## Ferramentas

| Ferramenta | Uso |
| --- | --- |
| `browser_status` | Ver navegadores autenticados |
| `browser_tabs` | Listar somente abas compartilhadas |
| `browser_read` | Ler texto e até 200 elementos interativos do quadro principal |
| `browser_navigate` | Navegar uma aba compartilhada para um site autorizado |
| `browser_click` | Clicar em um único elemento por seletor CSS |
| `browser_fill` | Preencher input de texto ou textarea sem enviar formulário |

As ferramentas de abas aceitam `browser: "edge"` ou `"chrome"`. As ferramentas de página exigem `tabId`, obtido de `browser_tabs`. Cliques e preenchimentos exigem um seletor CSS que identifique exatamente um elemento visível e habilitado. A leitura não fornece um seletor estável para todos os elementos; páginas sem IDs ou atributos úteis podem exigir inspeção manual nesta versão.

Exemplo de pedido ao assistente: “Liste as abas compartilhadas do Edge e leia a aba de documentação.”

## Limites e permissões

- O servidor escuta apenas `127.0.0.1`, com autenticação por token de 256 bits e origem de extensão. Não há serviço em nuvem ou telemetria implementada; os dados retornados ao cliente MCP seguem as regras de privacidade desse cliente.
- Compartilhar uma aba permite ao cliente ler conteúdo autenticado e executar ações nela. Um clique pode enviar formulários ou causar alterações externas; revise as chamadas no seu cliente MCP.
- Token salvo em `chrome.storage.local`, acessível à extensão e ao usuário do perfil; não é um cofre criptografado. Rotacione o token nas duas pontas para invalidar uma configuração.
- O token não é enviado na URL WebSocket. Não há proteção contra programas maliciosos já executando na sua conta local.
- Apenas abas normais HTTP(S). Páginas internas, PDFs protegidos e lojas de extensões podem bloquear a injeção. Sem suporte a iframes, Shadow DOM, arquivos, abas anônimas, screenshots ou execução arbitrária de JavaScript.
- Navegar para outro site exige autorizar esse destino previamente compartilhando uma aba nele. A navegação retorna quando iniciada, não quando a página terminou de carregar.
- Não preenche campos de senha ou arquivo. Leitura de página pode incluir dados sensíveis exibidos pelo site.
- Conteúdo de páginas é dado não confiável e pode conter instruções maliciosas. As respostas não concedem autorização para ações.
- Não há repetição automática de ações. Após timeout ou desconexão, confira a aba antes de tentar novamente: a ação pode ter sido executada.
- HTTPS remoto não é necessário para o canal em loopback. Não exponha a porta à LAN nem mude o bind para `0.0.0.0` para resolver problemas de rede.

## Problemas de conexão Windows/WSL

Com o cliente MCP ativo, confira no WSL:

```sh
ss -ltn 'sport = :18765'
```

No PowerShell do Windows:

```powershell
Test-NetConnection -ComputerName 127.0.0.1 -Port 18765
```

Se não houver listener, verifique o caminho/permissão do binário, o token e os logs do cliente MCP. `EADDRINUSE` indica outro processo usando a mesma porta. Se o listener existir mas o Windows não alcançar a porta, consulte a configuração de localhost do WSL e as políticas de firewall/VPN da máquina. O projeto não altera firewall, políticas do Windows ou configurações do navegador automaticamente.

Se o teste TCP passar e a extensão não conectar, confira token e porta, o estado “permitir conexão” e se outro perfil do mesmo navegador já está conectado. A extensão tenta reconectar a cada 30 segundos; **Salvar e conectar** força nova tentativa.

## Desenvolvimento e aprendizado

```text
cmd/browser-link-mcp/  entrada do executável e flags
internal/config/      configuração e validação de variáveis
internal/bridge/      WebSocket, autenticação, conexões e chamadas pendentes
internal/server/      ferramentas MCP, schemas e validação dos argumentos
extension/            fontes TypeScript, HTML e CSS da extensão
scripts/              preparação da extensão para instalação
dist/extension/       extensão compilada, gerada pelo build e ignorada no Git
test/                 testes TypeScript da extensão
docs/                 guia de Go e evidências de validação
```

`cmd` contém programas executáveis; `internal` restringe o uso dos pacotes a este módulo. O módulo local se chama `browser-link-mcp`. O repositório do projeto é [lucastakeo-dev/browser-link](https://github.com/lucastakeo-dev/browser-link).

Leia [Aprendendo Go neste projeto](docs/learning-go.md) para entender `struct`, interfaces, goroutines, canais, `context`, `defer` e tratamento de erros com exemplos dos arquivos reais.

Com Go e Node disponíveis:

```sh
make setup   # resolve dependências Go e instala ferramentas npm
make fmt     # aplica o formato oficial Go
make check   # go vet e checagem TypeScript estrita
make test    # testes Go com race detector e testes TypeScript
make build   # gera bin/browser-link-mcp e dist/extension
```

A extensão não usa dependências de runtime. TypeScript e os tipos Node são dependências de desenvolvimento, fixadas em `package-lock.json`. Para validar e compilar apenas essa parte:

```sh
npm ci
npm run check
npm test
npm run build
```

A configuração TypeScript habilita `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes` e erros de variáveis não utilizadas. Mensagens WebSocket, parâmetros, configurações salvas, IDs de abas e resultados de páginas entram como `unknown` e são validados em runtime. Tipos não substituem a validação de dados externos.

Mensagens inválidas fecham a conexão sem executar ações. Comandos antes da autenticação e IDs duplicados são rejeitados. As respostas são limitadas a 1 MiB em UTF-8, compatível com a ponte Go. Apenas a página de configurações da própria extensão pode solicitar reconexão.

O build limpa `dist/extension`, compila com `tsc` e copia os arquivos estáticos. JavaScript nessa pasta é código gerado; edite os arquivos `.ts` em `extension/`. Os testes usam o suporte nativo a TypeScript do Node 22.18+; `npm run check` executa a checagem estática que esse suporte não faz.

Os testes Go incluem configuração, autenticação WebSocket, roteamento Edge/Chrome, isolamento entre conexões, timeout, cancelamento, validação das ferramentas, handshake MCP em memória e ciclo de vida por stdio em subprocesso. Eles precisam ser executados antes de considerar a migração validada.

Neste ambiente Go não estava instalado e a rede bloqueou a resolução DNS do download oficial. Por isso ainda **não houve compilação, gofmt, go vet ou execução dos testes Go**. A migração TypeScript passou pela checagem estrita de tipos, build e 36 testes de runtime, sem falhas ou skips. Consulte [docs/validation.md](docs/validation.md) para os limites e o roteiro de teste no Edge.

`go.mod` fixa as dependências diretas. `go.sum` e os requisitos indiretos ainda precisam ser gerados por `go mod tidy`, revisados e versionados em um ambiente com Go e rede. O CI executa esse preparo antes de compilar e testar. Os arquivos Go também precisam passar por `gofmt` nesse ambiente antes de serem publicados.

## Referências

- [Extensões Chrome no Edge](https://learn.microsoft.com/en-us/microsoft-edge/extensions/developer-guide/port-chrome-extension)
- [Ciclo de vida de service workers](https://developer.chrome.com/docs/extensions/develop/concepts/service-workers/lifecycle)
- [Rede e localhost no WSL](https://learn.microsoft.com/en-us/windows/wsl/networking)
- [SDK oficial MCP para Go](https://github.com/modelcontextprotocol/go-sdk)
- [Instalar Go](https://go.dev/doc/install)
- [Gorilla WebSocket](https://pkg.go.dev/github.com/gorilla/websocket)
