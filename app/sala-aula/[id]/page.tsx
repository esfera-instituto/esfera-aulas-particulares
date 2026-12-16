"use client";

export const dynamic = "force-dynamic";

import { useEffect, useRef, useState, useCallback } from "react";
import { useParams, useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import {
  LISTA_FIGURAS_GEOMETRICAS,
  renderizarFiguraGeometricaDataUrl,
  renderizarGraficoDataUrl,
  type CurvaFuncao,
  type TipoFiguraGeometrica,
} from "@/lib/matematicaLousa";

type Ponto = {
  x: number;
  y: number;
  p: number;
};

type Traco = {
  id: string;
  ferramenta: "caneta" | "marcatexto";
  cor: string;
  espessura: number;
  pontos: Ponto[];
};

type ImagemLousa = {
  id: string;
  dataUrl: string;
  x: number;
  y: number;
  largura: number;
  altura: number;
};

type FundoPagina = "branco" | "pautado" | "quadriculado";

type PaginaLousa = {
  id: string;
  fundo: FundoPagina;
  tracos: Traco[];
  imagens?: ImagemLousa[];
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
  quantidade_alunos: number;
  acesso_livre?: boolean;
  eh_promocional?: boolean;
  titulo_promocional?: string | null;
  hora_entrada_prof: string | null;
  hora_entrada_aluno: string | null;
  hora_saida_prof: string | null;
  hora_saida_aluno: string | null;
  lousa_estado: EstadoLousa | null;
  lousa_pdf_url: string | null;
  professores?: { nome: string };
  alunos?: { nome: string };
};

type ParticipanteOnline = {
  peerId: string;
  nome: string;
  papel: "professor" | "aluno" | "convidado";
};

type VideoRemoto = {
  peerId: string;
  nome: string;
  papel: string;
  stream: MediaStream;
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
  { label: "Extra fina", valor: 0.9 },
  { label: "Fina", valor: 1.6 },
  { label: "Média", valor: 3.0 },
  { label: "Grossa", valor: 5.5 },
];

const ICE_SERVERS: RTCConfiguration = {
  iceServers: [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" },
  ],
};

function estadoInicial(permitirAluno = true): EstadoLousa {
  return {
    paginas: [{ id: "pag-1", fundo: "quadriculado", tracos: [], imagens: [] }],
    paginaAtual: 0,
    alunoPodeEscrever: permitirAluno,
  };
}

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
  escreverTexto("%PDF-1.4\n");

  iniciarObjeto(1);
  escreverTexto("<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");

  const kids = Array.from({ length: n }, (_, i) => `${3 + i * 3} 0 R`).join(" ");
  iniciarObjeto(2);
  escreverTexto(`<< /Type /Pages /Kids [${kids}] /Count ${n} >>\nendobj\n`);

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
    escreverTexto(
      `<< /Length ${streamCmd.length} >>\nstream\n${streamCmd}endstream\nendobj\n`,
    );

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
  cacheImagens?: Map<string, HTMLImageElement>,
  imagemSelecionadaId?: string | null,
) {
  ctx.save();
  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(0, 0, largura, altura);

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

  for (const imgObj of pagina.imagens || []) {
    const htmlImg = cacheImagens?.get(imgObj.id);
    if (htmlImg && htmlImg.complete && htmlImg.naturalWidth > 0) {
      ctx.drawImage(htmlImg, imgObj.x, imgObj.y, imgObj.largura, imgObj.altura);
    }
    if (imagemSelecionadaId === imgObj.id) {
      ctx.save();
      ctx.strokeStyle = "#1566A0";
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      ctx.strokeRect(imgObj.x, imgObj.y, imgObj.largura, imgObj.altura);
      ctx.restore();
    }
  }

  for (const traco of pagina.tracos) {
    if (traco.pontos.length === 0) continue;
    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    if (traco.ferramenta === "marcatexto") {
      ctx.globalAlpha = 0.28;
      ctx.strokeStyle = traco.cor;
      ctx.lineWidth = Math.max(12, traco.espessura * 5);
    } else {
      ctx.globalAlpha = 1;
      ctx.strokeStyle = traco.cor;
      ctx.lineWidth = traco.espessura;
    }

    if (traco.pontos.length === 1) {
      const pt = traco.pontos[0];
      ctx.fillStyle = traco.cor;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, (ctx.lineWidth || 1.5) / 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      continue;
    }

    for (let i = 1; i < traco.pontos.length; i++) {
      const p0 = traco.pontos[i - 1];
      const p1 = traco.pontos[i];
      if (traco.ferramenta === "caneta") {
        const fatorPressao = 0.65 + (p1.p || 0.5) * 0.7;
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

function PlayerVideoRemoto({ video }: { video: VideoRemoto }) {
  const ref = useRef(null as HTMLVideoElement | null);
  useEffect(() => {
    if (ref.current && video.stream) {
      ref.current.srcObject = video.stream;
    }
  }, [video.stream]);

  return (
    <div className="bg-slate-900 rounded-2xl overflow-hidden relative aspect-video shadow border border-slate-800 flex items-center justify-center">
      <video
        ref={ref}
        autoPlay
        playsInline
        className="w-full h-full object-cover"
      />
      <span className="absolute bottom-2 left-2 bg-black/65 text-white text-[10px] px-2 py-0.5 rounded">
        {video.nome}
      </span>
    </div>
  );
}

export default function SalaAulaOnlinePage() {
  const params = useParams();
  const router = useRouter();
  const aulaId = params?.id as string;

  const [carregando, setCarregando] = useState(true);
  const [erroAcesso, setErroAcesso] = useState("");
  const [aula, setAula] = useState(null as DadosAula | null);
  const [papelNaSala, setPapelNaSala] = useState(
    null as "professor" | "aluno" | "convidado" | null,
  );
  const [meuNome, setMeuNome] = useState("");
  const [alunoParticipanteId, setAlunoParticipanteId] = useState(
    null as string | null,
  );

  // Tela de entrada rápida para aula aberta (link promocional)
  const [pedirNomeConvidado, setPedirNomeConvidado] = useState(false);
  const [nomeConvidadoInput, setNomeConvidadoInput] = useState("");

  // Estado da Lousa
  const [lousa, setLousa] = useState(estadoInicial(true));
  const lousaRef = useRef(estadoInicial(true));
  const [ferramenta, setFerramenta] = useState(
    "caneta" as "caneta" | "marcatexto" | "borracha" | "mover_imagem",
  );
  const [cor, setCor] = useState("#08364E");
  const [espessura, setEspessura] = useState(1.6);
  const [imagemSelecionadaId, setImagemSelecionadaId] = useState(
    null as string | null,
  );
  const [mostrarPlotador, setMostrarPlotador] = useState(false);
  const [mostrarFormas, setMostrarFormas] = useState(false);
  const [curvasPlotador, setCurvasPlotador] = useState<CurvaFuncao[]>([
    { id: "c1", expressao: "x^2 - 4", cor: "#1D4ED8" },
  ]);
  const [xMinPlot, setXMinPlot] = useState("-6");
  const [xMaxPlot, setXMaxPlot] = useState("6");
  const [yMinPlot, setYMinPlot] = useState("-6");
  const [yMaxPlot, setYMaxPlot] = useState("8");
  const [gradePlot, setGradePlot] = useState(true);
  const [numerosPlot, setNumerosPlot] = useState(true);
  const [erroPlotador, setErroPlotador] = useState("");
  const [mostrarDiagonaisFigura, setMostrarDiagonaisFigura] = useState(false);
  const [mostrarAlturaFigura, setMostrarAlturaFigura] = useState(true);
  const [mostrarCentroFigura, setMostrarCentroFigura] = useState(true);
  const [salvandoPdf, setSalvandoPdf] = useState(false);
  const [encerrando, setEncerrando] = useState(false);
  const [statusSync, setStatusSync] = useState("Conectado");

  // Presença e Encerramento
  const [participantesOnline, setParticipantesOnline] = useState(
    [] as ParticipanteOnline[],
  );
  const [avisoEntrada, setAvisoEntrada] = useState(null as string | null);
  const [aulaEncerradaModal, setAulaEncerradaModal] = useState(
    null as { duracaoMin?: number | null; pdfUrl?: string | null } | null,
  );

  // Vídeo / Áudio Multi-participante (WebRTC Mesh)
  const [cameraLigada, setCameraLigada] = useState(false);
  const [micLigado, setMicLigado] = useState(false);
  const [videosRemotos, setVideosRemotos] = useState([] as VideoRemoto[]);
  const [erroMidia, setErroMidia] = useState("");

  const myPeerIdRef = useRef(
    `peer-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
  );
  const localVideoRef = useRef(null as HTMLVideoElement | null);
  const localStreamRef = useRef(null as MediaStream | null);
  const peersMapRef = useRef(new Map());
  const participantesMapRef = useRef(new Map());

  const canvasRef = useRef(null as HTMLCanvasElement | null);
  const fileInputRef = useRef(null as HTMLInputElement | null);
  const cacheImagensRef = useRef(new Map());
  const desenhandoRef = useRef(false);
  const tracoAtualRef = useRef(null as Traco | null);
  const arrastandoImgRef = useRef(
    null as { id: string; offsetX: number; offsetY: number } | null,
  );
  const channelRef = useRef(null as any);
  const saveTimeoutRef = useRef(null as any);

  const renderizarCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const pag =
      lousaRef.current.paginas[lousaRef.current.paginaAtual] ||
      lousaRef.current.paginas[0];
    if (!pag) return;

    let aguardandoLoad = false;
    for (const img of pag.imagens || []) {
      if (!cacheImagensRef.current.has(img.id)) {
        const el = new Image();
        el.src = img.dataUrl;
        el.onload = () => renderizarCanvas();
        cacheImagensRef.current.set(img.id, el);
        aguardandoLoad = true;
      }
    }

    desenharPaginaNoCanvas(
      ctx,
      pag,
      LARGURA_BASE,
      ALTURA_BASE,
      cacheImagensRef.current,
      imagemSelecionadaId,
    );
    if (aguardandoLoad) {
      setTimeout(() => renderizarCanvas(), 60);
    }
  }, [imagemSelecionadaId]);

  useEffect(() => {
    lousaRef.current = lousa;
    renderizarCanvas();
  }, [lousa, renderizarCanvas]);

  const tabelaAula = aula?.eh_promocional ? "aulas_promocionais" : "aulas";

  const agendarPersistencia = useCallback(
    (novoEstado: EstadoLousa) => {
      if (!aulaId) return;
      if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);
      setStatusSync("Salvando...");
      saveTimeoutRef.current = setTimeout(async () => {
        await supabase
          .from(tabelaAula)
          .update({ lousa_estado: novoEstado })
          .eq("id", aulaId);
        setStatusSync("Salvo");
      }, 1500);
    },
    [aulaId, tabelaAula],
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

  // 1. Verifica sessão e permissões
  useEffect(() => {
    if (!aulaId) return;

    async function iniciarSala() {
      let aulaTipada: DadosAula | null = null;

      const { data: aulaData } = await supabase
        .from("aulas")
        .select(
          "id, codigo, professor_id, aluno_id, disciplina, data_hora, status, quantidade_alunos, acesso_livre, hora_entrada_prof, hora_entrada_aluno, hora_saida_prof, hora_saida_aluno, lousa_estado, lousa_pdf_url, professores(nome), alunos!aulas_aluno_id_fkey(nome)",
        )
        .eq("id", aulaId)
        .maybeSingle();

      if (aulaData) {
        aulaTipada = aulaData as unknown as DadosAula;
      } else {
        const { data: promoData } = await supabase
          .from("aulas_promocionais")
          .select(
            "id, codigo, professor_id, titulo, disciplina, data_hora, status, quantidade_participantes, hora_entrada_prof, hora_saida_prof, lousa_estado, lousa_pdf_url, professores(nome)",
          )
          .eq("id", aulaId)
          .maybeSingle();

        if (promoData) {
          const p = promoData as any;
          aulaTipada = {
            id: p.id,
            codigo: p.codigo,
            professor_id: p.professor_id,
            aluno_id: null,
            disciplina: p.disciplina,
            data_hora: p.data_hora,
            status: p.status,
            quantidade_alunos: p.quantidade_participantes || 1,
            acesso_livre: true,
            eh_promocional: true,
            titulo_promocional: p.titulo,
            hora_entrada_prof: p.hora_entrada_prof,
            hora_entrada_aluno: null,
            hora_saida_prof: p.hora_saida_prof,
            hora_saida_aluno: null,
            lousa_estado: p.lousa_estado,
            lousa_pdf_url: p.lousa_pdf_url,
            professores: p.professores,
            alunos: { nome: p.titulo || "Aula Promocional" },
          };
        }
      }

      if (!aulaTipada) {
        setErroAcesso("Aula não encontrada ou acesso não autorizado.");
        setCarregando(false);
        return;
      }
      setAula(aulaTipada);

      const {
        data: { session },
      } = await supabase.auth.getSession();

      // Caso não esteja logado: se a aula for acesso_livre, pede apenas o nome
      if (!session?.user) {
        if (aulaTipada.acesso_livre) {
          if (
            aulaTipada.lousa_estado &&
            aulaTipada.lousa_estado.paginas?.length > 0
          ) {
            setLousa(aulaTipada.lousa_estado);
          } else {
            setLousa(estadoInicial(false));
          }
          setPedirNomeConvidado(true);
          setCarregando(false);
          return;
        }

        setErroAcesso(
          "Faça login na Sala do(a) Aluno(a) ou Sala do(a) Professor(a) antes de entrar.",
        );
        setCarregando(false);
        return;
      }

      const uid = session.user.id;

      const { data: perfil } = await supabase
        .from("perfis_acesso")
        .select("professor_id, papel")
        .eq("id", uid)
        .maybeSingle();

      let papelDetectado: "professor" | "aluno" | "convidado" | null = null;
      let nomeDetectado = "";
      let alunoIdEncontrado: string | null = null;

      if (
        perfil?.professor_id === aulaTipada.professor_id ||
        perfil?.papel === "admin"
      ) {
        papelDetectado = "professor";
        nomeDetectado = aulaTipada.professores?.nome || "Professor(a)";
      } else {
        const { data: acessos } = await supabase
          .from("acessos_aluno")
          .select("aluno_id, alunos(nome)")
          .eq("auth_user_id", uid);

        const idsUsuario = (acessos || []).map((a) => a.aluno_id);

        if (aulaTipada.aluno_id && idsUsuario.includes(aulaTipada.aluno_id)) {
          papelDetectado = "aluno";
          alunoIdEncontrado = aulaTipada.aluno_id;
          const reg = (acessos || []).find(
            (a) => a.aluno_id === aulaTipada.aluno_id,
          );
          nomeDetectado =
            (reg as any)?.alunos?.nome || aulaTipada.alunos?.nome || "Aluno(a)";
        } else if (idsUsuario.length > 0) {
          const { data: relGrupo } = await supabase
            .from("aula_alunos")
            .select("aluno_id, alunos(nome)")
            .eq("aula_id", aulaId)
            .in("aluno_id", idsUsuario)
            .limit(1)
            .maybeSingle();

          if (relGrupo?.aluno_id) {
            papelDetectado = "aluno";
            alunoIdEncontrado = relGrupo.aluno_id;
            nomeDetectado = (relGrupo as any)?.alunos?.nome || "Aluno(a)";
          }
        }
      }

      if (!papelDetectado && aulaTipada.acesso_livre) {
        papelDetectado = "convidado";
        nomeDetectado = session.user.email?.split("@")[0] || "Convidado(a)";
      }

      if (!papelDetectado) {
        setErroAcesso("Você não tem permissão para acessar esta sala de aula.");
        setCarregando(false);
        return;
      }

      setPapelNaSala(papelDetectado);
      setMeuNome(nomeDetectado);
      setAlunoParticipanteId(alunoIdEncontrado);

      if (
        aulaTipada.lousa_estado &&
        aulaTipada.lousa_estado.paginas?.length > 0
      ) {
        setLousa(aulaTipada.lousa_estado);
      } else {
        setLousa(estadoInicial(!aulaTipada.acesso_livre));
      }

      if (papelDetectado !== "professor" && aulaTipada.hora_saida_prof) {
        setAulaEncerradaModal({
          pdfUrl: aulaTipada.lousa_pdf_url,
        });
      }

      const tabelaInicial = aulaTipada.eh_promocional
        ? "aulas_promocionais"
        : "aulas";
      const agoraIso = new Date().toISOString();
      if (papelDetectado === "professor") {
        const upd: Record<string, unknown> = { ultimo_ping_prof: agoraIso };
        if (!aulaTipada.hora_entrada_prof) {
          upd.hora_entrada_prof = agoraIso;
        }
        if (
          aulaTipada.status === "agendada" ||
          aulaTipada.status === "solicitada"
        ) {
          upd.status = "confirmada";
        }
        await supabase.from(tabelaInicial).update(upd).eq("id", aulaId);
      } else if (papelDetectado === "aluno") {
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

  // 2. WebRTC Mesh (suporta vários alunos com câmera ligada ao mesmo tempo)
  const obterOuCriarPeer = useCallback((remotePeerId: string) => {
    const existente = peersMapRef.current.get(remotePeerId) as
      | RTCPeerConnection
      | undefined;
    if (existente) return existente;

    const pc = new RTCPeerConnection(ICE_SERVERS);

    pc.onicecandidate = (event) => {
      if (event.candidate && channelRef.current) {
        channelRef.current.send({
          type: "broadcast",
          event: "webrtc_ice",
          payload: {
            from: myPeerIdRef.current,
            to: remotePeerId,
            candidate: event.candidate,
          },
        });
      }
    };

    pc.ontrack = (event) => {
      const stream = event.streams[0];
      if (!stream) return;
      const info = participantesMapRef.current.get(remotePeerId);
      setVideosRemotos((prev) => {
        const outros = prev.filter((v) => v.peerId !== remotePeerId);
        return [
          ...outros,
          {
            peerId: remotePeerId,
            nome: info?.nome || "Participante",
            papel: info?.papel || "aluno",
            stream,
          },
        ];
      });
    };

    pc.onconnectionstatechange = () => {
      if (
        pc.connectionState === "disconnected" ||
        pc.connectionState === "failed" ||
        pc.connectionState === "closed"
      ) {
        setVideosRemotos((prev) =>
          prev.filter((v) => v.peerId !== remotePeerId),
        );
        peersMapRef.current.delete(remotePeerId);
      }
    };

    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((track) => {
        pc.addTrack(track, localStreamRef.current!);
      });
    }

    peersMapRef.current.set(remotePeerId, pc);
    return pc;
  }, []);

  const enviarOfertaParaPeer = useCallback(
    async (remotePeerId: string) => {
      try {
        const pc = obterOuCriarPeer(remotePeerId);
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        channelRef.current?.send({
          type: "broadcast",
          event: "webrtc_offer",
          payload: {
            from: myPeerIdRef.current,
            to: remotePeerId,
            offer,
          },
        });
      } catch {
        // Ignora falha transitória de negociação
      }
    },
    [obterOuCriarPeer],
  );

  // 3. Canal Realtime (Lousa + Presença + Sinalização Multi-Vídeo)
  useEffect(() => {
    if (!aulaId || !papelNaSala || !meuNome) return;

    const myId = myPeerIdRef.current;
    const channel = supabase.channel(`lousa-aula-${aulaId}`, {
      config: {
        broadcast: { self: false },
        presence: { key: myId },
      },
    });

    channel
      .on("presence", { event: "sync" }, () => {
        const state = channel.presenceState();
        const todos = Object.values(state).flat() as any[];

        const mapa = new Map<string, ParticipanteOnline>();
        todos.forEach((p) => {
          if (p.peerId) {
            mapa.set(p.peerId, {
              peerId: p.peerId,
              nome: p.nome || "Participante",
              papel: p.papel || "aluno",
            });
          }
        });
        participantesMapRef.current = mapa;

        const outros = Array.from(mapa.values()).filter(
          (p) => p.peerId !== myId,
        );

        setParticipantesOnline((anteriores) => {
          // Detecta se entrou alguém novo
          const idsAntigos = new Set(anteriores.map((a) => a.peerId));
          const recemChegado = outros.find((o) => !idsAntigos.has(o.peerId));
          if (recemChegado) {
            setAvisoEntrada(`${recemChegado.nome} entrou na sala!`);
            setTimeout(() => setAvisoEntrada(null), 5000);
          }
          // Remove vídeos de quem saiu
          const idsAtuais = new Set(outros.map((o) => o.peerId));
          setVideosRemotos((vids) =>
            vids.filter((v) => idsAtuais.has(v.peerId)),
          );
          return outros;
        });
      })
      .on("broadcast", { event: "aula_encerrada" }, ({ payload }) => {
        localStreamRef.current?.getTracks().forEach((t) => t.stop());
        setCameraLigada(false);
        setMicLigado(false);
        setAulaEncerradaModal({
          duracaoMin: payload?.duracaoMin ?? null,
          pdfUrl: payload?.pdfUrl ?? aula?.lousa_pdf_url ?? null,
        });
      })
      .on("broadcast", { event: "lousa_update" }, ({ payload }) => {
        if (payload && payload.paginas) {
          setLousa(payload as EstadoLousa);
        }
      })
      .on("broadcast", { event: "webrtc_ready" }, async ({ payload }) => {
        if (!payload?.from || payload.from === myId) return;
        if (localStreamRef.current) {
          await enviarOfertaParaPeer(payload.from);
        }
      })
      .on("broadcast", { event: "webrtc_offer" }, async ({ payload }) => {
        if (!payload?.offer || payload.to !== myId || !payload.from) return;
        try {
          const pc = obterOuCriarPeer(payload.from);
          await pc.setRemoteDescription(
            new RTCSessionDescription(payload.offer),
          );
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          channel.send({
            type: "broadcast",
            event: "webrtc_answer",
            payload: {
              from: myId,
              to: payload.from,
              answer,
            },
          });
        } catch {
          // Ignora
        }
      })
      .on("broadcast", { event: "webrtc_answer" }, async ({ payload }) => {
        if (!payload?.answer || payload.to !== myId || !payload.from) return;
        const pc = peersMapRef.current.get(payload.from) as
          | RTCPeerConnection
          | undefined;
        if (!pc) return;
        try {
          await pc.setRemoteDescription(
            new RTCSessionDescription(payload.answer),
          );
        } catch {
          // Ignora
        }
      })
      .on("broadcast", { event: "webrtc_ice" }, async ({ payload }) => {
        if (!payload?.candidate || payload.to !== myId || !payload.from) return;
        const pc = peersMapRef.current.get(payload.from) as
          | RTCPeerConnection
          | undefined;
        if (!pc) return;
        try {
          await pc.addIceCandidate(new RTCIceCandidate(payload.candidate));
        } catch {
          // Ignora
        }
      })
      .subscribe(async (status) => {
        if (status === "SUBSCRIBED") {
          setStatusSync("Conectado em tempo real");
          await channel.track({
            peerId: myId,
            nome: meuNome,
            papel: papelNaSala,
          });
          channel.send({
            type: "broadcast",
            event: "webrtc_ready",
            payload: { from: myId },
          });
        }
      });

    channelRef.current = channel;

    const pingInterval = setInterval(async () => {
      const agoraIso = new Date().toISOString();
      if (papelNaSala === "professor") {
        await supabase
          .from(tabelaAula)
          .update({ ultimo_ping_prof: agoraIso })
          .eq("id", aulaId);
      } else if (papelNaSala === "aluno") {
        await supabase
          .from("aulas")
          .update({ ultimo_ping_aluno: agoraIso })
          .eq("id", aulaId);
      }
    }, 30000);

    return () => {
      clearInterval(pingInterval);
      localStreamRef.current?.getTracks().forEach((t) => t.stop());
      peersMapRef.current.forEach((pc: RTCPeerConnection) => pc.close());
      peersMapRef.current.clear();
      supabase.removeChannel(channel);
    };
  }, [aulaId, papelNaSala, meuNome, obterOuCriarPeer, enviarOfertaParaPeer, aula?.lousa_pdf_url]);

  async function alternarCameraOuMic(alvo: "camera" | "mic") {
    setErroMidia("");

    // Passo A: captura câmera/microfone (só aqui mostra erro de permissão se falhar)
    if (!localStreamRef.current) {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: true,
          audio: true,
        });
      } catch {
        setErroMidia(
          "Não foi possível acessar câmera ou microfone. Verifique as permissões do navegador.",
        );
        return;
      }

      localStreamRef.current = stream;
      stream.getVideoTracks().forEach((t) => {
        t.enabled = alvo === "camera";
      });
      stream.getAudioTracks().forEach((t) => {
        t.enabled = alvo === "mic";
      });

      setCameraLigada(alvo === "camera");
      setMicLigado(alvo === "mic");

      if (localVideoRef.current) {
        localVideoRef.current.srcObject = stream;
      }

      // Passo B: envia stream para todos os participantes já conectados na sala
      const todosPeers = Array.from(participantesMapRef.current.keys()).filter(
        (id) => id !== myPeerIdRef.current,
      );
      for (const remoteId of todosPeers) {
        const pc = obterOuCriarPeer(remoteId);
        stream.getTracks().forEach((track) => {
          pc.addTrack(track, stream);
        });
        await enviarOfertaParaPeer(remoteId);
      }
      return;
    }

    const stream = localStreamRef.current;
    if (alvo === "camera") {
      const novoEstado = !cameraLigada;
      stream.getVideoTracks().forEach((t) => {
        t.enabled = novoEstado;
      });
      setCameraLigada(novoEstado);
    } else {
      const novoEstado = !micLigado;
      stream.getAudioTracks().forEach((t) => {
        t.enabled = novoEstado;
      });
      setMicLigado(novoEstado);
    }
  }

  // Insere imagem (via upload ou Ctrl+V)
  const adicionarImagemNaLousa = useCallback(
    (file: File) => {
      const reader = new FileReader();
      reader.onload = () => {
        const rawDataUrl = reader.result as string;
        const imgTemp = new Image();
        imgTemp.onload = () => {
          const maxDim = 900;
          let w = imgTemp.naturalWidth;
          let h = imgTemp.naturalHeight;
          if (w > maxDim || h > maxDim) {
            const ratio = Math.min(maxDim / w, maxDim / h);
            w = Math.round(w * ratio);
            h = Math.round(h * ratio);
          }

          const tempCanvas = document.createElement("canvas");
          tempCanvas.width = w;
          tempCanvas.height = h;
          const tCtx = tempCanvas.getContext("2d")!;
          tCtx.fillStyle = "#FFFFFF";
          tCtx.fillRect(0, 0, w, h);
          tCtx.drawImage(imgTemp, 0, 0, w, h);
          const compactDataUrl = tempCanvas.toDataURL("image/jpeg", 0.82);

          const escalaInicial = Math.min(1, 650 / w);
          const largFinal = Math.round(w * escalaInicial);
          const altFinal = Math.round(h * escalaInicial);

          const novaImg: ImagemLousa = {
            id: `img-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            dataUrl: compactDataUrl,
            x: Math.round((LARGURA_BASE - largFinal) / 2),
            y: 60,
            largura: largFinal,
            altura: altFinal,
          };

          const paginas = [...lousaRef.current.paginas];
          const pagAtual = { ...paginas[lousaRef.current.paginaAtual] };
          pagAtual.imagens = [...(pagAtual.imagens || []), novaImg];
          paginas[lousaRef.current.paginaAtual] = pagAtual;

          const novoEstado = { ...lousaRef.current, paginas };
          setLousa(novoEstado);
          setImagemSelecionadaId(novaImg.id);
          emitirEstadoRealtime(novoEstado);
        };
        imgTemp.src = rawDataUrl;
      };
      reader.readAsDataURL(file);
    },
    [emitirEstadoRealtime],
  );

  useEffect(() => {
    function handlePaste(e: ClipboardEvent) {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (let i = 0; i < items.length; i++) {
        if (items[i].type.startsWith("image/")) {
          const blob = items[i].getAsFile();
          if (blob) {
            e.preventDefault();
            adicionarImagemNaLousa(blob);
            break;
          }
        }
      }
    }
    window.addEventListener("paste", handlePaste);
    return () => window.removeEventListener("paste", handlePaste);
  }, [adicionarImagemNaLousa]);

  function redimensionarImagemSelecionada(fator: number) {
    if (!imagemSelecionadaId) return;
    const paginas = [...lousaRef.current.paginas];
    const pagAtual = { ...paginas[lousaRef.current.paginaAtual] };
    pagAtual.imagens = (pagAtual.imagens || []).map((img) =>
      img.id === imagemSelecionadaId
        ? {
            ...img,
            largura: Math.max(120, Math.round(img.largura * fator)),
            altura: Math.max(80, Math.round(img.altura * fator)),
          }
        : img,
    );
    paginas[lousaRef.current.paginaAtual] = pagAtual;
    const novoEstado = { ...lousaRef.current, paginas };
    setLousa(novoEstado);
    emitirEstadoRealtime(novoEstado);
  }

  const inserirObjetoGeradoNaLousa = useCallback(
    (dataUrl: string, largura: number, altura: number) => {
      const novaImg: ImagemLousa = {
        id: `math-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        dataUrl,
        x: Math.round((LARGURA_BASE - largura) / 2),
        y: Math.round((ALTURA_BASE - altura) / 2),
        largura,
        altura,
      };

      const paginas = [...lousaRef.current.paginas];
      const pagAtual = { ...paginas[lousaRef.current.paginaAtual] };
      pagAtual.imagens = [...(pagAtual.imagens || []), novaImg];
      paginas[lousaRef.current.paginaAtual] = pagAtual;

      const novoEstado = { ...lousaRef.current, paginas };
      setLousa(novoEstado);
      setImagemSelecionadaId(novaImg.id);
      setFerramenta("mover_imagem");
      emitirEstadoRealtime(novoEstado);
    },
    [emitirEstadoRealtime],
  );

  function handleInserirGrafico() {
    setErroPlotador("");
    const res = renderizarGraficoDataUrl({
      curvas: curvasPlotador,
      xMin: Number(xMinPlot),
      xMax: Number(xMaxPlot),
      yMin: Number(yMinPlot),
      yMax: Number(yMaxPlot),
      mostrarGrade: gradePlot,
      mostrarNumeros: numerosPlot,
    });

    if (res.erro || !res.dataUrl) {
      setErroPlotador(res.erro || "Não foi possível gerar o gráfico.");
      return;
    }

    inserirObjetoGeradoNaLousa(res.dataUrl, res.largura, res.altura);
    setMostrarPlotador(false);
  }

  function handleInserirFigura(tipo: TipoFiguraGeometrica) {
    const res = renderizarFiguraGeometricaDataUrl(tipo, cor, {
      mostrarDiagonais: mostrarDiagonaisFigura,
      mostrarAltura: mostrarAlturaFigura,
      mostrarCentro: mostrarCentroFigura,
    });
    if (!res.dataUrl) return;
    inserirObjetoGeradoNaLousa(res.dataUrl, res.largura, res.altura);
    setMostrarFormas(false);
  }

  function removerImagemSelecionada() {
    if (!imagemSelecionadaId) return;
    const paginas = [...lousaRef.current.paginas];
    const pagAtual = { ...paginas[lousaRef.current.paginaAtual] };
    pagAtual.imagens = (pagAtual.imagens || []).filter(
      (img) => img.id !== imagemSelecionadaId,
    );
    paginas[lousaRef.current.paginaAtual] = pagAtual;
    const novoEstado = { ...lousaRef.current, paginas };
    setImagemSelecionadaId(null);
    setLousa(novoEstado);
    emitirEstadoRealtime(novoEstado);
  }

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
    papelNaSala === "professor" || lousa.alunoPodeEscrever;

  function handlePointerDown(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!podeDesenhar) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const pt = obterPontoCanvas(e);

    if (ferramenta === "mover_imagem") {
      const pagAtual = lousaRef.current.paginas[lousaRef.current.paginaAtual];
      const imgs = pagAtual?.imagens || [];
      const clicada = [...imgs]
        .reverse()
        .find(
          (img) =>
            pt.x >= img.x &&
            pt.x <= img.x + img.largura &&
            pt.y >= img.y &&
            pt.y <= img.y + img.altura,
        );

      if (clicada) {
        setImagemSelecionadaId(clicada.id);
        arrastandoImgRef.current = {
          id: clicada.id,
          offsetX: pt.x - clicada.x,
          offsetY: pt.y - clicada.y,
        };
      } else {
        setImagemSelecionadaId(null);
      }
      return;
    }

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
    if (!podeDesenhar) return;
    const pt = obterPontoCanvas(e);

    if (ferramenta === "mover_imagem" && arrastandoImgRef.current) {
      const { id, offsetX, offsetY } = arrastandoImgRef.current;
      const paginas = [...lousaRef.current.paginas];
      const pagAtual = { ...paginas[lousaRef.current.paginaAtual] };
      pagAtual.imagens = (pagAtual.imagens || []).map((img) =>
        img.id === id
          ? {
              ...img,
              x: Math.round(pt.x - offsetX),
              y: Math.round(pt.y - offsetY),
            }
          : img,
      );
      paginas[lousaRef.current.paginaAtual] = pagAtual;
      lousaRef.current = { ...lousaRef.current, paginas };
      renderizarCanvas();
      return;
    }

    if (!desenhandoRef.current) return;

    if (ferramenta === "borracha") {
      apagarPertoDe(pt);
      return;
    }

    if (!tracoAtualRef.current) return;
    tracoAtualRef.current.pontos.push(pt);
    renderizarCanvas();
  }

  function handlePointerUp() {
    if (arrastandoImgRef.current) {
      arrastandoImgRef.current = null;
      setLousa({ ...lousaRef.current });
      emitirEstadoRealtime(lousaRef.current);
      return;
    }

    if (!desenhandoRef.current) return;
    desenhandoRef.current = false;
    tracoAtualRef.current = null;
    emitirEstadoRealtime(lousaRef.current);
  }

  function apagarPertoDe(pt: Ponto) {
    const raio = 18;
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
    const pagAtual = {
      ...paginas[lousaRef.current.paginaAtual],
      tracos: [],
      imagens: [],
    };
    paginas[lousaRef.current.paginaAtual] = pagAtual;
    setImagemSelecionadaId(null);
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
        fundo:
          lousaRef.current.paginas[lousaRef.current.paginaAtual]?.fundo ||
          "quadriculado",
        tracos: [],
        imagens: [],
      },
    ];
    const novoEstado = {
      ...lousaRef.current,
      paginas,
      paginaAtual: paginas.length - 1,
    };
    setImagemSelecionadaId(null);
    setLousa(novoEstado);
    emitirEstadoRealtime(novoEstado);
  }

  function irParaPagina(idx: number) {
    if (idx < 0 || idx >= lousaRef.current.paginas.length) return;
    const novoEstado = { ...lousaRef.current, paginaAtual: idx };
    setImagemSelecionadaId(null);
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

  async function gerarESalvarPdf(
    baixarLocalmente: boolean,
  ): Promise<string | null> {
    if (!aula) return null;
    setSalvandoPdf(true);

    try {
      const offscreen = document.createElement("canvas");
      offscreen.width = LARGURA_BASE;
      offscreen.height = ALTURA_BASE;
      const ctx = offscreen.getContext("2d")!;

      const imagens: string[] = [];
      for (const pag of lousaRef.current.paginas) {
        for (const img of pag.imagens || []) {
          if (!cacheImagensRef.current.has(img.id)) {
            await new Promise<void>((resolve) => {
              const el = new Image();
              el.onload = () => {
                cacheImagensRef.current.set(img.id, el);
                resolve();
              };
              el.onerror = () => resolve();
              el.src = img.dataUrl;
            });
          }
        }
        desenharPaginaNoCanvas(
          ctx,
          pag,
          LARGURA_BASE,
          ALTURA_BASE,
          cacheImagensRef.current,
          null,
        );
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
            .from(tabelaAula)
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
      const pdfUrlGerado = await gerarESalvarPdf(false);

      const { data: atual } = await supabase
        .from(tabelaAula)
        .select("hora_entrada_prof, data_hora")
        .eq("id", aula.id)
        .single();

      const inicioRef = atual?.hora_entrada_prof || aula.data_hora;
      const diffMin = Math.max(
        1,
        Math.round(
          (new Date(agoraIso).getTime() - new Date(inicioRef).getTime()) /
            60000,
        ),
      );

      await supabase
        .from(tabelaAula)
        .update({
          hora_saida_prof: agoraIso,
          ultimo_ping_prof: agoraIso,
          duracao_sugerida_min: diffMin,
          lousa_estado: lousaRef.current,
        })
        .eq("id", aula.id);

      if (channelRef.current) {
        await channelRef.current.send({
          type: "broadcast",
          event: "aula_encerrada",
          payload: { duracaoMin: diffMin, pdfUrl: pdfUrlGerado },
        });
      }

      router.push("/sala-do-professor");
    } else if (papelNaSala === "aluno") {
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
    } else {
      router.push("/");
    }
  }

  if (carregando) {
    return (
      <div className="min-h-screen bg-[#08364E] flex items-center justify-center">
        <p className="text-white/70 text-sm">Preparando sala virtual...</p>
      </div>
    );
  }

  // Tela de entrada por link aberto (aula promocional / experimental)
  if (pedirNomeConvidado && aula) {
    return (
      <div className="min-h-screen bg-[#08364E] flex items-center justify-center px-4">
        <div className="bg-white rounded-2xl p-6 max-w-sm w-full shadow-xl">
          <span className="text-[11px] font-bold uppercase tracking-wider text-[#1566A0] bg-blue-50 px-2.5 py-1 rounded">
            {aula.codigo} · Aula Aberta
          </span>
          <h1 className="text-xl font-semibold text-gray-800 mt-3 mb-1">
            {aula.disciplina || "Aula On-line ESFERA"}
          </h1>
          <p className="text-xs text-gray-500 mb-4">
            Prof. {aula.professores?.nome || "ESFERA"}
          </p>

          <label className="text-xs font-medium text-gray-700 block mb-1">
            Como você gostaria de ser chamado(a)?
          </label>
          <input
            type="text"
            value={nomeConvidadoInput}
            onChange={(e) => setNomeConvidadoInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && nomeConvidadoInput.trim()) {
                setMeuNome(nomeConvidadoInput.trim());
                setPapelNaSala("convidado");
                setPedirNomeConvidado(false);
              }
            }}
            placeholder="Digite seu nome..."
            className="w-full border border-gray-300 rounded-xl px-3.5 py-2.5 text-sm mb-3 focus:outline-none focus:border-[#08364E]"
          />

          <button
            type="button"
            disabled={!nomeConvidadoInput.trim()}
            onClick={() => {
              setMeuNome(nomeConvidadoInput.trim());
              setPapelNaSala("convidado");
              setPedirNomeConvidado(false);
            }}
            className="w-full bg-[#08364E] hover:bg-[#0a4a6a] text-white font-semibold py-2.5 rounded-xl text-sm transition-colors disabled:opacity-40"
          >
            Entrar na Sala Virtual →
          </button>
        </div>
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
  const nomesPresentesTexto = participantesOnline
    .map((p) => p.nome)
    .join(", ");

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
              {aula.acesso_livre && (
                <span className="ml-2 text-[10px] bg-sky-500/30 text-sky-200 px-2 py-0.5 rounded-full">
                  Link aberto
                </span>
              )}
            </p>
            <p className="text-[11px] text-white/70">
              Prof. {aula.professores?.nome || "—"}
              {aula.alunos?.nome ? ` · ${aula.alunos.nome}` : ""}
              {aula.quantidade_alunos > 1
                ? ` (Grupo: ${aula.quantidade_alunos} alunos)`
                : ""}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Presença em tempo real (individual ou grupo) */}
          <span
            title={
              participantesOnline.length > 0
                ? `Na sala: ${nomesPresentesTexto}`
                : "Aguardando participantes"
            }
            className={`text-xs font-medium px-2.5 py-1 rounded-full flex items-center gap-1.5 ${
              participantesOnline.length > 0
                ? "bg-emerald-500/20 text-emerald-200 border border-emerald-400/40"
                : "bg-amber-500/20 text-amber-200 border border-amber-400/40"
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                participantesOnline.length > 0
                  ? "bg-emerald-400 animate-pulse"
                  : "bg-amber-400"
              }`}
            />
            {participantesOnline.length === 0
              ? papelNaSala === "professor"
                ? "Aguardando aluno(a)..."
                : "Aguardando professor(a)..."
              : participantesOnline.length === 1
                ? `${participantesOnline[0].nome} na sala`
                : `${participantesOnline.length} na sala: ${nomesPresentesTexto}`}
          </span>

          <span className="text-[11px] text-white/50 hidden xl:inline">
            {statusSync}
          </span>

          {/* Controles de Câmera e Microfone */}
          <button
            type="button"
            onClick={() => alternarCameraOuMic("camera")}
            className={`text-xs font-medium px-3 py-1.5 rounded-lg transition-colors ${
              cameraLigada
                ? "bg-emerald-500 text-white"
                : "bg-white/15 hover:bg-white/25 text-white"
            }`}
          >
            {cameraLigada ? "📹 Câmera ON" : "📷 Ligar Câmera"}
          </button>

          <button
            type="button"
            onClick={() => alternarCameraOuMic("mic")}
            className={`text-xs font-medium px-3 py-1.5 rounded-lg transition-colors ${
              micLigado
                ? "bg-emerald-500 text-white"
                : "bg-white/15 hover:bg-white/25 text-white"
            }`}
          >
            {micLigado ? "🎙️ Mic ON" : "🔇 Ligar Mic"}
          </button>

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

      {avisoEntrada && (
        <div className="bg-emerald-600 text-white px-4 py-2 text-xs font-medium text-center shadow">
          ✓ {avisoEntrada}
        </div>
      )}

      {erroMidia && (
        <div className="bg-red-50 border-b border-red-200 px-4 py-1.5 text-xs text-red-700 text-center">
          {erroMidia}
        </div>
      )}

      {/* Modal exibido ao aluno/convidado quando o professor encerra a aula */}
      {aulaEncerradaModal && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-2xl p-6 max-w-sm w-full shadow-2xl text-center">
            <div className="h-12 w-12 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center mx-auto mb-3 text-xl font-bold">
              ✓
            </div>
            <h2 className="text-lg font-semibold text-gray-800 mb-1">
              Aula encerrada
            </h2>
            <p className="text-sm text-gray-600 mb-4">
              O(A) professor(a) encerrou esta sessão.
              {aulaEncerradaModal.duracaoMin
                ? ` Duração registrada: ${aulaEncerradaModal.duracaoMin} min.`
                : ""}
            </p>

            <div className="flex flex-col gap-2">
              {aulaEncerradaModal.pdfUrl && (
                <a
                  href={aulaEncerradaModal.pdfUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full bg-[#1566A0] hover:bg-[#1A7FBA] text-white text-sm font-medium py-2.5 rounded-xl transition-colors"
                >
                  📄 Baixar anotações da lousa (PDF)
                </a>
              )}
              <button
                type="button"
                onClick={() =>
                  router.push(
                    papelNaSala === "aluno" ? "/sala-do-aluno" : "/",
                  )
                }
                className="w-full bg-[#08364E] hover:bg-[#0a4a6a] text-white text-sm font-semibold py-2.5 rounded-xl transition-colors"
              >
                {papelNaSala === "aluno"
                  ? "Voltar para a Sala do(a) Aluno(a)"
                  : "Concluir"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Plotador de Funções (estilo GeoGebra) */}
      {mostrarPlotador && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-2xl p-5 max-w-md w-full shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-base font-semibold text-gray-800">
                📈 Plotar Gráfico de Função
              </h2>
              <button
                type="button"
                onClick={() => setMostrarPlotador(false)}
                className="text-gray-400 hover:text-gray-600 text-sm"
              >
                ✕
              </button>
            </div>

            <p className="text-[11px] text-gray-500 mb-3">
              Suporta polinômios (<code>x^2 - 4x + 3</code>), raízes (
              <code>sqrt(x)</code>), trigonométricas (<code>sin(x)</code>,{" "}
              <code>cos(x)</code>, <code>tan(x)</code>), exponencial (
              <code>e^x</code>) e logaritmos (<code>ln(x)</code>,{" "}
              <code>log(x)</code>).
            </p>

            <div className="space-y-2 mb-3">
              {curvasPlotador.map((c, idx) => (
                <div key={c.id} className="flex items-center gap-2">
                  <input
                    type="color"
                    value={c.cor}
                    onChange={(e) =>
                      setCurvasPlotador((prev) =>
                        prev.map((item) =>
                          item.id === c.id
                            ? { ...item, cor: e.target.value }
                            : item,
                        ),
                      )
                    }
                    className="h-8 w-8 rounded border border-gray-200 cursor-pointer shrink-0"
                  />
                  <span className="text-xs font-semibold text-gray-600 shrink-0">
                    f{curvasPlotador.length > 1 ? idx + 1 : ""}(x) =
                  </span>
                  <input
                    type="text"
                    value={c.expressao}
                    onChange={(e) =>
                      setCurvasPlotador((prev) =>
                        prev.map((item) =>
                          item.id === c.id
                            ? { ...item, expressao: e.target.value }
                            : item,
                        ),
                      )
                    }
                    onKeyDown={(e) =>
                      e.key === "Enter" && handleInserirGrafico()
                    }
                    placeholder="Ex: x^2 - 4"
                    className="flex-1 border border-gray-300 rounded-lg px-2.5 py-1.5 text-sm font-mono focus:outline-none focus:border-[#08364E]"
                  />
                  {curvasPlotador.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        setCurvasPlotador((prev) =>
                          prev.filter((item) => item.id !== c.id),
                        )
                      }
                      className="text-xs text-red-500 hover:underline px-1"
                    >
                      ✕
                    </button>
                  )}
                </div>
              ))}

              {curvasPlotador.length < 4 && (
                <button
                  type="button"
                  onClick={() => {
                    const paleta = ["#1D4ED8", "#DC2626", "#15803D", "#7C3AED"];
                    setCurvasPlotador((prev) => [
                      ...prev,
                      {
                        id: `c-${Date.now()}`,
                        expressao: "",
                        cor: paleta[prev.length % paleta.length],
                      },
                    ]);
                  }}
                  className="text-xs text-[#08364E] font-medium hover:underline"
                >
                  + Adicionar outra função no mesmo plano
                </button>
              )}
            </div>

            <div className="grid grid-cols-4 gap-2 mb-3 bg-slate-50 p-2.5 rounded-xl border border-slate-200">
              <div>
                <label className="text-[10px] text-gray-500 block">X mín</label>
                <input
                  type="number"
                  value={xMinPlot}
                  onChange={(e) => setXMinPlot(e.target.value)}
                  className="w-full border border-gray-200 rounded px-2 py-1 text-xs bg-white"
                />
              </div>
              <div>
                <label className="text-[10px] text-gray-500 block">X máx</label>
                <input
                  type="number"
                  value={xMaxPlot}
                  onChange={(e) => setXMaxPlot(e.target.value)}
                  className="w-full border border-gray-200 rounded px-2 py-1 text-xs bg-white"
                />
              </div>
              <div>
                <label className="text-[10px] text-gray-500 block">Y mín</label>
                <input
                  type="number"
                  value={yMinPlot}
                  onChange={(e) => setYMinPlot(e.target.value)}
                  className="w-full border border-gray-200 rounded px-2 py-1 text-xs bg-white"
                />
              </div>
              <div>
                <label className="text-[10px] text-gray-500 block">Y máx</label>
                <input
                  type="number"
                  value={yMaxPlot}
                  onChange={(e) => setYMaxPlot(e.target.value)}
                  className="w-full border border-gray-200 rounded px-2 py-1 text-xs bg-white"
                />
              </div>
            </div>

            <div className="flex items-center gap-4 text-xs text-gray-600 mb-3">
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={gradePlot}
                  onChange={(e) => setGradePlot(e.target.checked)}
                />
                Mostrar grade
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={numerosPlot}
                  onChange={(e) => setNumerosPlot(e.target.checked)}
                />
                Mostrar números nos eixos
              </label>
            </div>

            {erroPlotador && (
              <p className="text-xs text-red-600 bg-red-50 border border-red-200 rounded-lg p-2 mb-3">
                {erroPlotador}
              </p>
            )}

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setMostrarPlotador(false)}
                className="flex-1 border border-gray-200 text-gray-600 py-2 rounded-xl text-xs font-medium"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleInserirGrafico}
                className="flex-1 bg-[#08364E] hover:bg-[#0a4a6a] text-white py-2 rounded-xl text-xs font-semibold"
              >
                Inserir Gráfico na Lousa
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Formas Geométricas e Eixos Prontos */}
      {mostrarFormas && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-2xl p-5 max-w-md w-full shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-base font-semibold text-gray-800">
                📐 Inserir Figura Geométrica
              </h2>
              <button
                type="button"
                onClick={() => setMostrarFormas(false)}
                className="text-gray-400 hover:text-gray-600 text-sm"
              >
                ✕
              </button>
            </div>

            <div className="flex flex-wrap gap-3 text-xs text-gray-600 bg-slate-50 p-2.5 rounded-xl border border-slate-200 mb-3">
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={mostrarDiagonaisFigura}
                  onChange={(e) => setMostrarDiagonaisFigura(e.target.checked)}
                />
                Diagonais tracejadas
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={mostrarAlturaFigura}
                  onChange={(e) => setMostrarAlturaFigura(e.target.checked)}
                />
                Altura (h)
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={mostrarCentroFigura}
                  onChange={(e) => setMostrarCentroFigura(e.target.checked)}
                />
                Centro / Focos / Raio
              </label>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {LISTA_FIGURAS_GEOMETRICAS.map((fig) => (
                <button
                  key={fig.id}
                  type="button"
                  onClick={() => handleInserirFigura(fig.id)}
                  className="text-left px-3 py-2.5 rounded-xl border border-gray-200 hover:border-[#08364E] hover:bg-sky-50/50 transition-colors"
                >
                  <span className="text-[10px] uppercase tracking-wider text-gray-400 block">
                    {fig.categoria}
                  </span>
                  <span className="text-xs font-semibold text-gray-800">
                    {fig.nome}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Barra de ferramentas da lousa */}
      <div className="bg-white border-b border-slate-200 px-4 py-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={!podeDesenhar}
            onClick={() => {
              setFerramenta("caneta");
              setImagemSelecionadaId(null);
            }}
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
            onClick={() => {
              setFerramenta("marcatexto");
              setImagemSelecionadaId(null);
            }}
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
            onClick={() => {
              setFerramenta("borracha");
              setImagemSelecionadaId(null);
            }}
            className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border ${
              ferramenta === "borracha"
                ? "bg-slate-700 text-white border-slate-700"
                : "bg-white text-slate-700 border-slate-200"
            }`}
          >
            🧹 Borracha
          </button>

          <span className="h-5 w-px bg-slate-200 mx-1" />

          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) adicionarImagemNaLousa(f);
              e.target.value = "";
            }}
          />
          <button
            type="button"
            disabled={!podeDesenhar}
            onClick={() => fileInputRef.current?.click()}
            title="Você também pode dar Print Screen e apertar Ctrl+V direto na lousa"
            className="px-2.5 py-1.5 rounded-lg text-xs font-medium border border-slate-200 bg-slate-50 text-slate-800 hover:bg-slate-100"
          >
            🖼️ Imagem (ou Ctrl+V)
          </button>

          <button
            type="button"
            disabled={!podeDesenhar}
            onClick={() => {
              setErroPlotador("");
              setMostrarPlotador(true);
            }}
            className="px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-blue-200 bg-blue-50 text-[#08364E] hover:bg-blue-100"
          >
            📈 Gráfico f(x)
          </button>

          <button
            type="button"
            disabled={!podeDesenhar}
            onClick={() => setMostrarFormas(true)}
            className="px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-indigo-200 bg-indigo-50 text-indigo-950 hover:bg-indigo-100"
          >
            📐 Formas
          </button>

          {(paginaObj?.imagens?.length || 0) > 0 && (
            <button
              type="button"
              disabled={!podeDesenhar}
              onClick={() => setFerramenta("mover_imagem")}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border ${
                ferramenta === "mover_imagem"
                  ? "bg-[#1566A0] text-white border-[#1566A0]"
                  : "bg-white text-slate-700 border-slate-200"
              }`}
            >
              ✥ Mover Imagem
            </button>
          )}

          {imagemSelecionadaId && (
            <div className="flex items-center gap-1 bg-blue-50 border border-blue-200 rounded-lg px-2 py-1">
              <button
                type="button"
                onClick={() => redimensionarImagemSelecionada(1.15)}
                className="text-xs font-bold text-[#08364E] px-1.5 hover:bg-blue-100 rounded"
                title="Aumentar imagem"
              >
                +
              </button>
              <button
                type="button"
                onClick={() => redimensionarImagemSelecionada(0.85)}
                className="text-xs font-bold text-[#08364E] px-1.5 hover:bg-blue-100 rounded"
                title="Diminuir imagem"
              >
                −
              </button>
              <button
                type="button"
                onClick={removerImagemSelecionada}
                className="text-xs text-red-600 font-medium px-1.5 hover:bg-red-100 rounded"
                title="Remover imagem"
              >
                Remover
              </button>
            </div>
          )}

          <span className="h-5 w-px bg-slate-200 mx-1" />

          {CORES.map((c) => (
            <button
              key={c.hex}
              type="button"
              title={c.nome}
              onClick={() => {
                setCor(c.hex);
                if (ferramenta === "borracha" || ferramenta === "mover_imagem") {
                  setFerramenta("caneta");
                }
              }}
              className={`h-6 w-6 rounded-full border-2 transition-transform ${
                cor === c.hex &&
                ferramenta !== "borracha" &&
                ferramenta !== "mover_imagem"
                  ? "scale-110 border-slate-900"
                  : "border-white shadow"
              }`}
              style={{ backgroundColor: c.hex }}
            />
          ))}

          <span className="h-5 w-px bg-slate-200 mx-1" />

          {ESPESSURAS.map((esp) => (
            <button
              key={esp.valor}
              type="button"
              onClick={() => {
                setEspessura(esp.valor);
                if (ferramenta === "mover_imagem") setFerramenta("caneta");
              }}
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
            Limpar
          </button>
        </div>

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
                ? "✓ Alunos podem escrever"
                : "🔒 Só professor escreve"}
            </button>
          )}
        </div>
      </div>

      {/* Área Principal: Lousa + Painel Lateral Multi-Vídeo */}
      <div className="flex-1 p-3 sm:p-4 flex flex-col lg:flex-row gap-4 overflow-auto">
        <div className="flex-1 flex items-start justify-center">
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
                ferramenta === "mover_imagem"
                  ? "cursor-move"
                  : podeDesenhar
                    ? "cursor-crosshair"
                    : "cursor-not-allowed"
              }`}
            />
          </div>
        </div>

        {/* Painel Lateral de Vídeo (suporta 1 ou vários alunos em grupo) */}
        <aside className="w-full lg:w-64 flex-shrink-0 flex flex-col gap-3">
          {/* Vídeos Remotos ativos */}
          {videosRemotos.map((vid) => (
            <PlayerVideoRemoto key={vid.peerId} video={vid} />
          ))}

          {/* Placeholder quando ninguém ligou a câmera ainda */}
          {videosRemotos.length === 0 && (
            <div className="bg-slate-900 rounded-2xl overflow-hidden relative aspect-video shadow border border-slate-800 flex items-center justify-center">
              <div className="text-center px-3">
                <p className="text-xs text-white/70 font-medium">
                  {participantesOnline.length > 0
                    ? nomesPresentesTexto
                    : papelNaSala === "professor"
                      ? "Alunos"
                      : aula.professores?.nome || "Professor(a)"}
                </p>
                <p className="text-[11px] text-white/40 mt-0.5">
                  {participantesOnline.length > 0
                    ? "Câmera desligada"
                    : "Aguardando entrar na sala"}
                </p>
              </div>
            </div>
          )}

          {/* Vídeo Local (você) */}
          <div className="bg-slate-900 rounded-2xl overflow-hidden relative aspect-video shadow border border-slate-800 flex items-center justify-center">
            <video
              ref={localVideoRef}
              autoPlay
              muted
              playsInline
              className={`w-full h-full object-cover scale-x-[-1] ${
                cameraLigada ? "block" : "hidden"
              }`}
            />
            {!cameraLigada && (
              <div className="text-center px-3">
                <p className="text-xs text-white/70 font-medium">
                  Você ({meuNome})
                </p>
                <p className="text-[11px] text-white/40 mt-0.5">
                  Clique em &ldquo;Ligar Câmera&rdquo; acima
                </p>
              </div>
            )}
            <span className="absolute bottom-2 left-2 bg-black/65 text-white text-[10px] px-2 py-0.5 rounded">
              Você ({meuNome})
            </span>
          </div>

          {/* Lista compacta de presentes (útil em grupos) */}
          {participantesOnline.length > 0 && (
            <div className="bg-white rounded-2xl p-3 border border-slate-200 text-xs">
              <p className="font-semibold text-slate-700 mb-1.5">
                Presentes na sala ({participantesOnline.length + 1})
              </p>
              <ul className="space-y-1 text-slate-600">
                <li className="flex items-center gap-1.5">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                  <span>
                    {meuNome} <strong>(você)</strong>
                  </span>
                </li>
                {participantesOnline.map((p) => (
                  <li key={p.peerId} className="flex items-center gap-1.5">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                    <span>{p.nome}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}