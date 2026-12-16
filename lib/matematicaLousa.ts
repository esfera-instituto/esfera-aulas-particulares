export type CurvaFuncao = {
  id: string;
  expressao: string;
  cor: string;
};

export type ConfigGrafico = {
  curvas: CurvaFuncao[];
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
  mostrarGrade: boolean;
  mostrarNumeros: boolean;
};

export type TipoFiguraGeometrica =
  | "plano_cartesiano"
  | "quadrado"
  | "retangulo"
  | "losango"
  | "trapezio"
  | "paralelogramo"
  | "circunferencia"
  | "elipse"
  | "triangulo_retangulo"
  | "triangulo_equilatero"
  | "seta_vetor"
  | "eixos_3d";

export const LISTA_FIGURAS_GEOMETRICAS: {
  id: TipoFiguraGeometrica;
  nome: string;
  categoria: "Eixos" | "Polígonos" | "Curvas";
}[] = [
  { id: "plano_cartesiano", nome: "Sistema Cartesiano", categoria: "Eixos" },
  { id: "eixos_3d", nome: "Eixos 3D (x, y, z)", categoria: "Eixos" },
  { id: "quadrado", nome: "Quadrado", categoria: "Polígonos" },
  { id: "retangulo", nome: "Retângulo", categoria: "Polígonos" },
  { id: "losango", nome: "Losango", categoria: "Polígonos" },
  { id: "trapezio", nome: "Trapézio", categoria: "Polígonos" },
  { id: "paralelogramo", nome: "Paralelogramo", categoria: "Polígonos" },
  {
    id: "triangulo_retangulo",
    nome: "Triângulo Retângulo",
    categoria: "Polígonos",
  },
  {
    id: "triangulo_equilatero",
    nome: "Triângulo Equilátero",
    categoria: "Polígonos",
  },
  { id: "circunferencia", nome: "Circunferência", categoria: "Curvas" },
  { id: "elipse", nome: "Elipse", categoria: "Curvas" },
  { id: "seta_vetor", nome: "Vetor / Semirreta", categoria: "Eixos" },
];

/**
 * Compila uma expressão matemática escrita em notação escolar (ex: "2x^2 - 3x + 1", "sin(x)", "ln(x)")
 * para uma função JS pura f(x): number.
 */
export function compilarFuncaoMatematica(
  expressaoBruta: string,
): ((x: number) => number) | null {
  let expr = expressaoBruta.trim();
  if (!expr) return null;

  // Remove prefixo tipo "f(x) =" ou "y ="
  expr = expr.replace(/^[a-zA-Z]\s*\(\s*x\s*\)\s*=\s*/i, "");
  expr = expr.replace(/^y\s*=\s*/i, "");

  // Normaliza vírgula decimal para ponto e símbolos comuns
  expr = expr
    .replace(/,/g, ".")
    .replace(/×/g, "*")
    .replace(/÷/g, "/")
    .replace(/−/g, "-")
    .replace(/π/gi, "Math.PI");

  // Substitui funções matemáticas conhecidas por placeholders seguros
  const funcoes: Record<string, string> = {
    arcsin: "Math.asin",
    arccos: "Math.acos",
    arctan: "Math.atan",
    asin: "Math.asin",
    acos: "Math.acos",
    atan: "Math.atan",
    sen: "Math.sin",
    sin: "Math.sin",
    cos: "Math.cos",
    tg: "Math.tan",
    tan: "Math.tan",
    sqrt: "Math.sqrt",
    raiz: "Math.sqrt",
    cbrt: "Math.cbrt",
    abs: "Math.abs",
    ln: "Math.log",
    log10: "Math.log10",
    log: "Math.log10",
    exp: "Math.exp",
  };

  for (const [nome, alvo] of Object.entries(funcoes)) {
    const regex = new RegExp(`\\b${nome}\\b`, "gi");
    expr = expr.replace(regex, alvo);
  }

  // Constantes e e pi
  expr = expr.replace(/\bpi\b/gi, "Math.PI");
  expr = expr.replace(/\be\b/g, "Math.E");

  // Potência "^" -> "**"
  expr = expr.replace(/\^/g, "**");

  // Multiplicação implícita: "2x" -> "2*x", "2(" -> "2*(", ")(" -> ")*(", "x(" -> "x*(", ")x" -> ")*x"
  expr = expr
    .replace(/(\d)(x\b)/gi, "$1*$2")
    .replace(/(\d)\s*\(/g, "$1*(")
    .replace(/\)\s*\(/g, ")*(")
    .replace(/\b(x)\s*\(/gi, "$1*(")
    .replace(/\)\s*(x\b)/gi, ")*$1")
    .replace(/(\d)(Math\.)/g, "$1*$2")
    .replace(/\b(x)(Math\.)/gi, "$1*$2");

  // Bloqueia qualquer identificador que não seja x ou Math.*
  const semMath = expr.replace(/Math\.[a-zA-Z0-9_]+/g, "");
  const tokensEstranhos = semMath.match(/[a-zA-Z_]+/g);
  if (tokensEstranhos && tokensEstranhos.some((t) => t !== "x")) {
    return null;
  }

  try {
    const fn = new Function("x", `"use strict"; return (${expr});`) as (
      x: number,
    ) => number;
    // Teste rápido de sintaxe
    fn(1);
    return fn;
  } catch {
    return null;
  }
}

function calcularPassoEscala(amplitude: number): number {
  const bruto = amplitude / 10;
  const mag = Math.pow(10, Math.floor(Math.log10(bruto)));
  const norm = bruto / mag;
  if (norm < 1.5) return 1 * mag;
  if (norm < 3.5) return 2 * mag;
  if (norm < 7.5) return 5 * mag;
  return 10 * mag;
}

function desenharSeta(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  tamanho = 10,
) {
  const ang = Math.atan2(y2 - y1, x2 - x1);
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(x2, y2);
  ctx.lineTo(
    x2 - tamanho * Math.cos(ang - Math.PI / 6),
    y2 - tamanho * Math.sin(ang - Math.PI / 6),
  );
  ctx.lineTo(
    x2 - tamanho * Math.cos(ang + Math.PI / 6),
    y2 - tamanho * Math.sin(ang + Math.PI / 6),
  );
  ctx.closePath();
  ctx.fill();
}

/**
 * Gera uma imagem PNG transparente de alta definição com o plano cartesiano e as curvas f(x).
 */
export function renderizarGraficoDataUrl(config: ConfigGrafico): {
  dataUrl: string;
  largura: number;
  altura: number;
  erro?: string;
} {
  const W = 720;
  const H = 540;
  const pad = 42;

  const { xMin, xMax, yMin, yMax, mostrarGrade, mostrarNumeros, curvas } =
    config;

  if (xMax <= xMin || yMax <= yMin) {
    return {
      dataUrl: "",
      largura: W,
      altura: H,
      erro: "Os valores máximos dos eixos devem ser maiores que os mínimos.",
    };
  }

  const compiladas: { fn: (x: number) => number; cor: string; expr: string }[] =
    [];
  for (const c of curvas) {
    if (!c.expressao.trim()) continue;
    const fn = compilarFuncaoMatematica(c.expressao);
    if (!fn) {
      return {
        dataUrl: "",
        largura: W,
        altura: H,
        erro: `Expressão inválida: "${c.expressao}". Use exemplos como: x^2 - 4, 2*x + 1, sin(x), sqrt(x).`,
      };
    }
    compiladas.push({ fn, cor: c.cor, expr: c.expressao.trim() });
  }

  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d")!;

  const plotW = W - pad * 2;
  const plotH = H - pad * 2;

  const toCanvasX = (x: number) => pad + ((x - xMin) / (xMax - xMin)) * plotW;
  const toCanvasY = (y: number) =>
    pad + plotH - ((y - yMin) / (yMax - yMin)) * plotH;

  const passoX = calcularPassoEscala(xMax - xMin);
  const passoY = calcularPassoEscala(yMax - yMin);

  // Grade cartesiana
  if (mostrarGrade) {
    ctx.save();
    ctx.strokeStyle = "#CBD5E1";
    ctx.lineWidth = 1;

    const primeiroX = Math.ceil(xMin / passoX) * passoX;
    for (let x = primeiroX; x <= xMax + passoX * 0.001; x += passoX) {
      const cx = toCanvasX(x);
      ctx.beginPath();
      ctx.moveTo(cx, pad);
      ctx.lineTo(cx, pad + plotH);
      ctx.stroke();
    }

    const primeiroY = Math.ceil(yMin / passoY) * passoY;
    for (let y = primeiroY; y <= yMax + passoY * 0.001; y += passoY) {
      const cy = toCanvasY(y);
      ctx.beginPath();
      ctx.moveTo(pad, cy);
      ctx.lineTo(pad + plotW, cy);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Eixos X e Y
  ctx.save();
  ctx.strokeStyle = "#0F172A";
  ctx.fillStyle = "#0F172A";
  ctx.lineWidth = 2;

  const eixoYCanvas =
    yMin <= 0 && yMax >= 0
      ? toCanvasY(0)
      : yMin > 0
        ? pad + plotH
        : pad;
  const eixoXCanvas =
    xMin <= 0 && xMax >= 0
      ? toCanvasX(0)
      : xMin > 0
        ? pad
        : pad + plotW;

  desenharSeta(ctx, pad - 10, eixoYCanvas, pad + plotW + 14, eixoYCanvas, 9);
  desenharSeta(ctx, eixoXCanvas, pad + plotH + 10, eixoXCanvas, pad - 14, 9);

  ctx.font = "bold 14px sans-serif";
  ctx.fillText("x", pad + plotW + 18, eixoYCanvas + 5);
  ctx.fillText("y", eixoXCanvas + 8, pad - 12);

  // Marcações numéricas
  if (mostrarNumeros) {
    ctx.font = "11px sans-serif";
    ctx.fillStyle = "#334155";
    ctx.textAlign = "center";

    const primeiroX = Math.ceil(xMin / passoX) * passoX;
    for (let x = primeiroX; x <= xMax + passoX * 0.001; x += passoX) {
      const val = Math.round(x * 1000) / 1000;
      if (Math.abs(val) < 1e-9) continue;
      const cx = toCanvasX(val);
      ctx.beginPath();
      ctx.moveTo(cx, eixoYCanvas - 4);
      ctx.lineTo(cx, eixoYCanvas + 4);
      ctx.stroke();
      ctx.fillText(String(val), cx, eixoYCanvas + 16);
    }

    ctx.textAlign = "right";
    const primeiroY = Math.ceil(yMin / passoY) * passoY;
    for (let y = primeiroY; y <= yMax + passoY * 0.001; y += passoY) {
      const val = Math.round(y * 1000) / 1000;
      if (Math.abs(val) < 1e-9) continue;
      const cy = toCanvasY(val);
      ctx.beginPath();
      ctx.moveTo(eixoXCanvas - 4, cy);
      ctx.lineTo(eixoXCanvas + 4, cy);
      ctx.stroke();
      ctx.fillText(String(val), eixoXCanvas - 8, cy + 4);
    }

    if (xMin <= 0 && xMax >= 0 && yMin <= 0 && yMax >= 0) {
      ctx.fillText("0", eixoXCanvas - 6, eixoYCanvas + 14);
    }
  }
  ctx.restore();

  // Plotagem das curvas dentro da área do gráfico
  ctx.save();
  ctx.beginPath();
  ctx.rect(pad, pad, plotW, plotH);
  ctx.clip();

  const amostras = 900;
  for (const curva of compiladas) {
    ctx.strokeStyle = curva.cor;
    ctx.lineWidth = 3;
    ctx.lineJoin = "round";
    ctx.beginPath();

    let desenhandoSegmento = false;
    let yAnterior = 0;

    for (let i = 0; i <= amostras; i++) {
      const x = xMin + (i / amostras) * (xMax - xMin);
      let y: number;
      try {
        y = curva.fn(x);
      } catch {
        desenhandoSegmento = false;
        continue;
      }

      if (!Number.isFinite(y) || Number.isNaN(y)) {
        desenhandoSegmento = false;
        continue;
      }

      const cx = toCanvasX(x);
      const cy = toCanvasY(y);

      // Evita ligar assíntotas verticais (ex: 1/x ou tan(x))
      if (
        desenhandoSegmento &&
        Math.abs(y - yAnterior) > (yMax - yMin) * 0.85
      ) {
        desenhandoSegmento = false;
      }

      if (!desenhandoSegmento) {
        ctx.moveTo(cx, cy);
        desenhandoSegmento = true;
      } else {
        ctx.lineTo(cx, cy);
      }
      yAnterior = y;
    }
    ctx.stroke();
  }
  ctx.restore();

  // Legenda das funções no canto superior esquerdo
  if (compiladas.length > 0) {
    ctx.save();
    ctx.font = "bold 13px sans-serif";
    compiladas.forEach((c, idx) => {
      const yLeg = pad + 18 + idx * 20;
      ctx.fillStyle = c.cor;
      ctx.fillRect(pad + 10, yLeg - 10, 14, 4);
      ctx.fillText(`f${compiladas.length > 1 ? idx + 1 : ""}(x) = ${c.expr}`, pad + 30, yLeg - 4);
    });
    ctx.restore();
  }

  return {
    dataUrl: canvas.toDataURL("image/png"),
    largura: W,
    altura: H,
  };
}

/**
 * Gera uma figura geométrica limpa (PNG transparente) para inserir e riscar por cima na lousa.
 */
export function renderizarFiguraGeometricaDataUrl(
  tipo: TipoFiguraGeometrica,
  cor: string,
  opcoes?: {
    mostrarDiagonais?: boolean;
    mostrarAltura?: boolean;
    mostrarCentro?: boolean;
  },
): { dataUrl: string; largura: number; altura: number } {
  if (tipo === "plano_cartesiano") {
    const res = renderizarGraficoDataUrl({
      curvas: [],
      xMin: -6,
      xMax: 6,
      yMin: -5,
      yMax: 5,
      mostrarGrade: true,
      mostrarNumeros: true,
    });
    return { dataUrl: res.dataUrl, largura: res.largura, altura: res.altura };
  }

  const W = 440;
  const H = 340;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d")!;

  ctx.strokeStyle = cor;
  ctx.fillStyle = cor;
  ctx.lineWidth = 3;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  const cx = W / 2;
  const cy = H / 2;

  const tracoTracejado = (x1: number, y1: number, x2: number, y2: number) => {
    ctx.save();
    ctx.setLineDash([6, 5]);
    ctx.lineWidth = 1.8;
    ctx.globalAlpha = 0.75;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.restore();
  };

  switch (tipo) {
    case "quadrado": {
      const lado = 220;
      const x0 = cx - lado / 2;
      const y0 = cy - lado / 2;
      ctx.strokeRect(x0, y0, lado, lado);
      if (opcoes?.mostrarDiagonais) {
        tracoTracejado(x0, y0, x0 + lado, y0 + lado);
        tracoTracejado(x0 + lado, y0, x0, y0 + lado);
      }
      break;
    }

    case "retangulo": {
      const larg = 300;
      const alt = 180;
      const x0 = cx - larg / 2;
      const y0 = cy - alt / 2;
      ctx.strokeRect(x0, y0, larg, alt);
      if (opcoes?.mostrarDiagonais) {
        tracoTracejado(x0, y0, x0 + larg, y0 + alt);
        tracoTracejado(x0 + larg, y0, x0, y0 + alt);
      }
      break;
    }

    case "losango": {
      const dx = 150;
      const dy = 110;
      ctx.beginPath();
      ctx.moveTo(cx, cy - dy);
      ctx.lineTo(cx + dx, cy);
      ctx.lineTo(cx, cy + dy);
      ctx.lineTo(cx - dx, cy);
      ctx.closePath();
      ctx.stroke();
      if (opcoes?.mostrarDiagonais) {
        tracoTracejado(cx - dx, cy, cx + dx, cy);
        tracoTracejado(cx, cy - dy, cx, cy + dy);
      }
      break;
    }

    case "trapezio": {
      const baseMaior = 320;
      const baseMenor = 170;
      const alt = 170;
      const yTop = cy - alt / 2;
      const yBot = cy + alt / 2;
      ctx.beginPath();
      ctx.moveTo(cx - baseMenor / 2, yTop);
      ctx.lineTo(cx + baseMenor / 2, yTop);
      ctx.lineTo(cx + baseMaior / 2, yBot);
      ctx.lineTo(cx - baseMaior / 2, yBot);
      ctx.closePath();
      ctx.stroke();
      if (opcoes?.mostrarAltura) {
        tracoTracejado(cx - baseMenor / 2, yTop, cx - baseMenor / 2, yBot);
      }
      if (opcoes?.mostrarDiagonais) {
        tracoTracejado(cx - baseMenor / 2, yTop, cx + baseMaior / 2, yBot);
        tracoTracejado(cx + baseMenor / 2, yTop, cx - baseMaior / 2, yBot);
      }
      break;
    }

    case "paralelogramo": {
      const larg = 260;
      const alt = 160;
      const desloc = 65;
      const yTop = cy - alt / 2;
      const yBot = cy + alt / 2;
      const x1 = cx - larg / 2 + desloc / 2;
      const x2 = x1 + larg;
      const x3 = cx + larg / 2 - desloc / 2;
      const x4 = x3 - larg;
      ctx.beginPath();
      ctx.moveTo(x1, yTop);
      ctx.lineTo(x2, yTop);
      ctx.lineTo(x3, yBot);
      ctx.lineTo(x4, yBot);
      ctx.closePath();
      ctx.stroke();
      if (opcoes?.mostrarAltura) {
        tracoTracejado(x1, yTop, x1, yBot);
      }
      if (opcoes?.mostrarDiagonais) {
        tracoTracejado(x1, yTop, x3, yBot);
        tracoTracejado(x2, yTop, x4, yBot);
      }
      break;
    }

    case "triangulo_retangulo": {
      const base = 260;
      const alt = 190;
      const x0 = cx - base / 2;
      const y0 = cy + alt / 2;
      ctx.beginPath();
      ctx.moveTo(x0, y0 - alt);
      ctx.lineTo(x0, y0);
      ctx.lineTo(x0 + base, y0);
      ctx.closePath();
      ctx.stroke();
      // Símbolo de ângulo reto
      ctx.lineWidth = 2;
      ctx.strokeRect(x0, y0 - 22, 22, 22);
      break;
    }

    case "triangulo_equilatero": {
      const lado = 250;
      const alt = (lado * Math.sqrt(3)) / 2;
      const yTop = cy - alt / 2;
      const yBot = cy + alt / 2;
      ctx.beginPath();
      ctx.moveTo(cx, yTop);
      ctx.lineTo(cx + lado / 2, yBot);
      ctx.lineTo(cx - lado / 2, yBot);
      ctx.closePath();
      ctx.stroke();
      if (opcoes?.mostrarAltura) {
        tracoTracejado(cx, yTop, cx, yBot);
      }
      break;
    }

    case "circunferencia": {
      const r = 125;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
      if (opcoes?.mostrarCentro) {
        ctx.beginPath();
        ctx.arc(cx, cy, 4, 0, Math.PI * 2);
        ctx.fill();
        tracoTracejado(cx, cy, cx + r, cy);
      }
      break;
    }

    case "elipse": {
      const rx = 165;
      const ry = 100;
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      ctx.stroke();
      if (opcoes?.mostrarCentro) {
        tracoTracejado(cx - rx, cy, cx + rx, cy);
        tracoTracejado(cx, cy - ry, cx, cy + ry);
        const f = Math.sqrt(rx * rx - ry * ry);
        ctx.beginPath();
        ctx.arc(cx - f, cy, 3.5, 0, Math.PI * 2);
        ctx.arc(cx + f, cy, 3.5, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }

    case "seta_vetor": {
      desenharSeta(ctx, 60, cy + 40, W - 60, cy - 40, 14);
      break;
    }

    case "eixos_3d": {
      // Eixo Z (vertical), Eixo Y (horizontal), Eixo X (diagonal)
      desenharSeta(ctx, cx, cy + 110, cx, cy - 130, 11);
      desenharSeta(ctx, cx - 130, cy, cx + 150, cy, 11);
      desenharSeta(ctx, cx + 85, cy - 85, cx - 105, cy + 105, 11);
      ctx.font = "bold 15px sans-serif";
      ctx.fillText("z", cx + 10, cy - 125);
      ctx.fillText("y", cx + 155, cy + 5);
      ctx.fillText("x", cx - 122, cy + 115);
      break;
    }
  }

  return {
    dataUrl: canvas.toDataURL("image/png"),
    largura: W,
    altura: H,
  };
}