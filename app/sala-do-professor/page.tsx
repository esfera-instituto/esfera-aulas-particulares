"use client";

export const dynamic = "force-dynamic";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";

type AulaProfessor = {
  id: string;
  codigo: string;
  data_hora: string;
  disciplina: string | null;
  nivel: string | null;
  local: string | null;
  status: string;
  quantidade_alunos: number;
  local_rua: string | null;
  local_numero: string | null;
  local_complemento: string | null;
  local_bairro: string | null;
  local_cidade: string | null;
  local_estado: string | null;
  pin_inicio: string | null;
  pin_fim: string | null;
  hora_entrada_prof: string | null;
  hora_saida_prof: string | null;
  duracao_sugerida_min: number | null;
  lousa_pdf_url: string | null;
  eh_promocional?: boolean;
  titulo_promocional?: string | null;
  alunos?: { nome: string; telefone: string | null };
};

const ENDERECO_ESPACO_ESFERA = "Alameda Casa Branca, 393";

const LABEL_LOCAL: Record<string, string> = {
  online: "On-line",
  espaco_esfera: "Presencial — Espaço ESFERA",
  domicilio: "Presencial — Domicílio",
};

const LABEL_STATUS: Record<string, string> = {
  solicitada: "Solicitada",
  agendada: "Agendada",
  confirmada: "Confirmada",
  realizada: "Realizada",
  paga: "Realizada",
};

function formatarDataHora(iso: string) {
  return new Date(iso).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatarHora(iso: string) {
  return new Date(iso).toLocaleTimeString("pt-BR", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatarDuracao(minutos: number) {
  const h = Math.floor(minutos / 60);
  const m = minutos % 60;
  if (h === 0) return `${m}min`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}min`;
}

function formatarTelefone(tel: string) {
  const digitos = tel.replace(/\D/g, "");
  if (digitos.length === 11) {
    return `(${digitos.slice(0, 2)}) ${digitos.slice(2, 3)} ${digitos.slice(3, 7)}-${digitos.slice(7)}`;
  }
  if (digitos.length === 10) {
    return `(${digitos.slice(0, 2)}) ${digitos.slice(2, 6)}-${digitos.slice(6)}`;
  }
  return tel;
}

function formatarLocalTexto(aula: AulaProfessor) {
  if (aula.local === "espaco_esfera") {
    return `Presencial — Espaço ESFERA (${ENDERECO_ESPACO_ESFERA})`;
  }
  if (aula.local === "domicilio" && aula.local_rua) {
    const numero = aula.local_numero || "s/n";
    const complemento = aula.local_complemento
      ? ` - ${aula.local_complemento}`
      : "";
    return `Presencial — ${aula.local_rua}, ${numero}${complemento} — ${aula.local_bairro}, ${aula.local_cidade}/${aula.local_estado}`;
  }
  return LABEL_LOCAL[aula.local || ""] || "—";
}

export default function SalaDoProfessorPage() {
  const [carregandoSessao, setCarregandoSessao] = useState(true);
  const [sessaoEmail, setSessaoEmail] = useState<string | null>(null);
  const [professorId, setProfessorId] = useState<string | null>(null);
  const [professorNome, setProfessorNome] = useState<string>("");

  const [email, setEmail] = useState("");
  const [senha, setSenha] = useState("");
  const [mostrarSenha, setMostrarSenha] = useState(false);
  const [entrando, setEntrando] = useState(false);
  const [erroLogin, setErroLogin] = useState("");

  const [aulas, setAulas] = useState<AulaProfessor[]>([]);
  const [colegasPorAula, setColegasPorAula] = useState<Record<string, string[]>>({});
  const [carregandoAulas, setCarregandoAulas] = useState(false);

  // Modal de PIN / Contingência
  const [modalPin, setModalPin] = useState<{
    aula: AulaProfessor;
    tipo: "inicio" | "fim";
  } | null>(null);
  const [pinDigitado, setPinDigitado] = useState("");
  const [erroPin, setErroPin] = useState("");
  const [registrandoPin, setRegistrandoPin] = useState(false);

  useEffect(() => {
    async function verificarSessao() {
      const {
        data: { session },
      } = await supabase.auth.getSession();

      if (session?.user) {
        setSessaoEmail(session.user.email || null);
        await carregarPerfilProfessor(session.user.id);
      }
      setCarregandoSessao(false);
    }
    verificarSessao();
  }, []);

  async function carregarPerfilProfessor(uid: string) {
    const { data: perfil } = await supabase
      .from("perfis_acesso")
      .select("professor_id, professores(nome)")
      .eq("id", uid)
      .maybeSingle();

    if (perfil?.professor_id) {
      setProfessorId(perfil.professor_id);
      const nomeProf = (perfil as any).professores?.nome || "";
      setProfessorNome(nomeProf);
      await carregarAulasProfessor(perfil.professor_id);
    } else {
      setProfessorId(null);
    }
  }

  async function carregarAulasProfessor(profId: string) {
    setCarregandoAulas(true);

    // Mostra aulas de 2 dias atrás em diante (para pegar aulas em andamento ou recém-encerradas)
    const limitePassado = new Date();
    limitePassado.setDate(limitePassado.getDate() - 2);

    const { data } = await supabase
      .from("aulas")
      .select(
        "id, codigo, data_hora, disciplina, nivel, local, status, quantidade_alunos, local_rua, local_numero, local_complemento, local_bairro, local_cidade, local_estado, pin_inicio, pin_fim, hora_entrada_prof, hora_saida_prof, duracao_sugerida_min, lousa_pdf_url, alunos!aulas_aluno_id_fkey(nome, telefone)",
      )
      .eq("professor_id", profId)
      .eq("arquivado", false)
      .in("status", ["solicitada", "agendada", "confirmada", "realizada", "paga"])
      .gte("data_hora", limitePassado.toISOString())
      .order("data_hora", { ascending: true });

    const { data: promosData } = await supabase
      .from("aulas_promocionais")
      .select(
        "id, codigo, data_hora, titulo, disciplina, nivel, local, status, quantidade_participantes, local_rua, local_numero, local_complemento, local_bairro, local_cidade, local_estado, hora_entrada_prof, hora_saida_prof, duracao_sugerida_min, lousa_pdf_url",
      )
      .eq("professor_id", profId)
      .eq("arquivado", false)
      .in("status", ["solicitada", "agendada", "confirmada", "realizada", "paga"])
      .gte("data_hora", limitePassado.toISOString())
      .order("data_hora", { ascending: true });

    const promosMapeadas: AulaProfessor[] = ((promosData as any[]) || []).map((p) => ({
      id: p.id,
      codigo: p.codigo,
      data_hora: p.data_hora,
      disciplina: p.disciplina,
      nivel: p.nivel,
      local: p.local,
      status: p.status,
      quantidade_alunos: p.quantidade_participantes || 1,
      local_rua: p.local_rua,
      local_numero: p.local_numero,
      local_complemento: p.local_complemento,
      local_bairro: p.local_bairro,
      local_cidade: p.local_cidade,
      local_estado: p.local_estado,
      pin_inicio: null,
      pin_fim: null,
      hora_entrada_prof: p.hora_entrada_prof,
      hora_saida_prof: p.hora_saida_prof,
      duracao_sugerida_min: p.duracao_sugerida_min,
      lousa_pdf_url: p.lousa_pdf_url,
      eh_promocional: true,
      titulo_promocional: p.titulo,
    }));

    const lista = [
      ...((data as unknown as AulaProfessor[]) || []),
      ...promosMapeadas,
    ].sort(
      (a, b) => new Date(a.data_hora).getTime() - new Date(b.data_hora).getTime(),
    );
    setAulas(lista);

    // Carrega colegas de aulas em grupo
    const grupos = lista.filter((a) => a.quantidade_alunos > 1);
    if (grupos.length > 0) {
      const ids = grupos.map((g) => g.id);
      const { data: rels } = await supabase
        .from("aula_alunos")
        .select("aula_id, alunos(nome)")
        .in("aula_id", ids);

      const mapa: Record<string, string[]> = {};
      (rels || []).forEach((r: any) => {
        const nome = r.alunos?.nome;
        if (nome) {
          mapa[r.aula_id] = [...(mapa[r.aula_id] || []), nome];
        }
      });
      setColegasPorAula(mapa);
    } else {
      setColegasPorAula({});
    }

    setCarregandoAulas(false);
  }

  async function entrar() {
    setErroLogin("");
    if (!email || !senha) {
      setErroLogin("Informe e-mail e senha.");
      return;
    }
    setEntrando(true);
    const { data, error } = await supabase.auth.signInWithPassword({
      email,
      password: senha,
    });
    setEntrando(false);

    if (error || !data.user) {
      setErroLogin("E-mail ou senha incorretos.");
      return;
    }

    setSessaoEmail(data.user.email || null);
    await carregarPerfilProfessor(data.user.id);
  }

  async function sair() {
    await supabase.auth.signOut();
    setSessaoEmail(null);
    setProfessorId(null);
    setAulas([]);
  }

  function abrirModalRegistro(aula: AulaProfessor, tipo: "inicio" | "fim") {
    setModalPin({ aula, tipo });
    setPinDigitado("");
    setErroPin("");
  }

  async function confirmarRegistroAula(
    usarContingencia: boolean,
    alvoDireto?: { aula: AulaProfessor; tipo: "inicio" | "fim" },
  ) {
    const alvo = alvoDireto || modalPin;
    if (!alvo || !professorId) return;
    const { aula, tipo } = alvo;
    setErroPin("");

    if (!usarContingencia) {
      const pinEsperado = tipo === "inicio" ? aula.pin_inicio : aula.pin_fim;
      if (!pinDigitado || pinDigitado.trim().length !== 4) {
        setErroPin("Digite os 4 dígitos do PIN.");
        return;
      }
      if (pinEsperado && pinDigitado.trim() !== pinEsperado) {
        setErroPin("PIN incorreto. Confira com o aluno/responsável ou use o modo sem PIN.");
        return;
      }
    }

    setRegistrandoPin(true);
    const agoraIso = new Date().toISOString();
    const payload: Record<string, unknown> = {};

    if (tipo === "inicio") {
      payload.hora_entrada_prof = agoraIso;
      if (!usarContingencia) {
        payload.hora_entrada_aluno = agoraIso;
      }
      payload.inicio_sem_pin = usarContingencia;
      if (aula.status === "agendada" || aula.status === "solicitada") {
        payload.status = "confirmada";
      }
    } else {
      payload.hora_saida_prof = agoraIso;
      if (!usarContingencia) {
        payload.hora_saida_aluno = agoraIso;
      }
      payload.fim_sem_pin = usarContingencia;

      const inicioRef = aula.hora_entrada_prof || aula.data_hora;
      const diffMin = Math.max(
        1,
        Math.round(
          (new Date(agoraIso).getTime() - new Date(inicioRef).getTime()) / 60000,
        ),
      );
      payload.duracao_sugerida_min = diffMin;
    }

    const tabelaAlvo = aula.eh_promocional ? "aulas_promocionais" : "aulas";
    if (aula.eh_promocional) {
      delete payload.hora_entrada_aluno;
      delete payload.hora_saida_aluno;
      delete payload.inicio_sem_pin;
      delete payload.fim_sem_pin;
    }

    const { error } = await supabase
      .from(tabelaAlvo)
      .update(payload)
      .eq("id", aula.id);

    setRegistrandoPin(false);

    if (error) {
      setErroPin("Erro ao registrar horário: " + error.message);
      return;
    }

    setModalPin(null);
    await carregarAulasProfessor(professorId);
  }

  if (carregandoSessao) {
    return (
      <div className="min-h-screen bg-[#08364E] flex items-center justify-center">
        <p className="text-white/50 text-sm">Carregando...</p>
      </div>
    );
  }

  if (!sessaoEmail) {
    return (
      <div className="min-h-screen bg-[#08364E] flex items-center justify-center px-4">
        <div className="w-full max-w-sm">
          <div className="flex flex-col items-center mb-8">
            <svg
              xmlns="http://www.w3.org/2000/svg"
              viewBox="0 0 100 100"
              className="h-16 w-16"
            >
              <defs>
                <radialGradient
                  id="esferaGradProf"
                  cx="38%"
                  cy="33%"
                  r="70%"
                  fx="36%"
                  fy="30%"
                >
                  <stop offset="0%" stopColor="#2A8FC0" />
                  <stop offset="30%" stopColor="#1566A0" />
                  <stop offset="60%" stopColor="#0A4A7A" />
                  <stop offset="85%" stopColor="#083A60" />
                  <stop offset="100%" stopColor="#051E3A" />
                </radialGradient>
              </defs>
              <circle cx="50" cy="50" r="48" fill="url(#esferaGradProf)" />
            </svg>
            <p className="mt-3 text-lg font-semibold tracking-widest text-white uppercase">
              Sala do(a) Professor(a)
            </p>
            <p className="text-xs text-white/50 mt-1">
              Use o mesmo acesso do sistema ESFERA
            </p>
          </div>

          <div className="bg-white/5 rounded-2xl p-6 border border-white/10">
            <div className="flex flex-col gap-3">
              <div>
                <label className="text-xs text-white/60 mb-1 block">
                  E-mail
                </label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full rounded-lg bg-white/10 border border-white/20 px-4 py-3 text-white text-sm placeholder-white/30 focus:outline-none focus:border-white/50"
                  placeholder="professor@email.com"
                />
              </div>
              <div>
                <label className="text-xs text-white/60 mb-1 block">
                  Senha
                </label>
                <div className="relative">
                  <input
                    type={mostrarSenha ? "text" : "password"}
                    value={senha}
                    onChange={(e) => setSenha(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && entrar()}
                    className="w-full rounded-lg bg-white/10 border border-white/20 px-4 py-3 pr-11 text-white text-sm placeholder-white/30 focus:outline-none focus:border-white/50"
                    placeholder="••••••••"
                  />
                  <button
                    type="button"
                    onClick={() => setMostrarSenha((v) => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-white/40 hover:text-white/70 text-xs"
                  >
                    {mostrarSenha ? "ocultar" : "ver"}
                  </button>
                </div>
              </div>

              {erroLogin && <p className="text-red-400 text-xs">{erroLogin}</p>}

              <button
                onClick={entrar}
                disabled={entrando}
                className="w-full bg-[#1566A0] hover:bg-[#1A7FBA] text-white font-semibold py-3 rounded-lg transition-all duration-200 disabled:opacity-50 mt-2"
              >
                {entrando ? "Entrando..." : "Entrar"}
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (!professorId) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center px-6">
        <div className="bg-white rounded-2xl p-6 shadow-sm border border-gray-100 max-w-sm text-center">
          <h1 className="text-lg font-semibold text-gray-800 mb-2">
            Acesso não vinculado a professor(a)
          </h1>
          <p className="text-sm text-gray-500 mb-4">
            A conta <strong>{sessaoEmail}</strong> não está vinculada a um
            cadastro de professor(a). Se você é aluno(a), acesse a Sala do(a)
            Aluno(a).
          </p>
          <div className="flex flex-col gap-2">
            <a
              href="/sala-do-aluno"
              className="bg-[#08364E] text-white text-sm font-medium py-2 rounded-lg"
            >
              Ir para Sala do(a) Aluno(a)
            </a>
            <button
              onClick={sair}
              className="text-xs text-gray-400 hover:text-gray-600 py-1"
            >
              Sair
            </button>
          </div>
        </div>
      </div>
    );
  }

  const aulasPendentes = aulas.filter(
    (a) =>
      ["solicitada", "agendada", "confirmada"].includes(a.status) &&
      !a.hora_saida_prof,
  );
  const aulasConcluidas = aulas.filter(
    (a) =>
      a.status === "realizada" || a.status === "paga" || Boolean(a.hora_saida_prof),
  );

  return (
    <div className="min-h-screen bg-gray-50">
      <header className="bg-[#08364E] text-white px-6 py-4 flex items-center justify-between">
        <span className="text-sm font-medium tracking-wide">
          SALA DO(A) PROFESSOR(A)
        </span>
        <button
          onClick={sair}
          className="text-white/60 hover:text-white text-xs"
        >
          Sair
        </button>
      </header>

      <main className="max-w-2xl mx-auto px-6 py-8">
        <h1 className="text-2xl font-semibold text-gray-800 mb-1">
          Olá, {professorNome || "professor(a)"}!
        </h1>
        <p className="text-sm text-gray-500 mb-6">
          Aqui você inicia suas aulas presenciais ou entra na sala virtual com lousa digital.
        </p>

        {carregandoAulas ? (
          <p className="text-sm text-gray-400">Carregando aulas...</p>
        ) : (
          <div className="flex flex-col gap-8">
            <div>
              <h2 className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-3">
                Aulas agendadas e em andamento
              </h2>

              {aulasPendentes.length === 0 ? (
                <div className="bg-white rounded-2xl p-6 shadow-sm border border-gray-100">
                  <p className="text-sm text-gray-400">
                    Nenhuma aula agendada no momento.
                  </p>
                </div>
              ) : (
                <div className="flex flex-col gap-3">
                  {aulasPendentes.map((aula) => {
                    const colegas = colegasPorAula[aula.id] || [];
                    const emAndamento =
                      Boolean(aula.hora_entrada_prof) && !aula.hora_saida_prof;

                    return (
                      <div
                        key={aula.id}
                        className="bg-white rounded-2xl p-5 shadow-sm border border-gray-100"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-[#08364E]">
                            {aula.codigo} · {formatarDataHora(aula.data_hora)}
                          </span>
                          {emAndamento ? (
                            <span className="text-[11px] bg-emerald-100 text-emerald-800 px-2.5 py-0.5 rounded-full font-semibold">
                              Em andamento desde {formatarHora(aula.hora_entrada_prof!)}
                            </span>
                          ) : (
                            <span className="text-[11px] bg-gray-100 text-gray-600 px-2.5 py-0.5 rounded-full font-medium">
                              {LABEL_STATUS[aula.status] || aula.status}
                            </span>
                          )}
                        </div>

                        <p className="text-base font-semibold text-gray-800 mt-1.5">
                          {aula.disciplina || "Aula particular"}
                        </p>

                        {aula.eh_promocional ? (
                          <p className="text-sm text-amber-800 font-medium mt-0.5">
                            🎯 {aula.titulo_promocional || "Aula promocional"} ·{" "}
                            <span className="text-xs font-normal text-gray-500">
                              {aula.quantidade_alunos} participante(s) estimado(s)
                            </span>
                          </p>
                        ) : (
                          <p className="text-sm text-gray-600 mt-0.5">
                            Aluno(a): <strong>{aula.alunos?.nome || "—"}</strong>
                            {aula.quantidade_alunos > 1 && colegas.length > 0 && (
                              <span className="text-gray-500">
                                {" "}
                                + {colegas.join(", ")}
                              </span>
                            )}
                          </p>
                        )}

                        <p className="text-xs text-gray-500 mt-1">
                          📍 {formatarLocalTexto(aula)}
                        </p>

                        {aula.alunos?.telefone && (
                          <a
                            href={`https://wa.me/55${aula.alunos.telefone.replace(/\D/g, "")}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-block text-xs text-green-700 font-medium hover:underline mt-2"
                          >
                            📞 {formatarTelefone(aula.alunos.telefone)} (WhatsApp)
                          </a>
                        )}

                        <div className="mt-4 pt-3 border-t border-gray-100 flex flex-wrap gap-2">
                          {aula.local === "online" ? (
                            <>
                              <a
                                href={`/sala-aula/${aula.id}`}
                                className="inline-flex items-center justify-center bg-[#08364E] hover:bg-[#0a4a6a] text-white text-xs font-semibold px-4 py-2.5 rounded-lg transition-colors"
                              >
                                Entrar na Sala Online (Lousa Digital) →
                              </a>
                              {aula.eh_promocional && (
                                <button
                                  type="button"
                                  onClick={async () => {
                                    const link = `${window.location.origin}/sala-aula/${aula.id}`;
                                    await navigator.clipboard.writeText(link);
                                    alert(`Link aberto copiado!\n${link}`);
                                  }}
                                  className="inline-flex items-center justify-center border border-sky-300 bg-sky-50 hover:bg-sky-100 text-sky-900 text-xs font-medium px-3.5 py-2.5 rounded-lg transition-colors"
                                >
                                  🔗 Copiar link aberto
                                </button>
                              )}
                            </>
                          ) : !aula.hora_entrada_prof ? (
                            <>
                              <button
                                type="button"
                                onClick={() => abrirModalRegistro(aula, "inicio")}
                                className="bg-[#08364E] hover:bg-[#0a4a6a] text-white text-xs font-semibold px-4 py-2.5 rounded-lg transition-colors"
                              >
                                Iniciar Aula (PIN)
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  if (
                                    confirm(
                                      "Confirmar início da aula sem PIN (aluno(a) não forneceu o código)?",
                                    )
                                  ) {
                                    confirmarRegistroAula(true, { aula, tipo: "inicio" });
                                  }
                                }}
                                className="border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 text-xs font-medium px-3.5 py-2.5 rounded-lg transition-colors"
                              >
                                Iniciar sem PIN (aluno(a) não forneceu)
                              </button>
                            </>
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() => abrirModalRegistro(aula, "fim")}
                                className="bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold px-4 py-2.5 rounded-lg transition-colors"
                              >
                                Encerrar Aula (PIN)
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  if (
                                    confirm(
                                      "Confirmar encerramento da aula sem PIN (aluno(a) não forneceu o código)?",
                                    )
                                  ) {
                                    confirmarRegistroAula(true, { aula, tipo: "fim" });
                                  }
                                }}
                                className="border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 text-xs font-medium px-3.5 py-2.5 rounded-lg transition-colors"
                              >
                                Encerrar sem PIN (aluno(a) não forneceu)
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {aulasConcluidas.length > 0 && (
              <div>
                <h2 className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-3">
                  Recentes / Encerradas
                </h2>
                <div className="flex flex-col gap-2">
                  {aulasConcluidas.map((aula) => (
                    <div
                      key={aula.id}
                      className="bg-white rounded-2xl p-4 shadow-sm border border-gray-100 flex flex-col gap-1"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-[#08364E]">
                          {aula.codigo} · {formatarDataHora(aula.data_hora)}
                        </span>
                        <span className="text-[11px] bg-emerald-50 text-emerald-700 px-2 py-0.5 rounded-full font-medium">
                          Horário registrado
                        </span>
                      </div>
                      <p className="text-sm text-gray-700">
                        {aula.disciplina || "—"} · {aula.alunos?.nome || "—"}
                      </p>
                      {aula.hora_entrada_prof && aula.hora_saida_prof && (
                        <p className="text-xs text-gray-500">
                          Registrado: {formatarHora(aula.hora_entrada_prof)} às{" "}
                          {formatarHora(aula.hora_saida_prof)}
                          {aula.duracao_sugerida_min
                            ? ` (${formatarDuracao(aula.duracao_sugerida_min)})`
                            : ""}
                        </p>
                      )}
                      {aula.lousa_pdf_url && (
                        <a
                          href={aula.lousa_pdf_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-xs text-[#08364E] font-medium hover:underline mt-1"
                        >
                          📄 Baixar anotações da lousa (PDF)
                        </a>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </main>

      {/* Modal de PIN / Contingência */}
      {modalPin && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-2xl p-6 w-full max-w-sm shadow-xl">
            <h2 className="text-lg font-semibold text-gray-800 mb-1">
              {modalPin.tipo === "inicio"
                ? "Iniciar Aula Presencial"
                : "Encerrar Aula Presencial"}
            </h2>
            <p className="text-xs text-gray-500 mb-4">
              {modalPin.aula.codigo} · {modalPin.aula.alunos?.nome || "—"}
            </p>

            <label className="text-xs text-gray-600 font-medium mb-1.5 block">
              {modalPin.tipo === "inicio"
                ? "Digite o PIN de Início (4 dígitos) informado pelo(a) aluno(a)/responsável:"
                : "Digite o PIN de Encerramento (4 dígitos) informado pelo(a) aluno(a)/responsável:"}
            </label>
            <input
              type="text"
              inputMode="numeric"
              maxLength={4}
              value={pinDigitado}
              onChange={(e) =>
                setPinDigitado(e.target.value.replace(/\D/g, "").slice(0, 4))
              }
              placeholder="0000"
              className="w-full text-center text-2xl font-bold tracking-[0.5em] border border-gray-300 rounded-xl py-3 mb-2 focus:outline-none focus:border-[#08364E]"
            />

            {erroPin && (
              <p className="text-xs text-red-600 mb-2">{erroPin}</p>
            )}

            <button
              type="button"
              disabled={registrandoPin}
              onClick={() => confirmarRegistroAula(false)}
              className="w-full bg-[#08364E] hover:bg-[#0a4a6a] text-white font-semibold py-2.5 rounded-xl text-sm transition-colors disabled:opacity-50 mt-1"
            >
              {registrandoPin
                ? "Registrando..."
                : modalPin.tipo === "inicio"
                  ? "Confirmar PIN e Iniciar"
                  : "Confirmar PIN e Encerrar"}
            </button>

            <div className="mt-4 pt-3 border-t border-gray-100 text-center">
              <p className="text-[11px] text-gray-400 mb-2">
                Aluno sem celular na hora ou responsável ausente?
              </p>
              <button
                type="button"
                disabled={registrandoPin}
                onClick={() => confirmarRegistroAula(true)}
                className="w-full border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 font-medium py-2 rounded-xl text-xs transition-colors disabled:opacity-50"
              >
                {modalPin.tipo === "inicio"
                  ? "Iniciar sem PIN (contingência)"
                  : "Encerrar sem PIN (contingência)"}
              </button>
            </div>

            <button
              type="button"
              onClick={() => setModalPin(null)}
              className="w-full text-xs text-gray-400 hover:text-gray-600 mt-3 py-1"
            >
              Cancelar
            </button>
          </div>
        </div>
      )}
    </div>
  );
}