/**
 * Ligação com o "Painel SEI" (favorito que roda em sei.df.gov.br).
 *   - envia para o painel os códigos de lançamento cadastrados aqui;
 *   - recebe os processos resolvidos no dia e põe na produtividade: uma atividade
 *     por dia e turno, sistema SEI, com os números dos processos.
 * Do SEI só chegam número do processo, horário e o tipo: nenhum dado de servidor.
 * Reenviar não duplica: os números já registrados na atividade são mantidos uma vez só.
 */
import type { AppState, AtividadeLancamento, ProdutividadeDia } from "../types";
import { getLocalDateIso, getSaoPauloHour, toYmdDate } from "./utils.js";
import { diaVazio, type Turno } from "./produtividade.js";

export const ORIGEM_SEI = "https://sei.df.gov.br";
export const HASH_CODIGOS_SEI = "#codigos-para-sei";
export const HASH_PRODUTIVIDADE_SEI = "#produtividade-do-sei";

export interface ItemSei { num: string; tipo?: string; ts: string }
export interface PacoteSei { tipo: "painel-sei"; versao: number; itens: ItemSei[] }

export interface GrupoSei { data: string; turno: Turno; total: number; novos: number; excluida: boolean }

const NUM_SEI = /^\d{3,5}-\d{8}\/\d{4}-\d{2}$/;

export function pacoteSeiValido(p: any): p is PacoteSei {
  return !!p && p.tipo === "painel-sei" && Array.isArray(p.itens) && p.itens.length > 0 && p.itens.length <= 2000 &&
    p.itens.every((i: any) => i && typeof i.num === "string" && NUM_SEI.test(i.num) && typeof i.ts === "string" && !isNaN(Date.parse(i.ts)) &&
      (i.tipo === undefined || typeof i.tipo === "string"));
}

export function listarProcessos(txt?: string): string[] {
  return (txt || "").split(/[,;\n]/).map(x => x.trim()).filter(Boolean);
}

/** Calcula o resultado de importar. Não altera `prev`. */
export function importarProdutividadeSei(prev: AppState, pacote: PacoteSei): { mudancas: Partial<AppState>; grupos: GrupoSei[] } {
  const porTurno = new Map<string, ItemSei[]>();
  pacote.itens.forEach(i => {
    const k = `${getLocalDateIso(new Date(i.ts))}|${getSaoPauloHour(i.ts) >= 12 ? "tarde" : "manha"}`;
    porTurno.set(k, [...(porTurno.get(k) || []), i]);
  });

  const p = { ...(prev.produtividade || {}) };
  const grupos: GrupoSei[] = [];
  let mudou = false;
  Array.from(porTurno.keys()).sort().forEach(k => {
    const [data, t] = k.split("|");
    const turno = t as Turno;
    const id = `sei-${data}-${turno}`;
    const chave = p[data] ? data : (Object.keys(p).find(x => toYmdDate(x) === data) || data);
    const d: ProdutividadeDia = p[chave] ? { ...p[chave] } : diaVazio();
    const recebidos = Array.from(new Set(porTurno.get(k)!.map(i => i.num)));
    if ((d.removidos || []).includes(id)) { // a pessoa excluiu esta atividade: não recria
      grupos.push({ data, turno, total: recebidos.length, novos: 0, excluida: true });
      return;
    }
    const lista = [...(d[turno] || [])];
    const pos = lista.findIndex(a => a.id === id);
    const antiga = pos >= 0 ? lista[pos] : undefined;
    const antes = listarProcessos(antiga?.processosSei);
    const novos = recebidos.filter(n => !antes.includes(n));
    const todos = [...antes, ...novos];
    grupos.push({ data, turno, total: todos.length, novos: novos.length, excluida: false });
    if (!novos.length) return;
    mudou = true;
    const item: AtividadeLancamento = {
      ...(antiga || {}),
      id,
      qtd: todos.length,
      tipo: antiga?.tipo || "Processo",
      sistema: "SEI",
      desc: antiga?.desc || "Análise e resposta de processos no SEI",
      processosSei: todos.join(", "),
      atualizadoEm: Date.now()
    };
    if (pos >= 0) lista[pos] = item; else lista.push(item);
    p[chave] = { ...d, [turno]: lista };
  });
  return { mudancas: mudou ? { produtividade: p } : {}, grupos };
}
