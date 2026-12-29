---
name: Dashcode
description: Gera e mantém o .opencode/plano.json para o dashboard lateral "Plano" (plugin plano-dash). Use ao planejar tarefas em várias etapas, retomar/continuar um plano existente, ou quando o usuário mencionar dash, dashboard, plano ou progresso por etapas.
---

# Dashcode — plano visual no painel lateral

O plugin GUI `plano-dash` desenha um painel "Plano" na região lateral da
sessão (etapas + barra de progresso + botão de avançar). Este painel lê um
único arquivo do workspace:

```
.opencode/plano.json
```

## Formato

JSON válido, somente isto (sem comentários):

```json
{
  "titulo": "Nome curto do plano",
  "etapas": [
    "Primeira etapa em verbo no infinitivo",
    { "titulo": "Etapa com detalhe", "detalhe": "Nota curta de uma linha" }
  ]
}
```

## Regras

1. **3 a 8 etapas**, títulos curtos (até ~60 caracteres), em verbo no
   infinitivo, na ordem de execução. Um plano já existente (ex.: `PLANO.md`,
   roadmap, tarefas) deve ser convertido para este formato, não duplicado
   como texto solto no chat.
2. **Escreva o arquivo** em `.opencode/plano.json` na raiz do workspace
   (crie a pasta se precisar) e confirme ao usuário em uma linha que o
   painel foi atualizado. Não cole o plano inteiro no chat de novo.
3. **Não grave progresso no arquivo**: nada de `feitas`, `atual`, `done` ou
   checkboxes. Quem controla o avanço é o plugin (clique do usuário em
   "Concluir etapa e avançar"); o arquivo define só título e etapas.
4. **Mantenha os títulos estáveis** enquanto o plano estiver em andamento —
   o progresso é posicional. Se etapas mudarem no meio, edite o arquivo
   (adicionar/remover/reordenar) e avise o usuário.
5. **Ao receber** uma mensagem começando com `[Plano] Etapa concluída`:
   continue a partir da próxima etapa indicada, sem reiniciar o plano e sem
   reescrever o arquivo inteiro.
6. **Escolha do usuário**: se travar numa decisão, faça uma pergunta curta e
   objetiva com opções claras — ela deve poder aparecer como escolha
   pendente no painel. Evite despejar várias perguntas abertas de uma vez.
7. Se o usuário pedir para **recomeçar do zero**, reescreva o arquivo com as
   novas etapas e peça para ele resetar com "Voltar uma etapa"/limpar, ou
   apenas siga a nova lista.
8. **Avanço automático** (toggle no painel): ao concluir DE VERDADE uma
   etapa, **marque a etapa no `plano.json`** com `"concluida": true` (é o
   sinal principal — o painel avança a barra sozinho, sem clique) e termine
   o turno com a linha exata
   `[Plano] Etapa concluída pelo agente: "<título exato da etapa>"`.
   Sem um dos sinais, nada avança automaticamente. Nunca repita os sinais
   quando foi o usuário quem clicou em avançar (a mensagem dele já começa
   com `[Plano] Etapa concluída pelo usuário` — nesse caso só continue).
   Se o painel mostrar o aviso de "turno encerrado sem o marcador", rode
   `/dashcode` nesta sessão para recarregar esta instrução.
