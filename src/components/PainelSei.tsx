/**
 * Janela que conversa com o "Painel SEI" (favorito que roda no SEI).
 * Abre sozinha quando o painel abre o NGPESP com um dos endereços de lib/painelSei.
 * Só fala com o endereço do SEI, e a produtividade só entra depois da confirmação.
 */
import React, { useEffect, useMemo, useRef, useState } from "react";
import { FileCode, X } from "lucide-react";
import type { AppState } from "../types";
import {
  HASH_CODIGOS_SEI, HASH_PRODUTIVIDADE_SEI, ORIGEM_SEI,
  importarProdutividadeSei, pacoteSeiValido, type PacoteSei
} from "../lib/painelSei.js";

interface Props {
  state: AppState;
  updateState: (fn: (prev: AppState) => Partial<AppState>) => void;
  pronto: boolean;
  onToast: (msg: string, type?: "ok" | "err" | "info") => void;
  onIrParaProdutividade: (data: string) => void;
}

type Modo = "codigos" | "produtividade" | null;

function modoDoEndereco(): Modo {
  if (typeof window === "undefined") return null;
  if (window.location.hash === HASH_CODIGOS_SEI) return "codigos";
  if (window.location.hash === HASH_PRODUTIVIDADE_SEI) return "produtividade";
  return null;
}

export default function PainelSei({ state, updateState, pronto, onToast, onIrParaProdutividade }: Props) {
  const [modo, setModo] = useState<Modo>(modoDoEndereco);
  const [pacote, setPacote] = useState<PacoteSei | null>(null);
  const [aviso, setAviso] = useState("");
  const enviado = useRef(false);

  useEffect(() => {
    const aoMudar = () => { const m = modoDoEndereco(); if (m) { enviado.current = false; setPacote(null); setAviso(""); setModo(m); } };
    window.addEventListener("hashchange", aoMudar);
    return () => window.removeEventListener("hashchange", aoMudar);
  }, []);

  useEffect(() => {
    if (modo !== "produtividade") return;
    const ouvir = (ev: MessageEvent) => {
      if (ev.origin !== ORIGEM_SEI || ev.data?.tipo !== "produtividade-sei") return;
      if (pacoteSeiValido(ev.data.pacote)) setPacote(ev.data.pacote);
      else setAviso("Os dados recebidos do painel do SEI não estão no formato esperado.");
    };
    window.addEventListener("message", ouvir);
    return () => window.removeEventListener("message", ouvir);
  }, [modo]);

  useEffect(() => {
    if (!modo || !pronto || enviado.current) return;
    enviado.current = true;
    if (!window.opener) { setAviso("Abra pelo botão do painel do SEI."); return; }
    try {
      window.opener.postMessage({ tipo: "ngpesp-sei", modo, codigos: state.codigos || [], atualizadoEm: new Date().toISOString() }, ORIGEM_SEI);
      if (modo === "codigos") {
        setAviso(`${(state.codigos || []).length} código(s) enviados para o painel do SEI. Pode fechar esta aba.`);
        setTimeout(() => { try { window.close(); } catch (_) { /* o navegador pode não deixar */ } }, 1500);
      }
    } catch (e: any) {
      setAviso(`Não consegui falar com o painel do SEI: ${e?.message || e}`);
    }
  }, [modo, pronto, state]);

  const previa = useMemo(() => (pacote ? importarProdutividadeSei(state, pacote).grupos : null), [pacote, state]);

  const fechar = () => {
    setModo(null); setPacote(null);
    history.replaceState(null, "", window.location.pathname + window.location.search);
  };

  const confirmar = () => {
    if (!pacote || !previa) return;
    updateState(prev => importarProdutividadeSei(prev, pacote).mudancas);
    try { window.opener?.postMessage({ tipo: "ngpesp-sei-recebido", itens: pacote.itens.map(i => ({ num: i.num, ts: i.ts })) }, ORIGEM_SEI); } catch (_) { /* ok */ }
    onToast(`${previa.reduce((n, g) => n + g.novos, 0)} processo(s) do SEI na produtividade.`, "ok");
    const ultima = previa[previa.length - 1]?.data;
    fechar();
    if (ultima) onIrParaProdutividade(ultima);
  };

  if (!modo) return null;
  return (
    <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4 backdrop-blur-xs">
      <div className="bg-[var(--surface)] w-full max-w-md rounded-2xl p-6 shadow-xl border border-[var(--border)]">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2">
            <FileCode size={18} className="text-[var(--blue-mid)]" />
            <h3 className="text-base font-black text-[var(--text)] tracking-tight">Painel do SEI</h3>
          </div>
          <button onClick={fechar} className="p-1 rounded-lg hover:bg-[var(--bg)] text-[var(--text2)] cursor-pointer" title="Fechar"><X size={18} /></button>
        </div>
        {!previa && (
          <p className="mt-4 text-sm font-semibold text-[var(--text)]">
            {aviso || (!pronto ? "Carregando seus dados da nuvem…" : "Aguardando os dados do painel do SEI…")}
          </p>
        )}
        {previa && (
          <div className="mt-4 space-y-2 text-xs text-[var(--text)]">
            {previa.map(g => (
              <div key={g.data + g.turno} className="flex justify-between bg-[var(--bg)] border border-[var(--border)] rounded-xl px-3 py-2 font-semibold">
                <span>{g.data.split("-").reverse().join("/")} · {g.turno === "manha" ? "manhã" : "tarde"}</span>
                <span>{g.excluida ? "atividade excluída por você: não entra" : `${g.novos} novo(s) · ${g.total} no total`}</span>
              </div>
            ))}
            <div className="flex gap-3 pt-2">
              <button onClick={fechar} className="flex-1 py-3 font-bold border border-[var(--border2)] hover:bg-[var(--bg)] rounded-xl cursor-pointer">Cancelar</button>
              <button onClick={confirmar} className="flex-[2] py-3 font-bold bg-[var(--blue-mid)] text-white hover:bg-[var(--blue)] rounded-xl shadow-md cursor-pointer">Pôr na produtividade</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
