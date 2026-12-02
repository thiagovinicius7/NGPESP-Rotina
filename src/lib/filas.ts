/**
 * Nomes de filas: padrão "MÊS/AA" (ex.: SET/26), ordenação por data e sugestão do próximo nome.
 * Os nomes antigos não são alterados (a produtividade e a sincronização usam o nome como chave);
 * só a exibição fica em ordem e os nomes novos seguem o padrão.
 */

const MESES = ["JAN", "FEV", "MAR", "ABR", "MAI", "JUN", "JUL", "AGO", "SET", "OUT", "NOV", "DEZ"];

function semAcento(t: string): string {
  return t.normalize("NFD").replace(/[̀-ͯ]/g, "");
}

/** Lê "SET/26", "set.26", "Setembro 2026", "09/26", "09/2026" → { ano, mes } (mes 1–12). */
export function lerNomeFila(nome: string): { ano: number; mes: number } | null {
  const t = semAcento(String(nome || "")).trim().toUpperCase();
  let m = t.match(/^([A-Z]{3})[A-Z]*[\s./\-]*(\d{2}|\d{4})$/);
  if (m) {
    const mes = MESES.indexOf(m[1]) + 1;
    if (mes > 0) return { ano: m[2].length === 2 ? 2000 + Number(m[2]) : Number(m[2]), mes };
  }
  m = t.match(/^(\d{1,2})[\s./\-]+(\d{2}|\d{4})$/);
  if (m) {
    const mes = Number(m[1]);
    if (mes >= 1 && mes <= 12) return { ano: m[2].length === 2 ? 2000 + Number(m[2]) : Number(m[2]), mes };
  }
  m = t.match(/^(\d{4})$/);
  if (m) return { ano: Number(m[1]), mes: 0 }; // fila do ano inteiro: antes de janeiro
  return null;
}

/** Converte para o padrão "MÊS/AA" quando reconhece; senão devolve o texto como veio. */
export function padronizarNomeFila(nome: string): string {
  const p = lerNomeFila(nome);
  if (!p || p.mes === 0) return String(nome || "").trim();
  return `${MESES[p.mes - 1]}/${String(p.ano).slice(-2)}`;
}

/** Mais recentes primeiro; nomes sem data no fim, em ordem alfabética. */
export function ordenarFilas(nomes: string[]): string[] {
  return [...nomes].sort((a, b) => {
    const pa = lerNomeFila(a), pb = lerNomeFila(b);
    if (pa && pb) return (pb.ano * 13 + pb.mes) - (pa.ano * 13 + pa.mes);
    if (pa) return -1;
    if (pb) return 1;
    return a.localeCompare(b, "pt-BR");
  });
}

/** Sugere o mês seguinte à fila mais recente (ou o mês atual, se não houver nenhuma). */
export function sugerirProximaFila(nomes: string[]): string {
  const datas = nomes.map(lerNomeFila).filter((p): p is { ano: number; mes: number } => !!p && p.mes > 0);
  let ano: number, mes: number;
  if (datas.length) {
    const ult = datas.reduce((x, y) => (y.ano * 13 + y.mes > x.ano * 13 + x.mes ? y : x));
    mes = ult.mes === 12 ? 1 : ult.mes + 1;
    ano = ult.mes === 12 ? ult.ano + 1 : ult.ano;
  } else {
    const d = new Date();
    mes = d.getMonth() + 1;
    ano = d.getFullYear();
  }
  return `${MESES[mes - 1]}/${String(ano).slice(-2)}`;
}

/** Fila concluída: tem servidores e todos já passaram. */
export function filaConcluida(l: { fila?: any[]; idx?: number } | undefined): boolean {
  const n = Array.isArray(l?.fila) ? l!.fila!.length : 0;
  return n > 0 && (l?.idx || 0) >= n;
}
