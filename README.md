# OpenCode Plano Dash 📋

Dashboard lateral de planejamento para o **OpenCode Desktop**: um painel na região lateral da sessão que mostra as etapas do plano com **barra de progresso**, avanço com **um clique** (ou **automático**), e as **escolhas/permissões pendentes** do agente — sem sair da conversa.

![Painel Plano no OpenCode Desktop](assets/painel-plano.png)

## O que faz

- **Etapas do plano visíveis** — o agente escreve `.opencode/plano.json` no workspace (via skill `dashcode` ou comando `/dashcode`) e o painel lê e vigia o arquivo em tempo real;
- **Barra de progresso** (`feitas/total`) com ✓ concluída, ▶ atual e ○ pendente;
- **Avanço com um clique** — botão *Concluir etapa e avançar*: marca a etapa e avisa o agente (`POST /api/session/{id}/prompt`) para continuar da próxima;
- **Avanço automático** (toggle no painel) — quando o agente marca `"concluida": true` na etapa do `plano.json` (e/ou encerra o turno com o marcador `[Plano] Etapa concluída pelo agente: "<título>"`), o painel avança sozinho, pausando enquanto houver escolha/permissão pendente;
- **Escolhas do usuário no painel** — forms pendentes (`GET /api/session/{id}/form`) viram botões de opção, Sim/Não, multiselect ou campo de texto, respondidos com `POST .../form/{id}/reply`;
- **Permissões pendentes** — *Permitir uma vez / Sempre permitir / Negar* direto no painel (`POST .../permission/{id}/reply`);
- **Etapas manuais** como fallback: sem `plano.json`, você digita as etapas no próprio painel.
- **Troca de plano automática**: ao gravar um novo plano com título distinto (ex.: M5 concluído → M6), o painel detecta a mudança, reinicia o progresso da sessão e mostra o novo plano — sem reaproveitar o `6/6` anterior.
- **Botão Atualizar**: relê o `plano.json` e as escolhas/permissões pendentes na hora, sem depender de eventos de arquivo/sessão.

## Requisitos

- **OpenCode Desktop** (testado na `opencode-rune 2.6.7`, contrato de plugin GUI `1.22`);
- A API de plugins GUI é **experimental** e pode mudar entre versões do OpenCode.

## Instalação

1. Clone este repositório (ou copie as pastas):

   ```sh
   git clone https://github.com/jodsonfagner-spec/opencode-plano-dash.git
   ```

2. Copie a pasta do plugin para o diretório de plugins da sua configuração do OpenCode e registre-o no `opencode.json` global:

   ```sh
   # Linux (Desktop .deb/AppImage)
   mkdir -p ~/.config/opencode/plugins
   cp -r plano-dash ~/.config/opencode/plugins/plano-dash
   ```

   No `~/.config/opencode/opencode.json`, adicione o caminho (absoluto ou relativo ao arquivo):

   ```jsonc
   {
     "plugins": ["/caminho/para/.config/opencode/plugins/plano-dash"]
   }
   ```

   > **Flatpak:** a config do app fica em `~/.var/app/ai.opencode.opencode/config/opencode/` — use esse caminho para a pasta `plugins/` e registre o caminho absoluto no `opencode.json` dele.

3. (Opcional, recomendado) Instale a **skill** `dashcode` e o **comando** `/dashcode` globais:

   ```sh
   mkdir -p ~/.config/opencode/skills ~/.config/opencode/commands
   cp -r skills/dashcode ~/.config/opencode/skills/dashcode
   cp commands/dashcode.md ~/.config/opencode/commands/dashcode.md
   ```

4. **Reinicie o OpenCode Desktop** e aprove a capacidade `server-write` quando solicitado (em *Settings > Extensions > Plugins*), necessária para responder escolhas/permissões e avisar o agente ao concluir etapas.

## Uso

- Na sessão, gere o plano com **`/dashcode <tarefa>`** (ou mencione `@dashcode`);
- Abra o painel pelo botão **`+`** da região lateral → **Plano**, pelo comando **`/plano`** ou pelo atalho `Ctrl+Shift+P`;
- Clique em **Concluir etapa e avançar** — ou ligue **Avanço automático** e deixe o agente sinalizar cada conclusão.

### Formato do `plano.json`

```json
{
  "titulo": "Nome curto do plano",
  "etapas": [
    "Primeira etapa em verbo no infinitivo",
    { "titulo": "Etapa com detalhe", "detalhe": "Nota curta de uma linha" }
  ]
}
```

O progresso **não** fica no arquivo (é controlado pelo plugin, por sessão) — o arquivo define só título e etapas. Títulos devem ficar estáveis durante o plano, pois o progresso é posicional.

## Como funciona

- Plugin GUI (`plugin.defineWindow`, CommonJS) que registra um painel na região lateral (`ctx.AddPanel`) e o comando `/plano`;
- Etapas lidas de `.opencode/plano.json` com `Workspace.ReadFileAsync` + `Workspace.FileChanged`;
- Progresso e etapas manuais em `Store.SessionValue` (por sessão); toggle de avanço automático incluso;
- Atualizações ao vivo via `Server.OnEvent("session.")`: novas escolhas/permissões aparecem no painel; a transição ocupado→livre dispara a verificação do marcador de conclusão (mensagens recentes via `GET .../message?order=desc&type=assistant`) para o avanço automático, que também sincroniza etapas marcadas com `"concluida": true` no `plano.json`;
- Capacidade declarada: `server-write` (apenas) — para os `POST` de prompt/respostas à API do servidor local.

## Limitações conhecidas

- A API de GUI do OpenCode é experimental (contrato 1.22) e pode quebrar em atualizações;
- As escolhas (`forms`) dependem de o host/agente criá-las (ex.: ferramenta de perguntas) — o painel apenas as exibe e responde;
- O progresso é por sessão: outra sessão do mesmo projeto lê as mesmas etapas, mas recomeça a barra.

## Contribuindo

Issues e pull requests são bem-vindos — em especial:

- melhorias visuais/UX do painel;
- suporte a novos tipos de campo de escolha;
- compatibilidade com contratos futuros do plugin GUI;
- traduções do README (inglês etc.).

Ao contribuir, mantenha o `init.js` em CommonJS simples (sem build), personalize o mínimo necessário e descreva no PR como testou no Desktop.

## Licença

MIT — veja [LICENSE](LICENSE).
