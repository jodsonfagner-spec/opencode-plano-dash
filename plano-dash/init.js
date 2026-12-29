// Plano Dashboard — painel lateral (janela da sessão: Review/Browser/Terminal/+)
// Etapas: .opencode/plano.json no workspace (o agente escreve; este painel lê
// e vigia via Workspace.FileChanged) ou etapas manuais digitadas no painel.
// Progresso: Store por sessão. Avançar avisa o agente via POST /prompt.
// Escolhas: GET /api/session/{id}/form + reply; permissões: GET .../permission.
const plugin = require("@opencode/plugin");
const ui = require("@opencode/ui");

const PLANO_PATH = ".opencode/plano.json";

module.exports = plugin.defineWindow((ctx) => {
  const Server = ctx.GetService("Server");
  const Layout = ctx.GetService("Layout");
  const Sessions = ctx.GetService("Sessions");
  const Workspace = ctx.GetService("Workspace");
  const Store = ctx.GetService("Store");
  const Dialog = ctx.GetService("Dialog");
  const Toast = ctx.GetService("Toast");
  const changed = ctx.CreateSignal();

  const progresso = Store.SessionValue("progresso", 0);
  const manuais = Store.SessionValue("etapas_manuais", []);
  const automatico = Store.SessionValue("automatico", false);
  const planoTitulo = Store.SessionValue("plano_titulo", "");
  const novoTitulo = ctx.CreateEditor("");

  // sid -> { plano: {titulo, etapas:[{titulo,detalhe}]} | null, forms: [],
  //          permissoes: [], rascunhos: {formID:{key:valor}}, erro: "", ocupado: false }
  const cache = {};

  function estado(sid) {
    if (!cache[sid]) {
      cache[sid] = { plano: null, forms: [], permissoes: [], rascunhos: {}, erro: "", aviso: "", ocupado: false, autoOcupado: false };
    }
    return cache[sid];
  }

  function etapasDe(sid) {
    const st = estado(sid);
    if (st.plano) return st.plano.etapas;
    const lista = manuais.Get(sid) || [];
    return lista.map((t) => ({ titulo: String(t), detalhe: "" }));
  }

  function tituloDe(sid) {
    const st = estado(sid);
    return (st.plano && st.plano.titulo) || "Plano";
  }

  function feitasDe(sid) {
    const n = etapasDe(sid).length;
    const p = progresso.Get(sid) || 0;
    return Math.max(0, Math.min(p, n));
  }

  // ---------- carregamento ----------

  function normalizarPlano(json) {
    let titulo = "";
    let brutas = null;
    if (Array.isArray(json)) {
      brutas = json;
    } else if (json && typeof json === "object") {
      titulo = String(json.titulo || json.title || json.nome || "");
      brutas = json.etapas || json.steps || json.tasks;
    }
    if (!Array.isArray(brutas)) return null;
    const etapas = [];
    for (const item of brutas) {
      if (typeof item === "string") {
        if (item.trim()) etapas.push({ titulo: item.trim(), detalhe: "" });
      } else if (item && typeof item === "object") {
        const t = String(item.titulo || item.title || item.nome || item.name || "").trim();
        if (!t) continue;
        const d = String(item.detalhe || item.description || item.detail || item.descricao || "").trim();
        const concluida = item.concluida === true || item.done === true || item.concluido === true;
        etapas.push({ titulo: t, detalhe: d, concluida: concluida });
      }
    }
    return { titulo: titulo || "Plano", etapas };
  }

  async function carregarPlano(sid) {
    const st = estado(sid);
    try {
      const res = await Workspace.ReadFileAsync(PLANO_PATH);
      if (res && res.text) {
        st.plano = normalizarPlano(JSON.parse(res.text));
      } else {
        st.plano = null;
      }
    } catch (e) {
      st.plano = null;
    }
    detectarTrocaDePlano(sid);
    sincronizarConcluidas(sid);
  }

  function prefixoConcluidas(plano) {
    if (!plano || !Array.isArray(plano.etapas)) return 0;
    let n = 0;
    while (n < plano.etapas.length && plano.etapas[n].concluida) n++;
    return n;
  }

  // Troca de plano (ex.: M5 concluído -> M6): o progresso é salvo por sessão,
  // então, sem isto, o 6/6 do plano anterior vazaria para o novo. A identidade
  // do plano é o título (com a primeira etapa como desempate quando o título é
  // o genérico "Plano"). Ao detectar título novo, o progresso volta ao prefixo
  // de etapas já marcadas "concluida": true no arquivo (normalmente 0).
  function detectarTrocaDePlano(sid) {
    const st = estado(sid);
    if (!st.plano) return;
    const titulo = String(st.plano.titulo || "").trim();
    if (!titulo) return;
    const identidade =
      titulo === "Plano" && st.plano.etapas.length
        ? titulo + "|" + st.plano.etapas[0].titulo
        : titulo;
    const anterior = String(planoTitulo.Get(sid) || "");
    planoTitulo.Set(sid, identidade);
    if (!anterior || anterior === identidade) return;
    progresso.Set(sid, prefixoConcluidas(st.plano));
    st.erro = "";
    st.aviso = "";
    Toast.Info("Novo plano carregado", titulo + " — progresso reiniciado.");
    changed.Fire();
  }

  // Avanço automático via plano.json: etapas com "concluida": true_no arquivo
  // movem a barra (só com o toggle ligado). O agente está no meio do turno,
  // então aqui NÃO se envia prompt — ele já sabe a próxima etapa.
  function sincronizarConcluidas(sid) {
    if (!automatico.Get(sid)) return;
    const plano = estado(sid).plano;
    if (!plano) return;
    // Avança a partir do progresso ATUAL do painel: etapas já avançadas por
    // clique manual podem não ter "concluida" no arquivo, então contar o
    // prefixo desde a etapa 1 travaria o avanço (ex.: etapa 1 manual,
    // etapa 2 marcada pelo agente -> prefixo 0, mas a atual está marcada).
    const feitasAtual = feitasDe(sid);
    let alvo = feitasAtual;
    while (alvo < plano.etapas.length && plano.etapas[alvo].concluida) alvo++;
    if (alvo > feitasAtual) {
      progresso.Set(sid, alvo);
      estado(sid).aviso = "";
      Toast.Info("Avanço automático", "Etapa concluída pelo agente: " + plano.etapas[alvo - 1].titulo);
      changed.Fire();
    }
  }

  async function carregarPendentes(sid) {
    const st = estado(sid);
    if (!Server.IsLive()) return;
    try {
      const forms = await Server.RequestAsync("GET", "/api/session/" + sid + "/form");
      if (forms.ok) st.forms = (forms.json && forms.json.data) || [];
    } catch (e) {}
    try {
      const perms = await Server.RequestAsync("GET", "/api/session/" + sid + "/permission");
      if (perms.ok) st.permissoes = (perms.json && perms.json.data) || [];
    } catch (e) {}
  }

  function carregarTudo(sid) {
    if (!sid) return;
    const st = estado(sid);
    if (st.ocupado) return;
    st.ocupado = true;
    task.spawn(async () => {
      try {
        await carregarPlano(sid);
        await carregarPendentes(sid);
      } finally {
        st.ocupado = false;
        changed.Fire();
      }
    });
  }

  // Botão Atualizar: relê o plano.json (com detecção de troca de plano e sync
  // de "concluida": true) e as pendências na hora, sem depender de
  // FileChanged ou de eventos da sessão.
  function atualizar(sid) {
    if (!sid) return;
    task.spawn(async () => {
      try {
        await carregarPlano(sid);
        await carregarPendentes(sid);
      } catch (e) {}
      changed.Fire();
      // Recuperação: com o automático ligado e a sessão livre, reconfere o
      // marcador na hora (cobre detecção perdida no fim do turno).
      if (automatico.Get(sid)) await verificarAuto(sid);
    });
  }

  function carregarPendentesLeve(sid) {
    if (!sid) return;
    const st = estado(sid);
    if (st.ocupado) return;
    st.ocupado = true;
    task.spawn(async () => {
      try {
        await carregarPendentes(sid);
      } finally {
        st.ocupado = false;
        changed.Fire();
      }
    });
  }

  // ---------- ações ----------

  function avancar(sid, origem) {
    const etapas = etapasDe(sid);
    const feitas = feitasDe(sid);
    if (feitas >= etapas.length) return;
    const concluida = etapas[feitas];
    const proxima = etapas[feitas + 1];
    progresso.Set(sid, feitas + 1);
    estado(sid).erro = "";
    estado(sid).aviso = "";
    changed.Fire();

    let texto =
      origem === "automatico"
        ? '[Plano] Etapa concluída pelo agente (avanço automático): "' + concluida.titulo + '".'
        : '[Plano] Etapa concluída pelo usuário no dashboard: "' + concluida.titulo + '".';
    texto += proxima
      ? ' Próxima etapa: "' + proxima.titulo + '". Continue a partir dela.'
      : " Todas as etapas do plano foram concluídas.";
    task.spawn(async () => {
      const st = estado(sid);
      try {
        const res = await Server.RequestAsync("POST", "/api/session/" + sid + "/prompt", {
          text: texto,
          delivery: "queue",
        });
        if (res.ok) {
          Toast.Info(
            origem === "automatico" ? "Avanço automático" : "Etapa concluída",
            proxima ? "Próxima: " + proxima.titulo : "Plano concluído"
          );
        } else {
          st.erro =
            "A etapa avançou no painel, mas não consegui avisar o agente (" +
            (res.error || "sem detalhes na resposta") +
            "). Confira no chat.";
          changed.Fire();
        }
      } catch (e) {
        st.erro = "A etapa avançou no painel, mas falhou o aviso ao agente: " + e;
        changed.Fire();
      }
      carregarPendentesLeve(sid);
    });
  }

  function voltar(sid) {
    const feitas = feitasDe(sid);
    if (feitas <= 0) return;
    progresso.Set(sid, feitas - 1);
    changed.Fire();
  }

  function adicionarManual(sid) {
    const t = novoTitulo.Text().trim();
    if (!t) return;
    const lista = (manuais.Get(sid) || []).slice();
    lista.push(t);
    manuais.Set(sid, lista);
    novoTitulo.SetText("");
    changed.Fire();
  }

  function definirRascunho(sid, formID, key, valor) {
    const st = estado(sid);
    if (!st.rascunhos[formID]) st.rascunhos[formID] = {};
    st.rascunhos[formID][key] = valor;
    changed.Fire();
  }

  async function digitarResposta(sid, formID, field) {
    const atual = (estado(sid).rascunhos[formID] || {})[field.key];
    const digitado = await Dialog.PromptAsync({
      title: field.title || field.key,
      body: field.description || undefined,
      initial: atual === undefined || atual === null ? "" : String(Array.isArray(atual) ? atual.join(", ") : atual),
      confirmLabel: "Usar este valor",
    });
    if (digitado === null || digitado === undefined) return;
    if (field.type === "multiselect") {
      const partes = digitado.split(",").map((s) => s.trim()).filter(Boolean);
      definirRascunho(sid, formID, field.key, partes);
    } else if (field.type === "number" || field.type === "integer") {
      const n = Number(digitado.replace(",", "."));
      if (!isNaN(n)) definirRascunho(sid, formID, field.key, field.type === "integer" ? Math.round(n) : n);
    } else {
      definirRascunho(sid, formID, field.key, digitado);
    }
  }

  function responderForm(sid, formID) {
    const st = estado(sid);
    const answer = st.rascunhos[formID] || {};
    task.spawn(async () => {
      try {
        const res = await Server.RequestAsync(
          "POST",
          "/api/session/" + sid + "/form/" + formID + "/reply",
          { answer: answer }
        );
        if (res.ok) {
          delete st.rascunhos[formID];
          st.erro = "";
          Toast.Info("Resposta enviada", "O agente recebeu sua escolha.");
        } else {
          st.erro = "Não consegui enviar a resposta: " + (res.error || "sem detalhes") + ".";
        }
      } catch (e) {
        st.erro = "Não consegui enviar a resposta: " + e;
      }
      changed.Fire();
      carregarPendentesLeve(sid);
    });
  }

  function responderPermissao(sid, requestID, decision) {
    const st = estado(sid);
    task.spawn(async () => {
      try {
        const res = await Server.RequestAsync(
          "POST",
          "/api/session/" + sid + "/permission/" + requestID + "/reply",
          { decision: decision }
        );
        if (!res.ok) st.erro = "Não consegui responder à permissão: " + (res.error || "sem detalhes") + ".";
        else st.erro = "";
      } catch (e) {
        st.erro = "Não consegui responder à permissão: " + e;
      }
      changed.Fire();
      carregarPendentesLeve(sid);
    });
  }

  // ---------- gatilhos de atualização ----------

  const estavaOcupado = {}; // sid -> turno em andamento (para detectar busy -> idle)

  async function verificarAuto(sid) {
    if (!automatico.Get(sid)) return;
    const st = estado(sid);
    if (st.autoOcupado) return;
    const etapas = etapasDe(sid);
    const feitas = feitasDe(sid);
    if (!etapas.length || feitas >= etapas.length) return;
    st.autoOcupado = true;
    try {
      // task.wait espera de verdade (task.delay agenda callback, não é promise):
      // deixa o host assentar o fim do turno; se um turno novo já assumiu, desiste.
      for (let i = 0; i < 3; i++) {
        await task.wait(0.7);
        const roteada = Sessions.Routed();
        if (!roteada || roteada.id !== sid || !roteada.busy) break;
        if (i === 2) return;
      }
      await carregarPendentes(sid);
      if (st.forms.length || st.permissoes.length) return; // pausa: há escolha/permissão pendente
      // order=desc é obrigatório (sem ele, a API devolve a página MAIS ANTIGA).
      // Sem filtro type=: filtrar pode esvaziar a página; varremos a página
      // inteira atrás do marcador da etapa atual.
      const res = await Server.RequestAsync(
        "GET",
        "/api/session/" + sid + "/message?order=desc&limit=20"
      );
      if (!res.ok) return;
      const msgs = (res.json && res.json.data) || [];
      const tituloAtual = etapas[feitas].titulo;
      const tituloAnterior = feitas > 0 ? etapas[feitas - 1].titulo : null;
      let achouAtual = false;
      let achouAnterior = false;
      for (const m of msgs) {
        if (!m || m.type !== "assistant" || !Array.isArray(m.content)) continue;
        const texto = m.content
          .filter((c) => c && c.type === "text")
          .map((c) => String(c.text || ""))
          .join("\n");
        const match = texto.match(/\[Plano\] Etapa concluída pelo agente:\s*"([^"]+)"/);
        if (!match) continue;
        const t = match[1].trim();
        if (t === tituloAtual) achouAtual = true;
        else if (t === tituloAnterior) achouAnterior = true;
      }
      let avancou = false;
      if (achouAtual) {
        avancar(sid, "automatico");
        avancou = true;
      } else if (achouAnterior) {
        avancou = true; // marcador já aplicado numa reconferência anterior
      }
      if (!avancou && automatico.Get(sid)) {
        st.aviso =
          "O agente encerrou o turno sem concluir a etapa pelo marcador. Rode /dashcode nesta sessão para ele recarregar a instrução, ou avance manualmente.";
        changed.Fire();
      }
    } catch (e) {
    } finally {
      st.autoOcupado = false;
      changed.Fire();
    }
  }

  // Reconferência com debounce: a flag busy do host pode assentar depois do
  // evento; reagendar a cada evento de sessão cobre transições perdidas.
  let checkAutoAgendado = null;
  function agendarVerificacaoAuto(sid) {
    if (checkAutoAgendado) task.cancel(checkAutoAgendado);
    checkAutoAgendado = task.spawn(async () => {
      await task.wait(1.2);
      const r = Sessions.Routed();
      if (r && r.id === sid && r.busy) return;
      await verificarAuto(sid);
    });
  }

  Server.OnEvent("session.").Connect(() => {
    const atual = Sessions.Routed();
    if (!atual || !atual.id) return;
    const sid = atual.id;
    carregarPendentesLeve(sid);
    if (atual.busy) {
      estavaOcupado[sid] = true;
      return;
    }
    const transicao = estavaOcupado[sid];
    estavaOcupado[sid] = false;
    if (transicao || automatico.Get(sid)) agendarVerificacaoAuto(sid);
  });

  Sessions.RoutedChanged.Connect((s) => {
    if (s && s.id) carregarTudo(s.id);
  });

  Workspace.FileChanged.Connect((path) => {
    if (path && path.indexOf(PLANO_PATH) >= 0) {
      const atual = Sessions.Routed();
      if (atual && atual.id) carregarTudo(atual.id);
    }
  });

  // ---------- painel ----------

  ctx.AddCommand({
    id: "toggle",
    title: "Plano: Alternar painel",
    bind: "mod+shift+p",
    slash: { name: "plano" },
    run: () => Layout.TogglePanel("main"),
  });

  // view do render corrente, usada pelos handlers montados em campoForm
  let view0 = null;

  function campoForm(sid, form, field) {
    const st = estado(sid);
    const rasc = st.rascunhos[form.id] || {};
    const valor = rasc[field.key];
    const linhas = [];
    const rotulo = field.title || field.key;
    linhas.push(ui.text(rotulo, { size: 13, weight: "semibold" }));
    if (field.description) linhas.push(ui.text(field.description, { size: 12, color: "text-weak" }));

    const opcao = (opt, selecionada, aoClicar) =>
      ui.button({
        text: String(opt.label !== undefined ? opt.label : opt.value),
        size: "small",
        w: "full",
        pressed: !!selecionada,
        onPress: view0.Handler(aoClicar),
      });

    if (field.type === "boolean") {
      linhas.push(
        ui.row({ gap: 8 }, [
          opcao({ label: "Sim", value: true }, valor === true, () =>
            definirRascunho(sid, form.id, field.key, true)
          ),
          opcao({ label: "Não", value: false }, valor === false, () =>
            definirRascunho(sid, form.id, field.key, false)
          ),
        ])
      );
    } else if (field.type === "multiselect") {
      const sel = Array.isArray(valor) ? valor : [];
      const botoes = (field.options || []).map((opt) =>
        opcao(opt, sel.indexOf(opt.value) >= 0, () => {
          const atual = Array.isArray((estado(sid).rascunhos[form.id] || {})[field.key])
            ? (estado(sid).rascunhos[form.id] || {})[field.key].slice()
            : [];
          const i = atual.indexOf(opt.value);
          if (i >= 0) atual.splice(i, 1);
          else atual.push(opt.value);
          definirRascunho(sid, form.id, field.key, atual);
        })
      );
      if (field.custom) {
        botoes.push(
          ui.button({
            text: "Digitar itens…",
            size: "small",
            w: "full",
            onPress: view0.Handler(() => task.spawn(() => digitarResposta(sid, form.id, field))),
          })
        );
      }
      linhas.push(ui.col({ gap: 8 }, botoes));
      if (sel.length) linhas.push(ui.text("Selecionado: " + sel.join(", "), { size: 12, color: "text-weak" }));
    } else if (field.type === "string" && Array.isArray(field.options) && field.options.length) {
      const botoes = field.options.map((opt) =>
        opcao(opt, valor === opt.value, () => definirRascunho(sid, form.id, field.key, opt.value))
      );
      if (field.custom) {
        botoes.push(
          ui.button({
            text: "Digitar outro…",
            size: "small",
            w: "full",
            onPress: view0.Handler(() => task.spawn(() => digitarResposta(sid, form.id, field))),
          })
        );
      }
      linhas.push(ui.col({ gap: 8 }, botoes));
      if (valor !== undefined && valor !== "") {
        linhas.push(ui.text("Escolhido: " + String(valor), { size: 12, color: "text-weak" }));
      }
    } else if (field.type === "external") {
      linhas.push(ui.text(String(field.url || ""), { size: 12, color: "text-weak" }));
    } else {
      // string livre, number, integer
      if (valor !== undefined && valor !== "") {
        linhas.push(ui.text("Valor: " + String(valor), { size: 12, color: "text-weak" }));
      }
      linhas.push(
        ui.button({
          text: field.type === "number" || field.type === "integer" ? "Digitar número…" : "Digitar resposta…",
          size: "small",
          onPress: view0.Handler(() => task.spawn(() => digitarResposta(sid, form.id, field))),
        })
      );
    }
    return ui.col({ gap: 6 }, linhas);
  }

  ctx.AddPanel({
    id: "main",
    title: "Plano",
    description: "Etapas do planejamento, progresso e escolhas pendentes",
    onFocus: (props) => {
      if (props && props.sessionId) carregarTudo(props.sessionId);
    },
    render: (view, props) => {
      view0 = view;
      const sid = props.sessionId;
      const st = estado(sid);
      const etapas = etapasDe(sid);
      const feitas = feitasDe(sid);
      const total = etapas.length;
      const temArquivo = !!st.plano;
      const manuaisLista = manuais.Get(sid) || [];

      const versao =
        sid + ":" + feitas + ":" + total + ":" + progresso.Version() + ":" + manuais.Version() + ":" + automatico.Version() +
        ":" + changed.Version() + ":" + st.forms.length + ":" + st.permissoes.length +
        ":" + JSON.stringify(st.rascunhos) + ":" + st.erro + ":" + (st.aviso || "");

      return view.Memo("plano", versao, () => {
        const filhos = [];

        filhos.push(
          ui.row({ gap: 8, align: "center" }, [
            ui.text(tituloDe(sid), { size: 15, weight: "semibold" }),
            ui.badge({ text: feitas + " / " + total, variant: total > 0 && feitas >= total ? "success" : "neutral" }),
          ])
        );

        filhos.push(
          ui.progressBar({
            value: total > 0 ? feitas : undefined,
            max: Math.max(total, 1),
            tone: total > 0 && feitas >= total ? "success" : "accent",
            height: 8,
            indeterminate: total === 0,
            label: "Progresso do plano",
          })
        );

        if (total === 0) {
          filhos.push(
            ui.text(
              "Nenhuma etapa ainda. Peça ao agente para criar " + PLANO_PATH +
                ' no workspace, ex.: {"titulo":"Meu plano","etapas":["Passo 1","Passo 2"]}. ' +
                "As etapas manuais abaixo também funcionam.",
              { size: 12, color: "text-weak" }
            )
          );
        } else {
          const linhas = etapas.map((et, i) => {
            const rotulo =
              (i < feitas ? "✓ " : i === feitas ? "▶ " : "○ ") + et.titulo;
            const itens = [
              ui.text(rotulo, {
                size: 13,
                color: i < feitas ? "text-weak" : "text",
                weight: i === feitas ? "semibold" : undefined,
              }),
            ];
            if (et.detalhe) itens.push(ui.text(et.detalhe, { size: 12, color: "text-weak" }));
            return ui.col({ gap: 2 }, itens);
          });
          filhos.push(ui.col({ gap: 8 }, linhas));
        }

        filhos.push(
          ui.row({ gap: 8 }, [
            ui.button({
              text: total > 0 && feitas >= total ? "Plano concluído" : "Concluir etapa e avançar",
              size: "small",
              disabled: total === 0 || feitas >= total,
              onPress: view.Handler(() => avancar(sid)),
            }),
            ui.button({
              text: "Voltar uma etapa",
              size: "small",
              disabled: feitas <= 0,
              onPress: view.Handler(() => voltar(sid)),
            }),
            ui.button({
              text: "Atualizar",
              size: "small",
              onPress: view.Handler(() => atualizar(sid)),
            }),
          ])
        );

        const autoLigado = !!automatico.Get(sid);
        filhos.push(
          ui.col({ gap: 4 }, [
            ui.row({ gap: 8, align: "center" }, [
              ui.switch({
                checked: autoLigado,
                disabled: total === 0 || feitas >= total,
                onChange: view.Handler((ev) => {
                  const ligado = !!(ev && ev.checked);
                  automatico.Set(sid, ligado);
                  const r = Sessions.Routed();
                  estavaOcupado[sid] = !!(r && r.busy);
                  if (ligado) sincronizarConcluidas(sid);
                  changed.Fire();
                }),
              }),
              ui.text("Avanço automático", { size: 13, weight: "semibold" }),
              autoLigado
                ? ui.badge({ text: "ligado", variant: "success" })
                : ui.badge({ text: "desligado", variant: "neutral" }),
            ]),
            ui.text(
              'Quando o agente marcar "concluida": true no plano.json ou encerrar a etapa com "[Plano] Etapa concluída pelo agente", o painel avança sozinho. Pausa se houver escolha/permissão pendente.',
              { size: 12, color: "text-weak" }
            ),
            ...(st.aviso ? [ui.text(st.aviso, { size: 12, color: "status-warning" })] : []),
          ])
        );

        if (temArquivo) {
          filhos.push(
            ui.text(
              "Etapas vindas de " + PLANO_PATH + ". Edite esse arquivo para mudá-las; etapas manuais são ignoradas enquanto ele existir.",
              { size: 12, color: "text-weak" }
            )
          );
        } else {
          filhos.push(
            ui.row({ gap: 8, align: "center" }, [
              ui.field({
                editor: novoTitulo,
                placeholder: "Nova etapa (ex.: Revisar com o usuário)",
                size: "small",
                onSubmit: view.Handler(() => adicionarManual(sid)),
              }),
              ui.button({
                text: "Adicionar etapa",
                size: "small",
                onPress: view.Handler(() => adicionarManual(sid)),
              }),
            ])
          );
          if (manuaisLista.length) {
            filhos.push(
              ui.row({ gap: 8 }, [
                ui.button({
                  text: "Limpar etapas manuais",
                  size: "small",
                  onPress: view.Handler(() => {
                    manuais.Set(sid, []);
                    progresso.Set(sid, 0);
                    changed.Fire();
                  }),
                }),
              ])
            );
          }
        }

        // Escolhas do agente (forms pendentes)
        filhos.push(ui.text("Escolhas pendentes", { size: 14, weight: "semibold" }));
        if (!st.forms.length) {
          filhos.push(ui.text("Nenhuma escolha pendente no momento.", { size: 12, color: "text-weak" }));
        } else {
          for (const form of st.forms) {
            const campos = (form.fields || []).filter((f) => !f.hidden);
            const rasc = st.rascunhos[form.id] || {};
            const podeEnviar = Object.keys(rasc).length > 0;
            const itens = [ui.text(form.title || "Escolha do agente", { size: 13, weight: "semibold" })];
            for (const f of campos) itens.push(campoForm(sid, form, f));
            itens.push(
              ui.button({
                text: "Enviar resposta",
                size: "small",
                disabled: !podeEnviar,
                onPress: view.Handler(() => responderForm(sid, form.id)),
              })
            );
            filhos.push(ui.col({ gap: 10 }, itens));
          }
        }

        // Permissões pendentes
        filhos.push(ui.text("Permissões pendentes", { size: 14, weight: "semibold" }));
        if (!st.permissoes.length) {
          filhos.push(ui.text("Nenhuma permissão aguardando.", { size: 12, color: "text-weak" }));
        } else {
          for (const p of st.permissoes) {
            const recursos = Array.isArray(p.resources) ? p.resources.join(", ") : "";
            filhos.push(
              ui.col({ gap: 6 }, [
                ui.text(p.message || p.action || "Permissão solicitada", { size: 13, weight: "semibold" }),
                ...(recursos ? [ui.text(recursos, { size: 12, color: "text-weak" })] : []),
                ui.row({ gap: 8 }, [
                  ui.button({
                    text: "Permitir uma vez",
                    size: "small",
                    onPress: view.Handler(() => responderPermissao(sid, p.id, "once")),
                  }),
                  ui.button({
                    text: "Sempre permitir",
                    size: "small",
                    onPress: view.Handler(() => responderPermissao(sid, p.id, "always")),
                  }),
                  ui.button({
                    text: "Negar",
                    size: "small",
                    onPress: view.Handler(() => responderPermissao(sid, p.id, "reject")),
                  }),
                ]),
              ])
            );
          }
        }

        if (st.erro) {
          filhos.push(ui.text(st.erro, { size: 12, color: "status-danger" }));
        }

        return ui.col({ w: "full", pad: 16, gap: 14, fill: "bg-base" }, filhos);
      });
    },
  });
});
