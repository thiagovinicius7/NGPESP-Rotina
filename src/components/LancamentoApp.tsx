import { atualizarProdutividadeSisref } from "../lib/produtividadeSisref.js";
import { lerTextoSisref, servidoresSelecionados, colocarNaFilaAtiva, progressoFilaAtiva, contarDiasParaAtualizar, atualizarDiasNaFilaAtiva } from "../lib/sisrefImport.js";
import { Tema, proximoTema, nomeTema, IconeTema } from "../lib/temas.js";
import RecentLaunchWarning from "./RecentLaunchWarning.js";
import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { AppState, Server, HistoryEntry, QueueServer, QueueOcorrencia } from "../types.js";
import { ordenarFilas, padronizarNomeFila, sugerirProximaFila, filaConcluida } from "../lib/filas.js";
import { getLocalDateIso, toYmdDate, cleanTipoName, getOccurrenceRuleAlert, findCasoEspecial, extrairPeriodoSisref, textoDiasOcorrencia, buscaBate, normalizarTexto } from "../lib/utils.js";
import ModalCasosEspeciais from "./ModalCasosEspeciais.js";
import { resumirFila, proximoPorFazer, pct, ROTULO_SITUACAO, Situacao } from "../lib/situacaoFila.js";
import { 
  Zap, CheckCheck, Copy, AlertOctagon, CornerUpLeft, Plus, Trash2, 
  ChevronLeft, ChevronRight, CheckSquare, ListTodo, MessageSquareQuote, 
  Search, ExternalLink, Moon, Sun, Droplet, Maximize2, Minimize2, 
  HelpCircle, RefreshCw, X, ArrowLeft, ArrowRight, Check, Sparkles,
  Layers, Bookmark, Share2, Download, Monitor, Laptop, BookmarkPlus,
  CheckCircle2, Cloud, UploadCloud, AlertTriangle, ShieldAlert, Info,
  Star
} from "lucide-react";

const MOTIVOS_PENDENCIA = ["Sem documento", "Documento ilegível", "Aguarda homologação", "Tratativa errada", "Sem assinatura"];

interface LancamentoAppProps {
  state: AppState;
  updateState: (newState: Partial<AppState> | ((prev: AppState) => Partial<AppState>)) => void;
  onToast: (msg: string, type?: 'ok' | 'err' | 'info') => void;
  openModal?: (nome: string, mat: string, setor: string, onConfirm: (qtd: number) => void, defaultQtd?: number) => void;
  onSwitchToFullApp?: () => void;
  theme: Tema;
  setTheme: (t: Tema) => void;
  forceSync?: () => void;
  forcePushThisDeviceToCloud?: () => Promise<void>;
  forcePullFromCloud?: () => Promise<void>;
  syncing?: boolean;
  cloudSynced?: boolean;
}

const normalizeMatricula = (m: any): string => {
  if (!m) return "";
  let clean = String(m).trim().replace(/[^a-zA-Z0-9]/g, "");
  if (/^\d+$/.test(clean) && clean.length > 0 && clean.length < 8) {
    clean = clean.padStart(8, "0");
  }
  return clean.toLowerCase();
};

const formatMatricula = (m: any): string => {
  if (!m) return "";
  let clean = String(m).trim().replace(/[^a-zA-Z0-9]/g, "");
  if (/^\d+$/.test(clean) && clean.length > 0 && clean.length < 8) {
    clean = clean.padStart(8, "0");
  }
  return clean.toUpperCase();
};

const getOfficialServer = (mat: string, fallbackNome: string, servidores: Server[] = []): { matricula: string; nome: string } => {
  if (!mat && !fallbackNome) return { matricula: formatMatricula(mat) || "", nome: fallbackNome || "" };

  const normMat = normalizeMatricula(mat);
  if (normMat && servidores && servidores.length > 0) {
    const srvByMat = servidores.find(s => normalizeMatricula(s.matricula) === normMat);
    if (srvByMat) {
      return { matricula: formatMatricula(srvByMat.matricula), nome: srvByMat.nome };
    }
  }

  if (fallbackNome && servidores && servidores.length > 0) {
    const normNome = fallbackNome.trim().toLowerCase();
    const srvByName = servidores.find(s => s.nome && s.nome.trim().toLowerCase() === normNome);
    if (srvByName) {
      return { matricula: formatMatricula(srvByName.matricula), nome: srvByName.nome };
    }
  }

  return { matricula: formatMatricula(mat) || "", nome: fallbackNome || "" };
};

export default function LancamentoApp({
  state,
  updateState,
  onToast,
  openModal,
  onSwitchToFullApp,
  theme,
  setTheme,
  forceSync,
  forcePushThisDeviceToCloud,
  forcePullFromCloud,
  syncing,
  cloudSynced
}: LancamentoAppProps) {
  // Drawer and Dialog states
  const [showPendenciasDrawer, setShowPendenciasDrawer] = useState(false);
  const [showRespostasDrawer, setShowRespostasDrawer] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);
  const [showShortcutsModal, setShowShortcutsModal] = useState(false);
  const [showSaveShortcutModal, setShowSaveShortcutModal] = useState(false);
  const [showQueueListDrawer, setShowQueueListDrawer] = useState(false);
  const [showCasosModal, setShowCasosModal] = useState(false);
  const [copiedRecently, setCopiedRecently] = useState(false);

  const casosEspeciaisList = useMemo(() => {
    return state.config?.casosEspeciais || state.casosEspeciais || [];
  }, [state.config?.casosEspeciais, state.casosEspeciais]);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [deferredInstallPrompt, setDeferredInstallPrompt] = useState<any>(null);

  // Launch Quantity Confirmation Modal
  const [confirmModal, setConfirmModal] = useState<{
    show: boolean;
    nome: string;
    mat: string;
    setor: string;
    qtd: number;
    checkedOcs: any[];
    marcarTodas?: boolean; // nada estava marcado: marca as ocorrências ao salvar
  } | null>(null);
  const [confirmInputVal, setConfirmInputVal] = useState<string>("1");
  // Janela de pendência com motivos prontos
  const [pendModal, setPendModal] = useState(false);
  const [pendMotivo, setPendMotivo] = useState("");
  // Lista da fila: busca e filtro
  const [listaBusca, setListaBusca] = useState("");
  const [listaFiltro, setListaFiltro] = useState<"todos" | Situacao>("todos");
  // Título próprio na aba do navegador / barra de tarefas
  useEffect(() => {
    const anterior = document.title;
    document.title = "⚡ Lançador SISREF — NGPESP";
    return () => { document.title = anterior; };
  }, []);
  const [showMaisMenu, setShowMaisMenu] = useState(false);
  // Fecha o menu "⋯" ao clicar fora dele
  useEffect(() => {
    if (!showMaisMenu) return;
    const fechar = () => setShowMaisMenu(false);
    const t = setTimeout(() => window.addEventListener("click", fechar), 0);
    return () => { clearTimeout(t); window.removeEventListener("click", fechar); };
  }, [showMaisMenu]);
  const confirmModalOpenRef = useRef(false);
  const jumpToQueueIndexRef = useRef<(i: number) => void>(() => {});
  useEffect(() => { confirmModalOpenRef.current = !!confirmModal?.show || pendModal; }, [confirmModal, pendModal]);

  // Listen for PWA beforeinstallprompt event
  useEffect(() => {
    const handleBeforeInstall = (e: any) => {
      e.preventDefault();
      setDeferredInstallPrompt(e);
    };
    const handleAppInstalled = () => {
      setDeferredInstallPrompt(null);
      onToast("Lançador SISREF instalado como aplicativo!", "ok");
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    window.addEventListener('appinstalled', handleAppInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, [onToast]);

  // Scroll detection to show sticky progress bar only when the main "Progresso da Fila" leaves view
  const statsSectionRef = useRef<HTMLElement | null>(null);
  const [showStickyProgressBar, setShowStickyProgressBar] = useState(false);

  useEffect(() => {
    const handleScroll = () => {
      if (statsSectionRef.current) {
        const rect = statsSectionRef.current.getBoundingClientRect();
        // Shows the sticky progress bar when the top of the stats section scrolls past the top header
        setShowStickyProgressBar(rect.top < 10);
      }
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    handleScroll();
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  // Import State
  const [importTxt, setImportTxt] = useState("");
  const [importResultados, setImportResultados] = useState<QueueServer[]>([]);
  const [importSelected, setImportSelected] = useState<Record<number, boolean>>({});

  // Quick Answers state
  const [respBusca, setRespBusca] = useState("");
  const [respForm, setRespForm] = useState<{ idx: number; nome: string; texto: string } | null>(null);

  // Current Active Queue
  const activeQueueName = state.filaAvulsa?.ativa || "Padrão";
  const currentQueue = state.filaAvulsa?.listas?.[activeQueueName] || { fila: [], idx: 0 };
  const currentQueueServer = currentQueue.fila[currentQueue.idx];

  // Statistics calculation
  const totalServers = currentQueue.fila.length;
  const serversDone = Math.min(totalServers, currentQueue.idx);
  const remainingServers = Math.max(0, totalServers - currentQueue.idx);

  const totalLancamentos = useMemo(() => {
    return currentQueue.fila.reduce((sum, s) => sum + (s.ocorrencias?.length || 0), 0);
  }, [currentQueue.fila]);

  const lancamentosConcluidosPre = useMemo(() => {
    return currentQueue.fila.slice(0, currentQueue.idx).reduce((sum, s) => sum + (s.ocorrencias?.length || 0), 0);
  }, [currentQueue.fila, currentQueue.idx]);

  const lancamentosConcluidosCur = useMemo(() => {
    return currentQueueServer ? currentQueueServer.ocorrencias.filter(o => o.checked).length : 0;
  }, [currentQueueServer]);

  const lancamentosConcluidos = lancamentosConcluidosPre + lancamentosConcluidosCur;
  const remainingLancamentos = Math.max(0, totalLancamentos - lancamentosConcluidos);

  const progressoPct = totalServers > 0 
    ? Math.min(100, Math.round((currentQueue.idx / totalServers) * 100))
    : 0;

  // Situação real (lançado, parcial, pulado, pendência, a fazer) — não depende só da posição
  const resumo = useMemo(
    () => resumirFila(activeQueueName, currentQueue.fila, Math.max(currentQueue.idx, currentQueue.maxIdx || 0), state.historico || [], state.filaAvulsa?.pendencias || []),
    [activeQueueName, currentQueue.fila, currentQueue.idx, currentQueue.maxIdx, state.historico, state.filaAvulsa?.pendencias]
  );
  const infoAtual = resumo.infos[currentQueue.idx];
  const barraPct = resumo.total > 0 ? Math.min(100, (resumo.lancados / resumo.total) * 100) : 0;

  const progressoLancamentosPct = totalLancamentos > 0 
    ? Math.min(100, Math.round((lancamentosConcluidos / totalLancamentos) * 100))
    : 0;

  // Copy Matrícula Helper
  const copiarMatricula = useCallback(async (mat: string) => {
    if (!mat) return;
    const formatted = formatMatricula(mat);
    let ok = false;
    try {
      await navigator.clipboard.writeText(formatted);
      ok = true;
    } catch (_) {
      // Plano B (quando a janela acabou de receber o foco, a API pode recusar)
      try {
        const ta = document.createElement("textarea");
        ta.value = formatted;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        ok = document.execCommand("copy");
        ta.remove();
      } catch (_) {
        ok = false;
      }
    }
    if (ok) {
      setCopiedRecently(true);
      setTimeout(() => setCopiedRecently(false), 1500);
      onToast(`Matrícula copiada: ${formatted}`, 'info');
    } else {
      onToast("Não consegui copiar a matrícula. Clique de novo.", 'err');
    }
  }, [onToast]);

  // Toggle single occurrence check
  const toggleOcorrenciaCheck = useCallback((ocIdx: number) => {
    updateState(prev => {
      const qName = prev.filaAvulsa?.ativa || "Padrão";
      const q = prev.filaAvulsa?.listas?.[qName];
      if (!q || !q.fila[q.idx]) return {};

      const nextFila = [...q.fila];
      const nextServer = { ...nextFila[q.idx] };
      const nextOcs = [...nextServer.ocorrencias];
      const isNowChecked = !nextOcs[ocIdx].checked;
      nextOcs[ocIdx] = { 
        ...nextOcs[ocIdx], 
        checked: isNowChecked,
        dataLancamento: isNowChecked ? new Date().toISOString() : undefined,
        ...(isNowChecked ? { rejeitado: false, dataRejeicao: undefined } : {})
      };
      nextServer.ocorrencias = nextOcs;
      nextFila[q.idx] = nextServer;

      return {
        filaAvulsa: {
          ...prev.filaAvulsa,
          listas: {
            ...prev.filaAvulsa.listas,
            [qName]: { ...q, fila: nextFila }
          }
        }
      };
    });
  }, [updateState]);

  // Marcar/desmarcar uma ocorrência como recusada no SISREF
  const toggleOcorrenciaRecusa = useCallback((ocIdx: number) => {
    updateState(prev => {
      const qName = prev.filaAvulsa?.ativa || "Padrão";
      const q = prev.filaAvulsa?.listas?.[qName];
      if (!q || !q.fila[q.idx]) return {};
      const nextFila = [...q.fila];
      const nextServer = { ...nextFila[q.idx] };
      const nextOcs = [...nextServer.ocorrencias];
      const recusar = !nextOcs[ocIdx].rejeitado;
      nextOcs[ocIdx] = {
        ...nextOcs[ocIdx],
        rejeitado: recusar,
        dataRejeicao: recusar ? new Date().toISOString() : undefined,
        ...(recusar ? { checked: false, dataLancamento: undefined } : {})
      };
      nextServer.ocorrencias = nextOcs;
      nextFila[q.idx] = nextServer;
      return { filaAvulsa: { ...prev.filaAvulsa, listas: { ...prev.filaAvulsa.listas, [qName]: { ...q, fila: nextFila } } } };
    });
  }, [updateState]);

  // Check or uncheck all occurrences for current server
  const toggleAllOccurrences = useCallback(() => {
    if (!currentQueueServer) return;
    const allChecked = currentQueueServer.ocorrencias.filter(o => !o.rejeitado).every(o => o.checked);
    updateState(prev => {
      const qName = prev.filaAvulsa?.ativa || "Padrão";
      const q = prev.filaAvulsa?.listas?.[qName];
      if (!q || !q.fila[q.idx]) return {};

      const nextFila = [...q.fila];
      const nextServer = { ...nextFila[q.idx] };
      const nowIso = new Date().toISOString();
      nextServer.ocorrencias = nextServer.ocorrencias.map(o => o.rejeitado ? o : ({
        ...o,
        checked: !allChecked,
        dataLancamento: !allChecked ? (o.dataLancamento || nowIso) : undefined
      }));
      nextFila[q.idx] = nextServer;

      return {
        filaAvulsa: {
          ...prev.filaAvulsa,
          listas: {
            ...prev.filaAvulsa.listas,
            [qName]: { ...q, fila: nextFila }
          }
        }
      };
    });
  }, [currentQueueServer, updateState]);

  // Abre a janela de quantidade com as ocorrências informadas
  const abrirConfirmacao = useCallback((ocs: any[], marcarTodas: boolean = false) => {
    if (!currentQueueServer) return;
    const official = getOfficialServer(currentQueueServer.matricula, currentQueueServer.nome, state.servidores);
    const qtdCalculada = ocs.length > 0 ? ocs.length : 1;
    setConfirmInputVal(String(qtdCalculada));
    setConfirmModal({
      show: true,
      nome: official.nome,
      mat: official.matricula,
      setor: currentQueueServer.ocorrencias?.[0]?.tipo || "SISREF Avulsa",
      qtd: qtdCalculada,
      checkedOcs: ocs,
      marcarTodas
    });
  }, [currentQueueServer, state.servidores]);

  // Vai para o próximo servidor que ainda precisa de ação
  const irProximoPorFazer = useCallback(() => {
    const prox = proximoPorFazer(resumo.infos, currentQueue.idx);
    if (prox < 0) { onToast("Não falta nenhum servidor nesta fila.", "ok"); return; }
    jumpToQueueIndexRef.current(prox);
  }, [resumo.infos, currentQueue.idx, onToast]);

  // Confirmar (Enter): já lançado → próximo; nada marcado → pergunta; senão abre a quantidade
  const confirmarLancamento = useCallback((lancarDeNovo: boolean = false) => {
    if (!currentQueueServer) return;
    if (!lancarDeNovo && infoAtual?.situacao === "lancado") {
      irProximoPorFazer();
      return;
    }
    const jaLancadas = lancarDeNovo ? [] : (infoAtual?.ocResolvidas || []);
    const novas = currentQueueServer.ocorrencias.filter((o, j) => (o.checked || o.rejeitado) && !jaLancadas.includes(j));
    if (currentQueueServer.ocorrencias.length > 0 && novas.length === 0) {
      // Nada marcado: abre direto a quantidade (como antes) e marca as ocorrências ao salvar
      const pendentes = currentQueueServer.ocorrencias.filter((_, j) => !jaLancadas.includes(j)).map(o => ({ ...o, checked: true, rejeitado: false }));
      abrirConfirmacao(pendentes, true);
      return;
    }
    abrirConfirmacao(novas);
  }, [currentQueueServer, infoAtual, irProximoPorFazer, abrirConfirmacao]);

  // Handle Save from Quantity Confirmation Modal
  const handleModalSave = useCallback(() => {
    if (!confirmModal) return;
    const qtdNum = parseInt(confirmInputVal, 10);
    const qtdFinal = isNaN(qtdNum) || qtdNum < 0 ? confirmModal.qtd : qtdNum;

    updateState(prev => {
      const qName = prev.filaAvulsa?.ativa || "Padrão";
      const q = prev.filaAvulsa?.listas?.[qName];
      if (!q) return {};

      const nowIso = new Date().toISOString();

      const nextFila = [...q.fila];
      const serverIdx = q.idx;
      if (nextFila[serverIdx]) {
        const srv = { ...nextFila[serverIdx] };
        srv.nome = confirmModal.nome;
        srv.matricula = confirmModal.mat;
        srv.ocorrencias = confirmModal.marcarTodas
          ? srv.ocorrencias.map(oc => oc.rejeitado ? oc : ({ ...oc, checked: true, dataLancamento: oc.checked ? (oc.dataLancamento || nowIso) : nowIso }))
          : srv.ocorrencias.map(oc => oc.checked
              ? { ...oc, dataLancamento: oc.dataLancamento || nowIso }
              : oc.rejeitado ? { ...oc, dataRejeicao: oc.dataRejeicao || nowIso } : oc);
        nextFila[serverIdx] = srv;
      }

      const newLog: HistoryEntry = {
        mat: confirmModal.mat,
        nome: confirmModal.nome,
        setor: "Avulsa Fila",
        fila: qName,
        qtd: qtdFinal,
        ts: nowIso,
        ocorrencias: confirmModal.checkedOcs.length > 0 
          ? confirmModal.checkedOcs.filter((o: any) => !o.rejeitado).map((o: any) => o.data ? `${o.tipo} (${o.data})` : o.tipo) 
          : (currentQueueServer?.ocorrencias?.length 
              ? currentQueueServer.ocorrencias.map(o => o.data ? `${o.tipo} (${o.data})` : o.tipo)
              : (currentQueueServer?.tipos || []))
      };
      const recusadasTxt = confirmModal.checkedOcs.filter((o: any) => o.rejeitado).map((o: any) => o.data ? `${o.tipo} (${o.data})` : o.tipo);
      if (recusadasTxt.length > 0) newLog.recusadas = recusadasTxt;

      const historicoNovo = [newLog, ...(prev.historico || [])].slice(0, 5000);
      return {
        ...atualizarProdutividadeSisref(prev, historicoNovo, newLog),
        historico: historicoNovo,
        filaAvulsa: {
          ...prev.filaAvulsa,
          listas: {
            ...prev.filaAvulsa.listas,
            [qName]: { ...q, fila: nextFila, idx: q.idx + 1, maxIdx: Math.max(q.maxIdx || 0, q.idx + 1) }
          }
        }
      };
    });

    onToast(`Lançamento de ${confirmModal.nome} (${qtdFinal}x) confirmado!`, "ok");
    setConfirmModal(null);
  }, [confirmModal, confirmInputVal, updateState, onToast]);

  // Navigate back / forward in queue
  const navigateQueue = useCallback((delta: number) => {
    updateState(prev => {
      const qName = prev.filaAvulsa?.ativa || "Padrão";
      const q = prev.filaAvulsa?.listas?.[qName];
      if (!q) return {};

      const nextIdx = Math.max(0, Math.min(q.fila.length, q.idx + delta));
      return {
        filaAvulsa: {
          ...prev.filaAvulsa,
          listas: {
            ...prev.filaAvulsa.listas,
            [qName]: { ...q, idx: nextIdx, maxIdx: Math.max(q.maxIdx || q.idx || 0, nextIdx) }
          }
        }
      };
    });
  }, [updateState]);

  // Handle Skip from Quantity Confirmation Modal
  const handleModalSkip = useCallback(() => {
    setConfirmModal(null);
    navigateQueue(1);
  }, [navigateQueue]);

  // Mark as Pending — abre a janela com motivos prontos
  const marcarPendente = useCallback(() => {
    if (!currentQueueServer) return;
    setPendMotivo("");
    setPendModal(true);
  }, [currentQueueServer]);

  const salvarPendencia = useCallback((motivo: string) => {
    if (!currentQueueServer || !motivo.trim()) return;
    const official = getOfficialServer(currentQueueServer.matricula, currentQueueServer.nome, state.servidores);
    const pendencia = {
      matricula: official.matricula,
      nome: official.nome,
      tipos: currentQueueServer.tipos || [],
      ocorrencias: currentQueueServer.ocorrencias || [],
      motivo: motivo.trim(),
      dataHora: new Date().toLocaleString("pt-BR")
    };

    updateState(prev => {
      const qName = prev.filaAvulsa?.ativa || "Padrão";
      const q = prev.filaAvulsa?.listas?.[qName];
      if (!q) return {};

      return {
        filaAvulsa: {
          ...prev.filaAvulsa,
          pendencias: [pendencia, ...(prev.filaAvulsa?.pendencias || [])],
          listas: {
            ...prev.filaAvulsa.listas,
            [qName]: { ...q, idx: q.idx + 1, maxIdx: Math.max(q.maxIdx || 0, q.idx + 1) }
          }
        }
      };
    });
    setPendModal(false);
    onToast(`Servidor ${official.nome} movido para pendências.`, "info");
  }, [currentQueueServer, state.servidores, updateState, onToast]);

  // Jump to specific index in queue
  const jumpToQueueIndex = useCallback((targetIdx: number) => {
    updateState(prev => {
      const qName = prev.filaAvulsa?.ativa || "Padrão";
      const q = prev.filaAvulsa?.listas?.[qName];
      if (!q) return {};

      const nextIdx = Math.max(0, Math.min(q.fila.length, targetIdx));
      return {
        filaAvulsa: {
          ...prev.filaAvulsa,
          listas: {
            ...prev.filaAvulsa.listas,
            [qName]: { ...q, idx: nextIdx, maxIdx: Math.max(q.maxIdx || q.idx || 0, nextIdx) }
          }
        }
      };
    });
    setShowQueueListDrawer(false);
  }, [updateState]);
  jumpToQueueIndexRef.current = jumpToQueueIndex;

  // Resolve Pending item
  const resolverPendencia = (idx: number) => {
    const p = state.filaAvulsa?.pendencias?.[idx];
    if (!p) return;

    updateState(prev => {
      const qName = prev.filaAvulsa?.ativa || "Padrão";
      const q = prev.filaAvulsa?.listas?.[qName] || { fila: [], idx: 0 };
      
      const nextFila = [...q.fila];
      nextFila.splice(q.idx, 0, {
        matricula: p.matricula,
        nome: p.nome,
        tipos: p.tipos,
        ocorrencias: p.ocorrencias
      });

      const nextPendencias = (prev.filaAvulsa?.pendencias || []).filter((_, i) => i !== idx);

      return {
        filaAvulsa: {
          ...prev.filaAvulsa,
          pendencias: nextPendencias,
          listas: {
            ...prev.filaAvulsa.listas,
            [qName]: {
              fila: nextFila,
              idx: q.idx
            }
          }
        }
      };
    });

    onToast("Servidor reinserido na fila para lançamento!", "ok");
  };

  // Remove Pending item
  const removerPendencia = (idx: number) => {
    if (!confirm("Deseja realmente remover esta pendência?")) return;
    updateState(prev => ({
      filaAvulsa: {
        ...prev.filaAvulsa,
        pendencias: (prev.filaAvulsa?.pendencias || []).filter((_, i) => i !== idx)
      }
    }));
    onToast("Pendência removida.", "info");
  };

  // Clear / End active queue
  const encerrarFilaAtiva = () => {
    if (!confirm("Deseja realmente limpar e finalizar a fila de lançamentos ativa?")) return;
    updateState(prev => {
      const qName = prev.filaAvulsa?.ativa || "Padrão";
      return {
        filaAvulsa: {
          ...prev.filaAvulsa,
          listas: {
            ...prev.filaAvulsa.listas,
            [qName]: { fila: [], idx: 0 }
          }
        }
      };
    });
    onToast("Fila de lançamentos encerrada.", "info");
  };

  // Create new queue
  const criarNovaFila = () => {
    const sugestao = sugerirProximaFila(Object.keys(state.filaAvulsa?.listas || {}));
    const nome = prompt("Nome da nova fila de lançamento (padrão MÊS/AA, ex.: SET/26):", sugestao);
    if (!nome || !nome.trim()) return;
    const fmt = padronizarNomeFila(nome);
    if (state.filaAvulsa?.listas?.[fmt]) {
      onToast("Fila com este nome já existe.", "err");
      return;
    }

    updateState(prev => ({
      filaAvulsa: {
        ...prev.filaAvulsa,
        ativa: fmt,
        listas: {
          ...prev.filaAvulsa.listas,
          [fmt]: { fila: [], idx: 0 }
        }
      }
    }));
    onToast(`Fila "${fmt}" criada com sucesso!`, "ok");
  };

  // Parse SISREF Text (Import)
  const parsearSisrefText = (txtToParse: string) => {
    if (!txtToParse.trim()) {
      onToast("Cole o texto copiado do SISREF.", "err");
      return;
    }
    const { lista: parsedArr, cedidosIgnorados: cedidosIgnoradosCount } = lerTextoSisref(txtToParse, state.servidores || [], state.config?.matriculasCedidos || []);
    if (parsedArr.length === 0) {
      onToast("Nenhum servidor ou ocorrência identificada no texto.", "err");
      return;
    }

    setImportResultados(parsedArr);
    const initialSel: Record<number, boolean> = {};
    parsedArr.forEach((_, i) => {
      initialSel[i] = true;
    });
    setImportSelected(initialSel);

    if (cedidosIgnoradosCount > 0) {
      onToast(`${parsedArr.length} servidores identificados (${cedidosIgnoradosCount} servidores cedidos ignorados)!`, "ok");
    } else {
      onToast(`${parsedArr.length} servidores identificados!`, "ok");
    }
  };

  // Preenche os dias do afastamento nas ocorrências da fila ativa, sem mexer no progresso
  const atualizarPeriodosFilaAtiva = () => {
    const { comPeriodo, atualizar } = contarDiasParaAtualizar(state, importResultados);
    if (comPeriodo === 0) {
      onToast("O texto colado não tem períodos de mais de um dia para atualizar.", "info");
      return;
    }
    updateState(prev => atualizarDiasNaFilaAtiva(prev, importResultados));
    onToast(atualizar > 0 ? `Dias atualizados em ${atualizar} ocorrência(s) da fila ativa.` : "Nenhuma ocorrência da fila ativa precisava de atualização.", atualizar > 0 ? "ok" : "info");
    setImportResultados([]);
    setImportTxt("");
    setShowImportModal(false);
  };

  const aplicarImportacaoFila = (appendMode: boolean = false) => {
    const selectedServers = servidoresSelecionados(importResultados, importSelected, state);
    if (selectedServers.length === 0) {
      onToast("Selecione pelo menos um servidor para adicionar à fila.", "err");
      return;
    }
    const prog = progressoFilaAtiva(state);
    if (!appendMode && prog.feitos > 0 && !confirm(`A fila "${prog.nome}" já tem ${prog.feitos} de ${prog.total} servidores conferidos. Substituir faz ela recomeçar do zero. Continuar?`)) return;
    updateState(prev => colocarNaFilaAtiva(prev, selectedServers, appendMode ? "anexar" : "substituir"));
    setImportResultados([]);
    setImportTxt("");
    setShowImportModal(false);
    onToast(`${selectedServers.length} servidores ${appendMode ? 'anexados à' : 'carregados na'} fila ativa!`, "ok");
  };

  // Teclas da janela de pendência
  useEffect(() => {
    if (!pendModal) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.key === "Escape") { e.preventDefault(); setPendModal(false); return; }
      if (t?.tagName !== "INPUT" && e.key >= "1" && e.key <= String(MOTIVOS_PENDENCIA.length)) {
        e.preventDefault();
        salvarPendencia(MOTIVOS_PENDENCIA[Number(e.key) - 1]);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pendModal, salvarPendencia]);

  // Keyboard Shortcuts Handler
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return; // do not hijack inputs
      }
      // Com a janela de quantidade aberta, os atalhos da fila ficam desligados
      if (confirmModalOpenRef.current) return;
      // Enter/Espaço com um botão em foco já acionam o próprio botão: não confirmar lançamento junto
      if ((e.key === 'Enter' || e.key === ' ') && target && (target.tagName === 'BUTTON' || target.tagName === 'A' || target.tagName === 'SELECT' || target.getAttribute('role') === 'button')) {
        return;
      }

      if (e.key === 'c' || e.key === 'C') {
        if (currentQueueServer) {
          e.preventDefault();
          copiarMatricula(currentQueueServer.matricula);
        }
      } else if (e.key === 'Enter' || e.key === ' ') {
        if (currentQueueServer) {
          e.preventDefault();
          confirmarLancamento();
        }
      } else if (e.key === 'p' || e.key === 'P') {
        if (currentQueueServer) {
          e.preventDefault();
          marcarPendente();
        }
      } else if (e.key === 's' || e.key === 'S') {
        if (currentQueueServer) {
          e.preventDefault();
          navigateQueue(1);
        }
      } else if (e.key === 'ArrowRight' || e.key === 'j' || e.key === 'J') {
        e.preventDefault();
        navigateQueue(1);
      } else if (e.key === 'ArrowLeft' || e.key === 'k' || e.key === 'K') {
        e.preventDefault();
        navigateQueue(-1);
      } else if (e.key === 'a' || e.key === 'A') {
        if (currentQueueServer) {
          e.preventDefault();
          toggleAllOccurrences();
        }
      } else if (e.shiftKey && /^Digit[1-9]$/.test(e.code)) {
        const num = Number(e.code.slice(5)) - 1;
        if (currentQueueServer && currentQueueServer.ocorrencias[num]) {
          e.preventDefault();
          toggleOcorrenciaRecusa(num);
        }
      } else if (e.key >= '1' && e.key <= '9') {
        const num = parseInt(e.key, 10) - 1;
        if (currentQueueServer && currentQueueServer.ocorrencias[num]) {
          e.preventDefault();
          toggleOcorrenciaCheck(num);
        }
      } else if (e.key === '?') {
        e.preventDefault();
        setShowShortcutsModal(prev => !prev);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [currentQueueServer, copiarMatricula, confirmarLancamento, marcarPendente, navigateQueue, toggleAllOccurrences, toggleOcorrenciaCheck, toggleOcorrenciaRecusa]);

  // Fullscreen toggle helper
  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {});
      setIsFullscreen(true);
    } else {
      document.exitFullscreen().catch(() => {});
      setIsFullscreen(false);
    }
  };

  // Copy app link / shortcut
  const copiarLinkAtalho = () => {
    const origin = window.location.origin + window.location.pathname;
    const url = `${origin}?app=lancamento`;
    navigator.clipboard.writeText(url);
    onToast("Link do App de Lançamento copiado com sucesso!", "ok");
  };

  // Download Windows / Desktop .URL Internet Shortcut
  const baixarAtalhoAreaDeTrabalho = () => {
    try {
      const origin = window.location.origin + window.location.pathname;
      const fullUrl = `${origin}?app=lancamento`;
      
      // Standard Windows .URL Internet Shortcut format
      const shortcutContent = [
        "[InternetShortcut]",
        `URL=${fullUrl}`,
        "IconIndex=0",
        "HotKey=0",
        "IDList=",
        "[{000214A0-0000-0000-C000-000000000046}]",
        "Prop3=19,11",
        ""
      ].join("\r\n");
      
      const blob = new Blob([shortcutContent], { type: "application/internet-shortcut;charset=utf-8" });
      const downloadLink = document.createElement("a");
      downloadLink.href = URL.createObjectURL(blob);
      downloadLink.download = "Lançador SISREF - NGPESP.url";
      document.body.appendChild(downloadLink);
      downloadLink.click();
      document.body.removeChild(downloadLink);
      URL.revokeObjectURL(downloadLink.href);

      onToast("Arquivo de atalho baixado! Arraste-o para sua Área de Trabalho.", "ok");
    } catch (err) {
      console.error("Erro ao gerar atalho:", err);
      onToast("Não foi possível gerar o download direto. Use a opção de copiar o link.", "err");
    }
  };

  // Trigger PWA native prompt or guide
  const acionarInstalacaoPwa = async () => {
    if (deferredInstallPrompt) {
      try {
        deferredInstallPrompt.prompt();
        const choiceResult = await deferredInstallPrompt.userChoice;
        if (choiceResult.outcome === "accepted") {
          onToast("Aplicativo instalado com sucesso!", "ok");
          setDeferredInstallPrompt(null);
          setShowSaveShortcutModal(false);
        }
      } catch (e) {
        console.error(e);
      }
    } else {
      onToast("No Google Chrome ou Edge, clique no ícone de instalar na barra de endereços ou no menu ⋮ > Criar atalho.", "info");
    }
  };

  // Open in popup window
  const abrirEmJanelaDedicada = () => {
    const origin = window.location.origin + window.location.pathname;
    const url = `${origin}?app=lancamento`;
    window.open(url, "LancadorSisrefApp", "width=1180,height=840,menubar=no,toolbar=no,location=no,status=no");
  };

  const officialServer = currentQueueServer 
    ? getOfficialServer(currentQueueServer.matricula, currentQueueServer.nome, state.servidores)
    : null;

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)] flex flex-col font-sans transition-colors duration-200">
      {/* APP TOP BAR - ULTRA RESPONSIVE FOR SPLIT SCREEN */}
      <header className="bg-[var(--surface)]/95 border-b border-[var(--border)] border-t-4 border-t-emerald-500 sticky top-0 z-40 shadow-xs backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-3 sm:px-4 py-2 flex items-center justify-between gap-2 flex-wrap">
          {/* Logo & Queue Switcher Compact */}
          <div className="flex items-center gap-2 min-w-0 flex-shrink-0">
            <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-gradient-to-br from-emerald-500 to-teal-600 flex items-center justify-center text-white shadow-xs flex-shrink-0">
              <Zap size={16} className="fill-current" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h1 className="font-black text-xs sm:text-sm tracking-tight text-[var(--text)] truncate hidden lg:block">
                  Lançador SISREF
                </h1>
                <span className="text-[9px] font-black px-1.5 py-0.5 rounded bg-emerald-500 text-white uppercase tracking-wider">
                  Lançador
                </span>
              </div>
            </div>

            {/* Queue Selector compact */}
            <div className="flex items-center gap-1 ml-1 pl-2 border-l border-[var(--border2)]">
              <select
                value={activeQueueName}
                onChange={(e) => updateState(prev => ({ filaAvulsa: { ...prev.filaAvulsa, ativa: e.target.value } }))}
                className="text-xs font-bold px-2 py-1 rounded-lg bg-[var(--bg)] border border-[var(--border2)] text-[var(--text)] outline-none cursor-pointer max-w-[110px] sm:max-w-[150px] truncate"
                title="Selecione a Fila Ativa"
              >
                {ordenarFilas(Object.keys(state.filaAvulsa?.listas || { "Padrão": true })).map(k => (
                  <option key={k} value={k}>{k}{filaConcluida(state.filaAvulsa?.listas?.[k]) ? " ✓" : ""}</option>
                ))}
              </select>
            </div>
          </div>

          {/* Ações: casos especiais, status da nuvem e menu "⋯" com o resto */}
          <div className="flex items-center gap-1.5 justify-end min-w-0 ml-auto">
            <button
              type="button"
              onClick={() => setShowCasosModal(true)}
              className={`h-8 px-2.5 rounded-lg border flex items-center gap-1.5 transition-colors cursor-pointer flex-shrink-0 text-xs font-bold ${
                casosEspeciaisList.length > 0
                  ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/40 hover:bg-amber-500/25'
                  : 'border-[var(--border2)] bg-[var(--bg)] text-[var(--text2)] hover:text-[var(--text)]'
              }`}
              title={`Casos especiais SISREF (${casosEspeciaisList.length})`}
            >
              <Star size={14} className="fill-current text-amber-500" />
              <span>{casosEspeciaisList.length}</span>
            </button>

            {forceSync && (
              <button
                type="button"
                onClick={forceSync}
                disabled={syncing}
                className={`h-8 px-2.5 rounded-lg border transition-colors cursor-pointer flex items-center gap-1.5 flex-shrink-0 text-xs font-bold ${
                  syncing 
                    ? "text-blue-500 bg-blue-500/10 border-blue-500/30" 
                    : cloudSynced 
                    ? "text-emerald-600 dark:text-emerald-400 border-emerald-500/30 bg-emerald-500/5 hover:bg-emerald-500/10" 
                    : "border-[var(--border2)] bg-[var(--bg)] text-[var(--text2)] hover:text-[var(--text)]"
                }`}
                title={syncing ? "Sincronizando com a nuvem..." : "Salvo na nuvem automaticamente. Clique só para forçar o envio deste computador (substitui a nuvem)"}
              >
                <Cloud size={14} className={syncing ? "animate-spin" : ""} />
                <span className="hidden sm:inline">{syncing ? "Salvando" : cloudSynced ? "Salvo" : "Nuvem"}</span>
              </button>
            )}

            <div className="relative">
              <button
                type="button"
                onClick={() => setShowMaisMenu(v => !v)}
                className="relative w-8 h-8 rounded-lg border border-[var(--border2)] bg-[var(--bg)] hover:bg-[var(--border2)] text-[var(--text)] flex items-center justify-center cursor-pointer font-black"
                title="Mais opções"
                aria-label="Mais opções"
              >
                ⋯
                { (state.filaAvulsa?.pendencias || []).length > 0 && (
                  <span className="absolute -top-1 -right-1 px-1 min-w-[14px] h-[14px] rounded-full bg-amber-500 text-black font-mono text-[8px] font-black flex items-center justify-center">{ (state.filaAvulsa?.pendencias || []).length}</span>
                )}
              </button>
              {showMaisMenu && (
                <div
                  onClick={() => setShowMaisMenu(false)}
                  className="absolute right-0 top-full mt-2 z-50 w-64 p-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-xl flex flex-col text-xs font-bold text-[var(--text)]"
                >
                  <button type="button" onClick={() => setShowImportModal(true)} className="flex items-center gap-2.5 px-3 py-2 rounded-lg hover:bg-[var(--bg)] text-left"><Plus size={15} className="text-blue-600" /> Importar / colar do SISREF</button>
                  <button type="button" onClick={criarNovaFila} className="flex items-center gap-2.5 px-3 py-2 rounded-lg hover:bg-[var(--bg)] text-left"><ListTodo size={15} className="text-blue-600" /> Nova fila</button>
                  <button type="button" onClick={() => setShowQueueListDrawer(true)} className="flex items-center gap-2.5 px-3 py-2 rounded-lg hover:bg-[var(--bg)] text-left"><Search size={15} className="text-blue-600" /> Lista de servidores ({totalServers})</button>
                  <button type="button" onClick={() => setShowPendenciasDrawer(true)} className="flex items-center gap-2.5 px-3 py-2 rounded-lg hover:bg-[var(--bg)] text-left"><AlertOctagon size={15} className="text-amber-600" /> Pendências ({ (state.filaAvulsa?.pendencias || []).length})</button>
                  <button type="button" onClick={() => setShowRespostasDrawer(true)} className="flex items-center gap-2.5 px-3 py-2 rounded-lg hover:bg-[var(--bg)] text-left"><MessageSquareQuote size={15} className="text-indigo-500" /> Respostas rápidas</button>
                  <div className="h-px bg-[var(--border2)] my-1" />
                  <button type="button" onClick={() => setShowShortcutsModal(true)} className="flex items-center gap-2.5 px-3 py-2 rounded-lg hover:bg-[var(--bg)] text-left"><HelpCircle size={15} /> Atalhos de teclado (?)</button>
                  <button type="button" onClick={() => setTheme(proximoTema(theme))} className="flex items-center gap-2.5 px-3 py-2 rounded-lg hover:bg-[var(--bg)] text-left"><IconeTema tema={theme} size={15} /> Tema: {nomeTema(theme)}</button>
                  <button type="button" onClick={() => setShowSaveShortcutModal(true)} className="flex items-center gap-2.5 px-3 py-2 rounded-lg hover:bg-[var(--bg)] text-left"><Download size={15} /> Salvar atalho do app</button>
                  {onSwitchToFullApp && (
                    <button type="button" onClick={onSwitchToFullApp} className="flex items-center gap-2.5 px-3 py-2 rounded-lg hover:bg-[var(--bg)] text-left"><Layers size={15} /> Voltar ao painel completo</button>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Barra de progresso: só a barra, enchendo conforme os lançamentos */}
        <div className="h-1.5 bg-[var(--border2)]" role="progressbar" aria-label="Progresso da fila" aria-valuenow={Math.round(barraPct)} aria-valuemin={0} aria-valuemax={100}>
          <div className="h-full bg-gradient-to-r from-blue-600 to-emerald-500 transition-all duration-300 ease-out" style={{ width: `${barraPct}%` }} />
        </div>
      </header>

      {/* CARDS DE PROGRESSO (porcentagem + número) */}
      {totalServers > 0 && (
        <section className="bg-[var(--surface)] border-b border-[var(--border)] px-3 sm:px-4 py-2">
          <div className="max-w-5xl mx-auto grid grid-cols-4 gap-1.5 sm:gap-2">
            {[
              { rot: "Servidores", v: pct(resumo.lancados, resumo.total), n: `${resumo.lancados}/${resumo.total}`, cor: "text-blue-600 dark:text-blue-400", alerta: false, acao: undefined as undefined | (() => void) },
              { rot: "Ocorrências", v: pct(resumo.ocLancadas, resumo.ocTotal), n: `${resumo.ocLancadas}/${resumo.ocTotal}`, cor: "text-emerald-600 dark:text-emerald-400", alerta: false, acao: undefined },
              { rot: "Rejeitados", v: pct(resumo.ocRecusadas, resumo.ocTotal), n: `${resumo.ocRecusadas}/${resumo.ocTotal}`, cor: resumo.ocRecusadas > 0 ? "text-red-600 dark:text-red-400" : "text-[var(--text)]", alerta: false, acao: undefined },
              { rot: "Pendências", v: pct(resumo.pendencias, resumo.total), n: `${resumo.pendencias} · ver`, cor: resumo.pendencias > 0 ? "text-red-600 dark:text-red-400" : "text-[var(--text)]", alerta: resumo.pendencias > 0, acao: () => setShowPendenciasDrawer(true) },
            ].map(c => (
              <button
                key={c.rot}
                type="button"
                onClick={c.acao}
                disabled={!c.acao}
                className={`text-left px-2.5 py-1.5 rounded-xl border ${c.alerta ? "border-amber-500/40 bg-amber-500/5" : "border-[var(--border2)] bg-[var(--bg)]"} ${c.acao ? "cursor-pointer hover:border-[var(--border)]" : "cursor-default"} min-w-0`}
              >
                <div className="text-[10px] font-bold text-[var(--text2)] truncate">{c.rot}</div>
                <div className="flex items-baseline gap-1.5 min-w-0">
                  <span className={`text-base sm:text-lg font-mono font-black ${c.cor}`}>{c.v}</span>
                  <span className="text-[10px] font-semibold text-[var(--text2)] truncate">{c.n}</span>
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* MAIN LAUNCH CANVAS */}
      <main className="flex-1 max-w-5xl w-full mx-auto px-2 lg:px-6 py-2 lg:py-6 flex flex-col justify-start">
        {totalServers === 0 ? (
          /* EMPTY QUEUE STATE -> PROMPT TO PASTE SISREF */
          <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-8 shadow-sm text-center max-w-2xl mx-auto w-full my-auto">
            <div className="w-16 h-16 rounded-2xl bg-blue-500/10 text-blue-600 dark:text-blue-400 flex items-center justify-center mx-auto mb-4">
              <Zap size={32} />
            </div>
            <h2 className="text-xl font-bold text-[var(--text)] mb-2">Fila de Lançamento Vazia</h2>
            <p className="text-xs text-[var(--text2)] mb-6 max-w-md mx-auto leading-relaxed">
              Cole o relatório copiado do SISREF para gerar imediatamente a fila de conferência ultra-rápida. Servidores cedidos serão ignorados automaticamente.
            </p>
            <button
              type="button"
              onClick={() => setShowImportModal(true)}
              className="px-6 py-3.5 bg-blue-600 hover:bg-blue-700 text-white font-bold text-sm rounded-xl inline-flex items-center gap-2 shadow-sm cursor-pointer transition-all hover:scale-[1.02]"
            >
              <Plus size={18} /> Colar e Iniciar Lançamento
            </button>
          </div>
        ) : currentQueue.idx >= totalServers ? (
          /* COMPLETED QUEUE STATE */
          <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-8 sm:p-12 shadow-sm text-center max-w-2xl mx-auto w-full my-auto">
            <div className="w-20 h-20 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto mb-4 ring-8 ring-emerald-500/5">
              <CheckCheck size={40} />
            </div>
            <h2 className="text-2xl font-black text-[var(--text)] mb-2">{resumo.pulados + resumo.parciais > 0 ? "Fim da fila — ainda falta algo" : "Fila concluída"}</h2>
            <p className="text-sm text-[var(--text2)] mb-4 leading-relaxed">
              <strong>{resumo.lancados}</strong> de <strong>{totalServers}</strong> servidores resolvidos: <strong>{resumo.ocLancadas}</strong> ocorrências aprovadas e <strong>{resumo.ocRecusadas}</strong> rejeitadas, de <strong>{resumo.ocTotal}</strong>.
              {resumo.pendencias > 0 && <> <strong>{resumo.pendencias}</strong> em pendência.</>}
            </p>
            {resumo.pulados + resumo.parciais > 0 && (
              <div className="mb-6 p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-800 dark:text-amber-300 text-sm font-semibold flex items-center justify-between gap-3 flex-wrap">
                <span>{resumo.pulados} pulado(s){resumo.parciais > 0 ? ` e ${resumo.parciais} parcial(is)` : ""} sem terminar.</span>
                <button
                  type="button"
                  onClick={() => { const i = proximoPorFazer(resumo.infos, -1); if (i >= 0) jumpToQueueIndex(i); }}
                  className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold cursor-pointer"
                >
                  Ir para o primeiro
                </button>
              </div>
            )}
            <div className="flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => jumpToQueueIndex(0)}
                className="px-4 py-2.5 bg-[var(--bg)] border border-[var(--border2)] text-[var(--text)] font-bold text-xs rounded-xl hover:bg-[var(--border2)] transition-colors cursor-pointer flex items-center gap-1.5"
              >
                <ArrowLeft size={14} /> Rever Fila do Início
              </button>
              <button
                type="button"
                onClick={() => setShowImportModal(true)}
                className="px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs rounded-xl shadow-xs transition-colors cursor-pointer flex items-center gap-1.5"
              >
                <Plus size={14} /> Iniciar Nova Fila
              </button>
              <button
                type="button"
                onClick={encerrarFilaAtiva}
                className="px-4 py-2.5 bg-red-500/10 border border-red-500/20 text-red-600 dark:text-red-400 hover:bg-red-500/20 font-bold text-xs rounded-xl transition-colors cursor-pointer flex items-center gap-1.5"
              >
                <Trash2 size={14} /> Limpar Fila
              </button>
            </div>
          </div>
        ) : (
          /* ACTIVE SERVER LAUNCH CARD (HERO FOCUS WORKSPACE) */
          <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl shadow-sm flex flex-col my-1 lg:my-2 transition-all">
            {/* Card Header & Position */}
            <div className="px-3 py-2 lg:px-6 lg:py-3.5 rounded-t-2xl border-b border-[var(--border2)] bg-[var(--bg)]/70 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 sm:gap-3 flex-wrap min-w-0">
                <span className="px-2.5 py-1 rounded-lg bg-blue-600 text-white font-mono font-black text-xs shadow-2xs flex-shrink-0">
                  {currentQueue.idx + 1} de {totalServers}
                </span>
              </div>

              {/* Lista + setas (só aqui; o rodapé não repete) */}
              <div className="flex items-center gap-1.5 flex-shrink-0">
                <button
                  type="button"
                  onClick={() => { setListaFiltro("todos"); setShowQueueListDrawer(true); }}
                  className="h-8 px-2.5 rounded-lg border border-[var(--border2)] bg-[var(--surface)] text-[var(--text2)] hover:text-[var(--text)] text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                  title="Ver a lista da fila com a situação de cada servidor"
                >
                  <Search size={13} /> Ver lista
                </button>
                <button
                  type="button"
                  disabled={currentQueue.idx === 0}
                  onClick={() => navigateQueue(-1)}
                  className="w-8 h-8 rounded-lg border border-[var(--border2)] bg-[var(--surface)] text-[var(--text2)] hover:text-[var(--text)] disabled:opacity-20 disabled:cursor-not-allowed transition-colors cursor-pointer flex items-center justify-center"
                  title="Servidor Anterior (Seta Esquerda ou K)"
                >
                  <ChevronLeft size={16} />
                </button>
                <button
                  type="button"
                  disabled={currentQueue.idx >= totalServers - 1}
                  onClick={() => navigateQueue(1)}
                  className="w-8 h-8 rounded-lg border border-[var(--border2)] bg-[var(--surface)] text-[var(--text2)] hover:text-[var(--text)] disabled:opacity-20 disabled:cursor-not-allowed transition-colors cursor-pointer flex items-center justify-center"
                  title="Próximo Servidor (Seta Direita ou J)"
                >
                  <ChevronRight size={16} />
                </button>
              </div>
            </div>

            {/* Faixa de situação do servidor atual */}
            {infoAtual && infoAtual.situacao !== "afazer" && (() => {
              const hora = infoAtual.ultimoLancamento ? new Date(infoAtual.ultimoLancamento).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "";
              const nOc = currentQueueServer.ocorrencias.length;
              const cfg = {
                lancado: { cls: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300", txt: `Lançado${hora ? ` em ${hora}` : ""}${infoAtual.qtdUltimo ? ` · quantidade ${infoAtual.qtdUltimo}` : ""}` },
                parcial: { cls: "bg-blue-500/10 text-blue-700 dark:text-blue-300", txt: `Parcial · ${infoAtual.ocResolvidas.length} de ${nOc} resolvida(s)${hora ? ` em ${hora}` : ""}` },
                pendencia: { cls: "bg-red-500/10 text-red-700 dark:text-red-300", txt: "Está nas pendências desta fila" },
                pulado: { cls: "bg-amber-500/10 text-amber-800 dark:text-amber-300", txt: "Pulado — ainda não foi lançado" },
              }[infoAtual.situacao as "lancado" | "parcial" | "pendencia" | "pulado"];
              return <div className={`px-3 lg:px-6 py-2 text-xs font-bold border-b border-[var(--border2)] ${cfg.cls}`}>{cfg.txt}</div>;
            })()}

            {/* Server Details & Matrícula Hero Section */}
            <div className="p-3 lg:p-7 border-b border-[var(--border2)]">
              <div className="flex flex-row flex-wrap items-center justify-between gap-2 lg:gap-4">
                {/* Name and Official Info */}
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-black text-[var(--blue-mid)] uppercase tracking-wider mb-1 flex items-center gap-1.5 max-lg:hidden">
                    <Sparkles size={13} /> Servidor Selecionado
                  </div>
                  <h3 className="text-lg lg:text-2xl font-black text-[var(--text)] tracking-tight leading-tight lg:truncate" title={officialServer?.nome}>
                    {officialServer?.nome || "Servidor"}
                  </h3>
                  {officialServer && (
                    <div className="text-xs font-semibold text-[var(--text2)] mt-1 flex items-center gap-2 flex-wrap">
                      <span>{currentQueueServer.ocorrencias.length} ocorrência(s) na fila</span>
                      {currentQueueServer.tipos.length > 0 && (
                        <span className="hidden lg:inline">· {currentQueueServer.tipos.join(' · ')}</span>
                      )}
                    </div>
                  )}
                </div>

                {/* Big Copyable Matrícula Pill */}
                <div className="flex items-center gap-2 flex-shrink-0 self-start md:self-auto">
                  <button
                    type="button"
                    onClick={(e) => { e.currentTarget.blur(); officialServer && copiarMatricula(officialServer.matricula); }}
                    className="text-left p-2 lg:px-4 lg:py-3 bg-blue-50 dark:bg-blue-950/40 border-2 border-blue-500/40 hover:border-blue-600 rounded-xl flex items-center gap-2 lg:gap-3 cursor-pointer transition-all shadow-xs group"
                    title="Clique ou pressione 'C' para copiar a matrícula"
                  >
                    <div>
                      <div className="text-[9px] font-black text-blue-600 dark:text-blue-400 uppercase tracking-widest">Matrícula (C)</div>
                      <div className="text-base lg:text-xl font-mono font-black text-blue-700 dark:text-blue-300">
                        {officialServer?.matricula || "—"}
                      </div>
                    </div>
                    <div className={`p-2 rounded-lg ${copiedRecently ? 'bg-emerald-500 text-white' : 'bg-blue-600 text-white group-hover:scale-105'} transition-all`}>
                      {copiedRecently ? <Check size={16} /> : <Copy size={16} />}
                    </div>
                  </button>
                </div>
              </div>

              {/* SELO DE CASO ESPECIAL (AVISO EM DESTAQUE) */}
              {(() => {
                const ce = findCasoEspecial(officialServer?.matricula || currentQueueServer.matricula, casosEspeciaisList);
                if (!ce) return null;
                return (
                  <div className="mt-4 p-3.5 sm:p-4 rounded-xl bg-amber-500/15 border-2 border-amber-500/40 text-amber-900 dark:text-amber-200 flex items-center justify-between gap-3 shadow-xs animate-pulse">
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="p-2 sm:px-3 sm:py-2 rounded-xl bg-amber-500 text-white font-black text-xs sm:text-sm flex items-center gap-1.5 flex-shrink-0 shadow-xs">
                        <Star size={16} className="fill-current" /> SELO: CASO ESPECIAL
                      </span>
                      <div className="min-w-0">
                        <div className="text-sm sm:text-base font-black uppercase tracking-tight text-amber-800 dark:text-amber-200 truncate">
                          {ce.motivo || "Atenção no Lançamento"}
                        </div>
                        {ce.observacao ? (
                          <div className="text-xs font-semibold text-amber-700 dark:text-amber-300/90 truncate mt-0.5">
                            {ce.observacao}
                          </div>
                        ) : (
                          <div className="text-[11px] font-medium text-amber-700 dark:text-amber-300/80">
                            Servidor sinalizado com caso especial rotativo. Verifique antes de lançar.
                          </div>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowCasosModal(true)}
                      className="px-3 py-1.5 text-xs font-bold bg-amber-500/20 hover:bg-amber-500/30 text-amber-800 dark:text-amber-200 rounded-lg transition-colors cursor-pointer flex-shrink-0"
                    >
                      Gerenciar
                    </button>
                  </div>
                );
              })()}
            </div>

            {/* Occurrences Checklist Matrix */}
            <div className="p-3 lg:p-7 bg-[var(--bg)]/30 flex-1 flex flex-col gap-2 lg:gap-3">
              <div className="flex items-center justify-between mb-1">
                <div className="text-xs font-bold text-[var(--text2)] uppercase tracking-wider flex items-center gap-1.5">
                  <CheckSquare size={14} className="text-blue-500" />
                  Ocorrências ({currentQueueServer.ocorrencias.filter(o => o.checked).length} aprovada{currentQueueServer.ocorrencias.filter(o => o.checked).length === 1 ? "" : "s"}{currentQueueServer.ocorrencias.some(o => o.rejeitado) ? ` · ${currentQueueServer.ocorrencias.filter(o => o.rejeitado).length} recusada(s)` : ""} de {currentQueueServer.ocorrencias.length})
                </div>
                <button
                  type="button"
                  onClick={toggleAllOccurrences}
                  className="text-xs font-bold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                >
                  {currentQueueServer.ocorrencias.every(o => o.checked) ? "Desmarcar Todos (A)" : "Marcar Todos (A)"}
                </button>
              </div>

              {/* Checkboxes Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 lg:gap-2.5">
                {currentQueueServer.ocorrencias.map((oc, i) => {
                  const isChecked = !!oc.checked;
                  const isRecusada = !!oc.rejeitado;
                  const jaLancada = !!infoAtual?.ocLancadas.includes(i);
                  const jaRecusada = !!infoAtual?.ocRecusadas.includes(i);
                  const ruleAlert = getOccurrenceRuleAlert(oc.tipo, oc.data);
                  return (
                    <div
                      key={i}
                      onClick={() => toggleOcorrenciaCheck(i)}
                      className={`p-2.5 lg:p-3.5 rounded-xl border flex items-start gap-2 lg:gap-3 cursor-pointer transition-all select-none ${
                        isRecusada
                          ? 'bg-red-500/10 border-red-500/50 text-[var(--text)]'
                        : ruleAlert 
                          ? `${ruleAlert.cardBorderClass} ${isChecked ? 'shadow-xs' : ''}`
                          : jaLancada
                            ? 'bg-emerald-500/10 border-emerald-500/40 text-[var(--text)]'
                          : isChecked 
                            ? 'bg-blue-500/10 border-blue-500/40 text-[var(--text)] shadow-2xs' 
                            : 'bg-[var(--surface)] border-[var(--border2)] hover:border-[var(--border)] text-[var(--text2)]'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => toggleOcorrenciaCheck(i)}
                        onClick={(e) => e.stopPropagation()}
                        className="w-5 h-5 rounded mt-0.5 cursor-pointer accent-blue-600"
                        title={`Aprovado (tecla ${i + 1})`}
                        aria-label={`Aprovar ${oc.tipo}`}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <span className={`text-xs font-black truncate ${isChecked ? 'text-[var(--text)]' : 'text-[var(--text2)]'}`}>
                            {oc.tipo}
                          </span>
                          <div className="flex items-center gap-1">
                            {ruleAlert && (
                              <span className={`text-[9px] font-black px-1.5 py-0.5 rounded border uppercase tracking-wider ${ruleAlert.badgeClass}`}>
                                {ruleAlert.type === 'danger_reject_medical' ? 'Homologação Obrigatória' : 'Aprovar sem lançar no SIGRH'}
                              </span>
                            )}
                            <span className="text-[10px] font-mono font-bold text-[var(--text2)] opacity-70">
                              [{i + 1}]
                            </span>
                          </div>
                        </div>
                        {oc.data ? (
                          <div className="text-[11px] font-mono font-bold text-blue-600 dark:text-blue-400 mt-1">
                            {textoDiasOcorrencia(oc)}
                            {jaLancada && <span className="ml-1 text-emerald-600 dark:text-emerald-400 font-sans">· lançada</span>}
                            {jaRecusada && <span className="ml-1 text-red-600 dark:text-red-400 font-sans">· recusada</span>}
                            {!jaLancada && !jaRecusada && infoAtual?.situacao === "parcial" && <span className="ml-1 text-amber-600 dark:text-amber-400 font-sans">· falta lançar</span>}
                          </div>
                        ) : (
                          <div className="text-[10px] font-bold text-amber-600 dark:text-amber-400 mt-1">
                            Sem data especificada
                          </div>
                        )}
                        {ruleAlert && ruleAlert.message && (
                          <div className={`text-[11px] font-semibold mt-2 p-2 rounded-lg border leading-relaxed ${
                            ruleAlert.type === 'danger_reject_medical' 
                              ? 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/25' 
                              : 'bg-amber-500/10 text-amber-800 dark:text-amber-300 border-amber-500/25'
                          }`}>
                            {ruleAlert.message}
                          </div>
                        )}
                      </div>
                      {/* Caixa vermelha: recusado no SISREF */}
                      <label
                        onClick={(e) => e.stopPropagation()}
                        className={`flex flex-col items-center gap-0.5 flex-shrink-0 cursor-pointer px-1 ${isRecusada ? "text-red-600 dark:text-red-400" : "text-[var(--text2)] hover:text-red-600"}`}
                        title={`Recusado no SISREF (Shift+${i + 1})`}
                      >
                        <input
                          type="checkbox"
                          checked={isRecusada}
                          onChange={() => toggleOcorrenciaRecusa(i)}
                          className="w-5 h-5 rounded cursor-pointer accent-red-600"
                          aria-label={`Recusar ${oc.tipo}`}
                        />
                        <span className="text-[9px] font-black uppercase">Recusar</span>
                      </label>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Ações numa fileira só */}
            <div className="p-2.5 lg:p-4 bg-[var(--surface)] border-t border-[var(--border2)] flex items-center gap-2 sticky bottom-0 z-20 rounded-b-2xl shadow-[0_-6px_16px_rgba(0,0,0,0.12)] flex-wrap">
              {infoAtual?.situacao === "lancado" ? (
                <>
                  <button
                    type="button"
                    onClick={() => irProximoPorFazer()}
                    className="flex-1 min-w-[200px] py-2.5 lg:py-3 px-5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-black text-sm sm:text-base flex items-center justify-center gap-2 shadow-sm cursor-pointer"
                    title="Ir para o próximo servidor que falta (Enter)"
                  >
                    <ArrowRight size={18} /> Próximo que falta (Enter)
                  </button>
                  <button
                    type="button"
                    onClick={() => confirmarLancamento(true)}
                    className="px-3.5 py-2.5 rounded-xl border border-[var(--border2)] bg-[var(--bg)] hover:bg-[var(--border2)] text-[var(--text2)] hover:text-[var(--text)] font-bold text-xs cursor-pointer"
                    title="Registrar outro lançamento para este servidor"
                  >
                    Lançar de novo
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => confirmarLancamento()}
                  className="flex-1 min-w-[200px] py-2.5 lg:py-3 px-5 rounded-xl bg-gradient-to-r from-emerald-600 via-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 active:scale-[0.99] text-white font-black text-sm sm:text-base flex items-center justify-center gap-2 shadow-sm cursor-pointer"
                  title="Confirmar lançamento (Enter)"
                >
                  <CheckCheck size={20} />
                  <span>{infoAtual?.situacao === "parcial" ? "Lançar o que falta (Enter)" : "Confirmar lançamento (Enter)"}</span>
                </button>
              )}
              <button
                type="button"
                onClick={marcarPendente}
                className="px-3.5 py-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400 hover:bg-amber-500/20 font-bold text-xs flex items-center gap-1.5 cursor-pointer"
                title="Mover para pendências (P)"
              >
                <AlertOctagon size={15} /> Pendente (P)
              </button>
              <button
                type="button"
                onClick={() => navigateQueue(1)}
                className="px-3.5 py-2.5 rounded-xl border border-[var(--border2)] bg-[var(--bg)] hover:bg-[var(--border2)] text-[var(--text2)] hover:text-[var(--text)] font-bold text-xs cursor-pointer"
                title="Pular sem registrar (S) — fica marcado como pulado"
              >
                Pular (S)
              </button>
            </div>
          </div>
        )}
      </main>

      {/* QUICK FLOATING SHORTCUTS PILL */}
      <footer className="p-2 bg-[var(--surface)] border-t border-[var(--border)] text-center text-[11px] text-[var(--text2)] font-semibold hidden md:block">
        <div className="max-w-5xl mx-auto flex items-center justify-center gap-6">
          <span><kbd className="px-1.5 py-0.5 bg-[var(--bg)] border border-[var(--border2)] rounded font-mono text-[10px]">C</kbd> Copiar Matrícula</span>
          <span><kbd className="px-1.5 py-0.5 bg-[var(--bg)] border border-[var(--border2)] rounded font-mono text-[10px]">Enter</kbd> Confirmar</span>
          <span><kbd className="px-1.5 py-0.5 bg-[var(--bg)] border border-[var(--border2)] rounded font-mono text-[10px]">P</kbd> Pendente</span>
          <span><kbd className="px-1.5 py-0.5 bg-[var(--bg)] border border-[var(--border2)] rounded font-mono text-[10px]">S</kbd> Pular</span>
          <span><kbd className="px-1.5 py-0.5 bg-[var(--bg)] border border-[var(--border2)] rounded font-mono text-[10px]">Shift+1–9</kbd> Recusar</span>
          <span><kbd className="px-1.5 py-0.5 bg-[var(--bg)] border border-[var(--border2)] rounded font-mono text-[10px]">A</kbd> Marcar Todos</span>
          <span><kbd className="px-1.5 py-0.5 bg-[var(--bg)] border border-[var(--border2)] rounded font-mono text-[10px]">← / →</kbd> Navegar</span>
        </div>
      </footer>

      {/* 1. MODAL DE IMPORTAÇÃO / COLAR SISREF */}
      {showImportModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-6 max-w-2xl w-full max-h-[90vh] overflow-y-auto shadow-2xl animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-blue-500/10 text-blue-600 flex items-center justify-center">
                  <ListTodo size={18} />
                </div>
                <div>
                  <h3 className="text-base font-bold text-[var(--text)]">Importar Fila do SISREF</h3>
                  <p className="text-xs text-[var(--text2)]">Cole as pendências do SISREF para gerar a fila</p>
                </div>
              </div>
              <button title="Fechar" aria-label="Fechar"
                type="button"
                onClick={() => setShowImportModal(false)}
                className="p-1.5 text-[var(--text2)] hover:text-[var(--text)] rounded-lg"
              >
                <X size={18} />
              </button>
            </div>

            <div className="mb-4">
              <label className="block text-xs font-bold text-[var(--text2)] uppercase tracking-wider mb-1.5">
                Conteúdo Copiado do SISREF:
              </label>
              <textarea
                rows={6}
                value={importTxt}
                onChange={(e) => setImportTxt(e.target.value)}
                placeholder="Cole aqui o texto copiado do SISREF..."
                className="w-full p-3 font-mono text-xs rounded-xl border border-[var(--border2)] bg-[var(--bg)] outline-none text-[var(--text)] focus:border-blue-500 resize-y"
              />
            </div>

            <div className="flex justify-end gap-2 mb-4">
              <button
                type="button"
                onClick={() => parsearSisrefText(importTxt)}
                className="px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs rounded-xl flex items-center gap-1.5 shadow-xs cursor-pointer"
              >
                <Zap size={14} /> Analisar Texto
              </button>
            </div>

            {/* Parsed Checklist Area */}
            {importResultados.length > 0 && (
              <div className="border border-[var(--border2)] rounded-xl overflow-hidden mb-4">
                <div className="p-3 bg-[var(--bg)] border-b border-[var(--border2)] flex items-center justify-between">
                  <span className="text-xs font-bold text-[var(--text)]">
                    {importResultados.length} Servidores Identificados
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      const allChecked = importResultados.every((_, i) => importSelected[i]);
                      const next: Record<number, boolean> = {};
                      importResultados.forEach((_, i) => { next[i] = !allChecked; });
                      setImportSelected(next);
                    }}
                    className="text-xs font-bold text-blue-600 hover:underline cursor-pointer"
                  >
                    Alternar Todos
                  </button>
                </div>

                <div className="max-h-56 overflow-y-auto divide-y divide-[var(--border2)]">
                  {importResultados.map((r, i) => {
                    const hasRejectRule = r.ocorrencias.some(oc => getOccurrenceRuleAlert(oc.tipo, oc.data)?.type === 'danger_reject_medical');
                    const hasNoSigrhRule = r.ocorrencias.some(oc => getOccurrenceRuleAlert(oc.tipo, oc.data)?.type === 'info_no_sigrh');
                    const casoEsp = findCasoEspecial(r.matricula, casosEspeciaisList);

                    return (
                      <label
                        key={i}
                        className={`p-3 flex items-center gap-3 hover:bg-[var(--bg)]/50 cursor-pointer text-xs ${
                          casoEsp ? 'bg-amber-500/10 border-l-4 border-amber-500' : hasRejectRule ? 'bg-rose-500/5' : hasNoSigrhRule ? 'bg-amber-500/5' : ''
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={!!importSelected[i]}
                          onChange={() => setImportSelected(prev => ({ ...prev, [i]: !prev[i] }))}
                          className="w-4 h-4 rounded"
                        />
                        <span className="font-mono font-bold text-[var(--text2)] min-w-[70px]">{formatMatricula(r.matricula)}</span>
                        <span className="font-bold text-[var(--text)] flex-1 truncate">{r.nome}</span>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {casoEsp && (
                            <span className="text-[9px] font-black px-1.5 py-0.5 bg-amber-500 text-white rounded shadow-2xs flex items-center gap-1">
                              ⭐ {casoEsp.motivo || "Caso Especial"}
                            </span>
                          )}
                          {hasRejectRule && (
                            <span className="text-[9px] font-black px-1.5 py-0.5 bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30 rounded">
                              Homologação Obrigatória
                            </span>
                          )}
                          {hasNoSigrhRule && (
                            <span className="text-[9px] font-black px-1.5 py-0.5 bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 rounded">
                              Aprovar sem lançar no SIGRH
                            </span>
                          )}
                          <span className="text-[10px] font-bold px-2 py-0.5 bg-blue-500/10 text-blue-600 rounded">
                            {r.ocorrencias.length} oc.
                          </span>
                        </div>
                      </label>
                    );
                  })}
                </div>

                <div className="p-3 bg-[var(--bg)] border-t border-[var(--border2)] flex gap-2">
                  <button
                    type="button"
                    onClick={() => aplicarImportacaoFila(false)}
                    className="flex-1 py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs rounded-xl shadow-xs cursor-pointer"
                  >
                    Substituir Fila Ativa
                  </button>
                  <button
                    type="button"
                    onClick={() => aplicarImportacaoFila(true)}
                    className="flex-1 py-2.5 bg-[var(--surface)] border border-[var(--border2)] hover:bg-[var(--bg)] text-[var(--text)] font-bold text-xs rounded-xl cursor-pointer"
                  >
                    Anexar à Fila Existente
                  </button>
                </div>
                <div className="px-3 pb-3 bg-[var(--bg)]">
                  <button
                    type="button"
                    onClick={atualizarPeriodosFilaAtiva}
                    className="w-full py-2 bg-emerald-600/10 border border-emerald-500/40 hover:bg-emerald-600/20 text-emerald-700 dark:text-emerald-300 font-bold text-xs rounded-xl cursor-pointer"
                    title="Não altera a fila nem o progresso: só completa os dias dos afastamentos"
                  >
                    Só atualizar os dias na fila ativa (mantém o progresso)
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 2. DRAWER DE PENDÊNCIAS */}
      {showPendenciasDrawer && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex justify-end">
          <div className="bg-[var(--surface)] border-l border-[var(--border)] w-full max-w-md h-full flex flex-col p-6 shadow-2xl animate-in slide-in-from-right duration-200">
            <div className="flex items-center justify-between mb-4 pb-3 border-b border-[var(--border2)]">
              <div className="flex items-center gap-2">
                <AlertOctagon size={18} className="text-amber-500" />
                <h3 className="text-sm font-bold text-[var(--text)] uppercase tracking-wider">
                  Servidores Pendentes ({(state.filaAvulsa?.pendencias || []).length})
                </h3>
              </div>
              <button title="Fechar" aria-label="Fechar"
                type="button"
                onClick={() => setShowPendenciasDrawer(false)}
                className="p-1.5 text-[var(--text2)] hover:text-[var(--text)] rounded-lg"
              >
                <X size={18} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-[var(--border2)] pr-1">
              {(state.filaAvulsa?.pendencias || []).length === 0 ? (
                <div className="p-8 text-center text-xs text-[var(--text2)]">
                  Nenhuma pendência registrada no momento.
                </div>
              ) : (
                state.filaAvulsa?.pendencias?.map((p, idx) => (
                  <div key={idx} className="py-3.5 flex flex-col gap-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-bold text-xs text-[var(--text)]">{p.nome}</div>
                        <div className="font-mono text-[10px] text-[var(--text2)]">{formatMatricula(p.matricula)}</div>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => resolverPendencia(idx)}
                          className="px-2.5 py-1 bg-blue-500/10 text-blue-600 dark:text-blue-400 font-bold text-[10px] rounded-lg hover:bg-blue-500/20 flex items-center gap-1 cursor-pointer"
                          title="Reinserir na fila para lançamento"
                        >
                          <CornerUpLeft size={11} /> Reinserir
                        </button>
                        <button
                          type="button"
                          onClick={() => removerPendencia(idx)}
                          className="p-1 text-gray-400 hover:text-red-500 rounded cursor-pointer"
                          title="Excluir"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                    <div className="p-2 rounded-lg bg-amber-500/10 text-amber-700 dark:text-amber-300 text-[11px] font-semibold italic">
                      Motivo: {p.motivo}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* 3. DRAWER DE RESPOSTAS RÁPIDAS */}
      {showRespostasDrawer && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex justify-end">
          <div className="bg-[var(--surface)] border-l border-[var(--border)] w-full max-w-md h-full flex flex-col p-6 shadow-2xl animate-in slide-in-from-right duration-200">
            <div className="flex items-center justify-between mb-4 pb-3 border-b border-[var(--border2)]">
              <div className="flex items-center gap-2">
                <MessageSquareQuote size={18} className="text-indigo-500" />
                <h3 className="text-sm font-bold text-[var(--text)] uppercase tracking-wider">
                  Respostas Rápidas
                </h3>
              </div>
              <button title="Fechar" aria-label="Fechar"
                type="button"
                onClick={() => setShowRespostasDrawer(false)}
                className="p-1.5 text-[var(--text2)] hover:text-[var(--text)] rounded-lg"
              >
                <X size={18} />
              </button>
            </div>

            <div className="relative mb-3">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text2)]" />
              <input
                type="text"
                placeholder="Buscar respostas..."
                value={respBusca}
                onChange={(e) => setRespBusca(e.target.value)}
                className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-[var(--border2)] bg-[var(--bg)] outline-none text-[var(--text)]"
              />
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-[var(--border2)] pr-1">
              {(state.respostas || [])
                .filter(r => buscaBate(respBusca, [r.nome, r.texto]))
                .map((r, i) => (
                  <div key={i} className="py-3 flex flex-col gap-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="font-bold text-xs text-[var(--text)]">{r.nome}</div>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard.writeText(r.texto);
                          onToast(`Resposta "${r.nome}" copiada!`, "ok");
                        }}
                        className="px-2 py-1 bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 hover:bg-indigo-500/20 rounded font-bold text-[10px] flex items-center gap-1 cursor-pointer"
                      >
                        <Copy size={11} /> Copiar
                      </button>
                    </div>
                    <p className="text-[11px] text-[var(--text2)] line-clamp-3 leading-relaxed">
                      {r.texto}
                    </p>
                  </div>
                ))}
            </div>
          </div>
        </div>
      )}

      {/* 4. DRAWER DA LISTA COMPLETA DA FILA */}
      {showQueueListDrawer && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex justify-end">
          <div className="bg-[var(--surface)] border-l border-[var(--border)] w-full max-w-md h-full flex flex-col p-6 shadow-2xl animate-in slide-in-from-right duration-200">
            <div className="flex items-center justify-between mb-4 pb-3 border-b border-[var(--border2)]">
              <div className="flex items-center gap-2">
                <ListTodo size={18} className="text-blue-500" />
                <h3 className="text-sm font-bold text-[var(--text)] uppercase tracking-wider">
                  Servidores na Fila ({totalServers})
                </h3>
              </div>
              <button title="Fechar" aria-label="Fechar"
                type="button"
                onClick={() => setShowQueueListDrawer(false)}
                className="p-1.5 text-[var(--text2)] hover:text-[var(--text)] rounded-lg"
              >
                <X size={18} />
              </button>
            </div>

            <div className="flex flex-col gap-2 mb-2">
              <input
                type="text"
                value={listaBusca}
                onChange={(e) => setListaBusca(e.target.value)}
                placeholder="Buscar nome ou matrícula"
                className="w-full p-2 text-xs rounded-lg bg-[var(--bg)] border border-[var(--border2)] outline-none"
              />
              <div className="flex gap-1 flex-wrap">
                {([
                  ["todos", `Todos (${resumo.total})`],
                  ["afazer", `A fazer (${resumo.afazer})`],
                  ["pulado", `Pulados (${resumo.pulados})`],
                  ["parcial", `Parciais (${resumo.parciais})`],
                  ["pendencia", `Pendências (${resumo.pendencias})`],
                  ["lancado", `Lançados (${resumo.lancados - resumo.parciais})`],
                ] as ["todos" | Situacao, string][]).map(([k, rot]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setListaFiltro(k)}
                    className={`px-2 py-1 rounded-lg text-[10px] font-bold border cursor-pointer ${listaFiltro === k ? "bg-blue-600 text-white border-blue-600" : "bg-[var(--bg)] text-[var(--text2)] border-[var(--border2)]"}`}
                  >
                    {rot}
                  </button>
                ))}
              </div>
              {resumo.pulados > 0 && (
                <button
                  type="button"
                  onClick={() => { const i = proximoPorFazer(resumo.infos, currentQueue.idx, ["pulado"]); if (i >= 0) jumpToQueueIndex(i); }}
                  className="self-start px-2.5 py-1 rounded-lg text-[11px] font-bold bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/30 cursor-pointer"
                >
                  ↩ Ir para o próximo pulado
                </button>
              )}
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-[var(--border2)] pr-1">
              {currentQueue.fila.map((s, i) => ({ s, i, info: resumo.infos[i] }))
                .filter(({ s, info }) => (listaFiltro === "todos" || info?.situacao === listaFiltro) && buscaBate(listaBusca, [s.nome], s.matricula))
                .map(({ s, i, info }) => {
                const isCurrent = i === currentQueue.idx;
                const ce = findCasoEspecial(s.matricula, casosEspeciaisList);
                const sit = info?.situacao || "afazer";
                const corSit: Record<Situacao, string> = {
                  lancado: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
                  parcial: "bg-blue-500/15 text-blue-700 dark:text-blue-300",
                  pendencia: "bg-red-500/15 text-red-700 dark:text-red-300",
                  pulado: "bg-amber-500/15 text-amber-800 dark:text-amber-300",
                  afazer: "text-[var(--text2)]",
                };
                return (
                  <div
                    key={i}
                    onClick={() => jumpToQueueIndex(i)}
                    className={`p-3 flex items-center justify-between gap-3 cursor-pointer rounded-xl transition-all ${
                      isCurrent ? 'bg-blue-500/10 border border-blue-500/40' : 'hover:bg-[var(--bg)]'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="font-mono text-xs font-bold text-[var(--text2)] w-7 text-center">{i + 1}</span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className={`font-bold text-xs truncate ${sit === "lancado" ? "text-[var(--text2)]" : "text-[var(--text)]"}`}>{s.nome}</span>
                          {ce && (
                            <span className="text-[9px] font-black px-1.5 py-0.2 rounded bg-amber-500 text-white flex-shrink-0">⭐ {ce.motivo}</span>
                          )}
                        </div>
                        <div className="font-mono text-[10px] text-[var(--text2)]">{formatMatricula(s.matricula)} · {s.ocorrencias.length} oc.</div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 flex-shrink-0">
                      {isCurrent && <span className="px-2 py-0.5 bg-blue-600 text-white rounded text-[9px] font-black uppercase">Atual</span>}
                      <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${corSit[sit]}`}>
                        {sit === "parcial" ? `Parcial ${info.ocResolvidas.length}/${s.ocorrencias.length}` : ROTULO_SITUACAO[sit]}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* JANELA: PENDÊNCIA COM MOTIVOS PRONTOS */}
      {pendModal && currentQueueServer && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4" onClick={() => setPendModal(false)}>
          <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-5 max-w-md w-full shadow-2xl" onClick={e => e.stopPropagation()}>
            <h3 className="text-base font-black text-[var(--text)] mb-1">Por que não deu para lançar?</h3>
            <p className="text-xs text-[var(--text2)] mb-3">{officialServer?.nome} vai para as pendências.</p>
            <div className="flex flex-wrap gap-1.5 mb-3">
              {MOTIVOS_PENDENCIA.map((m, k) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => salvarPendencia(m)}
                  className="px-2.5 py-1.5 rounded-lg border border-[var(--border2)] bg-[var(--bg)] hover:border-amber-500/50 hover:bg-amber-500/10 text-xs font-bold text-[var(--text)] cursor-pointer"
                >
                  {m} <span className="text-[var(--text2)] font-mono">{k + 1}</span>
                </button>
              ))}
            </div>
            <input
              type="text"
              value={pendMotivo}
              onChange={(e) => setPendMotivo(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && pendMotivo.trim()) { e.preventDefault(); salvarPendencia(pendMotivo); }
                else if (e.key === "Escape") setPendModal(false);
              }}
              placeholder="Outro motivo (Enter para salvar)"
              className="w-full p-2.5 text-sm rounded-xl bg-[var(--bg)] border border-[var(--border2)] outline-none mb-3"
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => salvarPendencia(pendMotivo)}
                disabled={!pendMotivo.trim()}
                className="flex-1 py-2.5 rounded-xl border border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300 font-bold text-xs cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              >
                Mover para pendências
              </button>
              <button type="button" onClick={() => setPendModal(false)} className="px-4 py-2.5 rounded-xl border border-[var(--border2)] bg-[var(--bg)] text-[var(--text2)] font-bold text-xs cursor-pointer">
                Cancelar (Esc)
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 5. MODAL DE ATALHOS DE TECLADO */}
      {showShortcutsModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-6 max-w-md w-full shadow-2xl animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <Zap size={18} className="text-amber-500" />
                <h3 className="text-sm font-bold text-[var(--text)] uppercase tracking-wider">Atalhos de Alta Velocidade</h3>
              </div>
              <button title="Fechar" aria-label="Fechar"
                type="button"
                onClick={() => setShowShortcutsModal(false)}
                className="p-1 text-[var(--text2)] hover:text-[var(--text)] rounded-lg"
              >
                <X size={18} />
              </button>
            </div>

            <div className="space-y-2 text-xs">
              <div className="flex justify-between p-2 rounded-lg bg-[var(--bg)] border border-[var(--border2)]">
                <span className="font-semibold text-[var(--text)]">Copiar Matrícula</span>
                <kbd className="font-mono font-bold px-2 py-0.5 rounded bg-[var(--surface)] border border-[var(--border)]">C</kbd>
              </div>
              <div className="flex justify-between p-2 rounded-lg bg-[var(--bg)] border border-[var(--border2)]">
                <span className="font-semibold text-[var(--text)]">Confirmar Lançamento</span>
                <kbd className="font-mono font-bold px-2 py-0.5 rounded bg-[var(--surface)] border border-[var(--border)]">Enter / Espaço</kbd>
              </div>
              <div className="flex justify-between p-2 rounded-lg bg-[var(--bg)] border border-[var(--border2)]">
                <span className="font-semibold text-[var(--text)]">Marcar Pendente</span>
                <kbd className="font-mono font-bold px-2 py-0.5 rounded bg-[var(--surface)] border border-[var(--border)]">P</kbd>
              </div>
              <div className="flex justify-between p-2 rounded-lg bg-[var(--bg)] border border-[var(--border2)]">
                <span className="font-semibold text-[var(--text)]">Pular (fica marcado como pulado)</span>
                <kbd className="font-mono font-bold px-2 py-0.5 rounded bg-[var(--surface)] border border-[var(--border)]">S</kbd>
              </div>
              <div className="flex justify-between p-2 rounded-lg bg-[var(--bg)] border border-[var(--border2)]">
                <span className="font-semibold text-[var(--text)]">Recusar ocorrência 1–9</span>
                <kbd className="font-mono font-bold px-2 py-0.5 rounded bg-[var(--surface)] border border-[var(--border)]">Shift + 1–9</kbd>
              </div>
              <div className="flex justify-between p-2 rounded-lg bg-[var(--bg)] border border-[var(--border2)]">
                <span className="font-semibold text-[var(--text)]">Marcar / Desmarcar Todos</span>
                <kbd className="font-mono font-bold px-2 py-0.5 rounded bg-[var(--surface)] border border-[var(--border)]">A</kbd>
              </div>
              <div className="flex justify-between p-2 rounded-lg bg-[var(--bg)] border border-[var(--border2)]">
                <span className="font-semibold text-[var(--text)]">Próximo / Anterior</span>
                <kbd className="font-mono font-bold px-2 py-0.5 rounded bg-[var(--surface)] border border-[var(--border)]">← / → ou J / K</kbd>
              </div>
              <div className="flex justify-between p-2 rounded-lg bg-[var(--bg)] border border-[var(--border2)]">
                <span className="font-semibold text-[var(--text)]">Alternar Ocorrência 1 a 9</span>
                <kbd className="font-mono font-bold px-2 py-0.5 rounded bg-[var(--surface)] border border-[var(--border)]">1, 2, 3...</kbd>
              </div>
            </div>

            <div className="mt-6 flex justify-end">
              <button
                type="button"
                onClick={() => setShowShortcutsModal(false)}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs rounded-xl shadow-xs cursor-pointer"
              >
                Entendi
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 6. MODAL DE SALVAR ATALHO NA ÁREA DE TRABALHO / INSTALAR APP */}
      {showSaveShortcutModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[var(--surface)] border border-[var(--border)] rounded-3xl p-6 sm:p-7 max-w-lg w-full shadow-2xl animate-in fade-in zoom-in-95 duration-150 max-h-[90vh] overflow-y-auto">
            {/* Modal Header */}
            <div className="flex items-center justify-between pb-4 border-b border-[var(--border)]">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-blue-600 to-indigo-600 flex items-center justify-center text-white shadow-md">
                  <Zap size={22} className="fill-current text-amber-300" />
                </div>
                <div>
                  <h3 className="text-base font-black text-[var(--text)] tracking-tight">
                    Salvar Atalho na Área de Trabalho
                  </h3>
                  <p className="text-xs text-[var(--text2)] font-medium">
                    Acesso direto ao Lançador SISREF com 1 clique
                  </p>
                </div>
              </div>
              <button title="Fechar" aria-label="Fechar"
                type="button"
                onClick={() => setShowSaveShortcutModal(false)}
                className="p-1.5 text-[var(--text2)] hover:text-[var(--text)] hover:bg-[var(--bg)] rounded-xl transition-colors cursor-pointer"
              >
                <X size={20} />
              </button>
            </div>

            {/* Methods Cards */}
            <div className="mt-5 space-y-4">
              {/* Option 1: Direct .URL File Download */}
              <div className="p-4 rounded-2xl bg-gradient-to-br from-emerald-500/10 via-teal-500/5 to-transparent border border-emerald-500/30 flex flex-col gap-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <div className="p-2 rounded-xl bg-emerald-500/20 text-emerald-600 dark:text-emerald-400">
                      <Download size={18} />
                    </div>
                    <div>
                      <div className="text-xs font-black uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                        Opção 1 (Recomendada para Windows)
                      </div>
                      <div className="text-sm font-bold text-[var(--text)]">
                        Baixar Atalho para a Área de Trabalho (.url)
                      </div>
                    </div>
                  </div>
                  <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-emerald-600 text-white uppercase tracking-wider">
                    1 Clique
                  </span>
                </div>
                <p className="text-xs text-[var(--text2)] leading-relaxed">
                  Baixa um arquivo de atalho da web com o nome <strong>"Lançador SISREF - NGPESP"</strong>. Basta salvá-lo ou arrastá-lo diretamente para a sua Área de Trabalho!
                </p>
                <button
                  type="button"
                  onClick={() => {
                    baixarAtalhoAreaDeTrabalho();
                  }}
                  className="w-full py-2.5 px-4 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold text-xs flex items-center justify-center gap-2 shadow-sm transition-all cursor-pointer hover:scale-[1.01]"
                >
                  <Download size={16} />
                  <span>Baixar Atalho .url Agora</span>
                </button>
              </div>

              {/* Option 2: Browser PWA App Install */}
              <div className="p-4 rounded-2xl bg-[var(--bg)]/40 border border-[var(--border2)] flex flex-col gap-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <div className="p-2 rounded-xl bg-blue-500/10 text-blue-600 dark:text-blue-400">
                      <Monitor size={18} />
                    </div>
                    <div>
                      <div className="text-xs font-black uppercase tracking-wider text-blue-600 dark:text-blue-400">
                        Opção 2 (Instalação como Aplicativo)
                      </div>
                      <div className="text-sm font-bold text-[var(--text)]">
                        Instalar no Navegador (Chrome / Edge)
                      </div>
                    </div>
                  </div>
                </div>
                <p className="text-xs text-[var(--text2)] leading-relaxed">
                  Cria um aplicativo dedicado sem barras de navegador, com ícone azul e amarelo personalizado na barra de tarefas e no menu Iniciar.
                </p>
                {deferredInstallPrompt ? (
                  <button
                    type="button"
                    onClick={acionarInstalacaoPwa}
                    className="w-full py-2.5 px-4 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white rounded-xl font-bold text-xs flex items-center justify-center gap-2 shadow-sm transition-all cursor-pointer"
                  >
                    <Zap size={16} className="fill-current text-amber-300" />
                    <span>Instalar Aplicativo Agora</span>
                  </button>
                ) : (
                  <div className="p-3 rounded-xl bg-[var(--surface)] border border-[var(--border)] text-[11px] text-[var(--text2)] space-y-1.5">
                    <div className="font-bold text-[var(--text)] flex items-center gap-1.5">
                      <CheckCircle2 size={13} className="text-blue-500" />
                      Como instalar manualmente pelo Chrome ou Edge:
                    </div>
                    <ol className="list-decimal list-inside space-y-1 pl-1 text-[11px]">
                      <li>No menu superior do navegador, clique em <strong>⋮ (três pontinhos)</strong>.</li>
                      <li>Vá em <strong>Salvar e Compartilhar</strong> &gt; <strong>Criar atalho...</strong> (ou <em>Instalar Lançador</em>).</li>
                      <li>Marque a opção <strong>"Abrir como janela"</strong> e clique em <strong>Criar</strong>.</li>
                    </ol>
                  </div>
                )}
              </div>

              {/* Option 3: Copy direct link */}
              <div className="p-4 rounded-2xl bg-[var(--surface)] border border-[var(--border)] flex items-center justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-bold text-[var(--text)]">Link Direto do Lançador</div>
                  <div className="text-[11px] font-mono text-[var(--text2)] truncate mt-0.5">
                    {window.location.origin + window.location.pathname}?app=lancamento
                  </div>
                </div>
                <button
                  type="button"
                  onClick={copiarLinkAtalho}
                  className="py-2 px-3 bg-[var(--bg)] hover:bg-[var(--border2)] border border-[var(--border2)] text-[var(--text)] rounded-xl font-bold text-xs flex items-center gap-1.5 transition-colors cursor-pointer flex-shrink-0"
                >
                  <Copy size={14} />
                  <span>Copiar Link</span>
                </button>
              </div>

              {/* Option 4: Multi-Device Cloud Sync */}
              <div className="p-4 rounded-2xl bg-gradient-to-br from-indigo-500/10 via-blue-500/5 to-transparent border border-indigo-500/30 flex flex-col gap-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <div className="p-2 rounded-xl bg-indigo-500/20 text-indigo-600 dark:text-indigo-400">
                      <Cloud size={18} />
                    </div>
                    <div>
                      <div className="text-xs font-black uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                        Sincronização em Nuvem (Multi-Dispositivo)
                      </div>
                      <div className="text-sm font-bold text-[var(--text)]">
                        Tempo Real Firestore
                      </div>
                    </div>
                  </div>
                  <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-emerald-600 text-white uppercase tracking-wider">
                    Nuvem Ativa
                  </span>
                </div>
                <p className="text-xs text-[var(--text2)] leading-relaxed">
                  Todas as suas listas de fila avulsa, servidores e progresso são sincronizados automaticamente na nuvem Firestore.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      if (forcePushThisDeviceToCloud) await forcePushThisDeviceToCloud();
                      else if (forceSync) forceSync();
                    }}
                    disabled={syncing}
                    className="py-2.5 px-3 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 shadow-xs transition-all cursor-pointer"
                  >
                    <UploadCloud size={14} />
                    <span>{syncing ? "Gravando..." : "Salvar Este PC na Nuvem"}</span>
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      if (forcePullFromCloud) await forcePullFromCloud();
                      else if (forceSync) forceSync();
                    }}
                    disabled={syncing}
                    className="py-2.5 px-3 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 shadow-xs transition-all cursor-pointer"
                  >
                    <RefreshCw size={14} className={syncing ? "animate-spin" : ""} />
                    <span>{syncing ? "Buscando..." : "Baixar Dados da Nuvem"}</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Footer */}
            <div className="mt-6 flex justify-end">
              <button
                type="button"
                onClick={() => setShowSaveShortcutModal(false)}
                className="px-5 py-2.5 bg-[var(--border2)] hover:bg-[var(--border)] text-[var(--text)] font-bold text-xs rounded-xl cursor-pointer transition-colors"
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 5. MODAL DE CONFIRMAÇÃO DE QUANTIDADE DE LANÇAMENTOS */}
      {confirmModal?.show && (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4 backdrop-blur-xs">
          <div className="bg-[var(--surface)] w-full max-w-sm rounded-2xl p-6 shadow-2xl border border-[var(--border)] animate-in fade-in zoom-in-95 duration-200">
            <h3 className="text-base font-black text-[var(--text)] tracking-tight">
              {confirmModal.nome}
            </h3>
            <span className="text-xs font-semibold text-[var(--blue-mid)] font-mono block mt-1">
              Matrícula: {confirmModal.mat} {confirmModal.setor ? `· ${confirmModal.setor}` : ""}
            </span>
            <RecentLaunchWarning historico={state.historico || []} mat={confirmModal.mat} ocorrencias={confirmModal.checkedOcs} />
            {!confirmModal.marcarTodas && confirmModal.checkedOcs.some((o: any) => o.rejeitado) && (
              <div className="mt-3 text-[11px] font-semibold text-[var(--text2)]">
                {confirmModal.checkedOcs.filter((o: any) => !o.rejeitado).length} aprovada(s) e <span className="text-red-600 dark:text-red-400">{confirmModal.checkedOcs.filter((o: any) => o.rejeitado).length} recusada(s)</span> — todas contam como conferidas e na produtividade.
              </div>
            )}
            {confirmModal.marcarTodas && confirmModal.checkedOcs.length > 0 && (
              <div className="mt-3 text-[11px] font-semibold text-[var(--text2)]">
                Nenhuma ocorrência estava marcada: ao salvar, {confirmModal.checkedOcs.length === 1 ? "a ocorrência será marcada" : `as ${confirmModal.checkedOcs.length} ocorrências serão marcadas`} como lançada{confirmModal.checkedOcs.length === 1 ? "" : "s"}.
              </div>
            )}
            
            <div className="mt-5">
              <label className="text-xs font-bold text-[var(--text2)] block mb-1.5">
                Quantidade de lançamentos efetuados
              </label>
              <input 
                type="number" 
                min={0}
                value={confirmInputVal}
                onChange={(e) => setConfirmInputVal(e.target.value)}
                placeholder="1"
                autoFocus
                onFocus={(e) => e.target.select()}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleModalSave();
                  } else if (e.key === "Escape") {
                    e.preventDefault();
                    setConfirmModal(null);
                  }
                }}
                className="w-full text-center text-3xl font-black p-3 bg-[var(--bg)] border-2 border-[var(--border2)] focus:border-[var(--blue-mid)] rounded-xl outline-none text-[var(--text)]"
              />
            </div>

            <div className="flex gap-2 mt-6">
              <button
                type="button"
                onClick={() => setConfirmModal(null)}
                className="flex-1 py-3 text-xs font-bold border border-[var(--border2)] hover:bg-[var(--bg)] rounded-xl text-[var(--text)] cursor-pointer"
                title="Fechar sem lançar (Esc)"
              >
                Cancelar (Esc)
              </button>
              <button 
                type="button"
                onClick={handleModalSkip}
                className="flex-1 py-3 text-xs font-bold border border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/20 rounded-xl text-amber-700 dark:text-amber-300 cursor-pointer"
                title="Não lança e vai para o próximo servidor"
              >
                Pular servidor
              </button>
              <button 
                type="button"
                onClick={handleModalSave}
                className="flex-2 py-3 text-xs font-bold bg-[var(--blue-mid)] text-white hover:bg-[var(--blue)] rounded-xl shadow-md cursor-pointer"
              >
                Salvar (Enter)
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Modal Casos Especiais */}
      <ModalCasosEspeciais
        isOpen={showCasosModal}
        onClose={() => setShowCasosModal(false)}
        state={state}
        updateState={updateState}
        onToast={onToast}
      />
    </div>
  );
}
