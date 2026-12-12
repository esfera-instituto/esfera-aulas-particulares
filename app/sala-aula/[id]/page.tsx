"use client";

export const dynamic = "force-dynamic";

import { useEffect, useRef, useState, useCallback } from "react";
import { useParams, useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";

type Ponto = {
  x: number;
  y: number;
  p: number; // pressão (0 a 1)
};

type Traco = {
  id: string;
  ferramenta: "caneta" | "marcatexto";
  cor: string;
  espessura: number;
  pontos: Ponto[];
};

type FundoPagina = "branco" | "pautado" | "quadriculado";

type PaginaLousa = {
  id: string;
  fundo: FundoPagina;
  tracos: Traco[];
};

type EstadoLousa = {
  paginas: PaginaLousa[];
  paginaAtual: number;
  alunoPodeEscrever: boolean;
};

type DadosAula = {
  id: string;
  codigo: string;
  professor_id: string;
  aluno_id: string | null;
  disciplina: string | null;
  data_hora: string;
  status: string;
  hora_entrada_prof: string | null;
  hora_entrada_aluno: string | null;
  hora_saida_prof: string | null;
  hora_saida_aluno: string | null;
  lousa_estado: EstadoLousa | null;
  lousa_pdf_url: string | null;
  professores?: { nome: string };
  alunos?: { nome: string };
};

const LARGURA_BASE = 1400;
const ALTURA_BASE = 900;

const CORES = [
  { nome: "Azul ESFERA", hex: "#08364E" },
  { nome: "Preto", hex: "#111827" },
  { nome: "Azul Caneta", hex: "#1D4ED8" },
  { nome: "Vermelho", hex: "#DC2626" },
  { nome: "Verde", hex: "#15803D" },
];

const ESPESSURAS = [
  { label: "Fina", valor: 2.5 },
  { label: "Média", valor: 4.5 },
  { label: "Grossa", valor: 8 },
];

function estadoInicial(): EstadoLousa {
  return {
    paginas: [{ id: "pag-1", fundo: "quadriculado", tracos: [] }],
    paginaAtual: 0,
    alunoPodeEscrever: true,
  };
}

// Gera um PDF multipágina válido (sem dependências externas) a partir de imagens JPEG
function gerarPdfDeDataUrls(imagensJpeg: string[]): Blob {
  const encoder = new TextEncoder();
  const partes: Uint8Array[] = [];
  const offsets: number[] = [0];
  let tamanhoAtual = 0;

  function escreverTexto(txt: string) {
    const bytes = encoder.encode(txt);
    partes.push(bytes);
    tamanhoAtual += bytes.length;
  }

  function escreverBytes(bytes: Uint8Array) {
    partes.push(bytes);
    tamanhoAtual += bytes.length;
  }

  function iniciarObjeto(id: number) {
    offsets[id] = tamanhoAtual;
    escreverTexto(`${id} 0 obj\n`);
  }

  const n = imagensJpeg.length;
  // Objetos: 1=Catalog, 2=Pages, depois para cada página i (0..n-1):
  // Page = 3 + i*3, Content = 4 + i*3, Image = 5 + i*3
  escreverTexto("%PDF-1.4\n");

  iniciarObjeto(1);
  escreverTexto("<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");

  const kids = Array.from({ length: n }, (_, i) => `${3 + i * 3} 0 R`).join(" ");
  iniciarObjeto(2);
  escreverTexto(`<< /Type /Pages /Kids [${kids}] /Count ${n} >>\nendobj\n`);

  // A4 paisagem em pontos (842 x 595)
  const pdfW = 842;
  const pdfH = 595;

  for (let i = 0; i < n; i++) {
    const pageId = 3 + i * 3;
    const contentId = 4 + i * 3;
    const imgId = 5 + i * 3;

    const base64 = imagensJpeg[i].split(",")[1];
    const binStr = atob(base64);
    const imgBytes = new Uint8Array(binStr.length);
    for (let j = 0; j < binStr.length; j++) {
      imgBytes[j] = binStr.charCodeAt(j);
    }

    iniciarObjeto(pageId);
    escreverTexto(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pdfW} ${pdfH}] /Resources << /XObject << /Im${i} ${imgId} 0 R >> >> /Contents ${contentId} 0 R >>\nendobj\n`,
    );

    const streamCmd = `q ${pdfW} 0 0 ${pdfH} 0 0 cm /Im${i} Do Q\n`;
    iniciarObjeto(contentId);
    escreverTexto(`<< /Length ${streamCmd.length} >>\nstream\n${streamCmd}endstream\nendobj\n`);

    iniciarObjeto(imgId);
    escreverTexto(
      `<< /Type /XObject /Subtype /Image /Width ${LARGURA_BASE} /Height ${ALTURA_BASE} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${imgBytes.length} >>\nstream\n`,
    );
    escreverBytes(imgBytes);
    escreverTexto("\nendstream\nendobj\n");
  }

  const xrefPos = tamanhoAtual;
  const totalObjs = 3 + n * 3;
  escreverTexto(`xref\n0 ${totalObjs}\n`);
  escreverTexto("0000000000 65535 f \n");
  for (let id = 1; id < totalObjs; id++) {
    escreverTexto(`${String(offsets[id]).padStart(10, "0")} 00000 n \n`);
  }
  escreverTexto(
    `trailer\n<< /Size ${totalObjs} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF`,
  );

  return new Blob(partes, { type: "application/pdf" });
}

function desenharPaginaNoCanvas(
  ctx: CanvasRenderingContext2D,
  pagina: PaginaLousa,
  largura: number,
  altura: number,
) {
  ctx.save();
  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(0, 0, largura, altura);

  // Fundo pautado ou quadriculado
  if (pagina.fundo === "quadriculado") {
    ctx.strokeStyle = "#E2E8F0";
    ctx.lineWidth = 1;
    const passo = 35;
    for (let x = passo; x < largura; x += passo) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, altura);
      ctx.stroke();
    }
    for (let y = passo; y < altura; y += passo) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(largura, y);
      ctx.stroke();
    }
  } else if (pagina.fundo === "pautado") {
    ctx.strokeStyle = "#CBD5E1";
    ctx.lineWidth = 1;
    const passo = 42;
    for (let y = passo * 1.5; y < altura; y += passo) {
      ctx.beginPath();
      ctx.moveTo(40, y);
      ctx.lineTo(largura - 40, y);
      ctx.stroke();
    }
  }

  // Traços
  for (const traco of pagina.tracos) {
    if (traco.pontos.length === 0) continue;
    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    if (traco.ferramenta === "marcatexto") {
      ctx.globalAlpha = 0.28;
      ctx.strokeStyle = traco.cor;
      ctx.lineWidth = traco.espessura * 3.5;
    } else {
      ctx.globalAlpha = 1;
      ctx.strokeStyle = traco.cor;
      ctx.lineWidth = traco.espessura;
    }

    if (traco.pontos.length === 1) {
      const pt = traco.pontos[0];
      ctx.fillStyle = traco.cor;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, (ctx.lineWidth || 3) / 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      continue;
    }

    for (let i = 1; i < traco.pontos.length; i++) {
      const p0 = traco.pontos[i - 1];
      const p1 = traco.pontos[i];
      if (traco.ferramenta === "caneta") {
        const fatorPressao = 0.55 + (p1.p || 0.5) * 0.9;
        ctx.lineWidth = traco.espessura * fatorPressao;
      }
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      const midX = (p0.x + p1.x) / 2;
      const midY = (p0.y + p1.y) / 2;
      ctx.quadraticCurveTo(p0.x, p0.y, midX, midY);
      ctx.lineTo(p1.x, p1.y);
      ctx.stroke();
    }
    ctx.restore();
  }

  ctx.restore();
}

export default function SalaAulaOnlinePage() {
  const params = useParams();
  const router = useRouter();
  const aulaId = params?.id as string;

  const [carregando, setCarregando] = useState(true);
  const [erroAcesso, setErroAcesso] = useState("");
  const [aula, setAula] = useState<DadosAula | null>(null);
  const [papelNaSala, setPapelNaSala] = useState<"professor" | "aluno" | null>(null);
  const [alunoParticipanteId, setAlunoParticipanteId] = useState<string | null>(null);

  // Estado da Lousa
  const [lousa, setLousa] = useState<EstadoLousa>(estadoInicial());
  const lousaRef = useRef<EstadoLousa>(estadoInicial());
  const [ferramenta, setFerramenta] = useState<"caneta" | "marcatexto" | "borracha">("caneta");
  const [cor, setCor] = useState("#08364E");
  const [espessura, setEspessura] = useState(2.5);
  const [salvandoPdf, setSalvandoPdf] = useState(false);
  const [encerrando, setEncerrando] = useState(false);
  const [statusSync, setStatusSync] = useState("Conectado");

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const desenhandoRef = useRef(false);
  const tracoAtualRef = useRef<Traco | null>(null);
  const channelRef = useRef<any>(null);
  const saveTimeoutRef = useRef<any>(null);

  useEffect(() => {
    lousaRef.current = lousa;
    renderizarCanvas();
  }, [lousa]);

  const renderizarCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const pag = lousaRef.current.paginas[lousaRef.current.paginaAtual] || lousaRef.current.paginas[0];
    if (!pag) return;
    desenharPaginaNoCanvas(ctx, pag, LARGURA_BASE, ALTURA_BASE);
  }, []);

  // Persistência no banco (debounce de 1.5s para não sobrecarregar)
  const agendarPersistencia = useCallback(
    (novoEstado: EstadoLousa) => {
      if (!aulaId) return;
      if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);
      setStatusSync("Salvando...");
      saveTimeoutRef.current = setTimeout(async () => {
        await supabase
          .from("aulas")
          .update({ lousa_estado: novoEstado })
          .eq("id", aulaId);
        setStatusSync("Salvo");
      }, 1500);
    },
    [aulaId],
  );

  const emitirEstadoRealtime = useCallback(
    (novoEstado: EstadoLousa) => {
      if (channelRef.current) {
        channelRef.current.send({
          type: "broadcast",
          event: "lousa_update",
          payload: novoEstado,
        });
      }
      agendarPersistencia(novoEstado);
    },
    [agendarPersistencia],
  );

  // Inicializa sessão, valida permissão e registra entrada
  useEffect(() => {
    if (!aulaId) return;

    async function iniciarSala() {
      const {
        data: { session },
      } = await supabase.auth.getSession();

      if (!session?.user) {
        setErroAcesso("Faça login na Sala do(a) Aluno(a) ou Sala do(a) Professor(a) antes de entrar.");
        setCarregando(false);
        return;
      }

      const uid = session.user.id;

      const { data: aulaData, error } = await supabase
        .from("aulas")
        .select(
          "id, codigo, professor_id, aluno_id, disciplina, data_hora, status, hora_entrada_prof, hora_entrada_aluno, hora_saida_prof, hora_saida_aluno, lousa_estado, lousa_pdf_url, professores(nome), alunos!aulas_aluno_id_fkey(nome)",
        )
        .eq("id", aulaId)
        .single();

      if (error || !aulaData) {
        setErroAcesso("Aula não encontrada.");
        setCarregando(false);
        return;
      }

      const aulaTipada = aulaData as unknown as DadosAula;

      // Verifica se é o professor da aula
      const { data: perfil } = await supabase
        .from("perfis_acesso")
        .select("professor_id, papel")
        .eq("id", uid)
        .maybeSingle();

      let papelDetectado: "professor" | "aluno" | null = null;
      let alunoIdEncontrado: string | null = null;

      if (
        perfil?.professor_id === aulaTipada.professor_id ||
        perfil?.papel === "admin"
      ) {
        papelDetectado = "professor";
      } else {
        // Verifica se o usuário tem acesso a algum aluno participante da aula
        const { data: acessos } = await supabase
          .from("acessos_aluno")
          .select("aluno_id")
          .eq("auth_user_id", uid);

        const idsUsuario = (acessos || []).map((a) => a.aluno_id);

        if (aulaTipada.aluno_id && idsUsuario.includes(aulaTipada.aluno_id)) {
          papelDetectado = "aluno";
          alunoIdEncontrado = aulaTipada.aluno_id;
        } else if (idsUsuario.length > 0) {
          const { data: relGrupo } = await supabase
            .from("aula_alunos")
            .select("aluno_id")
            .eq("aula_id", aulaId)
            .in("aluno_id", idsUsuario)
            .limit(1)
            .maybeSingle();

          if (relGrupo?.aluno_id) {
            papelDetectado = "aluno";
            alunoIdEncontrado = relGrupo.aluno_id;
          }
        }
      }

      if (!papelDetectado) {
        setErroAcesso("Você não tem permissão para acessar esta sala de aula.");
        setCarregando(false);
        return;
      }

      setAula(aulaTipada);
      setPapelNaSala(papelDetectado);
      setAlunoParticipanteId(alunoIdEncontrado);

      if (aulaTipada.lousa_estado && aulaTipada.lousa_estado.paginas?.length > 0) {
        setLousa(aulaTipada.lousa_estado);
      }

      // Registra horário de entrada se ainda não houver
      const agoraIso = new Date().toISOString();
      if (papelDetectado === "professor") {
        const upd: Record<string, unknown> = { ultimo_ping_prof: agoraIso };
        if (!aulaTipada.hora_entrada_prof) {
          upd.hora_entrada_prof = agoraIso;
        }
        if (aulaTipada.status === "agendada" || aulaTipada.status === "solicitada") {
          upd.status = "confirmada";
        }
        await supabase.from("aulas").update(upd).eq("id", aulaId);
      } else {
        const upd: Record<string, unknown> = { ultimo_ping_aluno: agoraIso };
        if (!aulaTipada.hora_entrada_aluno) {
          upd.hora_entrada_aluno = agoraIso;
        }
        await supabase.from("aulas").update(upd).eq("id", aulaId);

        if (alunoIdEncontrado) {
          await supabase
            .from("aula_alunos")
            .update({ hora_entrada: agoraIso, ultimo_ping: agoraIso })
            .eq("aula_id", aulaId)
            .eq("aluno_id", alunoIdEncontrado);
        }
      }

      setCarregando(false);
    }

    iniciarSala();
  }, [aulaId]);

  // Canal Realtime para sincronizar lousa entre professor e aluno
  useEffect(() => {
    if (!aulaId || !papelNaSala) return;

    const channel = supabase.channel(`lousa-aula-${aulaId}`, {
      config: { broadcast: { self: false } },
    });

    channel
      .on("broadcast", { event: "lousa_update" }, ({ payload }) => {
        if (payload && payload.paginas) {
          setLousa(payload as EstadoLousa);
        }
      })
      .subscribe((status) => {
        if (status === "SUBSCRIBED") {
          setStatusSync("Conectado em tempo real");
        }
      });

    channelRef.current = channel;

    // Heartbeat a cada 30 segundos
    const pingInterval = setInterval(async () => {
      const agoraIso = new Date().toISOString();
      if (papelNaSala === "professor") {
        await supabase
          .from("aulas")
          .update({ ultimo_ping_prof: agoraIso })
          .eq("id", aulaId);
      } else {
        await supabase
          .from("aulas")
          .update({ ultimo_ping_aluno: agoraIso })
          .eq("id", aulaId);
      }
    }, 30000);

    return () => {
      clearInterval(pingInterval);
      supabase.removeChannel(channel);
    };
  }, [aulaId, papelNaSala]);

  // Coordenadas normalizadas para o canvas (1400x900)
  function obterPontoCanvas(e: React.PointerEvent<HTMLCanvasElement>): Ponto {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const scaleX = LARGURA_BASE / rect.width;
    const scaleY = ALTURA_BASE / rect.height;
    return {
      x: Math.round((e.clientX - rect.left) * scaleX * 10) / 10,
      y: Math.round((e.clientY - rect.top) * scaleY * 10) / 10,
      p: e.pressure && e.pressure > 0 ? e.pressure : 0.5,
    };
  }

  const podeDesenhar =
    papelNaSala === "professor" ||
    (papelNaSala === "aluno" && lousa.alunoPodeEscrever);

  function handlePointerDown(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!podeDesenhar) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const pt = obterPontoCanvas(e);

    if (ferramenta === "borracha") {
      apagarPertoDe(pt);
      desenhandoRef.current = true;
      return;
    }

    desenhandoRef.current = true;
    const novoTraco: Traco = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      ferramenta,
      cor,
      espessura,
      pontos: [pt],
    };
    tracoAtualRef.current = novoTraco;

    setLousa((prev) => {
      const paginas = [...prev.paginas];
      const pagAtual = { ...paginas[prev.paginaAtual] };
      pagAtual.tracos = [...pagAtual.tracos, novoTraco];
      paginas[prev.paginaAtual] = pagAtual;
      return { ...prev, paginas };
    });
  }

  function handlePointerMove(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!desenhandoRef.current || !podeDesenhar) return;
    const pt = obterPontoCanvas(e);

    if (ferramenta === "borracha") {
      apagarPertoDe(pt);
      return;
    }

    if (!tracoAtualRef.current) return;
    tracoAtualRef.current.pontos.push(pt);
    renderizarCanvas();
  }

  function handlePointerUp() {
    if (!desenhandoRef.current) return;
    desenhandoRef.current = false;
    tracoAtualRef.current = null;
    emitirEstadoRealtime(lousaRef.current);
  }

  function apagarPertoDe(pt: Ponto) {
    const raio = 24;
    let mudou = false;
    const paginas = [...lousaRef.current.paginas];
    const pagAtual = { ...paginas[lousaRef.current.paginaAtual] };
    const filtrados = pagAtual.tracos.filter((t) => {
      const atingiu = t.pontos.some(
        (p) => Math.hypot(p.x - pt.x, p.y - pt.y) <= raio,
      );
      if (atingiu) mudou = true;
      return !atingiu;
    });

    if (mudou) {
      pagAtual.tracos = filtrados;
      paginas[lousaRef.current.paginaAtual] = pagAtual;
      const novoEstado = { ...lousaRef.current, paginas };
      setLousa(novoEstado);
      emitirEstadoRealtime(novoEstado);
    }
  }

  function desfazer() {
    if (!podeDesenhar) return;
    const paginas = [...lousaRef.current.paginas];
    const pagAtual = { ...paginas[lousaRef.current.paginaAtual] };
    if (pagAtual.tracos.length === 0) return;
    pagAtual.tracos = pagAtual.tracos.slice(0, -1);
    paginas[lousaRef.current.paginaAtual] = pagAtual;
    const novoEstado = { ...lousaRef.current, paginas };
    setLousa(novoEstado);
    emitirEstadoRealtime(novoEstado);
  }

  function limparPagina() {
    if (!podeDesenhar) return;
    const paginas = [...lousaRef.current.paginas];
    const pagAtual = { ...paginas[lousaRef.current.paginaAtual], tracos: [] };
    paginas[lousaRef.current.paginaAtual] = pagAtual;
    const novoEstado = { ...lousaRef.current, paginas };
    setLousa(novoEstado);
    emitirEstadoRealtime(novoEstado);
  }

  function mudarFundo(fundo: FundoPagina) {
    const paginas = [...lousaRef.current.paginas];
    const pagAtual = { ...paginas[lousaRef.current.paginaAtual], fundo };
    paginas[lousaRef.current.paginaAtual] = pagAtual;
    const novoEstado = { ...lousaRef.current, paginas };
    setLousa(novoEstado);
    emitirEstadoRealtime(novoEstado);
  }

  function adicionarPagina() {
    const paginas = [
      ...lousaRef.current.paginas,
      {
        id: `pag-${Date.now()}`,
        fundo: lousaRef.current.paginas[lousaRef.current.paginaAtual]?.fundo || "quadriculado",
        tracos: [],
      },
    ];
    const novoEstado = {
      ...lousaRef.current,
      paginas,
      paginaAtual: paginas.length - 1,
    };
    setLousa(novoEstado);
    emitirEstadoRealtime(novoEstado);
  }

  function irParaPagina(idx: number) {
    if (idx < 0 || idx >= lousaRef.current.paginas.length) return;
    const novoEstado = { ...lousaRef.current, paginaAtual: idx };
    setLousa(novoEstado);
    emitirEstadoRealtime(novoEstado);
  }

  function alternarPermissaoAluno() {
    if (papelNaSala !== "professor") return;
    const novoEstado = {
      ...lousaRef.current,
      alunoPodeEscrever: !lousaRef.current.alunoPodeEscrever,
    };
    setLousa(novoEstado);
    emitirEstadoRealtime(novoEstado);
  }

  async function gerarESalvarPdf(baixarLocalmente: boolean): Promise<string | null> {
    if (!aula) return null;
    setSalvandoPdf(true);

    try {
      const offscreen = document.createElement("canvas");
      offscreen.width = LARGURA_BASE;
      offscreen.height = ALTURA_BASE;
      const ctx = offscreen.getContext("2d")!;

      const imagens: string[] = [];
      for (const pag of lousaRef.current.paginas) {
        desenharPaginaNoCanvas(ctx, pag, LARGURA_BASE, ALTURA_BASE);
        imagens.push(offscreen.toDataURL("image/jpeg", 0.88));
      }

      const pdfBlob = gerarPdfDeDataUrls(imagens);

      if (baixarLocalmente) {
        const urlTemp = URL.createObjectURL(pdfBlob);
        const link = document.createElement("a");
        link.href = urlTemp;
        link.download = `${aula.codigo}-lousa.pdf`;
        link.click();
        URL.revokeObjectURL(urlTemp);
      }

      const caminho = `${aula.id}/${aula.codigo}-lousa.pdf`;
      const { error: upErr } = await supabase.storage
        .from("lousas-pdf")
        .upload(caminho, pdfBlob, {
          contentType: "application/pdf",
          upsert: true,
        });

      if (!upErr) {
        const { data: pub } = supabase.storage
          .from("lousas-pdf")
          .getPublicUrl(caminho);
        if (pub?.publicUrl) {
          await supabase
            .from("aulas")
            .update({
              lousa_pdf_url: pub.publicUrl,
              lousa_estado: lousaRef.current,
            })
            .eq("id", aula.id);
          return pub.publicUrl;
        }
      }
      return null;
    } finally {
      setSalvandoPdf(false);
    }
  }

  async function encerrarOuSair() {
    if (!aula || !papelNaSala) return;
    setEncerrando(true);

    const agoraIso = new Date().toISOString();

    if (papelNaSala === "professor") {
      // Gera e salva o PDF da lousa antes de sair
      await gerarESalvarPdf(false);

      const { data: atual } = await supabase
        .from("aulas")
        .select("hora_entrada_prof, data_hora")
        .eq("id", aula.id)
        .single();

      const inicioRef = atual?.hora_entrada_prof || aula.data_hora;
      const diffMin = Math.max(
        1,
        Math.round(
          (new Date(agoraIso).getTime() - new Date(inicioRef).getTime()) / 60000,
        ),
      );

      await supabase
        .from("aulas")
        .update({
          hora_saida_prof: agoraIso,
          ultimo_ping_prof: agoraIso,
          duracao_sugerida_min: diffMin,
          lousa_estado: lousaRef.current,
        })
        .eq("id", aula.id);

      router.push("/sala-do-professor");
    } else {
      await supabase
        .from("aulas")
        .update({
          hora_saida_aluno: agoraIso,
          ultimo_ping_aluno: agoraIso,
        })
        .eq("id", aula.id);

      if (alunoParticipanteId) {
        await supabase
          .from("aula_alunos")
          .update({ hora_saida: agoraIso, ultimo_ping: agoraIso })
          .eq("aula_id", aula.id)
          .eq("aluno_id", alunoParticipanteId);
      }

      router.push("/sala-do-aluno");
    }
  }

  if (carregando) {
    return (
      <div className="min-h-screen bg-[#08364E] flex items-center justify-center">
        <p className="text-white/70 text-sm">Preparando sala virtual...</p>
      </div>
    );
  }

  if (erroAcesso || !aula) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center px-6">
        <div className="bg-white rounded-2xl p-6 shadow-sm border border-gray-100 max-w-sm text-center">
          <h1 className="text-lg font-semibold text-gray-800 mb-2">
            Acesso à Sala Virtual
          </h1>
          <p className="text-sm text-gray-500 mb-4">{erroAcesso}</p>
          <div className="flex flex-col gap-2">
            <a
              href="/sala-do-aluno"
              className="bg-[#08364E] text-white text-sm font-medium py-2 rounded-lg"
            >
              Sala do(a) Aluno(a)
            </a>
            <a
              href="/sala-do-professor"
              className="border border-[#08364E] text-[#08364E] text-sm font-medium py-2 rounded-lg"
            >
              Sala do(a) Professor(a)
            </a>
          </div>
        </div>
      </div>
    );
  }

  const paginaObj = lousa.paginas[lousa.paginaAtual] || lousa.paginas[0];

  return (
    <div className="min-h-screen bg-slate-100 flex flex-col select-none">
      {/* Barra superior da aula */}
      <header className="bg-[#08364E] text-white px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 shadow">
        <div className="flex items-center gap-3">
          <span className="text-xs font-bold tracking-wider uppercase bg-white/10 px-2.5 py-1 rounded">
            {aula.codigo}
          </span>
          <div>
            <p className="text-sm font-semibold leading-tight">
              {aula.disciplina || "Aula On-line"}
            </p>
            <p className="text-[11px] text-white/70">
              Prof. {aula.professores?.nome || "—"} · Aluno(a){" "}
              {aula.alunos?.nome || "—"}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-[11px] text-emerald-300 hidden sm:inline">
            ● {statusSync}
          </span>

          <button
            type="button"
            disabled={salvandoPdf}
            onClick={() => gerarESalvarPdf(true)}
            className="bg-white/15 hover:bg-white/25 text-white text-xs font-medium px-3 py-1.5 rounded-lg transition-colors"
          >
            {salvandoPdf ? "Gerando PDF..." : "📄 Baixar PDF"}
          </button>

          <button
            type="button"
            disabled={encerrando}
            onClick={encerrarOuSair}
            className="bg-red-500 hover:bg-red-600 text-white text-xs font-semibold px-3.5 py-1.5 rounded-lg transition-colors"
          >
            {encerrando
              ? "Encerrando..."
              : papelNaSala === "professor"
                ? "Encerrar Aula"
                : "Sair da Sala"}
          </button>
        </div>
      </header>

      {/* Barra de ferramentas da lousa */}
      <div className="bg-white border-b border-slate-200 px-4 py-2 flex flex-wrap items-center justify-between gap-2">
        {/* Ferramentas e cores */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={!podeDesenhar}
            onClick={() => setFerramenta("caneta")}
            className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border ${
              ferramenta === "caneta"
                ? "bg-[#08364E] text-white border-[#08364E]"
                : "bg-white text-slate-700 border-slate-200"
            }`}
          >
            ✏️ Caneta
          </button>
          <button
            type="button"
            disabled={!podeDesenhar}
            onClick={() => setFerramenta("marcatexto")}
            className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border ${
              ferramenta === "marcatexto"
                ? "bg-amber-500 text-white border-amber-500"
                : "bg-white text-slate-700 border-slate-200"
            }`}
          >
            🖍️ Marca-texto
          </button>
          <button
            type="button"
            disabled={!podeDesenhar}
            onClick={() => setFerramenta("borracha")}
            className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border ${
              ferramenta === "borracha"
                ? "bg-slate-700 text-white border-slate-700"
                : "bg-white text-slate-700 border-slate-200"
            }`}
          >
            🧹 Borracha
          </button>

          <span className="h-5 w-px bg-slate-200 mx-1" />

          {/* Cores */}
          {CORES.map((c) => (
            <button
              key={c.hex}
              type="button"
              title={c.nome}
              onClick={() => {
                setCor(c.hex);
                if (ferramenta === "borracha") setFerramenta("caneta");
              }}
              className={`h-6 w-6 rounded-full border-2 transition-transform ${
                cor === c.hex && ferramenta !== "borracha"
                  ? "scale-110 border-slate-900"
                  : "border-white shadow"
              }`}
              style={{ backgroundColor: c.hex }}
            />
          ))}

          <span className="h-5 w-px bg-slate-200 mx-1" />

          {/* Espessuras */}
          {ESPESSURAS.map((esp) => (
            <button
              key={esp.valor}
              type="button"
              onClick={() => setEspessura(esp.valor)}
              className={`px-2 py-1 rounded text-[11px] border ${
                espessura === esp.valor
                  ? "bg-slate-800 text-white border-slate-800"
                  : "bg-white text-slate-600 border-slate-200"
              }`}
            >
              {esp.label}
            </button>
          ))}

          <span className="h-5 w-px bg-slate-200 mx-1" />

          <button
            type="button"
            disabled={!podeDesenhar}
            onClick={desfazer}
            className="px-2.5 py-1.5 rounded-lg text-xs border border-slate-200 text-slate-700 hover:bg-slate-50"
          >
            ↶ Desfazer
          </button>
          <button
            type="button"
            disabled={!podeDesenhar}
            onClick={limparPagina}
            className="px-2.5 py-1.5 rounded-lg text-xs border border-slate-200 text-red-600 hover:bg-red-50"
          >
            Limpar página
          </button>
        </div>

        {/* Páginas, papel e controle de escrita do aluno */}
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={paginaObj?.fundo || "quadriculado"}
            onChange={(e) => mudarFundo(e.target.value as FundoPagina)}
            className="border border-slate-200 rounded-lg px-2 py-1 text-xs text-slate-700"
          >
            <option value="quadriculado">Papel quadriculado</option>
            <option value="pautado">Papel pautado</option>
            <option value="branco">Papel branco</option>
          </select>

          <div className="flex items-center gap-1 bg-slate-100 rounded-lg px-2 py-1 text-xs">
            <button
              type="button"
              disabled={lousa.paginaAtual === 0}
              onClick={() => irParaPagina(lousa.paginaAtual - 1)}
              className="px-1.5 disabled:opacity-30 font-bold"
            >
              ‹
            </button>
            <span className="text-slate-700 font-medium">
              Pág. {lousa.paginaAtual + 1}/{lousa.paginas.length}
            </span>
            <button
              type="button"
              disabled={lousa.paginaAtual >= lousa.paginas.length - 1}
              onClick={() => irParaPagina(lousa.paginaAtual + 1)}
              className="px-1.5 disabled:opacity-30 font-bold"
            >
              ›
            </button>
            <button
              type="button"
              onClick={adicionarPagina}
              className="ml-1 bg-[#08364E] text-white px-2 py-0.5 rounded text-[11px] font-medium"
            >
              + Página
            </button>
          </div>

          {papelNaSala === "professor" && (
            <button
              type="button"
              onClick={alternarPermissaoAluno}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border ${
                lousa.alunoPodeEscrever
                  ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                  : "bg-amber-50 text-amber-800 border-amber-200"
              }`}
            >
              {lousa.alunoPodeEscrever
                ? "✓ Aluno pode escrever"
                : "🔒 Só professor escreve"}
            </button>
          )}
        </div>
      </div>

      {/* Área da Lousa */}
      <div className="flex-1 p-3 sm:p-5 flex items-center justify-center overflow-auto">
        <div className="w-full max-w-6xl bg-white rounded-2xl shadow-md border border-slate-200 overflow-hidden">
          <canvas
            ref={canvasRef}
            width={LARGURA_BASE}
            height={ALTURA_BASE}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            style={{ touchAction: "none" }}
            className={`w-full h-auto block ${
              podeDesenhar ? "cursor-crosshair" : "cursor-not-allowed"
            }`}
          />
        </div>
      </div>
    </div>
  );
}