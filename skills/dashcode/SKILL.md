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
3. **Progresso é do painel, mas o registro de conclusão é seu**: não invente
   contadores (`feitas`, `atual`, porcentagem). A ÚNICA marca de progresso
   permitida no arquivo é `"concluida": true` na etapa que você acabou de
   terminar (regra 8) — e ela é **obrigatória** ao concluir uma etapa.
   Nunca deixe de atualizar o `plano.json` com a justificativa de que "o
   progresso é controlado pelo painel": sem a sua marca, o painel não tem
   como saber que a etapa acabou, e o avanço automático não acontece.
4. **Mantenha os títulos estáveis** enquanto o plano estiver em andamento —
   o progresso é posicional. Se etapas mudarem no meio, edite o arquivo
   (adicionar/remover/reordenar) e avise o usuário. O `titulo` do plano é a
   identidade dele: só mude o título quando for, de fato, um plano novo
   (regra 9) — o painel usa a mudança de título para reiniciar o progresso.
5. **Ao receber** uma mensagem começando com `[Plano] Etapa concluída`:
   continue a partir da próxima etapa indicada, sem reiniciar o plano e sem
   reescrever o arquivo inteiro.
6. **Escolha do usuário**: se travar numa decisão, faça uma pergunta curta e
   objetiva com opções claras — ela deve poder aparecer como escolha
   pendente no painel. Evite despejar várias perguntas abertas de uma vez.
7. Se o usuário pedir para **recomeçar do zero**, reescreva o arquivo com as
   novas etapas e peça para ele resetar com "Voltar uma etapa"/limpar, ou
   apenas siga a nova lista.
8. **Ao concluir uma etapa — sempre, tenha você visto o toggle ou não** —
   faça as duas coisas, nesta ordem:
   a) edite o `plano.json` marcando `"concluida": true` **naquela etapa**
      (o painel lê o arquivo na hora; com o avanço automático ligado, a
      barra avança sozinha — sem clique e sem prompt extra);
   b) termine o turno com a linha literal
      `[Plano] Etapa concluída pelo agente: "<título idêntico ao do arquivo>"`
      (copie o formato caractere por caractere, com aspas).
   Não substitua por frases como "etapa concluída ✅" ou "plano concluído":
   prosa não é sinal. Única exceção: quando foi o usuário quem clicou em
   avançar (a mensagem dele começa com `[Plano] Etapa concluída pelo
   usuário`) — nesse caso só continue a próxima etapa, sem repetir sinais.
   Se o painel mostrar o aviso de "turno encerrado sem o marcador", rode
   `/dashcode` nesta sessão para recarregar esta instrução.
9. **Novo plano / próximo marco**: quando todas as etapas do plano atual
   concluírem e o usuário pedir para continuar (ex.: "continue", "próximo
   passo", nomear o marco seguinte como M6), escreva um **novo**
   `.opencode/plano.json` para esse marco, com um `titulo` **distinto** do
   anterior (ex.: "Deckly Blood — M6 ...") e sem marcas de conclusão nas
   etapas novas. O painel detecta o título novo e reinicia a barra sozinho —
   você não precisa (nem deve) reaproveitar o título do plano anterior.
   Só não troque de plano se o usuário estiver claramente continuando o
   mesmo plano ainda incompleto.
