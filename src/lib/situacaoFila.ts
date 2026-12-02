/**
 * Situação real de cada servidor de uma fila do Lançador.
 *
 * A posição na fila (idx) não diz o que foi lançado: "Pular" e a seta → também avançam.
 * Aqui a situação vem do que de fato aconteceu:
 *   - lançado/parcial: existe lançamento confirmado no histórico para esta fila e matrícula
 *     (ou, em dados antigos sem o nome da fila, ocorrência marcada antes da posição atual);
 *   - pendência: a matrícula está na lista de pendências;
 *   - pulado: já passou da posição atual sem nada disso;
 *   - a fazer: ainda está à frente.
 */
import type { HistoryEntry, QueueServer, QueueOcorrencia } from "../types";
import { normalizeMatricula } from "./utils.js";

export type Situacao = "lancado" | "parcial" | "pendencia" | "pulado" | "afazer";

export interface InfoServidorFila {
  situacao: Situacao;
  /** Hora do último lançamento confirmado (ISO), se houver. */
  ultimoLancamento?: string;
  /** Quantidade registrada no último lançamento. */
  qtdUltimo?: number;
  /** Índices das ocorrências já lançadas (aprovadas e confirmadas). */
  ocLancadas: number[];
  /** Índices das ocorrências já recusadas (confirmadas). */
  ocRecusadas: number[];
  /** Lançadas + recusadas: o que já foi resolvido. */
  ocResolvidas: number[];
}

export interface ResumoFila {
  infos: InfoServidorFila[];
  total: number;
  lancados: number;      // lançado + parcial
  parciais: number;
  pulados: number;
  pendencias: number;
  afazer: number;
  ocTotal: number;
  ocLancadas: number;
  ocRecusadas: number;
}

/** Ocorrência já recusada: marcada como recusada até o último lançamento confirmado. */
function ocJaRecusada(o: QueueOcorrencia, ultimoTs?: string): boolean {
  if (!o?.rejeitado || !ultimoTs) return false;
  if (!o.dataRejeicao) return true;
  return o.dataRejeicao <= ultimoTs;
}

/** Ocorrência já lançada: marcada até o momento do último lançamento confirmado. */
function ocJaLancada(o: QueueOcorrencia, ultimoTs?: string): boolean {
  if (!o?.checked) return false;
  if (!ultimoTs) return false;
  if (!o.dataLancamento) return true;
  return o.dataLancamento <= ultimoTs;
}

export function resumirFila(
  nomeFila: string,
  fila: QueueServer[],
  idx: number,
  historico: HistoryEntry[] = [],
  pendencias: { matricula?: string }[] = []
): ResumoFila {
  // último lançamento confirmado por matrícula nesta fila
  const ultimo = new Map<string, HistoryEntry>();
  for (const h of historico) {
    if (!h || h.fila !== nomeFila || !h.ts) continue;
    const k = normalizeMatricula(h.mat);
    const ant = ultimo.get(k);
    if (!ant || String(h.ts) > String(ant.ts)) ultimo.set(k, h);
  }
  const pend = new Set(pendencias.map(p => normalizeMatricula(p?.matricula)).filter(Boolean));

  const r: ResumoFila = { infos: [], total: fila.length, lancados: 0, parciais: 0, pulados: 0, pendencias: 0, afazer: 0, ocTotal: 0, ocLancadas: 0, ocRecusadas: 0 };

  fila.forEach((s, i) => {
    const ocs = s?.ocorrencias || [];
    const mat = normalizeMatricula(s?.matricula);
    const h = ultimo.get(mat);
    let ultimoTs = h?.ts;
    // dados antigos (sem nome da fila no histórico): ocorrência marcada antes da posição atual
    if (!ultimoTs && i < idx && ocs.some(o => o.checked || o.rejeitado)) {
      ultimoTs = ocs.reduce((m, o) => (o.dataLancamento && o.dataLancamento > m ? o.dataLancamento : m), "") || "9999";
    }
    const ocLancadas = ocs.map((o, j) => (ocJaLancada(o, ultimoTs) ? j : -1)).filter(j => j >= 0);
    const ocRecusadas = ocs.map((o, j) => (ocJaRecusada(o, ultimoTs) ? j : -1)).filter(j => j >= 0);
    const ocResolvidas = [...ocLancadas, ...ocRecusadas];

    let situacao: Situacao;
    if (ultimoTs) situacao = ocs.length === 0 || ocResolvidas.length >= ocs.length ? "lancado" : "parcial";
    else if (pend.has(mat)) situacao = "pendencia";
    else if (i < idx) situacao = "pulado";
    else situacao = "afazer";

    r.infos.push({ situacao, ultimoLancamento: h?.ts, qtdUltimo: h?.qtd, ocLancadas, ocRecusadas, ocResolvidas });
    r.ocTotal += ocs.length;
    r.ocLancadas += ocLancadas.length;
    r.ocRecusadas += ocRecusadas.length;
    if (situacao === "lancado" || situacao === "parcial") r.lancados++;
    if (situacao === "parcial") r.parciais++;
    if (situacao === "pulado") r.pulados++;
    if (situacao === "pendencia") r.pendencias++;
    if (situacao === "afazer") r.afazer++;
  });
  return r;
}

/** Próximo índice (depois de `de`) que ainda precisa de ação; volta ao começo se preciso. */
export function proximoPorFazer(infos: InfoServidorFila[], de: number, so?: Situacao[]): number {
  const alvo = so || ["afazer", "pulado", "parcial"];
  const n = infos.length;
  for (let k = 1; k <= n; k++) {
    const i = (de + k) % n;
    if (alvo.includes(infos[i].situacao)) return i;
  }
  return -1;
}

/** Porcentagem inteira; mostra "<1%" quando há algo mas não chega a 1%. */
export function pct(parte: number, total: number): string {
  if (!total || !parte) return "0%";
  const v = (parte / total) * 100;
  if (v > 0 && v < 1) return "<1%";
  return `${Math.round(v)}%`;
}

export const ROTULO_SITUACAO: Record<Situacao, string> = {
  lancado: "Lançado",
  parcial: "Parcial",
  pendencia: "Pendência",
  pulado: "Pulado",
  afazer: "A fazer",
};
