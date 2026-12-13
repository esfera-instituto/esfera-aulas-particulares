"use client";

export const dynamic = "force-dynamic";

import { useEffect, useRef, useState, useCallback } from "react";
import { useParams, useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";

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

function estadoInicial(): EstadoLousa {
  return {
    paginas: [{ id: "pag-1", fundo: "quadriculado", tracos: [], imagens: [] }],
    paginaAtual: 0,
    alunoPodeEscrever: true,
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

  // 1. Fundo pautado ou quadriculado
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

  // 2. Imagens inseridas (ficam atrás da escrita para o professor riscar por cima!)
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

  // 3. Traços da caneta e marca-texto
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

export default function SalaAulaOnlinePage() {
  const params = useParams();
  const router = useRouter();
  const aulaId = params?.id as string;

  const [carregando, setCarregando] = useState(true);
  const [erroAcesso, setErroAcesso] = useState("");
  const [aula, setAula] = useState<DadosAula | null>(null);
  const [papelNaSala, setPapelNaSala] = useState<"professor" | "aluno" | null>(
    null,
  );
  const [alunoParticipanteId, setAlunoParticipanteId] = useState<string | null>(
    null,
  );

  // Estado da Lousa
  const [lousa, setLousa] = useState<EstadoLousa>(estadoInicial());
  const lousaRef = useRef<EstadoLousa>(estadoInicial());
  const [ferramenta, setFerramenta] = useState<
    "caneta" | "marcatexto" | "borracha" | "mover_imagem"
  >("caneta");
  const [cor, setCor] = useState("#08364E");
  const [espessura, setEspessura] = useState(1.6);
  const [imagemSelecionadaId, setImagemSelecionadaId] = useState<string | null>(
    null,
  );
  const [salvandoPdf, setSalvandoPdf] = useState(false);
  const [encerrando, setEncerrando] = useState(false);
  const [statusSync, setStatusSync] = useState("Conectado");
  const [outroPresente, setOutroPresente] = useState(false);
  const [avisoEntrada, setAvisoEntrada] = useState<string | null>(null);
  const [aulaEncerradaModal, setAulaEncerradaModal] = useState<{
    duracaoMin?: number | null;
    pdfUrl?: string | null;
  } | null>(null);

  // Vídeo / Áudio (WebRTC)
  const [cameraLigada, setCameraLigada] = useState(false);
  const [micLigado, setMicLigado] = useState(false);
  const [temVideoRemoto, setTemVideoRemoto] = useState(false);
  const [erroMidia, setErroMidia] = useState("");
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const peerRef = useRef<RTCPeerConnection | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cacheImagensRef = useRef(new Map());
  const desenhandoRef = useRef(false);
  const tracoAtualRef = useRef<Traco | null>(null);
  const arrastandoImgRef = useRef<{
    id: string;
    offsetX: number;
    offsetY: number;
  } | null>(null);
  const channelRef = useRef<any>(null);
  const saveTimeoutRef = useRef<any>(null);

  const renderizarCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const pag =
      lousaRef.current.paginas[lousaRef.current.paginaAtual] ||
      lousaRef.current.paginas[0];
    if (!pag) return;

    // Garante pré-carregamento das imagens da página no cache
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
        setErroAcesso(
          "Faça login na Sala do(a) Aluno(a) ou Sala do(a) Professor(a) antes de entrar.",
        );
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

      if (papelDetectado === "aluno" && aulaTipada.hora_saida_prof) {
        setAulaEncerradaModal({
          pdfUrl: aulaTipada.lousa_pdf_url,
        });
      }

      if (
        aulaTipada.lousa_estado &&
        aulaTipada.lousa_estado.paginas?.length > 0
      ) {
        setLousa(aulaTipada.lousa_estado);
      }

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

  // Configura conexão WebRTC (câmera e áudio P2P)
  const criarPeerConnection = useCallback(() => {
    if (peerRef.current) return peerRef.current;

    const pc = new RTCPeerConnection(ICE_SERVERS);

    pc.onicecandidate = (event) => {
      if (event.candidate && channelRef.current) {
        channelRef.current.send({
          type: "broadcast",
          event: "webrtc_ice",
          payload: { candidate: event.candidate },
        });
      }
    };

    pc.ontrack = (event) => {
      if (remoteVideoRef.current && event.streams[0]) {
        remoteVideoRef.current.srcObject = event.streams[0];
        setTemVideoRemoto(true);
      }
    };

    pc.onconnectionstatechange = () => {
      if (
        pc.connectionState === "disconnected" ||
        pc.connectionState === "failed" ||
        pc.connectionState === "closed"
      ) {
        setTemVideoRemoto(false);
      }
    };

    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((track) => {
        pc.addTrack(track, localStreamRef.current!);
      });
    }

    peerRef.current = pc;
    return pc;
  }, []);

  const iniciarChamadaWebRTC = useCallback(async () => {
    const pc = criarPeerConnection();
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    channelRef.current?.send({
      type: "broadcast",
      event: "webrtc_offer",
      payload: { offer },
    });
  }, [criarPeerConnection]);

  // Canal Realtime para Lousa + Sinalização de Vídeo
  useEffect(() => {
    if (!aulaId || !papelNaSala) return;

    const channel = supabase.channel(`lousa-aula-${aulaId}`, {
      config: {
        broadcast: { self: false },
        presence: { key: `${papelNaSala}-${Date.now()}` },
      },
    });

    channel
      .on("presence", { event: "sync" }, () => {
        const state = channel.presenceState();
        const presentes = Object.values(state).flat() as any[];
        const outroPapel = papelNaSala === "professor" ? "aluno" : "professor";
        const estaOnline = presentes.some((p) => p.papel === outroPapel);
        setOutroPresente((anterior) => {
          if (!anterior && estaOnline) {
            const nomeOutro =
              outroPapel === "aluno"
                ? aula?.alunos?.nome || "Aluno(a)"
                : `Prof. ${aula?.professores?.nome || ""}`;
            setAvisoEntrada(`${nomeOutro} entrou na sala!`);
            setTimeout(() => setAvisoEntrada(null), 5000);
          }
          return estaOnline;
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
      .on("broadcast", { event: "webrtc_ready" }, async () => {
        if (localStreamRef.current) {
          await iniciarChamadaWebRTC();
        }
      })
      .on("broadcast", { event: "webrtc_offer" }, async ({ payload }) => {
        if (!payload?.offer) return;
        const pc = criarPeerConnection();
        await pc.setRemoteDescription(new RTCSessionDescription(payload.offer));
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        channel.send({
          type: "broadcast",
          event: "webrtc_answer",
          payload: { answer },
        });
      })
      .on("broadcast", { event: "webrtc_answer" }, async ({ payload }) => {
        if (!payload?.answer || !peerRef.current) return;
        await peerRef.current.setRemoteDescription(
          new RTCSessionDescription(payload.answer),
        );
      })
      .on("broadcast", { event: "webrtc_ice" }, async ({ payload }) => {
        if (!payload?.candidate || !peerRef.current) return;
        try {
          await peerRef.current.addIceCandidate(
            new RTCIceCandidate(payload.candidate),
          );
        } catch {
          // Ignora candidatos fora de ordem
        }
      })
      .subscribe(async (status) => {
        if (status === "SUBSCRIBED") {
          setStatusSync("Conectado em tempo real");
          await channel.track({
            papel: papelNaSala,
            entrou_em: new Date().toISOString(),
          });
          channel.send({
            type: "broadcast",
            event: "webrtc_ready",
            payload: {},
          });
        }
      });

    channelRef.current = channel;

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
      localStreamRef.current?.getTracks().forEach((t) => t.stop());
      peerRef.current?.close();
      supabase.removeChannel(channel);
    };
  }, [aulaId, papelNaSala, criarPeerConnection, iniciarChamadaWebRTC]);

  async function alternarCameraOuMic(alvo: "camera" | "mic") {
    setErroMidia("");
    try {
      if (!localStreamRef.current) {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: true,
          audio: true,
        });
        localStreamRef.current = stream;

        // Deixa ativo apenas o que o usuário clicou agora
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

        const pc = criarPeerConnection();
        stream.getTracks().forEach((track) => {
          pc.addTrack(track, stream);
        });
        await iniciarChamadaWebRTC();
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
    } catch {
      setErroMidia(
        "Não foi possível acessar câmera/microfone. Verifique as permissões do navegador.",
      );
    }
  }

  // Insere imagem (via upload ou Ctrl+V) redimensionada para caber bem na lousa
  const adicionarImagemNaLousa = useCallback(
    (file: File) => {
      const reader = new FileReader();
      reader.onload = () => {
        const rawDataUrl = reader.result as string;
        const imgTemp = new Image();
        imgTemp.onload = () => {
          // Compacta em JPEG para trafegar rápido no Realtime e no banco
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

          // Tamanho inicial proporcional na lousa (máx 650px de largura)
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

  // Suporte a colar print (Ctrl+V) direto na lousa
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
    papelNaSala === "professor" ||
    (papelNaSala === "aluno" && lousa.alunoPodeEscrever);

  function handlePointerDown(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!podeDesenhar) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const pt = obterPontoCanvas(e);

    // Modo mover/selecionar imagem
    if (ferramenta === "mover_imagem") {
      const pagAtual = lousaRef.current.paginas[lousaRef.current.paginaAtual];
      const imgs = pagAtual?.imagens || [];
      // Busca de cima para baixo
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
        // Garante que todas as imagens da página estejam carregadas antes de desenhar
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
      const pdfUrlGerado = await gerarESalvarPdf(false);

      const { data: atual } = await supabase
        .from("aulas")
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
        .from("aulas")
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

        <div className="flex flex-wrap items-center gap-2">
          {/* Indicador explícito de presença do outro participante */}
          <span
            className={`text-xs font-medium px-2.5 py-1 rounded-full flex items-center gap-1.5 ${
              outroPresente
                ? "bg-emerald-500/20 text-emerald-200 border border-emerald-400/40"
                : "bg-amber-500/20 text-amber-200 border border-amber-400/40"
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                outroPresente ? "bg-emerald-400 animate-pulse" : "bg-amber-400"
              }`}
            />
            {outroPresente
              ? papelNaSala === "professor"
                ? `${aula.alunos?.nome || "Aluno(a)"} na sala`
                : `Prof. ${aula.professores?.nome || ""} na sala`
              : papelNaSala === "professor"
                ? "Aguardando aluno(a)..."
                : "Aguardando professor(a)..."}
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

      {/* Modal exibido ao aluno quando o professor encerra a aula */}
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
                onClick={() => router.push("/sala-do-aluno")}
                className="w-full bg-[#08364E] hover:bg-[#0a4a6a] text-white text-sm font-semibold py-2.5 rounded-xl transition-colors"
              >
                Voltar para a Sala do(a) Aluno(a)
              </button>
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

          {/* Inserir Imagem ou Colar Print */}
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

          {/* Cores */}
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

          {/* Espessuras */}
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

      {/* Área Principal: Lousa + Painel Lateral de Vídeo */}
      <div className="flex-1 p-3 sm:p-4 flex flex-col lg:flex-row gap-4 overflow-auto">
        {/* Lousa */}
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

        {/* Painel Lateral de Vídeo (Professor & Aluno) */}
        <aside className="w-full lg:w-64 flex-shrink-0 flex flex-row lg:flex-col gap-3">
          {/* Vídeo Remoto (outro participante) */}
          <div className="flex-1 lg:flex-none bg-slate-900 rounded-2xl overflow-hidden relative aspect-video shadow border border-slate-800 flex items-center justify-center">
            <video
              ref={remoteVideoRef}
              autoPlay
              playsInline
              className={`w-full h-full object-cover ${
                temVideoRemoto ? "block" : "hidden"
              }`}
            />
            {!temVideoRemoto && (
              <div className="text-center px-3">
                <p className="text-xs text-white/70 font-medium">
                  {papelNaSala === "professor"
                    ? aula.alunos?.nome || "Aluno(a)"
                    : aula.professores?.nome || "Professor(a)"}
                </p>
                <p className="text-[11px] text-white/40 mt-0.5">
                  Câmera desligada
                </p>
              </div>
            )}
            <span className="absolute bottom-2 left-2 bg-black/60 text-white text-[10px] px-2 py-0.5 rounded">
              {papelNaSala === "professor" ? "Aluno(a)" : "Professor(a)"}
            </span>
          </div>

          {/* Vídeo Local (você) */}
          <div className="flex-1 lg:flex-none bg-slate-900 rounded-2xl overflow-hidden relative aspect-video shadow border border-slate-800 flex items-center justify-center">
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
                <p className="text-xs text-white/70 font-medium">Você</p>
                <p className="text-[11px] text-white/40 mt-0.5">
                  Clique em &ldquo;Ligar Câmera&rdquo; acima
                </p>
              </div>
            )}
            <span className="absolute bottom-2 left-2 bg-black/60 text-white text-[10px] px-2 py-0.5 rounded">
              Você ({papelNaSala === "professor" ? "Prof." : "Aluno"})
            </span>
          </div>

          <div className="hidden lg:block bg-white rounded-2xl p-3 border border-slate-200 text-[11px] text-slate-500 leading-relaxed">
            <p className="font-semibold text-slate-700 mb-1">Dicas rápidas:</p>
            <p>• Dê <strong>Print Screen</strong> em um exercício e aperte <strong>Ctrl+V</strong> para colar na lousa.</p>
            <p className="mt-1">• Use <strong>Mover Imagem</strong> para reposicionar ou redimensionar (+ / −) a figura.</p>
          </div>
        </aside>
      </div>
    </div>
  );
}