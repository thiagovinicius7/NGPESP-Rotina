import { AppState, ProdutividadeDia, CasoEspecialItem } from "../types";
import { saveSnapshotToIDB, safeLocalStorageSet } from "./idbStorage.js";
import { juntarDiaProdutividade } from "./produtividade.js";

/**
 * Normaliza texto para busca: sem acentos, minúsculo, espaços simples.
 * "João" → "joao", "LICENÇA" → "licenca".
 */
export function normalizarTexto(t: any): string {
  return String(t ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Verifica se a busca bate com algum dos campos.
 * - Ignora acentos e maiúsculas/minúsculas.
 * - Cada palavra da busca precisa aparecer em algum campo ("jose souza" acha "JOSE ... DE SOUZA").
 * - Se a busca parece matrícula (dígitos, com ou sem X, hífen ou ponto), compara também a
 *   matrícula sem pontuação e sem zeros à esquerda ("139603-x" acha "0139603X").
 */
export function buscaBate(q: string, campos: any[], matricula?: any): boolean {
  const qn = normalizarTexto(q);
  if (!qn) return true;
  if (matricula !== undefined && matricula !== null && /^[\d.\-\s]*\d[\d.\-\s]*x?$/i.test(qn)) {
    const qMat = qn.replace(/[^0-9x]/g, "").replace(/^0+/, "");
    const mat = String(matricula).toLowerCase().replace(/[^0-9x]/g, "").replace(/^0+/, "");
    if (qMat && mat.includes(qMat)) return true;
  }
  const alvo = normalizarTexto([...campos, matricula ?? ""].join(" "));
  return qn.split(" ").every(p => alvo.includes(p));
}

/**
 * Standardizes server matricula by trimming, removing non-alphanumeric chars,
 * padding with leading zeros up to 8 chars if numeric, and lowercasing.
 */
export function normalizeMatricula(m: any): string {
  if (!m) return "";
  let clean = String(m).trim().replace(/[^a-zA-Z0-9]/g, "");
  if (/^\d+$/.test(clean) && clean.length > 0 && clean.length < 8) {
    clean = clean.padStart(8, "0");
  }
  return clean.toLowerCase();
}

/**
 * Formats server matricula by trimming, removing non-alphanumeric chars,
 * and padding with leading zeros up to 8 chars if numeric.
 */
export function formatMatricula(m: any): string {
  if (!m) return "";
  let clean = String(m).trim().replace(/[^a-zA-Z0-9]/g, "");
  if (/^\d+$/.test(clean) && clean.length > 0 && clean.length < 8) {
    clean = clean.padStart(8, "0");
  }
  return clean.toUpperCase();
}

/**
 * Looks up if a matricula matches any registered CasoEspecialItem
 */
export function findCasoEspecial(matricula: any, casosEspeciais: CasoEspecialItem[] = []): CasoEspecialItem | undefined {
  if (!matricula || !casosEspeciais || casosEspeciais.length === 0) return undefined;
  const norm = normalizeMatricula(matricula);
  if (!norm) return undefined;
  return casosEspeciais.find(c => normalizeMatricula(c.matricula) === norm);
}

/**
 * Returns YYYY-MM-DD in Brazilian local timezone (America/Sao_Paulo).
 * Avoids the UTC date shift problem of new Date().toISOString().
 */
export function getLocalDateIso(d: Date = new Date()): string {
  try {
    const formatter = new Intl.DateTimeFormat("fr-CA", {
      timeZone: "America/Sao_Paulo",
      year: "numeric",
      month: "2-digit",
      day: "2-digit"
    });
    return formatter.format(d); // YYYY-MM-DD
  } catch (_) {
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  }
}

export function getSaoPauloHour(dateVal?: any): number {
  if (!dateVal) {
    try {
      const formatter = new Intl.DateTimeFormat("pt-BR", {
        timeZone: "America/Sao_Paulo",
        hour: "numeric",
        hour12: false
      });
      return parseInt(formatter.format(new Date()), 10);
    } catch (_) {
      return new Date().getHours();
    }
  }
  try {
    const d = new Date(dateVal);
    if (isNaN(d.getTime())) return new Date().getHours();
    const formatter = new Intl.DateTimeFormat("pt-BR", {
      timeZone: "America/Sao_Paulo",
      hour: "numeric",
      hour12: false
    });
    return parseInt(formatter.format(d), 10);
  } catch (_) {
    return new Date(dateVal).getHours();
  }
}

/**
 * Converts any date representation (ISO, DD/MM/YYYY, timestamp) to YYYY-MM-DD
 */
export function toYmdDate(input: any): string {
  if (!input) return getLocalDateIso();
  const str = String(input).trim();

  // DD/MM/YYYY
  const dmY = str.match(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/);
  if (dmY) {
    const day = String(parseInt(dmY[1], 10)).padStart(2, "0");
    const month = String(parseInt(dmY[2], 10)).padStart(2, "0");
    return `${dmY[3]}-${month}-${day}`;
  }

  // YYYY-MM-DD
  const yMd = str.match(/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/);
  if (yMd) {
    const month = String(parseInt(yMd[2], 10)).padStart(2, "0");
    const day = String(parseInt(yMd[3], 10)).padStart(2, "0");
    return `${yMd[1]}-${month}-${day}`;
  }

  // Timestamp
  const num = Number(input);
  if (!isNaN(num) && num > 1000000000) {
    return getLocalDateIso(new Date(num));
  }

  const d = new Date(str);
  if (!isNaN(d.getTime())) {
    return getLocalDateIso(d);
  }

  return str;
}

/**
 * Merges two productivity dictionaries without losing entries.
 */
export function mergeProdutividade(
  p1: Record<string, ProdutividadeDia> = {},
  p2: Record<string, ProdutividadeDia> = {}
): Record<string, ProdutividadeDia> {
  const merged: Record<string, ProdutividadeDia> = { ...(p1 || {}) };
  if (!p2 || typeof p2 !== "object") return merged;

  for (const [date, dayData] of Object.entries(p2)) {
    if (!dayData) continue;
    merged[date] = merged[date] ? juntarDiaProdutividade(merged[date], dayData) : dayData;
  }
  return merged;
}

/**
 * Reconstructs productivity data for all dates from history entries and queue occurrences.
 */
export function reconstructProdutividadeFromState(
  state: AppState
): Record<string, ProdutividadeDia> {
  const reconstructed: Record<string, ProdutividadeDia> = { ...(state.produtividade || {}) };

  const getOrCreateDay = (dateIso: string): ProdutividadeDia => {
    if (!reconstructed[dateIso]) {
      reconstructed[dateIso] = {
        situacao: "normal",
        sitObs: "",
        manha: [],
        tarde: []
      };
    }
    return reconstructed[dateIso];
  };

  // 1. Process state.historico
  if (state.historico && Array.isArray(state.historico)) {
    state.historico.forEach(h => {
      const dateIso = toYmdDate(h.ts);
      if (!dateIso) return;

      const dayObj = getOrCreateDay(dateIso);
      const hour = new Date(h.ts || Date.now()).getHours();
      const turno = hour >= 13 ? "tarde" : "manha";

      if (h.ocorrencias && Array.isArray(h.ocorrencias) && h.ocorrencias.length > 0) {
        h.ocorrencias.forEach(oc => {
          const keyMatch = `${oc}_SISREF_${h.mat || ''}`;
          const exists = dayObj[turno].some(a => a.desc?.includes(h.mat || '') && a.tipo === oc);
          if (!exists) {
            dayObj[turno].push({
              qtd: 1,
              tipo: oc,
              sistema: "SISREF",
              desc: `Matrícula ${h.mat || ''} - ${h.nome || ''}`
            });
          }
        });
      } else {
        const descText = `Conferência Matrícula ${h.mat || ''} - ${h.nome || ''}`;
        const exists = dayObj[turno].some(a => a.desc === descText);
        if (!exists) {
          dayObj[turno].push({
            qtd: h.qtd || 1,
            tipo: "conferência",
            sistema: "SISREF",
            desc: descText
          });
        }
      }
    });
  }

  // 2. Process state.filaAvulsa checked items
  if (state.filaAvulsa && state.filaAvulsa.listas) {
    Object.values(state.filaAvulsa.listas).forEach(q => {
      (q.fila || []).forEach(server => {
        (server.ocorrencias || []).forEach(oc => {
          if (oc.checked || oc.dataLancamento) {
            const dateIso = toYmdDate(oc.dataLancamento || oc.data);
            if (dateIso) {
              const dayObj = getOrCreateDay(dateIso);
              const exists = dayObj.manha.some(a => a.desc?.includes(server.matricula) && a.tipo === oc.tipo) ||
                             dayObj.tarde.some(a => a.desc?.includes(server.matricula) && a.tipo === oc.tipo);
              if (!exists) {
                dayObj.manha.push({
                  qtd: 1,
                  tipo: oc.tipo || "ocorrência",
                  sistema: "SISREF",
                  desc: `Lançamento Matrícula ${server.matricula} (${oc.data || ''})`
                });
              }
            }
          }
        });
      });
    });
  }

  return reconstructed;
}

/**
 * Safely merges two FilaAvulsa objects so no queues or server lists are lost.
 */
export function mergeFilaAvulsa(f1: any, f2: any): any {
  if (!f1 || !f1.listas || Object.keys(f1.listas).length === 0) return f2 || { listas: { "Padrão": { fila: [], idx: 0 } }, ativa: "Padrão" };
  if (!f2 || !f2.listas || Object.keys(f2.listas).length === 0) return f1;

  const totalFila1 = Object.values(f1.listas as Record<string, { fila: any[] }>).reduce((sum, l) => sum + (Array.isArray(l?.fila) ? l.fila.length : 0), 0);
  const totalFila2 = Object.values(f2.listas as Record<string, { fila: any[] }>).reduce((sum, l) => sum + (Array.isArray(l?.fila) ? l.fila.length : 0), 0);

  if (totalFila1 === 0 && totalFila2 > 0) {
    return {
      ...f2,
      natal: Array.from(new Set([...(f1.natal || []), ...(f2.natal || [])])),
      pendencias: f2.pendencias || f1.pendencias || []
    };
  }

  const mergedListas: Record<string, { fila: any[]; idx: number }> = { ...f1.listas };

  for (const [listName, qObj2] of Object.entries(f2.listas as Record<string, { fila: any[]; idx: number }>)) {
    if (!qObj2) continue;
    if (!mergedListas[listName]) {
      mergedListas[listName] = qObj2;
    } else {
      const qObj1 = mergedListas[listName];
      const fila1 = Array.isArray(qObj1.fila) ? qObj1.fila : [];
      const fila2 = Array.isArray(qObj2.fila) ? qObj2.fila : [];

      if (fila1.length === 0 && fila2.length > 0) {
        mergedListas[listName] = qObj2;
      } else if (fila1.length > 0 && fila2.length > 0) {
        const map = new Map();
        fila1.forEach(item => {
          if (item && item.matricula) map.set(String(item.matricula), item);
        });
        fila2.forEach(item => {
          if (!item || !item.matricula) return;
          const m = String(item.matricula);
          if (map.has(m)) {
            const existing = map.get(m);
            const ocMap = new Map();
            (existing.ocorrencias || []).forEach((oc: any) => ocMap.set(`${oc.tipo}_${oc.data}`, oc));
            (item.ocorrencias || []).forEach((oc: any) => ocMap.set(`${oc.tipo}_${oc.data}`, oc));
            map.set(m, {
              ...existing,
              ...item,
              ocorrencias: Array.from(ocMap.values())
            });
          } else {
            map.set(m, item);
          }
        });
        mergedListas[listName] = {
          fila: Array.from(map.values()),
          idx: Math.max(qObj1.idx || 0, qObj2.idx || 0),
          maxIdx: Math.max((qObj1 as any).maxIdx || 0, (qObj2 as any).maxIdx || 0, qObj1.idx || 0, qObj2.idx || 0)
        } as any;
      }
    }
  }

  const mergedNatal = Array.from(new Set([...(f1.natal || []), ...(f2.natal || [])]));
  const mergedPendencias = [...(f1.pendencias || [])];
  (f2.pendencias || []).forEach((p: any) => {
    if (p && !mergedPendencias.some(x => x.matricula === p.matricula && x.motivo === p.motivo)) {
      mergedPendencias.push(p);
    }
  });

  const activeName = (f1.ativa && mergedListas[f1.ativa]) ? f1.ativa : (f2.ativa && mergedListas[f2.ativa] ? f2.ativa : Object.keys(mergedListas)[0] || "Padrão");

  return {
    listas: mergedListas,
    ativa: activeName,
    natal: mergedNatal,
    configProd: (f1.configProd?.tipos && f1.configProd.tipos.length > 0) ? f1.configProd : (f2.configProd || { tipos: ["documento", "processo", "análise", "atendimento", "reunião", "outro"], sistemas: ["SISREF", "SEI", "SIAPE", "SOUGOV", "E-mail", "Físico", "Outro"] }),
    pendencias: mergedPendencias
  };
}

/**
 * Safely merges two history arrays without losing entries across refreshes or multi-device sync.
 */
export function mergeHistorico(h1: any[] = [], h2: any[] = []): any[] {
  const arr1 = Array.isArray(h1) ? h1 : [];
  const arr2 = Array.isArray(h2) ? h2 : [];
  if (arr1.length === 0) return arr2;
  if (arr2.length === 0) return arr1;

  const seen = new Set<string>();
  const merged: any[] = [];

  // Combine both sets preserving the most recent records first
  [...arr1, ...arr2].forEach(item => {
    if (!item) return;
    // Unique key based on registration, timestamp, and optional quantity/occurrences
    const key = `${item.mat || ''}_${item.ts || ''}_${item.qtd || 1}_${(item.ocorrencias || []).join('|')}`;
    if (!seen.has(key)) {
      seen.add(key);
      merged.push(item);
    }
  });

  // Sort descending by timestamp so latest conferences are always first
  return merged.sort((a, b) => {
    const tA = a.ts ? new Date(a.ts).getTime() : 0;
    const tB = b.ts ? new Date(b.ts).getTime() : 0;
    return tB - tA;
  }).slice(0, 5000);
}

const SNAPSHOTS_KEY = "ngpesp_local_snapshots";

export interface StateSnapshot {
  id?: number;
  timestamp: number;
  dateFormatted: string;
  summary: string;
  state: AppState;
}

// In-memory snapshot cache for instantaneous UI lookups
let inMemorySnapshots: StateSnapshot[] = [];

export function saveLocalSnapshot(state: AppState) {
  try {
    if (!state || !state.servidores) return;

    const now = Date.now();
    const dateFormatted = new Date(now).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" });
    
    const numServ = (state.servidores || []).length;
    const numHist = (state.historico || []).length;
    const numProdDays = Object.keys(state.produtividade || {}).length;
    const numFilaListas = Object.keys(state.filaAvulsa?.listas || {}).length;
    let totalFilaItems = 0;
    if (state.filaAvulsa?.listas) {
      Object.values(state.filaAvulsa.listas).forEach((l: any) => {
        totalFilaItems += (l.fila || []).length;
      });
    }

    const summary = `${numServ} servidores, ${numHist} histórico, ${numProdDays} dias prod., ${totalFilaItems} itens Fila (${numFilaListas} listas)`;

    if (inMemorySnapshots.length > 0) {
      const last = inMemorySnapshots[0];
      if (last.summary === summary && (now - last.timestamp) < 300000) {
        return;
      }
    }

    const newSnapshot: StateSnapshot = { timestamp: now, dateFormatted, summary, state };
    inMemorySnapshots.unshift(newSnapshot);
    inMemorySnapshots = inMemorySnapshots.slice(0, 15);

    // Save full snapshot asynchronously to IndexedDB (safe from quota limits)
    saveSnapshotToIDB(newSnapshot).catch(() => {});

    // For localStorage, only store lightweight metadata (no full redundant states)
    try {
      const lightweightSnaps = inMemorySnapshots.slice(0, 5).map(s => ({
        timestamp: s.timestamp,
        dateFormatted: s.dateFormatted,
        summary: s.summary
      }));
      safeLocalStorageSet(SNAPSHOTS_KEY, JSON.stringify(lightweightSnaps));
    } catch (_) {}
  } catch (err) {
    console.warn("Could not save local snapshot", err);
  }
}

export function getLocalSnapshots(): StateSnapshot[] {
  if (inMemorySnapshots.length > 0) {
    return inMemorySnapshots;
  }
  try {
    const raw = localStorage.getItem(SNAPSHOTS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed;
      }
    }
  } catch (_) {}
  return [];
}

/**
 * Normalizes launch / occurrence types, stripping any appended matriculas,
 * server names, trailing zeroes/numbers, dates or status tags, grouping occurrences cleanly into standard categories.
 */
export function cleanTipoName(rawStr: string): string {
  if (!rawStr) return "";
  let s = String(rawStr).trim();

  // If literally "Lançamento Avulso" or generic placeholder, return empty string so it does not pollute type statistics
  if (/^lan[çc]amento\s+avulso$/i.test(s) || /^confer[êe]ncia$/i.test(s)) {
    return "";
  }

  // 1. Remove anything after a separator " - ", " – ", " — ", " : "
  // e.g. " - Joana Souza Exemplo", " - De Carvalho", " - 07654321"
  s = s.replace(/\s*[\-–—:]\s+.*$/g, "");

  // 2. Remove trailing digits/zeroes at the end (e.g. " 0", " 1", " 00")
  s = s.replace(/\s+\d+\s*$/g, "");

  // 3. Remove matricula patterns (6-8 digits with optional X) anywhere at the end or after type,
  // making sure NOT to match decree numbers like "(Dec. 34023)"
  s = s.replace(/(?<!(?:Dec\.?|Decreto|Lei|Portaria)\s*)\b\d{6,8}[Xx]?\b.*$/gi, "");

  // 4. Repeat removing trailing digits at the end in case a matricula was stripped
  s = s.replace(/\s+\d+\s*$/g, "");

  // 5. Remove trailing dates in parentheses e.g. (15/05/2025)
  s = s.replace(/\s*\(\s*\d{1,2}\/\d{1,2}.*?\)\s*/gi, " ");
  s = s.replace(/\s*\(\s*\d{1,2}\/\d{2,4}.*?\)\s*/gi, " ");

  // 6. Remove standalone dates
  s = s.replace(/\s*\b\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\b\s*/g, " ");
  s = s.replace(/\s*\b\d{1,2}\/\d{2,4}\b\s*/g, " ");

  // 7. Remove status tags
  s = s.replace(/\s*\((Anexado|Aprovado|Pendente|Concluído|Processado|Ok)\)\s*/gi, " ");
  s = s.replace(/\b(Anexado|Aprovado|Pendente|Concluído|Processado|Ok)\b/gi, "");

  // 8. Clean whitespace and leading/trailing punctuation or stray trailing zeroes
  s = s.replace(/\s+/g, " ").replace(/^[\s\-\u2010-\u2015\u2212\uFE63\uFF0D:]+|[\s\-\u2010-\u2015\u2212\uFE63\uFF0D:]+$/g, "").trim();
  s = s.replace(/\s+\d+\s*$/g, "");

  // 9. Canonical standardizations
  const lower = s.toLowerCase();
  if (lower.includes("reunião escolar") || lower.includes("reuniao escolar")) {
    return "Reunião Escolar (Bimestral)";
  }
  if (lower.includes("atest") && lower.includes("34023")) {
    return "Atest. Comparec. (Dec. 34023)";
  }
  if (lower.includes("atest") && (lower.includes("c/ comp") || lower.includes("c/comp") || lower.includes("com comp"))) {
    return "Atest. Comparec. (c/ comp)";
  }
  if (lower.includes("folga anual") || lower.includes("exames prev") || lower.includes("periód") || lower.includes("period")) {
    return "Folga Anual Exames Prev/Periód";
  }
  if (lower.includes("doação de sangue") || lower.includes("doacao de sangue")) {
    return "Doação de Sangue";
  }
  if (lower.includes("licença doença") || lower.includes("licenca doenca") || lower.includes("pessoa família") || lower.includes("pessoa familia")) {
    return "Licença Doença Pessoa Família";
  }
  if (lower.includes("atestado") && lower.includes("médico") && (lower.includes("até 3") || lower.includes("ate 3"))) {
    return "Atestado Médico (Até 3 Dias)";
  }
  if (lower.includes("atestado") && lower.includes("médico") && (lower.includes("mais de 3") || lower.includes("> 3"))) {
    return "Atestado Médico (Mais de 3 Dias)";
  }
  if (lower.includes("licença médica") || lower.includes("licenca medica") || lower.includes("odontológica") || lower.includes("odontologica")) {
    return "Licença Médica / Odontológica";
  }
  if (lower.includes("congresso") || lower.includes("conferência") || lower.includes("conferencia") || lower.includes("cursos")) {
    return "Congresso/Conferência/Cursos";
  }
  if (lower.includes("declaração de comparecimento") || lower.includes("declaracao de comparecimento")) {
    return "Declaração de Comparecimento";
  }
  if (lower.includes("folga eleitoral") || lower.includes("convocação tre") || lower.includes("convocacao tre") || lower.includes("folga tre")) {
    return "Folga Eleitoral (TRE)";
  }
  if (lower.includes("abono") || lower.includes("abono pecuniário") || lower.includes("abono pecuniario")) {
    return "Abono Pecuniário";
  }
  if (lower.includes("férias") || lower.includes("ferias")) {
    return "Férias";
  }
  if (lower.includes("greve") || lower.includes("paralisação") || lower.includes("paralisacao")) {
    return "Greve";
  }
  if (lower.includes("serviço externo") || lower.includes("servico externo")) {
    return "Serviço Externo";
  }

  return s || "";
}

export interface OccurrenceRuleAlert {
  type: 'info_no_sigrh' | 'danger_reject_medical';
  title: string;
  message?: string;
  badge: string;
  badgeClass: string;
  cardBorderClass: string;
}

/**
 * Checks specialized business rules for launch occurrences:
 * 1. "Atest. Comparec. (c/ comp)" -> Inform to approve without launching in SIGRH.
 * 2. "Atestado Médico (Até 3 Dias)" occurring in/after May 2026 -> Must be homologated.
 */
export function getOccurrenceRuleAlert(tipo: string, dataOcorrencia?: string): OccurrenceRuleAlert | null {
  if (!tipo) return null;
  const lowerTipo = tipo.toLowerCase();

  // Rule 1: Atestado Comparecimento com Compensação
  // "Atest. Comparec. (c/ comp)" vs "Atest. Comparec. (Dec. 34023)"
  if (
    (lowerTipo.includes("atest") || lowerTipo.includes("comparec")) &&
    (lowerTipo.includes("c/ comp") || lowerTipo.includes("c/comp") || lowerTipo.includes("com comp") || lowerTipo.includes("compens")) &&
    !lowerTipo.includes("34023")
  ) {
    return {
      type: 'info_no_sigrh',
      title: 'Atestado de Comparecimento (c/ comp)',
      message: '',
      badge: 'APROVAR SEM LANÇAR NO SIGRH',
      badgeClass: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/40',
      cardBorderClass: 'border-amber-400 dark:border-amber-500/60 bg-amber-50/40 dark:bg-amber-950/20'
    };
  }

  // Rule 2: Atestado Médico (Até 3 Dias) from May/2026 onwards (2026-05-01+)
  // Check if occurrence is Atestado Médico (até 3 dias)
  const isAtestadoMedicoAte3Dias = (
    lowerTipo.includes("atestado") &&
    lowerTipo.includes("médico") &&
    (lowerTipo.includes("até 3") || lowerTipo.includes("ate 3") || lowerTipo.includes("3 dias"))
  ) || lowerTipo === "atestado médico (até 3 dias)";

  if (isAtestadoMedicoAte3Dias) {
    // Determine the occurrence date (fato gerador) from dataOcorrencia or tipo text
    const dateText = `${dataOcorrencia || ""} ${tipo || ""}`;

    // Search for date patterns:
    // 1. DD/MM/YYYY or DD-MM-YYYY or DD.MM.YYYY
    const dmy = dateText.match(/(\d{1,2})[\/\.-](\d{1,2})[\/\.-](\d{4})/);
    // 2. YYYY-MM-DD or YYYY/MM/DD
    const ymd = dateText.match(/(\d{4})[\/\.-](\d{1,2})[\/\.-](\d{1,2})/);
    // 3. MM/YYYY or MM-YYYY
    const my = dateText.match(/(?:^|\D)(\d{1,2})[\/\.-](\d{4})(?:\D|$)/);

    let year: number | null = null;
    let month: number | null = null;

    if (dmy) {
      year = parseInt(dmy[3], 10);
      month = parseInt(dmy[2], 10);
    } else if (ymd) {
      year = parseInt(ymd[1], 10);
      month = parseInt(ymd[2], 10);
    } else if (my) {
      year = parseInt(my[2], 10);
      month = parseInt(my[1], 10);
    } else {
      // Look for standalone 4 digit year
      const yOnly = dateText.match(/\b(20\d{2})\b/);
      if (yOnly) {
        year = parseInt(yOnly[1], 10);
      }
    }

    // Only alert if the occurrence date (fato gerador) is strictly in or after May/2026 (>= 2026-05)
    // If occurrence is from 2025 or Jan-Apr 2026, do NOT alert!
    if (year !== null) {
      const isAfterMay2026 = year > 2026 || (year === 2026 && (month === null || month >= 5));
      if (isAfterMay2026) {
        return {
          type: 'danger_reject_medical',
          title: 'Atestado Médico (Até 3 Dias)',
          message: 'A partir de Maio de 2026, todos os atestados médicos (até 3 dias) devem ser homologados.',
          badge: 'HOMOLOGAÇÃO OBRIGATÓRIA',
          badgeClass: 'bg-rose-500/20 text-rose-700 dark:text-rose-300 border-rose-500/50',
          cardBorderClass: 'border-rose-500 dark:border-rose-500/80 bg-rose-50/50 dark:bg-rose-950/30 ring-1 ring-rose-500/30'
        };
      }
    }
  }

  return null;
}



/**
 * Dias de uma ocorrência no texto copiado do SISREF.
 * No SISREF cada registro vem em várias linhas: a folha (MM/AAAA), a coluna "Dias"
 * (uma data por linha — cada dia do afastamento, podendo ter intervalos) e depois
 * a linha com ocorrência e servidor. Junta as datas completas da própria linha e das
 * linhas só-com-data logo acima, em ordem.
 * Retorna data = último dia (mantém o "fato gerador" usado no resto do app),
 * dataInicio = primeiro dia e dias = todos os dias (quando há mais de um).
 */
export function extrairPeriodoSisref(linhas: string[], idx: number, fallback: string = ""): { data: string; dataInicio?: string; dias?: string[] } {
  const FULL = /^\d{1,2}\/\d{1,2}\/\d{4}$/;
  const datas: string[] = [...((linhas[idx] || "").match(/\d{1,2}\/\d{1,2}\/\d{4}/g) || [])];
  for (let j = idx - 1; j >= 0; j--) {
    const l = (linhas[j] || "").trim();
    if (!l) continue;
    if (FULL.test(l)) { datas.push(l); continue; }
    break; // folha (MM/AAAA), cabeçalho ou registro anterior
  }
  if (datas.length === 0) return { data: fallback };
  const norm = (d: string) => { const [dd, mm, yy] = d.split("/"); return `${dd.padStart(2, "0")}/${mm.padStart(2, "0")}/${yy}`; };
  const ord = Array.from(new Set(datas.map(norm))).sort((a, b) => (dataKey(a) < dataKey(b) ? -1 : dataKey(a) > dataKey(b) ? 1 : 0));
  if (ord.length === 1) return { data: ord[0] };
  return { data: ord[ord.length - 1], dataInicio: ord[0], dias: ord };
}

function dataKey(d: string): string {
  const [dd, mm, yy] = d.split("/");
  return `${yy}-${mm.padStart(2, "0")}-${dd.padStart(2, "0")}`;
}

function dataUTC(d: string): number {
  const [dd, mm, yy] = d.split("/").map(Number);
  return Date.UTC(yy, mm - 1, dd);
}

/** Quantidade de dias (inclusive) entre duas datas DD/MM/AAAA; null se inválido. */
export function diasNoPeriodo(inicio?: string, fim?: string): number | null {
  if (!inicio || !fim) return null;
  const n = Math.round((dataUTC(fim) - dataUTC(inicio)) / 86400000) + 1;
  return isFinite(n) && n > 0 ? n : null;
}

/**
 * Texto dos dias de uma ocorrência para exibir:
 *  - um dia:                "Data: 01/07/2026"
 *  - dias seguidos:         "Período: 07/07/2026 a 09/07/2026 · 3 dias"
 *  - dias com intervalos:   "Dias: 09/07–11/07, 16/07–18/07 · 6 dias"
 */
export function textoDiasOcorrencia(oc: { data?: string; dataInicio?: string; dias?: string[] }): string {
  const dias = Array.isArray(oc.dias) && oc.dias.length > 1 ? oc.dias : null;
  if (!dias) {
    if (oc.dataInicio && oc.data && oc.dataInicio !== oc.data) {
      const n = diasNoPeriodo(oc.dataInicio, oc.data);
      return `Período: ${oc.dataInicio} a ${oc.data}${n ? ` · ${n} dias` : ""}`;
    }
    return oc.data ? `Data: ${oc.data}` : "";
  }
  // agrupa dias consecutivos em faixas
  const faixas: [string, string][] = [];
  for (const d of dias) {
    const ultima = faixas[faixas.length - 1];
    if (ultima && dataUTC(d) - dataUTC(ultima[1]) === 86400000) ultima[1] = d;
    else faixas.push([d, d]);
  }
  if (faixas.length === 1) {
    return `Período: ${faixas[0][0]} a ${faixas[0][1]} · ${dias.length} dias`;
  }
  const curto = (d: string) => d.slice(0, 5);
  const partes = faixas.map(([a, b]) => (a === b ? curto(a) : `${curto(a)}–${curto(b)}`));
  return `Dias: ${partes.join(", ")} · ${dias.length} dias`;
}
