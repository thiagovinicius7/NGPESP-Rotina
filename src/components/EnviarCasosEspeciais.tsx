/**
 * Envia a lista de casos especiais para o painel "Fila de Atestados" (SISREF).
 * Abre sozinho quando o NGPESP é aberto com #casos-especiais-para-sisref pelo painel.
 * Os dados só vão para o endereço do SISREF e só depois de carregar a nuvem.
 */
import React, { useEffect, useRef, useState } from "react";
import { Star, X } from "lucide-react";
import type { AppState } from "../types";
import { ORIGEM_SISREF, listaCasosParaPainel } from "../lib/filaAtestados.js";

export const HASH_CASOS = "#casos-especiais-para-sisref";

interface Props {
  state: AppState;
  pronto: boolean;
}

export default function EnviarCasosEspeciais({ state, pronto }: Props) {
  const [aberto, setAberto] = useState<boolean>(() => typeof window !== "undefined" && window.location.hash === HASH_CASOS);
  const [enviados, setEnviados] = useState<number | null>(null);
  const [erro, setErro] = useState("");
  const feito = useRef(false);

  useEffect(() => {
    const aoMudar = () => { if (window.location.hash === HASH_CASOS) { feito.current = false; setEnviados(null); setAberto(true); } };
    window.addEventListener("hashchange", aoMudar);
    return () => window.removeEventListener("hashchange", aoMudar);
  }, []);

  useEffect(() => {
    if (!aberto || !pronto || feito.current) return;
    feito.current = true;
    if (!window.opener) { setErro("Abra pelo botão do painel do SISREF (Ajustes → Buscar casos especiais do NGPESP)."); return; }
    const lista = listaCasosParaPainel(state);
    try {
      window.opener.postMessage({ tipo: "casos-especiais", lista, atualizadoEm: new Date().toISOString() }, ORIGEM_SISREF);
      setEnviados(lista.length);
      setTimeout(() => { try { window.close(); } catch (_) { /* o navegador pode não deixar */ } }, 1500);
    } catch (e: any) {
      setErro(`Não consegui enviar: ${e?.message || e}`);
    }
  }, [aberto, pronto, state]);

  const fechar = () => {
    setAberto(false);
    if (window.location.hash === HASH_CASOS) history.replaceState(null, "", window.location.pathname + window.location.search);
  };

  if (!aberto) return null;
  return (
    <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4 backdrop-blur-xs">
      <div className="bg-[var(--surface)] w-full max-w-sm rounded-2xl p-6 shadow-xl border border-[var(--border)]">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2">
            <Star size={18} className="text-amber-500 fill-current" />
            <h3 className="text-base font-black text-[var(--text)] tracking-tight">Casos especiais → SISREF</h3>
          </div>
          <button onClick={fechar} className="p-1 rounded-lg hover:bg-[var(--bg)] text-[var(--text2)] cursor-pointer" title="Fechar"><X size={18} /></button>
        </div>
        <p className="mt-4 text-sm font-semibold text-[var(--text)]">
          {erro ? erro : !pronto ? "Carregando seus dados da nuvem…" : enviados !== null ? `${enviados} caso(s) especial(is) enviados para o painel do SISREF. Pode fechar esta aba.` : "Enviando…"}
        </p>
      </div>
    </div>
  );
}
