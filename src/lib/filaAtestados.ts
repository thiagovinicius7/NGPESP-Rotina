/**
 * Recebe a conferência feita no painel "Fila de Atestados" (favorito que roda no SISREF).
 *
 * O painel manda um pacote com os atestados de um mês e a decisão de cada um
 * (A = aprovado, R = reprovado, P = pendência, null = ainda não conferido). Aqui:
 *   - a fila avulsa do mês (ex.: "NOV/26") recebe os servidores e as ocorrências,
 *     com aprovados marcados e reprovados recusados;
 *   - cada servidor conferido vira um lançamento no histórico (um por dia e turno da
 *     decisão), e a produtividade do dia é recalculada pelo mesmo caminho dos lançamentos
 *     do SISREF (manhã/tarde pelo horário);
 *   - pendências entram na lista de pendências da fila avulsa.
 * Reenviar o mesmo pacote não duplica nada: os atestados já lançados ficam guardados em
 * `codAtestados` no histórico.
 */
import type { AppState, HistoryEntry, QueueOcorrencia, QueueServer, QueueState } from "../types";
import { normalizeMatricula, cleanTipoName, getLocalDateIso, getSaoPauloHour } from "./utils.js";
import { servidorOficial } from "./sisrefImport.js";
import { atualizarProdutividadeSisref } from "./produtividadeSisref.js";

export const ORIGEM_SISREF = "https://sisref.saude.df.gov.br";
export const HASH_RECEBER = "#receber-fila-atestados";

export type DecisaoFila = "A" | "R" | "P" | null;

export interface ItemPacote {
  cod: string;
  mat: string;
  nome: string;
  oc: string;
  dias: string[];       // DD/MM/AAAA
  decisao: DecisaoFila;
  obs?: string;
  ts?: string | null;   // quando a decisão foi tomada (ISO)
}

export interface PacoteFilaAtestados {
  tipo: "fila-atestados";
  versao: number;
  filaNome: string;     // "NOV/26"
  mesRef: string;       // "2026-11"
  geradoEm: string;
  itens: ItemPacote[];
}

export interface ResumoImportacao {
  filaNome: string;
  servidores: number;
  atestados: number;
  aprovados: number;
  reprovados: number;
  pendencias: number;
  naoConferidos: number;
  lancamentosNovos: number;      // entradas novas no histórico
  atestadosNovosLancados: number; // atestados (A/R) que entram agora na produtividade
  jaLancados: number;            // decisões que já tinham sido lançadas antes
  recebidos: { cod: string; decisao: DecisaoFila }[];
}

/** Lista enxuta dos casos especiais para o painel do SISREF (só o necessário para o aviso). */
export function listaCasosParaPainel(state: AppState): { matricula: string; nome?: string; motivo: string; observacao?: string }[] {
  const lista = state.config?.casosEspeciais || state.casosEspeciais || [];
  return lista.map(c => ({ matricula: c.matricula, nome: c.nome, motivo: c.motivo, observacao: c.observacao }));
}

export function pacoteValido(p: any): p is PacoteFilaAtestados {
  return !!p && p.tipo === "fila-atestados" && typeof p.filaNome === "string" && Array.isArray(p.itens) &&
    p.itens.every((i: any) => i && typeof i.cod === "string" && typeof i.mat === "string");
}

function chaveData(br: string): string {
  const [d, m, a] = String(br || "").split("/");
  return `${a || ""}${(m || "").padStart(2, "0")}${(d || "").padStart(2, "0")}`;
}

function diasOrdenados(dias: string[]): string[] {
  return Array.from(new Set((dias || []).filter(Boolean))).sort((a, b) => (chaveData(a) < chaveData(b) ? -1 : 1));
}

function tipoDe(it: ItemPacote): string {
  return cleanTipoName(it.oc) || it.oc || "Atestado";
}

function textoOc(o: { tipo: string; data?: string }): string {
  return o.data ? `${o.tipo} (${o.data})` : o.tipo;
}

function ocorrenciaDe(it: ItemPacote, anterior?: QueueOcorrencia): QueueOcorrencia {
  const dias = diasOrdenados(it.dias);
  const base: QueueOcorrencia = {
    ...(anterior || {}),
    tipo: tipoDe(it),
    data: dias[dias.length - 1] || anterior?.data || "",
    checked: anterior?.checked || false,
    codAtestado: it.cod
  };
  if (dias.length > 1) { base.dataInicio = dias[0]; base.dias = dias; }
  const ts = it.ts || undefined;
  if (it.decisao === "A") {
    base.checked = true;
    base.dataLancamento = anterior?.checked ? (anterior.dataLancamento || ts) : ts;
    delete base.rejeitado; delete base.dataRejeicao;
  } else if (it.decisao === "R") {
    base.checked = false;
    base.rejeitado = true;
    base.dataRejeicao = anterior?.rejeitado ? (anterior.dataRejeicao || ts) : ts;
    delete base.dataLancamento;
  }
  return base;
}

function resolvido(s: QueueServer): boolean {
  const ocs = s.ocorrencias || [];
  return ocs.length > 0 && ocs.every(o => o.checked || o.rejeitado);
}

function turnoDe(ts: string): "manha" | "tarde" {
  return getSaoPauloHour(ts) >= 12 ? "tarde" : "manha";
}

/**
 * Calcula o resultado de importar o pacote. Não altera `prev`.
 * `tornarAtiva`: a fila do pacote passa a ser a fila ativa da avulsa.
 */
export function importarFilaAtestados(prev: AppState, pacote: PacoteFilaAtestados, tornarAtiva = true): { mudancas: Partial<AppState>; resumo: ResumoImportacao } {
  const nome = pacote.filaNome;
  const fa: QueueState = prev.filaAvulsa || ({ listas: {}, ativa: "Padrão", natal: [], configProd: { tipos: [], sistemas: [] }, pendencias: [] } as QueueState);
  const atual = fa.listas?.[nome] || { fila: [], idx: 0 };

  const jaLancados = new Set<string>();
  (prev.historico || []).forEach(h => (h.codAtestados || []).forEach(c => jaLancados.add(String(c))));

  // agrupa por servidor (matrícula e nome do cadastro, quando houver)
  const grupos = new Map<string, { matricula: string; nome: string; itens: ItemPacote[] }>();
  pacote.itens.forEach(it => {
    const of = servidorOficial(it.mat, it.nome, prev.servidores || []);
    const k = normalizeMatricula(of.matricula || it.mat);
    if (!k) return;
    if (!grupos.has(k)) grupos.set(k, { matricula: of.matricula || it.mat, nome: of.nome || it.nome, itens: [] });
    grupos.get(k)!.itens.push(it);
  });

  // junta com a fila existente
  const fila: QueueServer[] = (atual.fila || []).map(s => ({ ...s, tipos: [...(s.tipos || [])], ocorrencias: [...(s.ocorrencias || [])] }));
  grupos.forEach((g, k) => {
    let srv = fila.find(s => normalizeMatricula(s.matricula) === k);
    if (!srv) { srv = { matricula: g.matricula, nome: g.nome, tipos: [], ocorrencias: [] }; fila.push(srv); }
    g.itens.forEach(it => {
      const tipo = tipoDe(it);
      const dias = diasOrdenados(it.dias);
      const ultimo = dias[dias.length - 1] || "";
      let pos = srv!.ocorrencias.findIndex(o => o.codAtestado === it.cod);
      if (pos < 0) pos = srv!.ocorrencias.findIndex(o => !o.codAtestado && (o.tipo || "").trim().toLowerCase() === tipo.trim().toLowerCase() && (o.data || "") === ultimo);
      const oc = ocorrenciaDe(it, pos >= 0 ? srv!.ocorrencias[pos] : undefined);
      if (pos >= 0) srv!.ocorrencias[pos] = oc; else srv!.ocorrencias.push(oc);
      if (!srv!.tipos.includes(tipo)) srv!.tipos.push(tipo);
    });
  });

  // resolvidos primeiro (na ordem em que já estavam); a posição da fila fica no primeiro a fazer
  const feitos = fila.filter(resolvido), aFazer = fila.filter(s => !resolvido(s));
  const novaFila = [...feitos, ...aFazer];
  const idx = feitos.length;

  // lançamentos novos no histórico: por servidor, dia e turno da decisão
  const novos: HistoryEntry[] = [];
  let atestadosNovosLancados = 0;
  grupos.forEach(g => {
    const porTurno = new Map<string, ItemPacote[]>();
    g.itens.filter(it => (it.decisao === "A" || it.decisao === "R") && it.ts && !jaLancados.has(it.cod)).forEach(it => {
      const k = `${getLocalDateIso(new Date(it.ts!))}|${turnoDe(it.ts!)}`;
      if (!porTurno.has(k)) porTurno.set(k, []);
      porTurno.get(k)!.push(it);
    });
    porTurno.forEach(lista => {
      const aprov = lista.filter(i => i.decisao === "A");
      const recus = lista.filter(i => i.decisao === "R");
      const ts = lista.map(i => i.ts!).sort().slice(-1)[0];
      const oc = (i: ItemPacote) => { const d = diasOrdenados(i.dias); return textoOc({ tipo: tipoDe(i), data: d[d.length - 1] }); };
      const e: HistoryEntry = {
        mat: g.matricula,
        nome: g.nome,
        setor: "Avulsa Fila",
        fila: nome,
        qtd: aprov.length,
        ts,
        ocorrencias: aprov.map(oc),
        codAtestados: lista.map(i => i.cod)
      };
      if (recus.length) e.recusadas = recus.map(oc);
      novos.push(e);
      atestadosNovosLancados += lista.length;
    });
  });
  novos.sort((a, b) => (a.ts < b.ts ? -1 : 1));

  // histórico + produtividade (recalculada pelo mesmo caminho do SISREF)
  let acc: AppState = { ...prev };
  let historico = [...(prev.historico || [])];
  novos.forEach(e => {
    historico = [e, ...historico].slice(0, 5000);
    const p = atualizarProdutividadeSisref(acc, historico, e);
    acc = { ...acc, ...p };
  });

  // pendências (sem repetir a mesma matrícula e motivo)
  const pendencias = [...(fa.pendencias || [])];
  grupos.forEach(g => {
    g.itens.filter(it => it.decisao === "P").forEach(it => {
      const motivo = (it.obs || "Pendência na conferência do atestado").trim();
      const existe = pendencias.some(p => normalizeMatricula(p.matricula) === normalizeMatricula(g.matricula) && p.motivo === motivo);
      if (existe) return;
      const oc = ocorrenciaDe({ ...it, decisao: null });
      pendencias.unshift({
        matricula: g.matricula, nome: g.nome, tipos: [oc.tipo], ocorrencias: [oc], motivo,
        dataHora: new Date(it.ts || Date.now()).toLocaleString("pt-BR")
      });
    });
  });

  const lista = { ...atual, fila: novaFila, idx, maxIdx: Math.max(atual.maxIdx || 0, idx) };
  const mudancas: Partial<AppState> = {
    historico,
    ...(acc.produtividade !== prev.produtividade ? { produtividade: acc.produtividade } : {}),
    filaAvulsa: {
      ...fa,
      ativa: tornarAtiva ? nome : (fa.ativa || nome),
      pendencias,
      listas: { ...(fa.listas || {}), [nome]: lista }
    }
  };

  const conta = (d: DecisaoFila) => pacote.itens.filter(i => i.decisao === d).length;
  const resumo: ResumoImportacao = {
    filaNome: nome,
    servidores: grupos.size,
    atestados: pacote.itens.length,
    aprovados: conta("A"),
    reprovados: conta("R"),
    pendencias: conta("P"),
    naoConferidos: conta(null),
    lancamentosNovos: novos.length,
    atestadosNovosLancados,
    jaLancados: pacote.itens.filter(i => (i.decisao === "A" || i.decisao === "R") && jaLancados.has(i.cod)).length,
    recebidos: pacote.itens.filter(i => i.decisao).map(i => ({ cod: i.cod, decisao: i.decisao }))
  };
  return { mudancas, resumo };
}
