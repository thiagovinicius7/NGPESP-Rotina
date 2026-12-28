/**
 * Janela que recebe a conferência do painel "Fila de Atestados" (SISREF).
 * Abre sozinha quando o NGPESP é aberto com #receber-fila-atestados (o painel faz isso)
 * ou com o arquivo baixado no painel ("Baixar arquivo para o NGPESP").
 * Os dados só são aceitos do endereço do SISREF e só entram depois da confirmação.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ClipboardCheck, FileUp, X } from "lucide-react";
import type { AppState } from "../types";
import { HASH_RECEBER, ORIGEM_SISREF, importarFilaAtestados, listaCasosParaPainel, pacoteValido, type PacoteFilaAtestados } from "../lib/filaAtestados.js";

interface Props {
  state: AppState;
  updateState: (fn: (prev: AppState) => Partial<AppState>) => void;
  pronto: boolean; // dados da nuvem já carregados
  onToast: (msg: string, type?: "ok" | "err" | "info") => void;
  onIrParaFila: () => void;
}

export default function ReceberFilaAtestados({ state, updateState, pronto, onToast, onIrParaFila }: Props) {
  const [aberto, setAberto] = useState<boolean>(() => typeof window !== "undefined" && window.location.hash === HASH_RECEBER);
  const [pacote, setPacote] = useState<PacoteFilaAtestados | null>(null);
  const [tornarAtiva, setTornarAtiva] = useState(true);
  const avisouPronto = useRef(false);
  const arquivoRef = useRef<HTMLInputElement>(null);

  const fechar = useCallback(() => {
    setAberto(false);
    setPacote(null);
    if (window.location.hash === HASH_RECEBER) history.replaceState(null, "", window.location.pathname + window.location.search);
  }, []);

  // recebe o pacote do SISREF
  useEffect(() => {
    if (!aberto) return;
    const ouvir = (ev: MessageEvent) => {
      if (ev.origin !== ORIGEM_SISREF) return;
      const d = ev.data;
      if (d && d.tipo === "fila-atestados" && pacoteValido(d.pacote)) setPacote(d.pacote);
    };
    window.addEventListener("message", ouvir);
    return () => window.removeEventListener("message", ouvir);
  }, [aberto]);

  // avisa o SISREF que está pronto (só depois de carregar os dados da nuvem)
  useEffect(() => {
    if (!aberto || !pronto || avisouPronto.current || pacote) return;
    if (window.opener) {
      try { window.opener.postMessage({ tipo: "ngpesp-pronto" }, ORIGEM_SISREF); avisouPronto.current = true; } catch (_) { /* sem janela de origem */ }
    }
  }, [aberto, pronto, pacote]);

  const previa = useMemo(() => (pacote ? importarFilaAtestados(state, pacote, tornarAtiva).resumo : null), [pacote, state, tornarAtiva]);

  const lerArquivo = (f: File | undefined) => {
    if (!f) return;
    const rd = new FileReader();
    rd.onload = () => {
      try {
        const p = JSON.parse(String(rd.result));
        if (!pacoteValido(p)) throw new Error("não é um arquivo da Fila de Atestados");
        setPacote(p);
      } catch (e: any) {
        onToast(`Não consegui ler o arquivo: ${e?.message || e}`, "err");
      }
    };
    rd.readAsText(f);
  };

  const confirmar = () => {
    if (!pacote) return;
    let resumoFinal = previa;
    updateState(prev => {
      const r = importarFilaAtestados(prev, pacote, tornarAtiva);
      resumoFinal = r.resumo;
      return r.mudancas;
    });
    const r = resumoFinal || previa;
    if (window.opener && r) {
      try { window.opener.postMessage({ tipo: "ngpesp-recebido", recebidos: r.recebidos, lancamentos: r.lancamentosNovos }, ORIGEM_SISREF);
      // aproveita para atualizar os casos especiais no painel
      window.opener.postMessage({ tipo: "casos-especiais", lista: listaCasosParaPainel(state), atualizadoEm: new Date().toISOString() }, ORIGEM_SISREF); } catch (_) { /* ok */ }
    }
    onToast(`Fila ${pacote.filaNome} importada${r && r.lancamentosNovos ? ` · ${r.lancamentosNovos} lançamento(s) novo(s) na produtividade` : ""}.`, "ok");
    fechar();
    onIrParaFila();
  };

  if (!aberto) return null;

  return (
    <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4 backdrop-blur-xs">
      <div className="bg-[var(--surface)] w-full max-w-md rounded-2xl p-6 shadow-xl border border-[var(--border)]">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2">
            <ClipboardCheck size={20} className="text-[var(--blue-mid)]" />
            <h3 className="text-base font-black text-[var(--text)] tracking-tight">Conferência de atestados (SISREF)</h3>
          </div>
          <button onClick={fechar} className="p-1 rounded-lg hover:bg-[var(--bg)] text-[var(--text2)] cursor-pointer" title="Fechar"><X size={18} /></button>
        </div>

        {!pacote && (
          <div className="mt-4 space-y-3">
            <p className="text-xs text-[var(--text2)] font-semibold">
              {!pronto ? "Carregando seus dados da nuvem…" : window.opener ? "Aguardando os dados do painel do SISREF…" : "Escolha o arquivo baixado no painel do SISREF (Produtividade → Baixar arquivo para o NGPESP)."}
            </p>
            <input ref={arquivoRef} type="file" accept=".json,application/json" className="hidden" onChange={e => lerArquivo(e.target.files?.[0])} />
            <button onClick={() => arquivoRef.current?.click()} className="w-full py-2.5 text-xs font-bold border border-[var(--border2)] hover:bg-[var(--bg)] rounded-xl text-[var(--text)] flex items-center justify-center gap-2 cursor-pointer">
              <FileUp size={15} /> Importar arquivo
            </button>
          </div>
        )}

        {pacote && previa && (
          <div className="mt-4 space-y-3 text-xs text-[var(--text)]">
            <div className="grid grid-cols-2 gap-2">
              <Info rotulo="Fila avulsa" valor={previa.filaNome} />
              <Info rotulo="Servidores" valor={previa.servidores} />
              <Info rotulo="Atestados" valor={previa.atestados} />
              <Info rotulo="Ainda não conferidos" valor={previa.naoConferidos} />
              <Info rotulo="Aprovados" valor={previa.aprovados} />
              <Info rotulo="Reprovados" valor={previa.reprovados} />
              <Info rotulo="Pendências" valor={previa.pendencias} />
              <Info rotulo="Novos na produtividade" valor={`${previa.atestadosNovosLancados} atestado(s)`} />
            </div>
            {previa.jaLancados > 0 && (
              <p className="text-[11px] text-[var(--text2)] font-semibold">{previa.jaLancados} decisão(ões) já tinham sido lançadas antes e não entram de novo.</p>
            )}
            <p className="text-[11px] text-[var(--text2)] font-semibold">
              A produtividade fica em manhã ou tarde conforme o horário em que cada atestado foi conferido.
            </p>
            <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
              <input type="checkbox" checked={tornarAtiva} onChange={e => setTornarAtiva(e.target.checked)} />
              Deixar {previa.filaNome} como a fila ativa
            </label>
            <div className="flex gap-3 pt-2">
              <button onClick={fechar} className="flex-1 py-3 text-xs font-bold border border-[var(--border2)] hover:bg-[var(--bg)] rounded-xl text-[var(--text)] cursor-pointer">Cancelar</button>
              <button onClick={confirmar} className="flex-[2] py-3 text-xs font-bold bg-[var(--blue-mid)] text-white hover:bg-[var(--blue)] rounded-xl shadow-md cursor-pointer">Importar</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function Info({ rotulo, valor }: { rotulo: string; valor: React.ReactNode }) {
  return (
    <div className="bg-[var(--bg)] border border-[var(--border)] rounded-xl px-3 py-2">
      <div className="text-[10px] uppercase tracking-wider text-[var(--text2)] font-bold">{rotulo}</div>
      <div className="text-sm font-black text-[var(--text)]">{valor}</div>
    </div>
  );
}
