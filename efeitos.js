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
    particulas: [],     // poeira de luz
    sprite: null,       // imagem pré-desenhada de um pontinho brilhante (mais barato que shadowBlur)
    gradVertical: null, // gradiente das linhas verticais da grade
    raf: 0,             // id do requestAnimationFrame
    ultimo: 0,          // instante do último quadro desenhado
    tempo: 0            // tempo acumulado (segundos) para as animações
  };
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
    // Sprite: círculo com gradiente radial azul-claro, desenhado só uma vez
    const s = document.createElement('canvas');
    s.width = s.height = 32;
    const sc = s.getContext('2d');
    const g = sc.createRadialGradient(16, 16, 0, 16, 16, 16);
    g.addColorStop(0, 'rgba(200,235,255,1)');
    g.addColorStop(0.25, 'rgba(111,195,255,.8)');
    g.addColorStop(1, 'rgba(47,140,255,0)');
    sc.fillStyle = g;
    sc.fillRect(0, 0, 32, 32);
    fundo.sprite = s;
    redimensionarFundo();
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
    // Quantidade de partículas proporcional à área (entre 18 e 60)
    const qtd = limitar(Math.round((fundo.larg * fundo.alt) / 16000), 18, 60);
    fundo.particulas = Array.from({ length: qtd }, () => novaParticula(true));
    // Gradiente das linhas verticais: some perto do horizonte
    const horizonte = fundo.alt * 0.66;
    const g = fundo.ctx.createLinearGradient(0, horizonte, 0, fundo.alt);
    g.addColorStop(0, 'rgba(47,140,255,0)');
    g.addColorStop(1, 'rgba(47,140,255,.16)');
    fundo.gradVertical = g;
  }

  // Desenha a grade em perspectiva que "anda" em direção a quem olha
  function desenharGrade(ctx) {
    const { larg, alt, tempo } = fundo;
    const horizonte = alt * 0.66;
    const cx = larg / 2;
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
      ctx.strokeStyle = `rgba(47,140,255,${(0.02 + p * 0.12).toFixed(3)})`;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(larg, y);
      ctx.stroke();
    }
    // Linha do horizonte com brilho no centro
    const gh = ctx.createLinearGradient(0, 0, larg, 0);
    gh.addColorStop(0, 'rgba(111,195,255,0)');
    gh.addColorStop(0.5, 'rgba(111,195,255,.28)');
    gh.addColorStop(1, 'rgba(111,195,255,0)');
    ctx.strokeStyle = gh;
    ctx.beginPath();
    ctx.moveTo(0, horizonte);
    ctx.lineTo(larg, horizonte);
    ctx.stroke();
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
    fundo.tempo += dt;
    const ctx = fundo.ctx;
    ctx.clearRect(0, 0, fundo.larg, fundo.alt);
    desenharGrade(ctx);
    desenharParticulas(ctx, dt);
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
  const memoriaBarras = new Map();  // chave data-fx-barra -> porcentagem
  const memoriaItens = new Map();   // chave data-fx-item -> estava feito?

  // Faz um número "rolar" do valor antigo até o novo
  function contar(el, de, ate) {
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
      else el.classList.remove('contando');
    };
    requestAnimationFrame(passo);
  }

  // Procura os números marcados com data-contar e anima os que mudaram
  function animarContadores(raiz) {
    raiz.querySelectorAll('[data-contar]').forEach(el => {
      const chave = el.dataset.contar;
      const alvo = parseInt(el.textContent, 10);
      if (!Number.isFinite(alvo)) return;
      // Primeira vez: conta a partir do zero (efeito de "sistema inicializando")
      const antes = memoriaNumeros.has(chave) ? memoriaNumeros.get(chave) : 0;
      memoriaNumeros.set(chave, alvo);
      if (antes !== alvo && ligado()) contar(el, antes, alvo);
    });
  }

  // Anima as barras que mudaram usando só transform (técnica FLIP):
  // a barra já nasce no tamanho final e é "encolhida" para o tamanho antigo, depois cresce.
  function animarBarras(raiz) {
    const animar = [];
    raiz.querySelectorAll('[data-fx-barra]').forEach(el => {
      const chave = el.dataset.fxBarra;
      const novo = parseFloat(el.style.width) || 0;
      const antigo = memoriaBarras.has(chave) ? memoriaBarras.get(chave) : 0;
      memoriaBarras.set(chave, novo);
      if (!ligado() || novo <= 0 || Math.abs(novo - antigo) < 0.5) return;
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
    // 3) Liga a transição e deixa crescer até o tamanho real
    for (const [el] of animar) {
      el.style.transition = 'transform .8s cubic-bezier(.2,.8,.2,1)';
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

  // Clarão de tela inteira (dourado ou vermelho)
  function clarao(vermelho) {
    temporario(pegarCamadaFx(), 'flash-tela' + (vermelho ? ' vermelho' : ''), 800);
  }

  // Explosão de anéis e faíscas atrás da janela de subida de nível
  function explosaoNivel() {
    const overlay = document.getElementById('overlay');
    const modal = document.getElementById('modal');
    if (!overlay || !modal) return;
    limparExplosao();
    const caixa = document.createElement('div');
    caixa.className = 'explosao';
    caixa.setAttribute('aria-hidden', 'true');
    // Anéis em sequência (dourado, azul, dourado)
    [['', '0s', 7], ['azul', '.15s', 9], ['', '.35s', 11]].forEach(([cor, atraso, escala]) => {
      const a = document.createElement('div');
      a.className = 'anel ' + cor;
      a.style.setProperty('--atraso', atraso);
      a.style.setProperty('--escala', escala);
      caixa.appendChild(a);
    });
    // Faíscas em todas as direções (menos no celular)
    const qtd = ehCelular ? 22 : 34;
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
    // Limpa classes de um aviso anterior
    modal.classList.remove('fx-abrindo', 'fx-penalidade', 'fx-nivel');
    if (completo()) {
      // Reinicia as animações de abertura (força o navegador a "ver" a remoção)
      void modal.offsetWidth;
      modal.classList.add('fx-abrindo');
      if (ehPenalidade) modal.classList.add('fx-penalidade');
      if (ehNivel) modal.classList.add('fx-nivel');
      const t = modal.querySelector('.janela-titulo');
      if (t) digitarTitulo(t);
    }
    // Clarões e explosão (no Leve: só o clarão)
    if (ehPenalidade) clarao(true);
    if (ehNivel) {
      clarao(false);
      if (completo()) explosaoNivel();
    }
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

    // Qualquer mudança no conteúdo invalida a lista de janelas visíveis
    const observador = new MutationObserver(() => { janelasCache = null; });
    const main = document.querySelector('main');
    const overlay = document.getElementById('overlay');
    if (main) observador.observe(main, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });
    if (overlay) observador.observe(overlay, { attributes: true, attributeFilter: ['class'] });

    // Glitch de "sistema ligando" no logotipo
    const logo = document.querySelector('#topo .logo');
    if (logo && completo()) {
      logo.classList.add('fx-glitch');
      setTimeout(() => logo.classList.remove('fx-glitch'), 700);
    }
  }

  // Chamado pelo index.html depois de cada renderização
  function aposRender() {
    const raiz = document.querySelector('main');
    if (!raiz) return;
    animarContadores(raiz);
    animarBarras(raiz);
    animarItens(raiz);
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
    modoPadrao
  };
})();
