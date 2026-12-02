/**
 * Feriados nacionais e do Distrito Federal (e pontos facultativos usuais do GDF).
 * Usado pela calculadora de datas para pular dias não úteis.
 */

function iso(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${dd}`;
}

/** Domingo de Páscoa (algoritmo de Meeus/Jones/Butcher). */
function pascoa(ano: number): Date {
  const a = ano % 19;
  const b = Math.floor(ano / 100);
  const c = ano % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31);
  const dia = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(ano, mes - 1, dia);
}

function somar(d: Date, n: number): Date {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}

const cache: Record<number, Record<string, string>> = {};

/** Mapa "AAAA-MM-DD" → nome do feriado, para um ano. */
export function feriadosDoAno(ano: number): Record<string, string> {
  if (cache[ano]) return cache[ano];
  const p = pascoa(ano);
  const lista: [string, string][] = [
    [`${ano}-01-01`, "Confraternização Universal"],
    [iso(somar(p, -48)), "Carnaval (ponto facultativo)"],
    [iso(somar(p, -47)), "Carnaval (ponto facultativo)"],
    [iso(somar(p, -2)), "Sexta-feira Santa"],
    [`${ano}-04-21`, "Tiradentes / Aniversário de Brasília"],
    [`${ano}-05-01`, "Dia do Trabalho"],
    [iso(somar(p, 60)), "Corpus Christi (ponto facultativo)"],
    [`${ano}-09-07`, "Independência do Brasil"],
    [`${ano}-10-12`, "Nossa Senhora Aparecida"],
    [`${ano}-11-02`, "Finados"],
    [`${ano}-11-15`, "Proclamação da República"],
    [`${ano}-11-20`, "Dia da Consciência Negra"],
    [`${ano}-11-30`, "Dia do Evangélico (DF)"],
    [`${ano}-12-25`, "Natal"],
  ];
  cache[ano] = Object.fromEntries(lista);
  return cache[ano];
}

/** Nome do feriado na data, ou null. */
export function nomeFeriado(d: Date): string | null {
  return feriadosDoAno(d.getFullYear())[iso(d)] || null;
}

export function ehDiaUtil(d: Date, descontarFeriados: boolean): boolean {
  const dow = d.getDay();
  if (dow === 0 || dow === 6) return false;
  if (descontarFeriados && nomeFeriado(d)) return false;
  return true;
}

export { iso as dataIso };
