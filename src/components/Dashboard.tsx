import React, { useState, useEffect } from "react";
import { sessaoAtual } from "../lib/balcaoSessao.js";
import { periodoAfastamento, eventosDoDia } from "../lib/vidaFuncional.js";
import { diasDesdeBackup, precisaLembrarBackup, baixarBackup, adiarLembreteBackup } from "../lib/backupLembrete.js";
import { AppState } from "../types.js";
import { getLocalDateIso, toYmdDate, buscaBate, normalizarTexto } from "../lib/utils.js";
import { 
  Users, Building2, Clock, UserCheck, TrendingUp, PlusCircle, 
  Search, ListTodo, AlertOctagon, PlayCircle, Palmtree, CalendarCheck, Stethoscope, CheckCircle2, Gift,
  X, Trash2, AlertTriangle, FileSpreadsheet, Zap
} from "lucide-react";

interface DashboardProps {
  state: AppState;
  updateState: any;
  onToast: (msg: string, type?: 'ok' | 'err' | 'info') => void;
  setActiveTab: (tab: 'dashboard' | 'sisref' | 'sigrh' | 'importar' | 'vida' | 'produtividade' | 'balcao' | 'relatorio') => void;
  setSisrefSubTab?: (tab: 'setores' | 'avulsa' | 'respostas') => void;
  setRotinaSubTab?: (tab: 'importar' | 'vida' | 'produtividade') => void;
  setSisrefShowPendencias?: (show: boolean) => void;
}

export default function Dashboard({ state, updateState, onToast, setActiveTab, setSisrefSubTab, setRotinaSubTab, setSisrefShowPendencias }: DashboardProps) {
  const [searchTerm, setSearchTerm] = useState("");
  const [currentTime, setCurrentTime] = useState(new Date());
  const [showCompareModal, setShowCompareModal] = useState(false);
  const [modalSearchTerm, setModalSearchTerm] = useState("");

  const normalizeMatricula = (m: any): string => {
    if (!m) return "";
    let clean = String(m).trim().replace(/[^a-zA-Z0-9]/g, "");
    if (/^\d+$/.test(clean) && clean.length > 0 && clean.length < 8) {
      clean = clean.padStart(8, "0");
    }
    return clean.toLowerCase();
  };

  const lastImportedMatriculas = state.config?.lastImportedMatriculas || [];
  const hasImportedHistory = !!state.config?.ultimoUpdateServidores;

  const absentServers = state.servidores.filter(s => {
    if (!hasImportedHistory || lastImportedMatriculas.length === 0) return false;
    const norm = normalizeMatricula(s.matricula);
    return !lastImportedMatriculas.includes(norm);
  });

  const removerServidor = (matricula: string) => {
    if (confirm(`Deseja realmente remover o servidor com matrícula ${matricula} do aplicativo?`)) {
      updateState((prev: AppState) => {
        const novosServidores = prev.servidores.filter(s => s.matricula !== matricula);
        return { servidores: novosServidores };
      });
      onToast(`Servidor ${matricula} removido com sucesso.`, "ok");
    }
  };

  const removerTodosAusentes = () => {
    if (confirm(`ATENÇÃO! Você está prestes a remover todos os ${absentServers.length} servidores ausentes do aplicativo.\n\nEsta ação sincronizará sua lista de servidores, deixando apenas os servidores que estavam presentes no último arquivo importado.\n\nDeseja continuar?`)) {
      updateState((prev: AppState) => {
        const novosServidores = prev.servidores.filter(s => {
          const norm = normalizeMatricula(s.matricula);
          return lastImportedMatriculas.includes(norm);
        });
        return { servidores: novosServidores };
      });
      onToast(`Todos os ${absentServers.length} servidores ausentes foram removidos com sucesso!`, "ok");
      setShowCompareModal(false);
    }
  };

  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(new Date()), 30000); // atualiza a cada 30s
    return () => clearInterval(timer);
  }, []);

  const totalServidores = (state.servidores || []).length;
  const totalSetores = new Set((state.servidores || []).map(s => s?.codLotacao || s?.lotacao || "Sem setor")).size;

  const hoje = getLocalDateIso();
  const hojeStr = hoje;

  // Calculate total and daily lançamentos dynamically from history entries and productivity items
  const histLancamentos = (state.historico || []).reduce((acc, h) => acc + (typeof h?.qtd === 'number' ? h.qtd : 1), 0);

  let prodLancamentos = 0;
  let prodLancamentosHoje = 0;

  if (state.produtividade && typeof state.produtividade === 'object') {
    Object.entries(state.produtividade).forEach(([dateStr, dayData]) => {
      if (dayData && typeof dayData === 'object') {
        const manhaLen = Array.isArray(dayData.manha) ? dayData.manha.length : 0;
        const tardeLen = Array.isArray(dayData.tarde) ? dayData.tarde.length : 0;
        const countDay = manhaLen + tardeLen;
        prodLancamentos += countDay;
        if (dateStr === hojeStr || toYmdDate(dateStr) === hojeStr) {
          prodLancamentosHoje += countDay;
        }
      }
    });
  }

  const histLancamentosHoje = (state.historico || [])
    .filter(h => {
      if (!h || !h.ts) return false;
      const tsStr = toYmdDate(h.ts);
      return tsStr === hojeStr;
    })
    .reduce((acc, h) => acc + (typeof h?.qtd === 'number' ? h.qtd : 1), 0);

  const totalLancamentos = histLancamentos + prodLancamentos;
  const lancamentosHoje = histLancamentosHoje + prodLancamentosHoje;

  const pendenciasAvulsa = state.filaAvulsa?.pendencias?.length || 0;
  const filaAtiva = state.filaAvulsa?.listas?.[state.filaAvulsa?.ativa || "Padrão"] || { fila: [], idx: 0 };
  const servidoresNaFila = filaAtiva.fila.length;

  const diaSemana = currentTime.toLocaleDateString('pt-BR', { weekday: 'long' });
  const horaFormatada = currentTime.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

  // Fila Avulsa Progress
  const filaNome = state.filaAvulsa?.ativa || "Padrão";
  const filaIdx = filaAtiva.idx || 0;
  const progressPct = servidoresNaFila > 0 ? Math.min(100, Math.round((filaIdx / servidoresNaFila) * 100)) : 0;

  // Vida Funcional computations
  const currentYear = currentTime.getFullYear().toString();
  const afastamentos = state.afastamentos || [];

  const currentDayStr = currentTime.getDate().toString().padStart(2, "0");
  const currentMonthStr = (currentTime.getMonth() + 1).toString().padStart(2, "0");

  // Gather ALL férias across all years (exercícios)
  const allFerias: { inicio?: string; fim?: string; processo?: string; exercicio: string }[] = [];
  Object.keys(state.ferias || {}).forEach(yr => {
    const list = state.ferias[yr] || [];
    list.forEach(p => {
      if (p.inicio || p.fim) {
        allFerias.push({ ...p, exercicio: yr });
      }
    });
  });
  // Sort them by starting date ascending
  allFerias.sort((a, b) => (a.inicio || "").localeCompare(b.inicio || ""));

  // Gather ALL abonos across all years (exercícios)
  const allAbonos: { data?: string; processo?: string; exercicio: string }[] = [];
  Object.keys(state.abonos || {}).forEach(yr => {
    const list = state.abonos[yr] || [];
    list.forEach(a => {
      if (a.data) {
        allAbonos.push({ ...a, exercicio: yr });
      }
    });
  });
  // Sort them by date ascending
  allAbonos.sort((a, b) => (a.data || "").localeCompare(b.data || ""));

  // Only next upcoming vacation and abono (posterior to today's system date)
  const proximaFeria = allFerias.find(p => p.inicio && p.inicio >= hoje);
  const proximoAbono = allAbonos.find(a => a.data && a.data >= hoje);

  // Check what is active today based on the dates across all years
  const activeFerias = allFerias.filter(p => {
    if (!p.inicio || !p.fim) return false;
    const todayTime = new Date(hoje + "T00:00:00").getTime();
    const startTime = new Date(p.inicio + "T00:00:00").getTime();
    const endTime = new Date(p.fim + "T00:00:00").getTime();
    return todayTime >= startTime && todayTime <= endTime;
  });

  const activeAbono = allAbonos.filter(a => a.data === hoje);

  const activeAfastamento = afastamentos.filter(a => {
    if (!a) return false;
    const p = periodoAfastamento(a);
    return !!p && hoje >= p.inicio && hoje <= p.fim;
  });

  // Only filter servers if the search term is NOT empty
  const filteredServers = searchTerm.trim() === ""
    ? []
    : (state.servidores || [])
        .filter(s => buscaBate(searchTerm, [s?.nome || ""], s?.matricula || ""))
        .slice(0, 6);

  const iniciarConferenciaAvulsaRapida = () => {
    if (setSisrefSubTab) {
      setSisrefSubTab('avulsa');
    }
    setActiveTab('sisref');
    onToast("Abrindo Fila Avulsa no SISREF...", "info");
  };

  const resolverPendenciasAvulsa = () => {
    if (setSisrefSubTab) {
      setSisrefSubTab('avulsa');
    }
    if (setSisrefShowPendencias) {
      setSisrefShowPendencias(true);
    }
    setActiveTab('sisref');
    onToast("Direcionando para as Pendências no SISREF...", "info");
  };

  const irParaVidaFuncional = () => {
    setActiveTab('vida');
    onToast("Abrindo histórico de Vida Funcional...", "info");
  };

  const irParaAbonoAniversario = () => {
    setActiveTab('sigrh');
    onToast("Abrindo Abono Natalício...", "info");
    setTimeout(() => {
      const el = document.getElementById("abono-natalicio");
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }, 150);
  };

  const irParaSigrh = () => {
    setActiveTab('sigrh');
    onToast("Abrindo painel SIGRH...", "info");
  };

  // ---------- MEU DIA ----------
  const fmtData = (iso?: string) => (iso ? iso.split("-").reverse().join("/") : "");
  const eventosHoje = eventosDoDia(state, hoje);
  const ehEscalaHoje = [1, 3].includes(currentTime.getDay());
  const faltamNaFila = Math.max(0, servidoresNaFila - filaIdx);
  const diaProdHoje: any = Object.entries(state.produtividade || {}).find(([k]) => toYmdDate(k) === hoje)?.[1] || {};
  const qtdN = (a: any) => parseInt(String(a?.qtd ?? ""), 10) || 0;
  const prodHoje = {
    manha: (diaProdHoje.manha || []).length,
    tarde: (diaProdHoje.tarde || []).length,
    atividades: (diaProdHoje.manha || []).length + (diaProdHoje.tarde || []).length,
    itens: [...(diaProdHoje.manha || []), ...(diaProdHoje.tarde || [])].reduce((s: number, a: any) => s + qtdN(a), 0)
  };
  const conferidosHoje = (state.historico || []).filter(h => h?.ts && toYmdDate(h.ts) === hoje).length;
  const ehBalcao = (a: any) => a && !a.emAndamento && (a.origem === "balcao" || a.sistema === "Balcão");
  const contarBalcao = (prefixo: string) => Object.entries<any>(state.produtividade || {}).reduce((n, [k, d]) => {
    if (!toYmdDate(k).startsWith(prefixo)) return n;
    return n + [...(d?.manha || []), ...(d?.tarde || [])].filter(ehBalcao).length;
  }, 0) + Object.entries<string>(state.balcaoAtendimentos || {}).reduce((n, [k, t]) => k.startsWith(prefixo) ? n + String(t || "").split("\n").filter(l => l.trim()).length : n, 0);
  const balcaoHoje = contarBalcao(hoje);
  const balcaoMes = contarBalcao(hoje.slice(0, 7));
  const lerLS = (k: string) => { try { return localStorage.getItem(k); } catch (_) { return null; } };
  const sessaoBalcao = sessaoAtual(state) || (state.config?.balcaoSessao?.inicio ? state.config.balcaoSessao : null);
  const balcaoAtivo = !!sessaoBalcao;
  const topicosBalcaoAtivo = sessaoBalcao?.topicos?.length || 0;
  const rascunhosHoje = (() => { try { return Object.values<any>(JSON.parse(lerLS("ngpesp_prod_rascunhos") || "{}")).filter(r => r?.data === hoje).length; } catch (_) { return 0; } })();
  const diasBackup = diasDesdeBackup();
  const [lembrarBackup, setLembrarBackup] = useState(precisaLembrarBackup());
  const pendentesAfasSisref = (state.afastamentos || []).filter(a => a && a.sisref !== "sim" && a.sisref !== "naoPrecisa").length;

  return (
    <div className="space-y-6 pb-12 animate-fade-in">
      {/* MEU DIA */}
      <div className="flex items-end justify-between gap-3 flex-wrap">
        <div>
          <div className="text-xs font-bold text-[var(--text2)] uppercase tracking-wider">Meu dia</div>
          <h1 className="text-2xl lg:text-3xl font-black text-[var(--text)] capitalize">{diaSemana}, {currentTime.toLocaleDateString("pt-BR", { day: "2-digit", month: "long" })}</h1>
        </div>
        <div className="text-3xl font-mono font-black tabular-nums text-[var(--text)]">{horaFormatada}</div>
      </div>

      {pendentesAfasSisref > 0 && (
        <button
          type="button"
          onClick={irParaVidaFuncional}
          className="w-full text-left rounded-2xl border border-red-500/40 bg-red-500/10 px-4 py-3 flex items-center justify-between gap-3 flex-wrap hover:bg-red-500/15 transition-colors"
        >
          <span className="text-xs font-bold text-red-700 dark:text-red-300">
            ⚠ Você tem {pendentesAfasSisref} afastamento(s) seu(s) ainda não lançado(s) no SISREF.
          </span>
          <span className="text-xs font-bold text-red-700 dark:text-red-300">Ver na Vida Funcional →</span>
        </button>
      )}

      {lembrarBackup && (
        <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2 flex items-center justify-between gap-3 flex-wrap">
          <span className="text-[11px] font-semibold text-[var(--text2)]">
            💾 {diasBackup === null ? "Nenhum backup baixado neste computador." : `Último backup baixado há ${diasBackup} dias.`} Os dados já estão na nuvem; o arquivo é uma cópia extra.
          </span>
          <span className="flex gap-2">
            <button type="button" onClick={() => { adiarLembreteBackup(); setLembrarBackup(false); }} className="px-2.5 py-1 rounded-lg text-[var(--text2)] hover:bg-[var(--surface)] text-[11px] font-bold">Lembrar em 7 dias</button>
            <button type="button" onClick={() => { baixarBackup(state); setLembrarBackup(false); onToast("Backup baixado.", "ok"); }} className="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold">Baixar backup</button>
          </span>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {/* Hoje */}
        <button type="button" onClick={irParaVidaFuncional} className="text-left bento-card p-5 flex flex-col gap-2 hover:border-emerald-400">
          <div className="text-[10px] font-bold text-[var(--text2)] uppercase tracking-wider flex items-center gap-1"><CalendarCheck size={13} /> Hoje</div>
          {eventosHoje.length > 0 ? (
            <div className="text-base font-black text-emerald-600 dark:text-emerald-400 leading-snug">{eventosHoje.map(e => e.texto).join(" · ")}</div>
          ) : (
            <div className={`text-base font-black ${ehEscalaHoje ? "text-emerald-600 dark:text-emerald-400" : "text-[var(--text)]"}`}>{ehEscalaHoje ? "Dia de escala" : "Expediente normal"}</div>
          )}
          <div className="text-[11px] font-semibold text-[var(--text2)]">
            {ehEscalaHoje ? "7h–12h / 13h–18h" : "Fora da escala regular"}
            {proximaFeria ? ` · próximas férias em ${fmtData(proximaFeria.inicio)}` : ""}
          </div>
        </button>

        {/* Fila */}
        <div className="bento-card p-5 flex flex-col gap-2">
          <div className="text-[10px] font-bold text-[var(--text2)] uppercase tracking-wider flex items-center gap-1 justify-between">
            <span className="flex items-center gap-1"><ListTodo size={13} /> Fila "{filaNome}"</span>
            {pendenciasAvulsa > 0 && <button type="button" onClick={resolverPendenciasAvulsa} className="px-1.5 rounded-full bg-red-500/15 text-red-600 dark:text-red-400 normal-case">{pendenciasAvulsa} pendência(s)</button>}
          </div>
          <div className="text-base font-black text-[var(--text)]">
            {servidoresNaFila > 0 ? (faltamNaFila > 0 ? `Faltam ${faltamNaFila} de ${servidoresNaFila}` : "Fila concluída") : "Fila vazia"}
          </div>
          <div className="w-full bg-[var(--bg)] h-1.5 rounded-full overflow-hidden"><div className="bg-indigo-600 h-full rounded-full" style={{ width: `${progressPct}%` }} /></div>
          <div className="flex gap-2 mt-1">
            <button onClick={iniciarConferenciaAvulsaRapida} className="flex-1 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5">
              <PlayCircle size={14} /> Continuar
            </button>
            <button
              onClick={() => { try { const url = new URL(window.location.href); url.searchParams.set("app", "lancamento"); window.open(url.toString(), "LancadorSisrefApp", "width=1180,height=840,menubar=no,toolbar=no"); } catch (_) {} }}
              className="px-3 py-2 bg-gradient-to-r from-blue-600 to-indigo-600 text-white rounded-xl text-xs font-bold flex items-center gap-1"
              title="Abrir o lançador em janela separada"
            >
              <Zap size={13} className="fill-current text-amber-300" /> Lançador
            </button>
          </div>
        </div>

        {/* Produtividade */}
        <button type="button" onClick={() => setActiveTab('produtividade')} className="text-left bento-card p-5 flex flex-col gap-2 hover:border-[var(--blue-mid)]">
          <div className="text-[10px] font-bold text-[var(--text2)] uppercase tracking-wider flex items-center gap-1"><TrendingUp size={13} /> Produtividade de hoje</div>
          <div className="text-base font-black text-[var(--text)]">{prodHoje.atividades} atividade(s) · <span className="text-[var(--blue-mid)]">{prodHoje.itens} itens</span></div>
          <div className="text-[11px] font-semibold text-[var(--text2)]">
            Manhã: {prodHoje.manha} · Tarde: {prodHoje.tarde}{conferidosHoje > 0 ? ` · ${conferidosHoje} servidor(es) conferido(s)` : ""}
          </div>
          {rascunhosHoje > 0 && <div className="text-[11px] font-bold text-amber-600 dark:text-amber-400">{rascunhosHoje} atividade(s) ainda não salva(s)</div>}
        </button>

        {/* Balcão */}
        <button type="button" onClick={() => setActiveTab('balcao')} className="text-left bento-card p-5 flex flex-col gap-2 hover:border-teal-400">
          <div className="text-[10px] font-bold text-[var(--text2)] uppercase tracking-wider flex items-center gap-1"><Users size={13} /> Balcão</div>
          {balcaoAtivo ? (
            <div className="text-base font-black text-emerald-600 dark:text-emerald-400">Atendimento aberto · {topicosBalcaoAtivo} tópico(s)</div>
          ) : (
            <div className="text-base font-black text-[var(--text)]">{balcaoHoje} atendimento(s) hoje</div>
          )}
          <div className="text-[11px] font-semibold text-[var(--text2)]">{balcaoMes} no mês</div>
        </button>
      </div>

      {/* Ações Rápidas + Busca */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Busca por Servidor */}
        <div className="lg:col-span-7 space-y-6">
          <div className="bg-[var(--surface)] border border-[var(--border)] rounded-3xl p-6 shadow-xs">
            <div className="flex items-center justify-between gap-2 flex-wrap mb-4">
              <h2 className="text-lg font-black flex items-center gap-2">
                <Search size={20} className="text-[var(--blue-mid)]" /> Pesquisa de Servidores
              </h2>
              <button type="button" onClick={() => state.config?.ultimoUpdateServidores && setShowCompareModal(true)} className="text-[11px] font-bold text-[var(--text2)] hover:text-[var(--blue-mid)] flex items-center gap-1.5" title={state.config?.ultimoUpdateServidores ? "Comparar com o último extrator importado" : undefined}>
                {totalServidores} servidores · {totalSetores} setores
                {absentServers.length > 0 && <span className="px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300">{absentServers.length} ausentes</span>}
              </button>
            </div>
            <div className="flex items-center gap-4 bg-[var(--bg)]/10 border border-[var(--border2)] rounded-2xl p-4">
              <Search size={22} className="text-[var(--text2)]" />
              <input 
                type="text" 
                placeholder="Digite o nome ou matrícula do servidor..." 
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="flex-1 bg-transparent text-lg outline-none placeholder:text-[var(--text2)]"
              />
            </div>

            {/* Match Results only display when searchTerm has values */}
            {searchTerm.trim() !== "" ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mt-4">
                {filteredServers.length > 0 ? (
                  filteredServers.map(s => (
                    <div key={s.matricula} className="p-4 border border-[var(--border)] rounded-2xl hover:border-blue-400 bg-[var(--surface)] transition-colors flex justify-between items-center group">
                      <div>
                        <div className="font-semibold group-hover:text-[var(--blue-mid)]">{s.nome}</div>
                        <div className="text-xs font-mono text-[var(--text2)]">{s.matricula}</div>
                        {s.lotacao && <div className="text-[10px] uppercase text-[var(--text2)] mt-0.5">{s.lotacao}</div>}
                      </div>
                      <button 
                        onClick={() => {
                          navigator.clipboard.writeText(String(s.matricula));
                          onToast(`Matrícula ${s.matricula} copiada`, "info");
                        }}
                        title={`Copiar a matrícula de ${s.nome}`}
                        className="text-xs px-4 py-2 bg-[var(--blue-light)] text-[var(--blue-mid)] rounded-xl hover:bg-[var(--blue-mid)] hover:text-white transition-all font-bold shrink-0"
                      >
                        Copiar mat.
                      </button>
                    </div>
                  ))
                ) : (
                  <div className="col-span-2 text-center py-6 text-sm text-[var(--text2)]">
                    Nenhum servidor encontrado para "{searchTerm}"
                  </div>
                )}
              </div>
            ) : (
              <div className="text-center py-4 text-xs text-[var(--text2)] font-medium">
                Insira o nome ou a matrícula para buscar servidores.
              </div>
            )}
          </div>

          {/* Vida Funcional do Dia Panel */}
          <div className="bg-[var(--surface)] border border-[var(--border)] rounded-3xl p-6 shadow-xs">
            <h2 className="text-lg font-black mb-4 flex items-center gap-2 text-[var(--text)]">
              <Palmtree size={20} className="text-emerald-500" /> Vida Funcional (Exercícios)
            </h2>

            {/* Current day status indicator */}
            <div className="mb-6 p-4 rounded-2xl border bg-[var(--bg)]/5 flex items-center gap-4">
              <div className="w-12 h-12 rounded-full flex items-center justify-center bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600">
                <CheckCircle2 size={24} />
              </div>
              <div className="flex-1">
                <div className="text-xs font-bold text-[var(--text2)] uppercase tracking-wider">Status Hoje ({currentDayStr}/{currentMonthStr})</div>
                <div className="font-bold text-sm">
                  {activeFerias.length > 0 ? (
                    <span className="text-amber-600 flex items-center gap-1">🌴 Férias Ativas: {activeFerias[0].inicio} a {activeFerias[0].fim} (Ex. {activeFerias[0].exercicio})</span>
                  ) : activeAbono.length > 0 ? (
                    <span className="text-blue-600 flex items-center gap-1">📅 Abono gozado hoje ({activeAbono[0].processo || "Sem processo"}) (Ex. {activeAbono[0].exercicio})</span>
                  ) : activeAfastamento.length > 0 ? (
                    <span className="text-red-500 flex items-center gap-1">🩺 Ausência: {activeAfastamento[0].tipo} ({activeAfastamento[0].sisref || "Sisref"})</span>
                  ) : (
                    <span className="text-emerald-600">Escala normal.</span>
                  )}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Próximas Férias card */}
              <div 
                onClick={irParaVidaFuncional}
                className="group p-5 bg-[var(--bg)] hover:bg-[var(--surface-hover)] border border-[var(--border)] hover:border-amber-400 rounded-2xl cursor-pointer transition-all duration-200 shadow-2xs flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between mb-3">
                    <div className="flex items-center gap-2 text-xs font-black text-amber-600 uppercase tracking-wide">
                      <Palmtree size={16} /> Próximas Férias
                    </div>
                    <span className="text-[10px] text-[var(--text2)] group-hover:text-amber-600 transition-colors">Ver todas →</span>
                  </div>
                  {proximaFeria ? (
                    <div>
                      <div className="font-bold text-[var(--text)] text-sm">
                        Exercício {proximaFeria.exercicio}
                      </div>
                      <div className="text-[var(--text2)] text-xs font-mono mt-1">
                        {proximaFeria.inicio ? new Date(proximaFeria.inicio + "T12:00:00").toLocaleDateString('pt-BR') : '—'} a {proximaFeria.fim ? new Date(proximaFeria.fim + "T12:00:00").toLocaleDateString('pt-BR') : '—'}
                      </div>
                      {proximaFeria.processo && (
                        <div className="text-[10px] text-[var(--text2)] font-semibold mt-1">
                          SEI: {proximaFeria.processo}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="text-xs text-[var(--text2)] italic py-2">
                      Nenhuma programação futura encontrada.
                    </div>
                  )}
                </div>
              </div>

              {/* Próximo Abono card */}
              <div 
                onClick={irParaVidaFuncional}
                className="group p-5 bg-[var(--bg)] hover:bg-[var(--surface-hover)] border border-[var(--border)] hover:border-blue-400 rounded-2xl cursor-pointer transition-all duration-200 shadow-2xs flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between mb-3">
                    <div className="flex items-center gap-2 text-xs font-black text-blue-600 uppercase tracking-wide">
                      <CalendarCheck size={16} /> Próximo Abono
                    </div>
                    <span className="text-[10px] text-[var(--text2)] group-hover:text-blue-600 transition-colors">Ver todos →</span>
                  </div>
                  {proximoAbono ? (
                    <div>
                      <div className="font-bold text-[var(--text)] text-sm">
                        Exercício {proximoAbono.exercicio}
                      </div>
                      <div className="text-[var(--text2)] text-xs font-mono mt-1">
                        {new Date(proximoAbono.data + "T12:00:00").toLocaleDateString('pt-BR')}
                      </div>
                      {proximoAbono.processo && (
                        <div className="text-[10px] text-[var(--text2)] font-semibold mt-1">
                          SEI: {proximoAbono.processo}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="text-xs text-[var(--text2)] italic py-2">
                      Nenhum agendamento futuro encontrado.
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Sidebar de Ações */}
        <div className="lg:col-span-5 space-y-5">
          <button 
            onClick={() => setActiveTab('balcao')}
            className="w-full bento-card p-8 flex items-center gap-6 hover:scale-[1.02] active:scale-95 transition-all group cursor-pointer"
          >
            <div className="w-16 h-16 bg-blue-100 dark:bg-blue-900/50 rounded-2xl flex items-center justify-center group-hover:rotate-12 transition-transform flex-shrink-0">
              <UserCheck size={36} className="text-blue-600" />
            </div>
            <div className="text-left">
              <div className="font-bold text-2xl">Atendimento Balcão</div>
              <div className="text-[var(--text2)]">Iniciar novo atendimento</div>
            </div>
          </button>

          <button 
            onClick={() => setActiveTab('produtividade')}
            className="w-full bento-card p-8 flex items-center gap-6 hover:scale-[1.02] active:scale-95 transition-all group cursor-pointer"
          >
            <div className="w-16 h-16 bg-emerald-100 dark:bg-emerald-900/50 rounded-2xl flex items-center justify-center group-hover:scale-105 transition-transform flex-shrink-0">
              <TrendingUp size={36} className="text-emerald-600" />
            </div>
            <div className="text-left">
              <div className="font-bold text-2xl">Produtividade</div>
              <div className="text-[var(--text2)]">Lançar atividades do dia</div>
            </div>
          </button>

          <button 
            onClick={irParaAbonoAniversario}
            className="w-full bento-card p-8 flex items-center gap-6 hover:scale-[1.02] active:scale-95 transition-all group cursor-pointer"
          >
            <div className="w-16 h-16 bg-amber-100 dark:bg-amber-900/50 rounded-2xl flex items-center justify-center group-hover:scale-110 transition-transform flex-shrink-0">
              <Gift size={36} className="text-amber-600" />
            </div>
            <div className="text-left">
              <div className="font-bold text-2xl">Abono Aniversário</div>
              <div className="text-[var(--text2)]">Análise de abono natalício</div>
            </div>
          </button>

          <button 
            onClick={irParaSigrh}
            className="w-full bento-card p-8 flex items-center gap-6 hover:scale-[1.02] active:scale-95 transition-all group cursor-pointer"
          >
            <div className="w-16 h-16 bg-indigo-100 dark:bg-indigo-900/50 rounded-2xl flex items-center justify-center group-hover:rotate-6 transition-transform flex-shrink-0">
              <Building2 size={36} className="text-indigo-600" />
            </div>
            <div className="text-left">
              <div className="font-bold text-2xl">Conferir SEI</div>
              <div className="text-[var(--text2)]">Verificar no SIGRH</div>
            </div>
          </button>

          {pendenciasAvulsa > 0 && (
            <div className="bento-card p-6 border-red-300 bg-red-50/50 dark:bg-red-950/30">
              <div className="flex items-center gap-3 text-red-600">
                <AlertOctagon size={28} />
                <div>
                  <div className="font-bold">Pendências Avulsa</div>
                  <div className="text-3xl font-black">{pendenciasAvulsa}</div>
                </div>
              </div>
              <button onClick={resolverPendenciasAvulsa} className="mt-4 w-full text-red-600 hover:bg-red-100 dark:hover:bg-red-950/50 py-3 rounded-2xl font-bold transition-all cursor-pointer">
                Resolver Pendências
              </button>
            </div>
          )}
        </div>
      </div>

      {showCompareModal && (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4 backdrop-blur-xs">
          <div className="bg-[var(--surface)] w-full max-w-2xl rounded-2xl p-6 shadow-xl border border-[var(--border)] flex flex-col max-h-[85vh] animate-in fade-in zoom-in duration-200">
            <div className="flex items-center justify-between border-b border-[var(--border)] pb-4">
              <div className="flex items-center gap-2">
                <FileSpreadsheet className="text-[var(--blue-mid)]" size={24} />
                <h3 className="text-xl font-black text-[var(--text)] tracking-tight">
                  Comparação do Último Lote Importado
                </h3>
              </div>
              <button title="Fechar" aria-label="Fechar" 
                onClick={() => {
                  setShowCompareModal(false);
                  setModalSearchTerm("");
                }}
                className="p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
              >
                <X size={20} className="text-[var(--text2)]" />
              </button>
            </div>

            {/* Content */}
            <div className="flex-1 overflow-y-auto py-4 space-y-4 pr-1">
              {/* Stats & Explanation */}
              <div className="grid grid-cols-3 gap-4">
                <div className="bg-slate-50 dark:bg-slate-900/40 p-4 rounded-xl border border-[var(--border)] text-center">
                  <div className="text-xs font-bold text-[var(--text2)] uppercase">No Aplicativo</div>
                  <div className="text-2xl font-black text-[var(--text)] mt-1">{totalServidores}</div>
                </div>
                <div className="bg-slate-50 dark:bg-slate-900/40 p-4 rounded-xl border border-[var(--border)] text-center">
                  <div className="text-xs font-bold text-[var(--text2)] uppercase">No Último Extrator</div>
                  <div className="text-2xl font-black text-[var(--text)] mt-1">
                    {state.config?.lastImportCount || lastImportedMatriculas.length || 0}
                  </div>
                </div>
                <div className="bg-amber-50 dark:bg-amber-950/20 p-4 rounded-xl border border-amber-200 dark:border-amber-900/40 text-center">
                  <div className="text-xs font-bold text-amber-700 dark:text-amber-400 uppercase">Divergentes (Ausentes)</div>
                  <div className="text-2xl font-black text-amber-600 dark:text-amber-400 mt-1">
                    {absentServers.length}
                  </div>
                </div>
              </div>

              {!hasImportedHistory || lastImportedMatriculas.length === 0 ? (
                <div className="bg-blue-50 dark:bg-blue-950/20 border border-blue-200 dark:border-blue-900/30 p-5 rounded-xl text-sm text-[var(--text)] leading-relaxed space-y-3">
                  <div className="flex gap-2 items-center text-blue-600 dark:text-blue-400 font-bold">
                    <AlertTriangle size={18} />
                    <span>Nenhum controle de lote ativo</span>
                  </div>
                  <p>
                    Não foram encontrados registros do controle de matrículas do último arquivo importado no banco de dados local.
                  </p>
                  <p className="text-xs text-[var(--text2)]">
                    Para habilitar esta comparação e visualizar quais servidores estão no aplicativo mas não no extrator, realize uma nova importação de servidores pela aba <strong className="font-bold">"Rotina" &gt; "Importador de servidores"</strong> ou restaure do backup.
                  </p>
                </div>
              ) : (
                <>
                  <div className="bg-slate-50 dark:bg-slate-900/40 p-4 rounded-xl border border-[var(--border)] text-xs text-[var(--text2)] leading-relaxed flex gap-3 items-start">
                    <AlertTriangle size={24} className="text-amber-500 flex-shrink-0 mt-0.5" />
                    <div>
                      <strong className="font-bold text-[var(--text)]">Por que estes servidores estão ausentes?</strong>
                      <p className="mt-1">
                        Estes servidores constam no banco de dados do aplicativo, mas não estavam presentes no último arquivo importado (extrator de SISREF/SIGRH ou planilha de backup). Isso geralmente indica servidores desligados, transferidos, aposentados ou que não pertencem mais a este lote de servidores.
                      </p>
                    </div>
                  </div>

                  {absentServers.length === 0 ? (
                    <div className="bg-green-50 dark:bg-green-950/20 border border-green-200 dark:border-green-900/30 p-6 rounded-xl text-center space-y-2">
                      <div className="text-green-600 dark:text-green-400 font-bold text-lg">Excelente!</div>
                      <p className="text-sm text-[var(--text2)]">
                        Todos os servidores atualmente no aplicativo estão presentes no último extrator importado. Sem divergências encontradas!
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between gap-4">
                        <div className="relative flex-1">
                          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text2)]" />
                          <input 
                            type="text" 
                            placeholder="Buscar entre os servidores ausentes..."
                            value={modalSearchTerm}
                            onChange={(e) => setModalSearchTerm(e.target.value)}
                            className="w-full text-xs pl-9 pr-3 py-2 bg-[var(--bg)] border border-[var(--border)] rounded-xl outline-none focus:border-[var(--blue-mid)] transition-all"
                          />
                        </div>
                        <button 
                          onClick={removerTodosAusentes}
                          className="bg-red-500 hover:bg-red-600 text-white text-xs font-bold px-4 py-2.5 rounded-xl transition-all flex items-center gap-1.5 cursor-pointer shadow-sm shadow-red-500/10"
                        >
                          <Trash2 size={14} />
                          Remover Todos
                        </button>
                      </div>

                      {/* Scrollable list */}
                      <div className="border border-[var(--border)] rounded-xl overflow-hidden bg-[var(--bg)]">
                        <div className="grid grid-cols-12 bg-slate-50 dark:bg-slate-900/60 p-2.5 text-[10px] font-bold text-[var(--text2)] uppercase border-b border-[var(--border)]">
                          <div className="col-span-3">Matrícula</div>
                          <div className="col-span-5">Nome / Cargo</div>
                          <div className="col-span-3">Lotação</div>
                          <div className="col-span-1 text-center">Ações</div>
                        </div>
                        <div className="max-h-[250px] overflow-y-auto divide-y divide-[var(--border)]">
                          {absentServers
                            .filter(s => buscaBate(modalSearchTerm, [s.nome, s.cargo, s.lotacao], s.matricula))
                            .map(s => (
                              <div key={s.matricula} className="grid grid-cols-12 p-2.5 text-xs hover:bg-slate-50 dark:hover:bg-slate-900/20 transition-colors items-center">
                                <div className="col-span-3 font-mono font-bold text-[var(--text)]">{s.matricula}</div>
                                <div className="col-span-5 pr-2">
                                  <div className="font-bold text-[var(--text)] uppercase truncate">{s.nome}</div>
                                  <div className="text-[10px] text-[var(--text2)] uppercase truncate">{s.cargo || "Não Informado"}</div>
                                </div>
                                <div className="col-span-3 text-[10px] text-[var(--text2)] uppercase truncate pr-2" title={s.lotacao}>
                                  {s.lotacao || "Sem lotação"}
                                </div>
                                <div className="col-span-1 flex justify-center">
                                  <button 
                                    onClick={() => removerServidor(s.matricula)}
                                    className="p-1 hover:bg-red-50 hover:text-red-500 rounded transition-colors text-[var(--text2)] cursor-pointer"
                                    title={`Remover ${s.nome} do aplicativo`}
                                  >
                                    <Trash2 size={14} />
                                  </button>
                                </div>
                              </div>
                            ))}

                          {absentServers.filter(s => buscaBate(modalSearchTerm, [s.nome, s.cargo, s.lotacao], s.matricula)).length === 0 && (
                            <div className="p-8 text-center text-xs text-[var(--text2)]">
                              Nenhum servidor ausente corresponde aos termos da pesquisa.
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>

            <div className="border-t border-[var(--border)] pt-4 flex justify-end">
              <button 
                onClick={() => {
                  setShowCompareModal(false);
                  setModalSearchTerm("");
                }}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-xs font-bold rounded-xl transition-all cursor-pointer text-[var(--text)]"
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

