// =====================================================================
// EFEITOS VISUAIS DO SISTEMA DE TREINO (efeitos.js)
// ---------------------------------------------------------------------
// Este arquivo só cuida da APARÊNCIA: holograma 3D, fundo vivo, toques,
// contadores, barras, avisos com digitação e a subida de nível épica.
// Nenhuma regra do jogo (XP, missão, penalidade) mora aqui.
//
// O index.html chama as funções públicas de window.Efeitos através do
// ajudante fx(...). Se algo aqui falhar, o app continua funcionando.
// =====================================================================
(function () {
  'use strict';

  /* ===================================================================
     SEÇÃO E1 — CONFIGURAÇÃO E ESTADO INTERNO
     =================================================================== */

  // Modos aceitos (o mesmo valor salvo em estado.efeitos)
  const MODOS = ['completo', 'leve', 'desligado'];
  // Modo atual (começa em "completo" até o index.html informar o salvo)
  let modo = 'completo';

  // Aparelho de toque (celular/tablet)? Usado para calibrar os efeitos
  const ehToque = !!(window.matchMedia && matchMedia('(pointer: coarse)').matches);
  // Celular ou tela pequena: limitamos o fundo a ~30 quadros por segundo
  const ehCelular = ehToque || window.innerWidth < 768;
  // Inclinação máxima das janelas (graus). Menor no toque para não "fugir" do dedo
  const INCLINACAO_MAX = ehToque ? 5 : 7;
  // Altura (px) a partir da qual a inclinação vertical é reduzida (janelas altas)
  const ALTURA_REFERENCIA = 420;

  // O sistema pede menos movimento? (fundo mais lento e efeitos sem tremida)
  const reduzirMovimento = !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);

  // Limita um número entre mínimo e máximo
  function limitar(v, min, max) {
    return Math.max(min, Math.min(max, v));
  }

  // Atalhos para saber o que o modo atual permite
  const completo = () => modo === 'completo';
  const ligado = () => modo !== 'desligado';

  // Camada fixa por cima de tudo (toques, clarões). Criada sob demanda.
  let camadaFx = null;
  function pegarCamadaFx() {
    if (!camadaFx || !camadaFx.isConnected) {
      camadaFx = document.createElement('div');
      camadaFx.id = 'camada-fx';
      camadaFx.setAttribute('aria-hidden', 'true');
      document.body.appendChild(camadaFx);
    }
    return camadaFx;
  }

  // Cria um elemento temporário e o remove sozinho depois de "duracao" ms
  // (usa setTimeout em vez de animationend: funciona mesmo se a animação não rodar)
  function temporario(pai, classe, duracao, estilos) {
    const el = document.createElement('div');
    el.className = classe;
    if (estilos) for (const [k, v] of Object.entries(estilos)) el.style.setProperty(k, v);
    pai.appendChild(el);
    setTimeout(() => el.remove(), duracao);
    return el;
  }


  /* ===================================================================
     SEÇÃO E2 — FUNDO VIVO (canvas com poeira de luz e grade em perspectiva)
     =================================================================== */

  const fundo = {
    canvas: null,       // elemento <canvas>
    ctx: null,          // contexto 2D
    larg: 0,            // largura em pixels de CSS
    alt: 0,             // altura em pixels de CSS
    estilo: 'particulas', // estilo comprado na loja: particulas | grade | constelacao | chuva | aneis
    particulas: [],     // poeira de luz (e os pontos da constelação)
    colunas: [],        // colunas da chuva de dados
    aneis: [],          // ondas dos anéis de energia
    proximoAnel: 0,     // tempo (s) em que nasce o próximo anel
    sprite: null,       // imagem pré-desenhada de um pontinho brilhante (mais barato que shadowBlur)
    gradVertical: null, // gradiente das linhas verticais da grade
    raf: 0,             // id do requestAnimationFrame
    ultimo: 0,          // instante do último quadro desenhado
    tempo: 0            // tempo acumulado (segundos) para as animações
  };
  // Cores do tema atual em [R, G, B]: lidas das variáveis CSS SÓ quando o tema muda
  // (nunca a cada quadro). borda = cor principal; clara = tom claro do tema.
  const coresTema = { borda: [47, 140, 255], clara: [111, 195, 255] };
  // Monta "rgba(r,g,b,a)" a partir de uma cor [R, G, B]
  function rgba(c, a) {
    return `rgba(${c[0]},${c[1]},${c[2]},${a})`;
  }
  // Lê uma variável CSS no formato "R,G,B" (ex.: --borda-rgb); valor inválido = reserva
  function lerRgb(nome, reserva) {
    const txt = getComputedStyle(document.documentElement).getPropertyValue(nome).trim();
    const partes = txt.split(',').map(n => parseInt(n, 10));
    return partes.length === 3 && partes.every(Number.isFinite) ? partes : reserva;
  }
  // Caracteres da chuva de dados (hexadecimal + símbolos do sistema)
  const CARACTERES_CHUVA = '0123456789ABCDEF<>/=+*◆';
  // Intervalo mínimo entre quadros: ~30 fps no celular, ~60 fps no PC
  const INTERVALO_QUADRO = ehCelular ? 1000 / 30 : 1000 / 60;

  // Cria o canvas (uma única vez) e o pontinho de luz reutilizável
  function criarFundo() {
    if (fundo.canvas) return;
    const c = document.createElement('canvas');
    c.id = 'fundo-vivo';
    c.setAttribute('aria-hidden', 'true');
    document.body.prepend(c);
    fundo.canvas = c;
    fundo.ctx = c.getContext('2d');
    fundo.sprite = document.createElement('canvas');
    fundo.sprite.width = fundo.sprite.height = 32;
    lerCoresTema();
    redimensionarFundo();
  }

  // Lê as cores do tema (variáveis CSS) e redesenha o pontinho de luz com elas.
  // Chamado ao criar o fundo e sempre que o jogador troca de tema (atualizarTema).
  function lerCoresTema() {
    coresTema.borda = lerRgb('--borda-rgb', [47, 140, 255]);
    coresTema.clara = lerRgb('--clara-rgb', [111, 195, 255]);
    if (!fundo.sprite) return;
    // Sprite: círculo com gradiente radial (centro quase branco -> tom claro -> borda transparente)
    const sc = fundo.sprite.getContext('2d');
    sc.clearRect(0, 0, 32, 32);
    const cl = coresTema.clara;
    const g = sc.createRadialGradient(16, 16, 0, 16, 16, 16);
    g.addColorStop(0, rgba([Math.round(cl[0] / 2 + 128), Math.round(cl[1] / 2 + 128), Math.round(cl[2] / 2 + 128)], 1));
    g.addColorStop(0.25, rgba(cl, 0.8));
    g.addColorStop(1, rgba(coresTema.borda, 0));
    sc.fillStyle = g;
    sc.fillRect(0, 0, 32, 32);
    // Gradiente das linhas verticais da grade também depende da cor
    if (fundo.ctx && fundo.alt) criarGradVertical();
  }

  // Gradiente das linhas verticais: some perto do horizonte (na cor da borda do tema)
  function criarGradVertical() {
    const horizonte = fundo.alt * 0.66;
    const g = fundo.ctx.createLinearGradient(0, horizonte, 0, fundo.alt);
    g.addColorStop(0, rgba(coresTema.borda, 0));
    g.addColorStop(1, rgba(coresTema.borda, fundo.estilo === 'grade' ? 0.3 : 0.16));
    fundo.gradVertical = g;
  }

  // (Re)cria os elementos do estilo atual (partículas, pontos, colunas, anéis) para o tamanho da tela
  function prepararEstilo() {
    const { larg, alt } = fundo;
    fundo.particulas = [];
    fundo.colunas = [];
    fundo.aneis = [];
    if (fundo.estilo === 'particulas') {
      // Quantidade de partículas proporcional à área (entre 18 e 60)
      const qtd = limitar(Math.round((larg * alt) / 16000), 18, 60);
      fundo.particulas = Array.from({ length: qtd }, () => novaParticula(true));
    } else if (fundo.estilo === 'constelacao') {
      // Pontos que vagam devagar (menos pontos = menos linhas para testar)
      const qtd = limitar(Math.round((larg * alt) / 20000), 16, 44);
      fundo.particulas = Array.from({ length: qtd }, () => ({
        x: Math.random() * larg, y: Math.random() * alt,
        vx: (Math.random() - 0.5) * 16, vy: (Math.random() - 0.5) * 16,
        raio: 0.8 + Math.random() * 1.4, fase: Math.random() * Math.PI * 2
      }));
    } else if (fundo.estilo === 'chuva') {
      // Uma coluna a cada ~26 px; cada uma com um "rastro" de caracteres
      const qtd = limitar(Math.floor(larg / 26), 10, 48);
      for (let i = 0; i < qtd; i++) fundo.colunas.push(novaColuna(i * (larg / qtd) + 6, true));
    } else if (fundo.estilo === 'aneis') {
      fundo.proximoAnel = fundo.tempo;
    }
  }

  // Cria uma coluna da chuva de dados (espalhada = começa numa altura aleatória)
  function novaColuna(x, espalhada) {
    const tam = 6 + Math.floor(Math.random() * 8);
    return {
      x,
      y: espalhada ? Math.random() * fundo.alt : -Math.random() * 200,
      vel: 28 + Math.random() * 50,       // px por segundo
      tam,                                // caracteres no rastro
      chars: Array.from({ length: tam }, () => CARACTERES_CHUVA[Math.floor(Math.random() * CARACTERES_CHUVA.length)]),
      troca: Math.random()                // relógio para trocar um caractere de vez em quando
    };
  }

  // Cria uma partícula; "espalhada" = posição vertical aleatória (no início)
  function novaParticula(espalhada) {
    const prof = Math.random(); // 0 = longe (pequena e lenta), 1 = perto
    return {
      x: Math.random() * fundo.larg,
      y: espalhada ? Math.random() * fundo.alt : fundo.alt + 10,
      vy: 6 + prof * 16,               // velocidade de subida (px/s)
      raio: 0.6 + prof * 1.8,          // tamanho
      alfa: 0.25 + prof * 0.45,        // transparência base
      fase: Math.random() * Math.PI * 2, // fase do "piscar" e do balanço
      prof
    };
  }

  // Ajusta o tamanho do canvas à tela (com limite de densidade para poupar o celular)
  function redimensionarFundo() {
    if (!fundo.canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, ehCelular ? 1.5 : 2);
    fundo.larg = window.innerWidth;
    fundo.alt = window.innerHeight;
    fundo.canvas.width = Math.round(fundo.larg * dpr);
    fundo.canvas.height = Math.round(fundo.alt * dpr);
    fundo.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // Elementos do estilo atual para o novo tamanho e o gradiente da grade
    prepararEstilo();
    criarGradVertical();
  }

  // Desenha a grade em perspectiva que "anda" em direção a quem olha.
  // forte = estilo "Horizonte digital" (linhas mais vivas e horizonte pulsando)
  function desenharGrade(ctx, forte) {
    const { larg, alt, tempo } = fundo;
    const horizonte = alt * 0.66;
    const cx = larg / 2;
    const b = coresTema.borda;
    const cl = coresTema.clara;
    ctx.lineWidth = 1;
    // Linhas verticais que convergem para o ponto de fuga
    ctx.strokeStyle = fundo.gradVertical;
    ctx.beginPath();
    for (let j = -9; j <= 9; j++) {
      ctx.moveTo(cx + j * larg * 0.035, horizonte);
      ctx.lineTo(cx + j * larg * 0.28, alt);
    }
    ctx.stroke();
    // Linhas horizontais: mais juntas perto do horizonte, deslizando devagar
    const N = 12;
    const deslize = (tempo * 0.12) % 1;
    for (let k = 0; k < N; k++) {
      const p = (k + deslize) / N;                   // 0 (horizonte) a 1 (perto)
      const y = horizonte + (alt - horizonte) * Math.pow(p, 2.2);
      ctx.strokeStyle = rgba(b, ((0.02 + p * 0.12) * (forte ? 1.9 : 1)).toFixed(3));
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(larg, y);
      ctx.stroke();
    }
    // Linha do horizonte com brilho no centro (no Horizonte digital ela pulsa devagar)
    const brilhoHorizonte = forte ? 0.35 + 0.25 * Math.sin(tempo * 1.3) : 0.28;
    const gh = ctx.createLinearGradient(0, 0, larg, 0);
    gh.addColorStop(0, rgba(cl, 0));
    gh.addColorStop(0.5, rgba(cl, brilhoHorizonte.toFixed(3)));
    gh.addColorStop(1, rgba(cl, 0));
    ctx.strokeStyle = gh;
    ctx.lineWidth = forte ? 2 : 1;
    ctx.beginPath();
    ctx.moveTo(0, horizonte);
    ctx.lineTo(larg, horizonte);
    ctx.stroke();
    ctx.lineWidth = 1;
    // Horizonte digital: um "sol" de luz suave atrás do horizonte (sprite esticado, barato)
    if (forte && fundo.sprite) {
      ctx.globalAlpha = 0.35 + 0.15 * Math.sin(tempo * 1.3);
      ctx.drawImage(fundo.sprite, cx - 90, horizonte - 60, 180, 120);
      ctx.globalAlpha = 1;
    }
  }

  // Constelação: pontos vagando; perto uns dos outros, ganham uma linha de ligação
  function desenharConstelacao(ctx, dt) {
    const { larg, alt, tempo, sprite } = fundo;
    const pts = fundo.particulas;
    const DIST = 120;               // distância máxima da ligação (px)
    const b = coresTema.borda;
    // Move (e rebate nas bordas)
    for (const p of pts) {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.x < 0 || p.x > larg) { p.vx *= -1; p.x = limitar(p.x, 0, larg); }
      if (p.y < 0 || p.y > alt) { p.vy *= -1; p.y = limitar(p.y, 0, alt); }
    }
    // Linhas: transparência proporcional à proximidade
    ctx.lineWidth = 1;
    for (let i = 0; i < pts.length; i++) {
      for (let j = i + 1; j < pts.length; j++) {
        const dx = pts[i].x - pts[j].x;
        const dy = pts[i].y - pts[j].y;
        if (Math.abs(dx) > DIST || Math.abs(dy) > DIST) continue; // descarte rápido
        const d = Math.sqrt(dx * dx + dy * dy);
        if (d > DIST) continue;
        ctx.strokeStyle = rgba(b, ((1 - d / DIST) * 0.32).toFixed(3));
        ctx.beginPath();
        ctx.moveTo(pts[i].x, pts[i].y);
        ctx.lineTo(pts[j].x, pts[j].y);
        ctx.stroke();
      }
    }
    // Pontos com o pontinho de luz (pisca devagar)
    for (const p of pts) {
      const tam = p.raio * 7;
      ctx.globalAlpha = 0.55 + 0.35 * Math.sin(tempo * 1.4 + p.fase);
      ctx.drawImage(sprite, p.x - tam / 2, p.y - tam / 2, tam, tam);
    }
    ctx.globalAlpha = 1;
  }

  // Chuva de dados: colunas de caracteres caindo; a "cabeça" é clara e o rastro some
  function desenharChuva(ctx, dt) {
    const { alt } = fundo;
    const TAM = 14;                 // altura de cada caractere (px)
    const cl = coresTema.clara;
    const b = coresTema.borda;
    ctx.font = `600 ${TAM - 2}px Orbitron, monospace`;
    ctx.textAlign = 'center';
    for (const c of fundo.colunas) {
      c.y += c.vel * dt;
      // De vez em quando um caractere do rastro muda (efeito de "dado vivo")
      c.troca += dt;
      if (c.troca > 0.35) {
        c.troca = 0;
        c.chars[Math.floor(Math.random() * c.tam)] = CARACTERES_CHUVA[Math.floor(Math.random() * CARACTERES_CHUVA.length)];
      }
      // Passou do fim da tela: recomeça lá em cima
      if (c.y - c.tam * TAM > alt) Object.assign(c, novaColuna(c.x, false));
      for (let k = 0; k < c.tam; k++) {
        const y = c.y - k * TAM;
        if (y < -TAM || y > alt + TAM) continue;
        // k = 0 é a cabeça (mais clara); o rastro vai sumindo
        ctx.fillStyle = k === 0 ? rgba(cl, 0.75) : rgba(b, ((1 - k / c.tam) * 0.32).toFixed(3));
        ctx.fillText(c.chars[k], c.x, y);
      }
    }
  }

  // Anéis de energia: ondas que nascem no centro e crescem até sumir
  function desenharAneis(ctx) {
    const { larg, alt, tempo, sprite } = fundo;
    const cx = larg / 2;
    const cy = alt * 0.55;
    const max = Math.hypot(larg, alt) * 0.6;   // raio em que o anel termina
    // Um anel novo a cada 1,8 s (no máximo 6 vivos)
    if (tempo >= fundo.proximoAnel && fundo.aneis.length < 6) {
      fundo.aneis.push({ nasceu: tempo });
      fundo.proximoAnel = tempo + 1.8;
    }
    ctx.lineWidth = 2;
    fundo.aneis = fundo.aneis.filter(a => {
      const t = (tempo - a.nasceu) / 7;          // 0 a 1 ao longo de 7 s
      if (t >= 1) return false;
      const r = 20 + t * max;
      ctx.strokeStyle = rgba(t < 0.5 ? coresTema.clara : coresTema.borda, ((1 - t) * 0.28).toFixed(3));
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
      return true;
    });
    // Anel tracejado girando devagar em volta do núcleo
    ctx.lineWidth = 1;
    ctx.setLineDash([6, 10]);
    ctx.lineDashOffset = -tempo * 12;
    ctx.strokeStyle = rgba(coresTema.clara, 0.22);
    ctx.beginPath();
    ctx.arc(cx, cy, 70, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    // Núcleo de luz pulsando
    if (sprite) {
      const tam = 70 + 12 * Math.sin(tempo * 1.6);
      ctx.globalAlpha = 0.45;
      ctx.drawImage(sprite, cx - tam / 2, cy - tam / 2, tam, tam);
      ctx.globalAlpha = 1;
    }
  }

  // Desenha e move a poeira de luz
  function desenharParticulas(ctx, dt) {
    const { larg, alt, tempo, sprite } = fundo;
    // Paralaxe leve com o giroscópio (partículas próximas andam mais)
    const desvioX = giro.recebendo ? giro.ry * 2.5 : 0;
    const desvioY = giro.recebendo ? giro.rx * 2.5 : 0;
    for (const p of fundo.particulas) {
      p.y -= p.vy * dt;
      p.x += Math.sin(tempo * 0.6 + p.fase) * 6 * dt; // balanço lateral suave
      if (p.y < -12) Object.assign(p, novaParticula(false));
      if (p.x < -12) p.x = larg + 10;
      if (p.x > larg + 12) p.x = -10;
      const tam = p.raio * 6;
      // Piscar suave
      ctx.globalAlpha = p.alfa * (0.6 + 0.4 * Math.sin(tempo * 1.7 + p.fase));
      ctx.drawImage(sprite, p.x + desvioX * p.prof - tam / 2, p.y + desvioY * p.prof - tam / 2, tam, tam);
    }
    ctx.globalAlpha = 1;
  }

  // Laço de animação do fundo (respeita o limite de quadros)
  function quadroFundo(agora) {
    fundo.raf = requestAnimationFrame(quadroFundo);
    const decorrido = agora - fundo.ultimo;
    if (decorrido < INTERVALO_QUADRO - 1) return; // ainda não é hora do próximo quadro
    const dt = Math.min(0.1, decorrido / 1000);    // evita "saltos" depois de pausas
    fundo.ultimo = agora;
    // "Reduzir movimento" do sistema: o fundo anda bem mais devagar
    const passo = reduzirMovimento ? dt * 0.4 : dt;
    fundo.tempo += passo;
    const ctx = fundo.ctx;
    ctx.clearRect(0, 0, fundo.larg, fundo.alt);
    // Desenha o estilo comprado na loja (padrão: poeira de luz sobre a grade)
    switch (fundo.estilo) {
      case 'grade': desenharGrade(ctx, true); break;
      case 'constelacao': desenharConstelacao(ctx, passo); break;
      case 'chuva': desenharChuva(ctx, passo); break;
      case 'aneis': desenharAneis(ctx); break;
      default:
        desenharGrade(ctx, false);
        desenharParticulas(ctx, passo);
    }
  }

  // Troca o estilo do fundo vivo (item da loja). Recria os elementos e limpa a tela.
  const ESTILOS_FUNDO = ['particulas', 'grade', 'constelacao', 'chuva', 'aneis'];
  function definirFundo(estilo) {
    const novo = ESTILOS_FUNDO.includes(estilo) ? estilo : 'particulas';
    if (novo === fundo.estilo && fundo.canvas) return;
    fundo.estilo = novo;
    if (!fundo.canvas) return; // o canvas ainda não existe: o estilo vale quando ele nascer
    prepararEstilo();
    criarGradVertical();
    fundo.ctx.clearRect(0, 0, fundo.larg, fundo.alt);
  }

  // O tema mudou: relê as cores das variáveis CSS (uma vez) para o canvas
  function atualizarTema() {
    lerCoresTema();
  }

  // Liga o fundo (só no modo Completo e com a aba visível)
  function ligarFundo() {
    criarFundo();
    if (fundo.raf || document.hidden || !completo()) return;
    fundo.ultimo = performance.now();
    fundo.raf = requestAnimationFrame(quadroFundo);
  }

  // Pausa o fundo (aba oculta ou modo diferente de Completo)
  function pararFundo(limpar) {
    if (fundo.raf) cancelAnimationFrame(fundo.raf);
    fundo.raf = 0;
    if (limpar && fundo.ctx) fundo.ctx.clearRect(0, 0, fundo.larg, fundo.alt);
  }


  /* ===================================================================
     SEÇÃO E3 — HOLOGRAMA: INCLINAÇÃO 3D DAS JANELAS
     =================================================================== */

  // Estado de inclinação de cada janela animada: elemento -> valores atuais e alvos
  const inclinacoes = new Map();
  // Janela sob o dedo/mouse neste momento
  let janelaPonteiro = null;
  // Retângulo da janela sob o ponteiro (guardado para não medir a cada movimento)
  let retanguloCache = null;
  // Id do laço de animação da inclinação
  let rafInclinacao = 0;
  let ultimoQuadroInclinacao = 0;

  // Dados do giroscópio
  const giro = {
    desejado: false,  // o jogador ligou o giroscópio nas Config?
    ouvindo: false,   // o ouvinte do evento está ativo?
    recebendo: false, // já chegou alguma leitura válida?
    beta0: 0,         // referência (posição "neutra") de frente/trás
    gamma0: 0,        // referência de esquerda/direita
    rx: 0,            // inclinação X calculada (graus)
    ry: 0             // inclinação Y calculada (graus)
  };

  // Pega (ou cria) o registro de inclinação de uma janela
  function registroDe(el) {
    let r = inclinacoes.get(el);
    if (!r) {
      r = { rx: 0, ry: 0, prof: 0, brilho: 50, alvoRx: 0, alvoRy: 0, alvoProf: 0, alvoBrilho: 50 };
      inclinacoes.set(el, r);
      el.classList.add('holo-ativo');
    }
    return r;
  }

  // Calcula o alvo de inclinação a partir da posição do ponteiro sobre a janela
  function apontar(ev) {
    if (!completo()) return;
    const alvo = ev.target && ev.target.closest ? ev.target.closest('.janela') : null;
    // Saiu de uma janela: ela volta suavemente ao normal
    if (janelaPonteiro && janelaPonteiro !== alvo) soltar();
    if (!alvo) return;
    if (janelaPonteiro !== alvo) {
      janelaPonteiro = alvo;
      retanguloCache = alvo.getBoundingClientRect();
    }
    const r = retanguloCache;
    if (!r || r.width < 1 || r.height < 1) return;
    const x = limitar((ev.clientX - r.left) / r.width, 0, 1);
    const y = limitar((ev.clientY - r.top) / r.height, 0, 1);
    // Janelas altas inclinam menos na vertical (senão as bordas "voam")
    const maxX = Math.min(INCLINACAO_MAX, INCLINACAO_MAX * ALTURA_REFERENCIA / r.height);
    const reg = registroDe(alvo);
    // Efeito "pressionar": o ponto tocado afunda um pouco
    reg.alvoRx = (0.5 - y) * 2 * maxX;
    reg.alvoRy = (x - 0.5) * 2 * INCLINACAO_MAX;
    reg.alvoProf = 1;
    reg.alvoBrilho = 100 - x * 100; // o reflexo corre no sentido contrário ao dedo
    iniciarInclinacao();
  }

  // Solta a janela do ponteiro (volta ao repouso com suavidade)
  function soltar() {
    if (janelaPonteiro) {
      const reg = inclinacoes.get(janelaPonteiro);
      if (reg) { reg.alvoRx = 0; reg.alvoRy = 0; reg.alvoProf = 0; reg.alvoBrilho = 50; }
    }
    janelaPonteiro = null;
    retanguloCache = null;
    iniciarInclinacao();
  }

  // Liga o laço de animação da inclinação, se ainda não estiver rodando
  function iniciarInclinacao() {
    if (rafInclinacao) return;
    ultimoQuadroInclinacao = performance.now();
    rafInclinacao = requestAnimationFrame(quadroInclinacao);
  }

  // Lista (em cache) das janelas visíveis para o giroscópio
  let janelasCache = null;
  function janelasVisiveis() {
    if (!janelasCache) {
      janelasCache = [...document.querySelectorAll('.aba:not([hidden]) > .janela, #overlay:not(.oculto) #modal')];
    }
    return janelasCache;
  }

  // Um quadro da animação de inclinação: aproxima os valores atuais dos alvos
  function quadroInclinacao(agora) {
    const dt = Math.min(0.05, (agora - ultimoQuadroInclinacao) / 1000 || 0.016);
    ultimoQuadroInclinacao = agora;
    const k = 1 - Math.exp(-dt * 10); // suavização independente da taxa de quadros
    const usarGiro = completo() && giro.recebendo;

    // Giroscópio: todas as janelas visíveis seguem a inclinação do aparelho
    if (usarGiro) {
      // Aparelho parado (a referência já alcançou a posição): janelas voltam ao repouso,
      // assim o texto fica nítido e o laço pode parar até o próximo movimento
      const parado = Math.abs(giro.rx) < 0.2 && Math.abs(giro.ry) < 0.2;
      for (const j of janelasVisiveis()) {
        if (j === janelaPonteiro) continue; // o dedo tem prioridade
        const reg = parado ? inclinacoes.get(j) : registroDe(j);
        if (!reg) continue;
        reg.alvoRx = parado ? 0 : giro.rx;
        reg.alvoRy = parado ? 0 : giro.ry;
        reg.alvoProf = parado ? 0 : 0.7;
        reg.alvoBrilho = parado ? 50 : limitar(50 - giro.ry * 7, 0, 100);
      }
    }

    let algumAtivo = false;
    for (const [el, r] of inclinacoes) {
      // Janela saiu da tela (a aba foi redesenhada): esquece
      if (!el.isConnected) { inclinacoes.delete(el); continue; }
      r.rx += (r.alvoRx - r.rx) * k;
      r.ry += (r.alvoRy - r.ry) * k;
      r.prof += (r.alvoProf - r.prof) * k;
      r.brilho += (r.alvoBrilho - r.brilho) * k;
      const emRepouso = r.alvoProf === 0 && Math.abs(r.rx) < 0.03 && Math.abs(r.ry) < 0.03 && r.prof < 0.01;
      if (emRepouso) {
        // Voltou ao normal: remove o transform (texto volta a ficar 100% nítido)
        el.classList.remove('holo-ativo');
        el.style.removeProperty('--rx');
        el.style.removeProperty('--ry');
        el.style.removeProperty('--prof');
        el.style.removeProperty('--brilho-x');
        inclinacoes.delete(el);
        continue;
      }
      algumAtivo = true;
      el.style.setProperty('--rx', r.rx.toFixed(2) + 'deg');
      el.style.setProperty('--ry', r.ry.toFixed(2) + 'deg');
      el.style.setProperty('--prof', r.prof.toFixed(3));
      el.style.setProperty('--brilho-x', r.brilho.toFixed(1));
    }

    // Continua enquanto houver janela se mexendo (cada leitura do giroscópio religa o laço)
    if (algumAtivo) rafInclinacao = requestAnimationFrame(quadroInclinacao);
    else rafInclinacao = 0;
  }

  // Remove todas as inclinações de uma vez (ao mudar de modo)
  function limparInclinacoes() {
    for (const el of inclinacoes.keys()) {
      el.classList.remove('holo-ativo');
      ['--rx', '--ry', '--prof', '--brilho-x'].forEach(p => el.style.removeProperty(p));
    }
    inclinacoes.clear();
    janelaPonteiro = null;
    retanguloCache = null;
  }

  // Leitura do giroscópio: transforma a inclinação do aparelho em graus para as janelas
  function aoGirar(ev) {
    if (ev.beta == null || ev.gamma == null) return;
    if (!giro.recebendo) {
      // Primeira leitura: a posição atual vira a referência "neutra"
      giro.recebendo = true;
      giro.beta0 = ev.beta;
      giro.gamma0 = ev.gamma;
    }
    // A referência acompanha devagar a posição atual (recentraliza sozinha)
    giro.beta0 += (ev.beta - giro.beta0) * 0.02;
    giro.gamma0 += (ev.gamma - giro.gamma0) * 0.02;
    giro.rx = limitar((ev.beta - giro.beta0) * 0.4, -INCLINACAO_MAX, INCLINACAO_MAX);
    giro.ry = limitar(-(ev.gamma - giro.gamma0) * 0.4, -INCLINACAO_MAX, INCLINACAO_MAX);
    if (completo()) iniciarInclinacao();
  }

  // Começa a ouvir o giroscópio (sem pedir permissão)
  function ouvirGiroscopio() {
    if (giro.ouvindo || !('DeviceOrientationEvent' in window)) return;
    window.addEventListener('deviceorientation', aoGirar);
    giro.ouvindo = true;
  }

  // Para de ouvir o giroscópio
  function pararGiroscopio() {
    if (giro.ouvindo) window.removeEventListener('deviceorientation', aoGirar);
    giro.ouvindo = false;
    giro.recebendo = false;
    giro.rx = giro.ry = 0;
  }

  // Pede permissão (iPhone) e liga o giroscópio. SEMPRE chamada a partir de um toque.
  // Devolve Promise<boolean> dizendo se ficou ligado.
  function pedirGiroscopio() {
    const DOE = window.DeviceOrientationEvent;
    if (!DOE) return Promise.resolve(false);
    if (typeof DOE.requestPermission === 'function') {
      // iOS: o pedido precisa acontecer já, dentro do toque do usuário
      return DOE.requestPermission()
        .then(resposta => {
          if (resposta !== 'granted') return false;
          giro.desejado = true;
          if (completo()) ouvirGiroscopio();
          return true;
        })
        .catch(() => false);
    }
    // Android/outros: não precisa de permissão
    giro.desejado = true;
    if (completo()) ouvirGiroscopio();
    return Promise.resolve(true);
  }


  /* ===================================================================
     SEÇÃO E4 — TOQUES (onda de energia no ponto tocado)
     =================================================================== */

  // Quantas ondas existem agora (limite para não acumular em toques rápidos)
  let ondasAtivas = 0;

  function aoPressionar(ev) {
    if (!ligado()) return;
    // Inclinação holográfica começa no toque (no mouse ela segue o movimento)
    if (ev.pointerType !== 'mouse') apontar(ev);
    // Onda de energia só em botões habilitados
    const botao = ev.target.closest && ev.target.closest('button, .btn');
    if (!botao || botao.disabled || ondasAtivas >= 6) return;
    let cor = '';
    if (botao.classList.contains('ok')) cor = ' verde';
    else if (botao.classList.contains('perigo')) cor = ' vermelho';
    ondasAtivas++;
    temporario(pegarCamadaFx(), 'toque' + cor, 520, { left: ev.clientX + 'px', top: ev.clientY + 'px' });
    setTimeout(() => { ondasAtivas--; }, 520);
  }


  /* ===================================================================
     SEÇÃO E5 — CONTADORES, BARRAS E ITENS CONCLUÍDOS (após cada desenho)
     =================================================================== */

  // Últimos valores vistos (para animar do valor antigo ao novo)
  const memoriaNumeros = new Map(); // chave data-contar -> número
  const memoriaBarras = new Map();  // chave data-fx-barra -> { pct, nivel, xp }
  const memoriaItens = new Map();   // chave data-fx-item -> estava feito?
  const memoriaRanks = new Map();   // chave data-fx-rank -> letra do rank
  const memoriaCristais = new Map(); // chave data-fx-cristais -> saldo de Cristais

  // Faz um número "rolar" do valor antigo até o novo.
  // "aoTerminar" (opcional) é chamado quando a contagem chega ao valor final.
  function contar(el, de, ate, aoTerminar) {
    const duracao = Math.min(1100, 400 + Math.abs(ate - de) * 6);
    const inicio = performance.now();
    el.classList.add('contando');
    el.textContent = String(de);
    const passo = agora => {
      if (!el.isConnected) return; // a tela foi redesenhada: para
      const t = Math.min(1, (agora - inicio) / duracao);
      const suave = 1 - Math.pow(1 - t, 3); // desacelera no final
      el.textContent = String(Math.round(de + (ate - de) * suave));
      if (t < 1) requestAnimationFrame(passo);
      else {
        el.classList.remove('contando');
        if (aoTerminar) aoTerminar();
      }
    };
    requestAnimationFrame(passo);
  }

  // Coloca uma classe temporária num elemento (reinicia a animação se já estiver lá)
  function classeTemporaria(el, classe, duracao) {
    if (!el) return;
    el.classList.remove(classe);
    void el.offsetWidth; // força o navegador a "ver" a remoção (para a animação recomeçar)
    el.classList.add(classe);
    setTimeout(() => el.classList.remove(classe), duracao);
  }

  // Destaque momentâneo de um valor que acabou de SUBIR:
  //  - "fx-mudou": pulso de escala + brilho no próprio número
  //  - "fx-acende": clarão radial por cima do número (mais forte no nível)
  //  - a caixa em volta (Nível, Sequência, atributo...) acende a borda
  function destacarValor(el) {
    if (!ligado() || !el || !el.isConnected) return;
    classeTemporaria(el, 'fx-mudou', 1000);
    classeTemporaria(el, 'fx-acende', 1100);
    const caixa = el.closest('.caixa-valor, .atributo');
    if (caixa) classeTemporaria(caixa, 'fx-caixa-mudou', 1300);
    // Linha de sequência dentro de um aviso: só a chama acende (sem caixa)
    const linha = el.closest('.linha-seq');
    if (linha) classeTemporaria(linha, 'fx-acende-linha', 1100);
  }

  // Procura os números marcados com data-contar e anima os que mudaram
  function animarContadores(raiz) {
    raiz.querySelectorAll('[data-contar]').forEach(el => {
      const chave = el.dataset.contar;
      const alvo = parseInt(el.textContent, 10);
      if (!Number.isFinite(alvo)) return;
      // Primeira vez: conta a partir do zero (efeito de "sistema inicializando")
      const jaVisto = memoriaNumeros.has(chave);
      const antes = jaVisto ? memoriaNumeros.get(chave) : 0;
      memoriaNumeros.set(chave, alvo);
      if (antes === alvo || !ligado()) return;
      // Só destaca quando o valor SUBIU de verdade (não na contagem inicial do zero)
      const subiu = jaVisto && alvo > antes && el.dataset.fxDestaque !== 'nao';
      contar(el, antes, alvo, subiu ? () => destacarValor(el) : null);
    });
  }

  // Rank (letra): quando muda, a letra "carimba" de novo com brilho na cor do rank
  function animarRanks(raiz) {
    raiz.querySelectorAll('[data-fx-rank]').forEach(el => {
      const chave = el.dataset.fxRank;
      const letra = el.textContent.trim();
      const antes = memoriaRanks.get(chave);
      memoriaRanks.set(chave, letra);
      if (antes === undefined || antes === letra || !ligado()) return;
      classeTemporaria(el, 'fx-rank-mudou', 1300);
      const caixa = el.closest('.caixa-valor');
      if (caixa) classeTemporaria(caixa, 'fx-caixa-mudou', 1300);
    });
  }

  // "+N XP" flutuante que sobe e some perto da barra de XP
  function xpFlutuante(barra, qtd, pct) {
    const trilho = barra.parentElement || barra;
    const r = trilho.getBoundingClientRect();
    // Só mostra se a barra estiver visível na tela
    if (r.width < 1 || r.bottom < 0 || r.top > window.innerHeight) return false;
    // Fica acima da ponta da barra (sem encostar nas bordas da tela)
    const x = limitar(r.left + r.width * (pct / 100), 44, window.innerWidth - 44);
    const el = temporario(pegarCamadaFx(), 'xp-flutuante', 1700, { left: x + 'px', top: (r.top - 22) + 'px' });
    el.textContent = '+' + qtd + ' XP';
    return true;
  }

  // "+N ◆" flutuante quando o saldo de Cristais SOBE (mesmo padrão do "+N XP").
  // Aparece um pouco depois do "+XP" para os dois não se sobreporem.
  function animarCristais(raiz) {
    raiz.querySelectorAll('[data-fx-cristais]').forEach(el => {
      const chave = el.dataset.fxCristais;
      const valor = parseInt(el.dataset.valor, 10);
      if (!Number.isFinite(valor)) return;
      const antes = memoriaCristais.get(chave);
      memoriaCristais.set(chave, valor);
      if (antes === undefined || valor <= antes || !ligado()) return;
      setTimeout(() => {
        // Perto do saldo, se ele estiver visível; senão, no alto da tela
        const r = el.isConnected ? el.getBoundingClientRect() : null;
        const visivel = r && r.width > 0 && r.bottom > 0 && r.top < window.innerHeight;
        const x = visivel ? limitar(r.left + r.width / 2, 44, window.innerWidth - 44) : window.innerWidth / 2;
        const y = visivel ? r.bottom + 2 : 14;
        const f = temporario(pegarCamadaFx(), 'cristal-flutuante', 1900, { left: x + 'px', top: y + 'px' });
        f.textContent = '+' + (valor - antes) + ' ◆';
      }, 450);
    });
  }

  // Barra de XP que passou de nível: enche até o fim, "estoura", zera e enche o resto.
  // Durante a animação a barra fica com largura 100% e o tamanho real vem do scaleX
  // (assim só "transform" é animado); no fim volta para a largura correta.
  function animarVoltaNivel(el, de, para) {
    if (typeof el.animate !== 'function') return false; // navegador sem Web Animations: usa o caminho simples
    const larguraFinal = el.style.width;
    const trilho = el.parentElement;
    const duracao = 1500;
    el.style.transition = 'none';
    el.style.transformOrigin = 'left center';
    el.style.width = '100%';
    const anim = el.animate([
      { transform: `scaleX(${de / 100})`, easing: 'cubic-bezier(.45,0,.55,1)' }, // enche até o fim
      { transform: 'scaleX(1)', offset: 0.45 },                                   // cheia
      { transform: 'scaleX(0)', offset: 0.47, easing: 'cubic-bezier(.2,.8,.2,1)' }, // reinicia
      { transform: `scaleX(${para / 100})` }                                      // enche o resto
    ], { duration: duracao });
    // Clarão na barra no instante em que ela enche (subida de nível)
    setTimeout(() => { if (trilho && trilho.isConnected) classeTemporaria(trilho, 'fx-barra-estouro', 700); }, duracao * 0.45);
    // Ao terminar (ou se for cancelada), volta ao estado normal sem "pulo" visual
    const finalizar = () => { el.style.width = larguraFinal; el.style.transform = ''; };
    anim.onfinish = finalizar;
    anim.oncancel = finalizar;
    return true;
  }

  // Anima as barras que mudaram usando só transform (técnica FLIP):
  // a barra já nasce no tamanho final e é "encolhida" para o tamanho antigo, depois cresce.
  function animarBarras(raiz) {
    const animar = [];
    let flutuanteMostrado = false;
    // De trás para frente: a barra da aba Status (mais abaixo no HTML) tem prioridade sobre a do topo
    [...raiz.querySelectorAll('[data-fx-barra]')].reverse().forEach(el => {
      const chave = el.dataset.fxBarra;
      const novo = parseFloat(el.style.width) || 0;
      // Nível e XP total são opcionais (só as barras de XP têm)
      const nivel = parseInt(el.dataset.fxNivel, 10);
      const xp = parseInt(el.dataset.fxXp, 10);
      const mem = memoriaBarras.get(chave);
      const antigo = mem ? mem.pct : 0;
      memoriaBarras.set(chave, { pct: novo, nivel, xp });
      if (!ligado()) return;
      // XP ganho desde a última vez: "+N XP" flutuante (um só por vez na tela)
      if (mem && Number.isFinite(xp) && Number.isFinite(mem.xp) && xp > mem.xp && !flutuanteMostrado) {
        flutuanteMostrado = xpFlutuante(el, xp - mem.xp, novo);
      }
      // Passou de nível: animação especial de "volta" na barra
      if (mem && Number.isFinite(nivel) && Number.isFinite(mem.nivel) && nivel > mem.nivel) {
        if (animarVoltaNivel(el, antigo, novo)) return;
      }
      if (novo <= 0 || Math.abs(novo - antigo) < 0.5) return;
      // Se diminuiu (ex.: subiu de nível e a barra zerou), enche a partir do zero
      const escalaInicial = novo < antigo ? 0 : antigo / novo;
      animar.push([el, escalaInicial]);
    });
    if (!animar.length) return;
    // 1) Todas as barras vão para o tamanho antigo, sem transição
    for (const [el, escala] of animar) {
      el.style.transformOrigin = 'left center';
      el.style.transition = 'none';
      el.style.transform = `scaleX(${escala})`;
    }
    // 2) Uma única leitura de layout para o navegador registrar o estado inicial
    void raiz.offsetWidth;
    // 3) Liga a transição e deixa crescer até o tamanho real (easing que desacelera no final)
    for (const [el] of animar) {
      el.style.transition = 'transform .9s cubic-bezier(.2,.8,.2,1)';
      el.style.transform = 'scaleX(1)';
    }
  }

  // Marca os itens de missão que acabaram de ser concluídos (risco de luz + carimbo)
  function animarItens(raiz) {
    raiz.querySelectorAll('[data-fx-item]').forEach(el => {
      const chave = el.dataset.fxItem;
      const feito = el.classList.contains('feito');
      const antes = memoriaItens.get(chave);
      memoriaItens.set(chave, feito);
      if (antes === false && feito && ligado()) el.classList.add('recem-concluido');
    });
  }

  // Moldura HUD: cada janela ganha um <span class="fx-moldura"> (no FIM, para não
  // mudar a ordem dos filhos que o CSS usa). Ele desenha os 4 cantos em colchete,
  // o halo que "respira" (::before) e a luz que percorre a borda (::after).
  // Vale em todos os modos (os cantos são estáticos); só as animações dependem do modo.
  function garantirMolduras() {
    document.querySelectorAll('.janela').forEach(j => {
      let m = j.lastElementChild;
      if (!m || !m.classList.contains('fx-moldura')) {
        m = j.querySelector(':scope > .fx-moldura');
        // A moldura existe mas não está no fim (ex.: algo foi adicionado depois): move para o fim
        if (m) j.appendChild(m);
        else {
          m = document.createElement('span');
          m.className = 'fx-moldura';
          m.setAttribute('aria-hidden', 'true');
          j.appendChild(m);
        }
      }
    });
    // Janelas muito altas (histórico longo) não "respiram": a camada do halo ficaria enorme
    document.querySelectorAll('.aba:not([hidden]) > .janela').forEach(j => {
      j.classList.toggle('fx-alta', j.offsetHeight > 1400);
    });
  }

  // O aviso está aberto na tela? (os destaques de valores esperam ele fechar)
  function avisoVisivel() {
    const o = document.getElementById('overlay');
    return !!o && !o.classList.contains('oculto');
  }


  /* ===================================================================
     SEÇÃO E6 — TROCA DE ABA (janelas materializando)
     =================================================================== */

  function materializar(aba) {
    if (!ligado()) return;
    const secao = document.getElementById('aba-' + aba);
    if (!secao) return;
    const janelas = [...secao.querySelectorAll(':scope > .janela')];
    janelas.forEach((j, i) => {
      // Atraso em cascata (no máximo 6 degraus para não demorar)
      j.style.setProperty('--atraso', Math.min(i, 6) * 70 + 'ms');
      // Janelas muito altas usam a versão barata (sem blur)
      const alta = j.offsetHeight > 1400;
      const classe = alta || i > 6 ? 'materializar-leve' : 'materializar';
      j.classList.add(classe);
      // Remove a classe depois que terminar (permite repetir e libera o transform)
      setTimeout(() => j.classList.remove(classe), 1300 + Math.min(i, 6) * 70);
    });
    // Textos em "voz de sistema" dão um glitch rápido ao aparecer
    if (completo()) {
      secao.querySelectorAll('.voz').forEach(v => {
        v.classList.add('fx-glitch');
        setTimeout(() => v.classList.remove('fx-glitch'), 1000);
      });
    }
  }


  /* ===================================================================
     SEÇÃO E7 — AVISOS DO SISTEMA (digitação, glitch, penalidade, nível)
     =================================================================== */

  // Temporizador da digitação do título (só um aviso por vez)
  let timerDigitacao = 0;
  // Explosão de subida de nível em andamento (para limpar ao fechar)
  let explosaoAtual = null;

  // "Digita" o título do aviso letra por letra, sem mudar a largura
  function digitarTitulo(el) {
    clearInterval(timerDigitacao);
    const texto = el.textContent;
    if (!texto) return;
    el.textContent = '';
    const visivel = document.createElement('span');
    visivel.className = 'tipo-visivel';
    const resto = document.createElement('span');
    resto.className = 'tipo-resto';
    resto.textContent = texto;
    el.append(visivel, resto);
    el.classList.add('digitando');
    let i = 0;
    const intervalo = limitar(600 / texto.length, 14, 35); // títulos longos digitam mais rápido
    timerDigitacao = setInterval(() => {
      i++;
      visivel.textContent = texto.slice(0, i);
      resto.textContent = texto.slice(i);
      if (i >= texto.length) {
        clearInterval(timerDigitacao);
        el.classList.remove('digitando');
        // Glitch final ao terminar de digitar
        el.classList.add('fx-glitch');
        setTimeout(() => el.classList.remove('fx-glitch'), 600);
      }
    }, intervalo);
  }

  // Clarão de tela inteira (dourado, vermelho ou na cor do rank)
  // "cor" (opcional) = cor CSS do clarão de rank
  function clarao(vermelho, cor) {
    const classe = 'flash-tela' + (vermelho ? ' vermelho' : '') + (cor ? ' colorido' : '');
    temporario(pegarCamadaFx(), classe, 800, cor ? { '--cor-flash': cor } : null);
  }

  // Explosão de anéis e faíscas atrás da janela de subida de nível.
  // corRank (opcional): versão do aviso de rank, com anéis e faíscas na cor do novo rank.
  // estilo (só no aviso de NÍVEL): efeito comprado na loja — explosao | coluna | onda | faiscas.
  // A cor dos efeitos segue o tema (variáveis --borda/--clara no CSS).
  function explosaoNivel(corRank, estilo) {
    const overlay = document.getElementById('overlay');
    const modal = document.getElementById('modal');
    if (!overlay || !modal) return;
    limparExplosao();
    if (!corRank && estilo && estilo !== 'explosao' && efeitoNivelEspecial(overlay, modal, estilo)) return;
    const caixa = document.createElement('div');
    caixa.className = 'explosao' + (corRank ? ' rank' : '');
    caixa.setAttribute('aria-hidden', 'true');
    if (corRank) caixa.style.setProperty('--cor-rank', corRank);
    // Anéis em sequência (dourado, azul, dourado) — no rank, todos na cor do rank
    [['', '0s', 7], ['azul', '.15s', 9], ['', '.35s', 11]].forEach(([cor, atraso, escala]) => {
      const a = document.createElement('div');
      a.className = 'anel ' + cor;
      a.style.setProperty('--atraso', atraso);
      a.style.setProperty('--escala', escala);
      caixa.appendChild(a);
    });
    // Faíscas em todas as direções (menos no celular e menos no aviso de rank)
    const qtd = corRank ? (ehCelular ? 14 : 20) : (ehCelular ? 22 : 34);
    for (let i = 0; i < qtd; i++) {
      const f = document.createElement('div');
      f.className = 'faisca' + (i % 3 === 0 ? ' azul' : '');
      f.style.setProperty('--ang', Math.round((360 / qtd) * i + Math.random() * 10) + 'deg');
      f.style.setProperty('--dist', -Math.round(140 + Math.random() * 180) + 'px');
      f.style.setProperty('--atraso', (Math.random() * 0.15).toFixed(2) + 's');
      caixa.appendChild(f);
    }
    // Entra antes da janela do aviso (fica atrás dela)
    overlay.insertBefore(caixa, modal);
    explosaoAtual = caixa;
    // Tudo some em ~2 segundos
    setTimeout(() => { if (explosaoAtual === caixa) limparExplosao(); }, 2100);
  }

  // Efeitos de nível comprados na loja. Tudo em CSS (transform/opacity) dentro de uma caixa
  // atrás do aviso, que some sozinha. Devolve true se desenhou.
  function efeitoNivelEspecial(overlay, modal, estilo) {
    const caixa = document.createElement('div');
    caixa.className = 'explosao estilo-' + estilo;
    caixa.setAttribute('aria-hidden', 'true');
    // Cria um filho com classe e variáveis CSS
    const filho = (classe, vars) => {
      const el = document.createElement('div');
      el.className = classe;
      if (vars) for (const [k, v] of Object.entries(vars)) el.style.setProperty(k, v);
      caixa.appendChild(el);
      return el;
    };
    if (estilo === 'coluna') {
      // Feixe vertical que se abre do centro + brilho na base + faíscas subindo
      filho('coluna-luz');
      filho('coluna-base');
      const qtd = ehCelular ? 12 : 18;
      for (let i = 0; i < qtd; i++) {
        filho('faisca-sobe' + (i % 2 ? ' clara' : ''), {
          '--x': Math.round((Math.random() - 0.5) * 120) + 'px',
          '--atraso': (0.15 + Math.random() * 0.6).toFixed(2) + 's'
        });
      }
    } else if (estilo === 'onda') {
      // Duas ondas largas que atravessam a tela; a janela dá um tranco (sem tranco se reduzir movimento)
      filho('onda-choque', { '--atraso': '0s' });
      filho('onda-choque fina', { '--atraso': '.18s' });
      if (!reduzirMovimento) {
        modal.classList.remove('fx-tranco');
        void modal.offsetWidth;
        modal.classList.add('fx-tranco');
        setTimeout(() => modal.classList.remove('fx-tranco'), 700);
      }
    } else if (estilo === 'faiscas') {
      // Faíscas caindo do alto da tela inteira (posição, atraso e duração variados)
      const qtd = ehCelular ? 26 : 40;
      for (let i = 0; i < qtd; i++) {
        filho('faisca-cai' + (i % 3 === 0 ? ' ouro' : ''), {
          '--x': (Math.random() * 100).toFixed(1) + '%',
          '--atraso': (Math.random() * 0.9).toFixed(2) + 's',
          '--dur': (1.1 + Math.random() * 0.8).toFixed(2) + 's'
        });
      }
    } else {
      return false;
    }
    overlay.insertBefore(caixa, modal);
    explosaoAtual = caixa;
    setTimeout(() => { if (explosaoAtual === caixa) limparExplosao(); }, 2600);
    return true;
  }

  // Remove a explosão (se ainda existir)
  function limparExplosao() {
    if (explosaoAtual) explosaoAtual.remove();
    explosaoAtual = null;
  }

  // Chamado pelo index.html sempre que um aviso aparece
  function avisoAberto(modal, aviso) {
    if (!modal || !ligado()) return;
    const tipo = aviso && aviso.tipo;
    const titulo = String((aviso && aviso.titulo) || '');
    const ehPenalidade = tipo === 'alerta' && titulo.includes('PENALIDADE');
    const ehNivel = tipo === 'nivel' && !!modal.querySelector('.nivel-anim');
    const ehRank = tipo === 'rank' && !!modal.querySelector('.rank-anim');
    // [NOVO RECORDE]: aviso dourado com clarão (sem a explosão, que é exclusiva do nível)
    const ehRecorde = tipo === 'recorde';
    // Cor do novo rank (vem da variável --cor-rank que o index.html coloca no aviso)
    const corRank = ehRank ? getComputedStyle(modal).getPropertyValue('--cor-rank').trim() : '';
    // [CLASSE DESPERTADA] / [MUDANÇA DE CLASSE]: clarão e anéis na cor da classe (--cor-classe)
    const ehClasse = tipo === 'classe' && !!modal.querySelector('.classe-anim');
    const corClasse = ehClasse ? getComputedStyle(modal).getPropertyValue('--cor-classe').trim() : '';
    // [CONQUISTA DESBLOQUEADA] e afins: clarão dourado e a medalha "carimbando" (só CSS)
    const ehConquista = tipo === 'conquista';
    // Limpa classes de um aviso anterior
    modal.classList.remove('fx-abrindo', 'fx-penalidade', 'fx-nivel', 'fx-rank', 'fx-classe', 'fx-conquista');
    if (completo()) {
      // Reinicia as animações de abertura (força o navegador a "ver" a remoção)
      void modal.offsetWidth;
      modal.classList.add('fx-abrindo');
      if (ehPenalidade) modal.classList.add('fx-penalidade');
      if (ehNivel) modal.classList.add('fx-nivel');
      if (ehRank) modal.classList.add('fx-rank');
      if (ehClasse) modal.classList.add('fx-classe');
      if (ehConquista) modal.classList.add('fx-conquista');
      const t = modal.querySelector('.janela-titulo');
      if (t) digitarTitulo(t);
    }
    // Números que "contam" dentro do aviso (nível novo, sequência): data-fx-de = valor antigo
    modal.querySelectorAll('[data-fx-de]').forEach(el => {
      const de = parseInt(el.dataset.fxDe, 10);
      const ate = parseInt(el.textContent, 10);
      if (!Number.isFinite(de) || !Number.isFinite(ate) || de === ate) return;
      el.textContent = String(de);
      // Pequena espera: o número começa a contar depois que a janela surgiu
      setTimeout(() => {
        if (!el.isConnected) return; // o aviso já fechou
        contar(el, de, ate, () => destacarValor(el));
      }, completo() ? 320 : 120);
    });
    // Clarões e explosão (no Leve: só o clarão)
    if (ehPenalidade) clarao(true);
    if (ehNivel) {
      clarao(false);
      // Estilo do efeito: o da prévia da loja (classe efeito-nivel-X no aviso) ou o equipado
      const previa = (modal.className.match(/\befeito-nivel-([a-z]+)/) || [])[1];
      const estilo = previa || document.documentElement.dataset.efeitoNivel || 'explosao';
      if (completo()) explosaoNivel(null, estilo);
    }
    if (ehRecorde) clarao(false);
    if (ehRank) {
      clarao(false, corRank || null);
      if (completo()) explosaoNivel(corRank || '#6fc3ff');
    }
    // Classe: mesmo padrão do rank (no Leve só o clarão; anéis/faíscas só no Completo)
    if (ehClasse) {
      clarao(false, corClasse || null);
      if (completo()) explosaoNivel(corClasse || '#6fc3ff');
    }
    // Conquista: só o clarão dourado (a explosão fica reservada a nível, rank e classe)
    if (ehConquista) clarao(false);
  }

  // Chamado pelo index.html quando o aviso fecha
  function avisoFechado() {
    clearInterval(timerDigitacao);
    limparExplosao();
  }


  /* ===================================================================
     SEÇÃO E8 — FAIXA DE LUZ QUE PASSA DE VEZ EM QUANDO
     =================================================================== */

  let timerVarredura = 0;

  // A cada ~7 s, uma janela visível na tela recebe a faixa de luz
  function varrerUmaJanela() {
    if (!completo() || document.hidden) return;
    const candidatas = janelasVisiveis().filter(j => {
      const r = j.getBoundingClientRect();
      return r.bottom > 0 && r.top < window.innerHeight;
    });
    if (!candidatas.length) return;
    const j = candidatas[Math.floor(Math.random() * candidatas.length)];
    j.classList.add('varrer');
    setTimeout(() => j.classList.remove('varrer'), 1500);
  }

  function ligarVarredura() {
    if (!timerVarredura) timerVarredura = setInterval(varrerUmaJanela, 7000);
  }

  function pararVarredura() {
    clearInterval(timerVarredura);
    timerVarredura = 0;
  }


  /* ===================================================================
     SEÇÃO E9 — MODO, INICIALIZAÇÃO E OUVINTES GLOBAIS
     =================================================================== */

  // Aplica o modo escolhido (Completo / Leve / Desligado) e o desejo do giroscópio
  function definirModo(novo, giroscopio) {
    modo = MODOS.includes(novo) ? novo : 'completo';
    document.documentElement.dataset.efeitos = modo;
    if (typeof giroscopio === 'boolean') giro.desejado = giroscopio;
    if (completo()) {
      ligarFundo();
      ligarVarredura();
    } else {
      pararFundo(true);
      pararVarredura();
      limparInclinacoes();
    }
    // Giroscópio só no Completo e se o jogador ligou
    if (completo() && giro.desejado) ouvirGiroscopio();
    else pararGiroscopio();
  }

  // Desliga o giroscópio por escolha do jogador
  function desligarGiroscopio() {
    giro.desejado = false;
    pararGiroscopio();
  }

  // Ponto de partida: chamado uma vez pelo index.html
  function iniciar(opcoes) {
    const o = opcoes || {};
    definirModo(o.modo, !!o.giroscopio);

    // Ponteiro: mouse inclina ao passar; dedo inclina enquanto encosta
    document.addEventListener('pointermove', ev => {
      if (!completo()) return;
      if (ev.pointerType === 'mouse' || janelaPonteiro) apontar(ev);
    }, { passive: true });
    document.addEventListener('pointerdown', aoPressionar, { passive: true });
    document.addEventListener('pointerup', ev => { if (ev.pointerType !== 'mouse') soltar(); }, { passive: true });
    document.addEventListener('pointercancel', soltar, { passive: true });
    document.documentElement.addEventListener('pointerleave', soltar, { passive: true });
    // Rolagem muda a posição das janelas: esquece o retângulo guardado
    window.addEventListener('scroll', () => { retanguloCache = null; if (janelaPonteiro && !ehToque) soltar(); }, { passive: true });

    // Tela redimensionada: ajusta o canvas (com pequena espera para não repetir à toa)
    let timerResize = 0;
    window.addEventListener('resize', () => {
      clearTimeout(timerResize);
      timerResize = setTimeout(() => { retanguloCache = null; redimensionarFundo(); }, 200);
    });

    // Aba do navegador oculta: pausa tudo que anima continuamente
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) pararFundo(false);
      else if (completo()) ligarFundo();
    });

    // Qualquer mudança no conteúdo invalida a lista de janelas visíveis e garante
    // que toda janela nova (inclusive as desenhadas fora do renderizar) tenha a moldura HUD.
    // O observador roda antes da tela ser pintada, então a janela nunca aparece sem os cantos.
    const observador = new MutationObserver(registros => {
      janelasCache = null;
      // Só procura molduras se algum elemento foi ADICIONADO (evita trabalho à toa)
      if (registros.some(r => r.addedNodes.length)) {
        try { garantirMolduras(); } catch (erro) { console.error('Efeito visual falhou: molduras', erro); }
      }
    });
    const main = document.querySelector('main');
    const overlay = document.getElementById('overlay');
    const modal = document.getElementById('modal');
    if (main) observador.observe(main, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });
    if (overlay) observador.observe(overlay, { attributes: true, attributeFilter: ['class'] });
    // Conteúdo do aviso é trocado a cada aviso novo
    if (modal) observador.observe(modal, { childList: true });
    garantirMolduras();

    // Glitch de "sistema ligando" no logotipo
    const logo = document.querySelector('#topo .logo');
    if (logo && completo()) {
      logo.classList.add('fx-glitch');
      setTimeout(() => logo.classList.remove('fx-glitch'), 700);
    }
  }

  // Chamado pelo index.html depois de cada renderização.
  // Os destaques (contagem, barras, rank, "+XP") rodam numa microtarefa, isto é, logo
  // depois do código do clique terminar e ANTES de a tela ser pintada. Assim dá para
  // saber se um aviso abriu (ex.: [NÍVEL AUMENTOU]): se abriu, os destaques esperam.
  // Ao fechar o último aviso o app redesenha a tela e aí as animações acontecem à vista.
  let destaquesAgendados = false;
  function aposRender() {
    garantirMolduras();
    if (destaquesAgendados) return;
    destaquesAgendados = true;
    Promise.resolve().then(() => {
      destaquesAgendados = false;
      try {
        if (avisoVisivel()) return; // aviso na frente: guarda os valores antigos e espera
        // #app inclui o cabeçalho (nível, rank e barra de XP do topo) e as abas
        const raiz = document.getElementById('app') || document.querySelector('main');
        if (!raiz) return;
        animarContadores(raiz);
        animarRanks(raiz);
        animarBarras(raiz);
        animarItens(raiz);
        animarCristais(raiz);
      } catch (erro) {
        console.error('Efeito visual falhou: aposRender', erro);
      }
    });
  }

  // Chamado pelo index.html depois de trocar de aba
  function trocouAba(aba) {
    soltar();
    materializar(aba);
    // O logotipo também dá um glitch rápido na troca
    const logo = document.querySelector('#topo .logo');
    if (logo && completo()) {
      logo.classList.remove('fx-glitch');
      void logo.offsetWidth;
      logo.classList.add('fx-glitch');
      setTimeout(() => logo.classList.remove('fx-glitch'), 600);
    }
  }

  // Modo de efeitos sugerido para um jogador novo (respeita "reduzir movimento")
  function modoPadrao() {
    const reduzir = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    return reduzir ? 'leve' : 'completo';
  }

  // O aparelho parece ter giroscópio? (só mostramos o botão em telas de toque)
  function temGiroscopio() {
    return ehToque && 'DeviceOrientationEvent' in window;
  }

  // Funções públicas usadas pelo index.html
  window.Efeitos = {
    iniciar,
    definirModo,
    aposRender,
    trocouAba,
    avisoAberto,
    avisoFechado,
    pedirGiroscopio,
    desligarGiroscopio,
    temGiroscopio,
    giroscopioRecebendo: () => giro.recebendo,
    // No iPhone/iPad o giroscópio exige permissão pedida num toque
    giroscopioPrecisaPermissao: () => !!(window.DeviceOrientationEvent && typeof window.DeviceOrientationEvent.requestPermission === 'function'),
    modoPadrao,
    definirFundo,   // estilo do fundo vivo comprado na loja
    atualizarTema   // relê as cores do tema para o canvas (chamado ao trocar de tema)
  };
})();
